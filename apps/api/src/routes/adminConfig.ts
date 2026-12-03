import { Router } from 'express';
import argon2 from 'argon2';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  conflict,
  notFound,
  parsePagination,
  unprocessable,
  validateBody,
} from '../lib/errors';
import { authenticate, requirePermission, requireRole } from '../middleware/auth';
import { PERMISSIONS, PERMISSION_LABELS, ALL_PERMISSIONS } from '../lib/permissions';
import { encryptPII, maskLast4, randomToken, decryptPII } from '../lib/crypto';
import { getSettings, setSetting, DEFAULT_SETTINGS } from '../services/settingsService';
import { writeAudit } from '../services/auditService';
import { notify } from '../services/notificationService';
import { analyzeForum } from '../services/aiService';
import {
  fetchCotizaveRate,
  getCurrentRate,
  getRateHistory,
  setManualRate,
} from '../services/exchangeRateService';

const router = Router();
router.use(authenticate, requireRole('SUBADMIN', 'MASTER'));

// -------------------------------- SETTINGS --------------------------------

router.get(
  '/settings',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE),
  asyncHandler(async (_req, res) => {
    const settings = await getSettings();
    res.json({ data: settings, defaults: DEFAULT_SETTINGS });
  }),
);

router.patch(
  '/settings',
  requireRole('MASTER'),
  validateBody(
    z.object({
      min_deposit_cents: z.number().int().min(100).max(100_000_000).optional(),
      min_withdrawal_cents: z.number().int().min(100).max(100_000_000).optional(),
      deposit_fee_min_bps: z.number().int().min(1).max(1000).optional(),
      deposit_fee_max_bps: z.number().int().min(1).max(1000).optional(),
      default_seller_commission_bps: z.number().int().min(0).max(3000).optional(),
      escrow_qr_ttl_hours: z.number().int().min(1).max(720).optional(),
      platform_name: z.string().trim().min(2).max(80).optional(),
      support_email: z.string().email().max(254).optional(),
      order_auto_cancel_hours: z.number().int().min(1).max(720).optional(),
      seller_activation_requires_kyc: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const before = await getSettings();
    if (
      req.body.deposit_fee_min_bps !== undefined &&
      req.body.deposit_fee_max_bps !== undefined &&
      req.body.deposit_fee_min_bps > req.body.deposit_fee_max_bps
    ) {
      throw unprocessable('El fee mínimo no puede superar al máximo');
    }
    const updates = Object.entries(req.body).filter(([, value]) => value !== undefined);
    for (const [key, value] of updates) {
      await setSetting(key, value as never, req.user!.id);
    }
    const after = await getSettings();
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SETTINGS_UPDATE',
      entityType: 'PlatformSetting',
      entityId: 'global',
      before,
      after,
      req,
    });
    res.json({ data: after });
  }),
);

// -------------------------------- FEE TIERS --------------------------------

const tierSchema = z.object({
  label: z.string().trim().min(2).max(80),
  minAmountCents: z.number().int().min(0).max(1_000_000_000),
  maxAmountCents: z.number().int().min(1).max(1_000_000_000).nullable(),
  feeBps: z.number().int().min(1).max(1000),
  isActive: z.boolean().optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
});

async function validateTier(
  input: { minAmountCents: number; maxAmountCents: number | null; feeBps: number },
  excludeId?: string,
) {
  if (input.maxAmountCents !== null && input.maxAmountCents <= input.minAmountCents) {
    throw unprocessable('El máximo debe ser mayor que el mínimo');
  }
  const settings = await getSettings();
  const minBps = Number(settings.deposit_fee_min_bps);
  const maxBps = Number(settings.deposit_fee_max_bps);
  if (input.feeBps < minBps || input.feeBps > maxBps) {
    throw unprocessable(`El fee debe estar entre ${minBps / 100}% y ${maxBps / 100}%`);
  }
  const others = await prisma.depositFeeTier.findMany({
    where: { isActive: true, ...(excludeId ? { id: { not: excludeId } } : {}) },
  });
  const overlaps = others.some((tier) => {
    const tierMax = tier.maxAmountCents ?? Number.MAX_SAFE_INTEGER;
    const inputMax = input.maxAmountCents ?? Number.MAX_SAFE_INTEGER;
    return input.minAmountCents <= tierMax && tier.minAmountCents <= inputMax;
  });
  if (overlaps) throw conflict('La banda se solapa con otra banda activa');
}

router.get(
  '/fee-tiers',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.FINANCE_VIEW),
  asyncHandler(async (_req, res) => {
    const tiers = await prisma.depositFeeTier.findMany({
      orderBy: [{ sortOrder: 'asc' }, { minAmountCents: 'asc' }],
    });
    res.json({ data: tiers });
  }),
);

router.post(
  '/fee-tiers',
  requireRole('MASTER'),
  validateBody(tierSchema),
  asyncHandler(async (req, res) => {
    await validateTier(req.body);
    const tier = await prisma.depositFeeTier.create({ data: req.body });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'FEE_TIER_CREATE',
      entityType: 'DepositFeeTier',
      entityId: tier.id,
      after: tier,
      req,
    });
    res.status(201).json({ data: tier });
  }),
);

router.patch(
  '/fee-tiers/:id',
  requireRole('MASTER'),
  validateBody(tierSchema.partial()),
  asyncHandler(async (req, res) => {
    const existing = await prisma.depositFeeTier.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound('Banda no encontrada');
    const merged = {
      minAmountCents: req.body.minAmountCents ?? existing.minAmountCents,
      maxAmountCents:
        req.body.maxAmountCents === undefined ? existing.maxAmountCents : req.body.maxAmountCents,
      feeBps: req.body.feeBps ?? existing.feeBps,
    };
    await validateTier(merged, existing.id);
    const tier = await prisma.depositFeeTier.update({ where: { id: existing.id }, data: req.body });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'FEE_TIER_UPDATE',
      entityType: 'DepositFeeTier',
      entityId: tier.id,
      before: existing,
      after: tier,
      req,
    });
    res.json({ data: tier });
  }),
);

router.delete(
  '/fee-tiers/:id',
  requireRole('MASTER'),
  asyncHandler(async (req, res) => {
    const existing = await prisma.depositFeeTier.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound('Banda no encontrada');
    await prisma.depositFeeTier.update({ where: { id: existing.id }, data: { isActive: false } });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'FEE_TIER_DISABLE',
      entityType: 'DepositFeeTier',
      entityId: existing.id,
      before: existing,
      req,
    });
    res.status(204).end();
  }),
);

// -------------------------------- BANCOS OFICIALES ------------------------

router.get(
  '/bank-accounts',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.DEPOSIT_REVIEW),
  asyncHandler(async (_req, res) => {
    const banks = await prisma.platformBankAccount.findMany({ orderBy: { createdAt: 'asc' } });
    res.json({
      data: banks.map((b) => ({
        id: b.id,
        bankName: b.bankName,
        accountHolder: b.accountHolder,
        accountNumber: decryptPII(b.accountNumberEncrypted),
        accountNumberLast4: b.accountNumberLast4,
        accountType: b.accountType,
        rif: b.rif,
        currency: b.currency,
        instructions: b.instructions,
        isActive: b.isActive,
        createdAt: b.createdAt,
      })),
    });
  }),
);

const bankSchema = z.object({
  bankName: z.string().trim().min(2).max(120),
  accountHolder: z.string().trim().min(3).max(180),
  accountNumber: z.string().trim().regex(/^[0-9]{6,30}$/),
  accountType: z.enum(['AHORRO', 'CORRIENTE']),
  rif: z.string().trim().max(32).optional(),
  currency: z.enum(['USD', 'VES']).default('USD'),
  instructions: z.string().trim().max(1000).optional(),
  isActive: z.boolean().optional(),
});

router.post(
  '/bank-accounts',
  requireRole('MASTER'),
  validateBody(bankSchema),
  asyncHandler(async (req, res) => {
    const bank = await prisma.platformBankAccount.create({
      data: {
        bankName: req.body.bankName,
        accountHolder: req.body.accountHolder,
        accountNumberEncrypted: encryptPII(req.body.accountNumber),
        accountNumberLast4: maskLast4(req.body.accountNumber),
        accountType: req.body.accountType,
        rif: req.body.rif,
        currency: req.body.currency,
        instructions: req.body.instructions,
        isActive: req.body.isActive ?? true,
        createdById: req.user!.id,
      },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PLATFORM_BANK_CREATE',
      entityType: 'PlatformBankAccount',
      entityId: bank.id,
      after: { bankName: bank.bankName, last4: bank.accountNumberLast4 },
      req,
    });
    res.status(201).json({ data: { ...bank, accountNumberEncrypted: undefined } });
  }),
);

router.patch(
  '/bank-accounts/:id',
  requireRole('MASTER'),
  validateBody(bankSchema.partial()),
  asyncHandler(async (req, res) => {
    const existing = await prisma.platformBankAccount.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound('Cuenta no encontrada');
    const { accountNumber, ...rest } = req.body;
    const bank = await prisma.platformBankAccount.update({
      where: { id: existing.id },
      data: {
        ...rest,
        ...(accountNumber
          ? {
              accountNumberEncrypted: encryptPII(accountNumber),
              accountNumberLast4: maskLast4(accountNumber),
            }
          : {}),
      },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PLATFORM_BANK_UPDATE',
      entityType: 'PlatformBankAccount',
      entityId: bank.id,
      before: { bankName: existing.bankName, last4: existing.accountNumberLast4, isActive: existing.isActive },
      after: { bankName: bank.bankName, last4: bank.accountNumberLast4, isActive: bank.isActive },
      req,
    });
    res.json({ data: { ...bank, accountNumberEncrypted: undefined } });
  }),
);

router.delete(
  '/bank-accounts/:id',
  requireRole('MASTER'),
  asyncHandler(async (req, res) => {
    const bank = await prisma.platformBankAccount.update({
      where: { id: req.params.id },
      data: { isActive: false },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PLATFORM_BANK_DISABLE',
      entityType: 'PlatformBankAccount',
      entityId: bank.id,
      after: { isActive: false },
      req,
    });
    res.status(204).end();
  }),
);

// -------------------------------- NIVELES DE VENDEDOR ---------------------

const levelSchema = z.object({
  name: z.string().trim().min(2).max(60),
  badge: z.string().trim().min(2).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/).default('#C9A227'),
  minVolumeCents: z.number().int().min(0).max(1_000_000_000).default(0),
  minRating: z.number().min(0).max(5).default(0),
  minCompletedOrders: z.number().int().min(0).max(1_000_000).default(0),
  commissionBps: z.number().int().min(0).max(3000),
  benefits: z.string().trim().max(500).optional(),
  sortOrder: z.number().int().min(0).max(1000).optional(),
  isActive: z.boolean().optional(),
});

router.get(
  '/seller-levels',
  asyncHandler(async (_req, res) => {
    const levels = await prisma.sellerLevel.findMany({ orderBy: { sortOrder: 'asc' } });
    res.json({ data: levels });
  }),
);

router.post(
  '/seller-levels',
  requireRole('MASTER'),
  validateBody(levelSchema),
  asyncHandler(async (req, res) => {
    const level = await prisma.sellerLevel.create({
      data: { ...req.body, updatedById: req.user!.id },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SELLER_LEVEL_CREATE',
      entityType: 'SellerLevel',
      entityId: level.id,
      after: level,
      req,
    });
    res.status(201).json({ data: level });
  }),
);

router.patch(
  '/seller-levels/:id',
  requireRole('MASTER'),
  validateBody(levelSchema.partial()),
  asyncHandler(async (req, res) => {
    const existing = await prisma.sellerLevel.findUnique({ where: { id: req.params.id } });
    if (!existing) throw notFound('Nivel no encontrado');
    const level = await prisma.sellerLevel.update({
      where: { id: existing.id },
      data: { ...req.body, updatedById: req.user!.id },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SELLER_LEVEL_UPDATE',
      entityType: 'SellerLevel',
      entityId: level.id,
      before: existing,
      after: level,
      req,
    });
    res.json({ data: level });
  }),
);

// -------------------------------- SUBADMINS -------------------------------

router.get(
  '/permissions',
  requireRole('MASTER'),
  asyncHandler(async (_req, res) => {
    res.json({
      data: ALL_PERMISSIONS.map((permission) => ({
        permission,
        label: PERMISSION_LABELS[permission] ?? permission,
      })),
    });
  }),
);

router.get(
  '/subadmins',
  requireRole('MASTER'),
  asyncHandler(async (_req, res) => {
    const admins = await prisma.user.findMany({
      where: { role: 'SUBADMIN' },
      select: {
        id: true,
        email: true,
        fullName: true,
        status: true,
        createdAt: true,
        lastLoginAt: true,
        adminPermissions: { select: { permission: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: admins });
  }),
);

router.post(
  '/subadmins',
  requireRole('MASTER'),
  validateBody(
    z.object({
      email: z.string().email().max(254),
      fullName: z.string().trim().min(3).max(160),
      password: z
        .string()
        .min(12)
        .max(128)
        .regex(/[a-z]/)
        .regex(/[A-Z]/)
        .regex(/[0-9]/)
        .regex(/[^A-Za-z0-9]/)
        .optional(),
      permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).min(1),
    }),
  ),
  asyncHandler(async (req, res) => {
    const email = req.body.email.trim().toLowerCase();
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) throw conflict('Ya existe un usuario con ese correo');
    const password = req.body.password ?? `${randomToken(12)}Aa1!`;
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const admin = await prisma.user.create({
      data: {
        email,
        fullName: req.body.fullName,
        passwordHash,
        role: 'SUBADMIN',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        wallet: { create: {} },
        adminPermissions: {
          create: req.body.permissions.map((permission: string) => ({
            permission,
            grantedById: req.user!.id,
          })),
        },
      },
      select: {
        id: true,
        email: true,
        fullName: true,
        role: true,
        adminPermissions: { select: { permission: true } },
      },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SUBADMIN_CREATE',
      entityType: 'User',
      entityId: admin.id,
      after: { email: admin.email, permissions: req.body.permissions },
      req,
    });
    res.status(201).json({
      data: admin,
      meta: req.body.password ? undefined : { temporaryPassword: password },
    });
  }),
);

router.patch(
  '/subadmins/:id/permissions',
  requireRole('MASTER'),
  validateBody(
    z.object({
      permissions: z.array(z.enum(ALL_PERMISSIONS as [string, ...string[]])).min(1),
    }),
  ),
  asyncHandler(async (req, res) => {
    const admin = await prisma.user.findFirst({
      where: { id: req.params.id, role: 'SUBADMIN' },
      include: { adminPermissions: true },
    });
    if (!admin) throw notFound('Sub-administrador no encontrado');
    const before = admin.adminPermissions.map((p) => p.permission);
    await prisma.$transaction([
      prisma.subAdminPermission.deleteMany({ where: { userId: admin.id } }),
      prisma.subAdminPermission.createMany({
        data: req.body.permissions.map((permission: string) => ({
          userId: admin.id,
          permission,
          grantedById: req.user!.id,
        })),
      }),
      prisma.refreshSession.updateMany({
        where: { userId: admin.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SUBADMIN_PERMISSIONS_UPDATE',
      entityType: 'User',
      entityId: admin.id,
      before: { permissions: before },
      after: { permissions: req.body.permissions },
      req,
    });
    res.json({ data: { permissions: req.body.permissions } });
  }),
);

router.delete(
  '/subadmins/:id',
  requireRole('MASTER'),
  asyncHandler(async (req, res) => {
    const admin = await prisma.user.findFirst({
      where: { id: req.params.id, role: 'SUBADMIN' },
    });
    if (!admin) throw notFound('Sub-administrador no encontrado');
    await prisma.$transaction([
      prisma.subAdminPermission.deleteMany({ where: { userId: admin.id } }),
      prisma.user.update({
        where: { id: admin.id },
        data: { role: 'BUYER', status: 'SUSPENDED' },
      }),
      prisma.refreshSession.updateMany({
        where: { userId: admin.id, revokedAt: null },
        data: { revokedAt: new Date() },
      }),
    ]);
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'SUBADMIN_REVOKE',
      entityType: 'User',
      entityId: admin.id,
      after: { role: 'BUYER', status: 'SUSPENDED' },
      req,
    });
    res.status(204).end();
  }),
);

// -------------------------------- ALIADOS / TRANSPORTADORAS --------------

router.get(
  '/partners',
  requirePermission(PERMISSIONS.PARTNER_MANAGE),
  asyncHandler(async (_req, res) => {
    const partners = await prisma.partnerProfile.findMany({
      include: {
        user: { select: { id: true, email: true, fullName: true, phone: true, status: true } },
        branches: true,
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: partners });
  }),
);

const branchSchema = z.object({
  name: z.string().trim().min(3).max(160),
  code: z.string().trim().min(3).max(24).regex(/^[A-Z0-9_-]+$/),
  address: z.string().trim().min(5).max(400),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  phone: z.string().trim().max(32).optional(),
  email: z.string().email().max(254).optional(),
  openingHours: z.string().trim().max(200).optional(),
  acceptsPickup: z.boolean().optional(),
  acceptsDropoff: z.boolean().optional(),
});

router.post(
  '/partners',
  requirePermission(PERMISSIONS.PARTNER_MANAGE),
  validateBody(
    z.object({
      email: z.string().email().max(254),
      fullName: z.string().trim().min(3).max(160),
      password: z
        .string()
        .min(12)
        .max(128)
        .regex(/[a-z]/)
        .regex(/[A-Z]/)
        .regex(/[0-9]/)
        .regex(/[^A-Za-z0-9]/)
        .optional(),
      businessName: z.string().trim().min(3).max(200),
      rif: z.string().trim().max(32).optional(),
      phone: z.string().trim().max(32).optional(),
      branch: branchSchema,
    }),
  ),
  asyncHandler(async (req, res) => {
    const email = req.body.email.trim().toLowerCase();
    const exists = await prisma.user.findUnique({ where: { email } });
    if (exists) throw conflict('Ya existe un usuario con ese correo');
    const codeExists = await prisma.partnerBranch.findUnique({ where: { code: req.body.branch.code } });
    if (codeExists) throw conflict('El código de sucursal ya existe');
    const password = req.body.password ?? `${randomToken(12)}Aa1!`;
    const passwordHash = await argon2.hash(password, { type: argon2.argon2id });
    const partner = await prisma.user.create({
      data: {
        email,
        fullName: req.body.fullName,
        phone: req.body.phone,
        passwordHash,
        role: 'PARTNER',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        kycStatus: 'APPROVED',
        wallet: { create: {} },
        partnerProfile: {
          create: {
            businessName: req.body.businessName,
            rif: req.body.rif,
            phone: req.body.phone,
            status: 'ACTIVE',
            branches: {
              create: {
                ...req.body.branch,
                phone: req.body.branch.phone ?? req.body.phone,
                acceptsPickup: req.body.branch.acceptsPickup ?? true,
                acceptsDropoff: req.body.branch.acceptsDropoff ?? true,
              },
            },
          },
        },
      },
      include: { partnerProfile: { include: { branches: true } } },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PARTNER_CREATE',
      entityType: 'PartnerProfile',
      entityId: partner.partnerProfile?.id,
      after: { email, businessName: req.body.businessName, branchCode: req.body.branch.code },
      req,
    });
    res.status(201).json({
      data: {
        userId: partner.id,
        partnerId: partner.partnerProfile?.id,
        branches: partner.partnerProfile?.branches,
      },
      meta: req.body.password ? undefined : { temporaryPassword: password },
    });
  }),
);

router.patch(
  '/partners/:id',
  requirePermission(PERMISSIONS.PARTNER_MANAGE),
  validateBody(
    z.object({
      status: z.enum(['PENDING', 'ACTIVE', 'SUSPENDED']).optional(),
      businessName: z.string().trim().min(3).max(200).optional(),
      phone: z.string().trim().max(32).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const partner = await prisma.partnerProfile.update({
      where: { id: req.params.id },
      data: req.body,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PARTNER_UPDATE',
      entityType: 'PartnerProfile',
      entityId: partner.id,
      after: req.body,
      req,
    });
    res.json({ data: partner });
  }),
);

router.post(
  '/partners/:id/branches',
  requirePermission(PERMISSIONS.PARTNER_MANAGE),
  validateBody(branchSchema),
  asyncHandler(async (req, res) => {
    const partner = await prisma.partnerProfile.findUnique({ where: { id: req.params.id } });
    if (!partner) throw notFound('Aliado no encontrado');
    const branch = await prisma.partnerBranch.create({
      data: { ...req.body, partnerId: partner.id },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PARTNER_BRANCH_CREATE',
      entityType: 'PartnerBranch',
      entityId: branch.id,
      after: branch,
      req,
    });
    res.status(201).json({ data: branch });
  }),
);

router.get(
  '/carriers',
  requirePermission(PERMISSIONS.PARTNER_MANAGE),
  asyncHandler(async (_req, res) => {
    const carriers = await prisma.carrier.findMany({ orderBy: { name: 'asc' } });
    res.json({ data: carriers });
  }),
);

router.post(
  '/carriers',
  requirePermission(PERMISSIONS.PARTNER_MANAGE),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(160),
      code: z.string().trim().min(2).max(32).regex(/^[A-Z0-9_-]+$/),
      phone: z.string().trim().max(32).optional(),
      trackingUrl: z.string().url().max(500).optional(),
      baseFeeCents: z.number().int().min(0).max(10_000_000).default(500),
      isActive: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const carrier = await prisma.carrier.create({
      data: { ...req.body, createdById: req.user!.id },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'CARRIER_CREATE',
      entityType: 'Carrier',
      entityId: carrier.id,
      after: carrier,
      req,
    });
    res.status(201).json({ data: carrier });
  }),
);

router.patch(
  '/carriers/:id',
  requirePermission(PERMISSIONS.PARTNER_MANAGE),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(160).optional(),
      phone: z.string().trim().max(32).optional(),
      trackingUrl: z.string().url().max(500).nullable().optional(),
      baseFeeCents: z.number().int().min(0).max(10_000_000).optional(),
      isActive: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const carrier = await prisma.carrier.update({ where: { id: req.params.id }, data: req.body });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'CARRIER_UPDATE',
      entityType: 'Carrier',
      entityId: carrier.id,
      after: req.body,
      req,
    });
    res.json({ data: carrier });
  }),
);

// -------------------------------- CATEGORIAS ------------------------------

router.get(
  '/categories',
  requirePermission(PERMISSIONS.PRODUCT_MODERATE),
  asyncHandler(async (_req, res) => {
    const categories = await prisma.category.findMany({ orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }] });
    res.json({ data: categories });
  }),
);

router.post(
  '/categories',
  requirePermission(PERMISSIONS.PRODUCT_MODERATE),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(100),
      slug: z.string().trim().min(2).max(120).regex(/^[a-z0-9-]+$/),
      icon: z.string().trim().max(60).optional(),
      parentId: z.string().uuid().nullable().optional(),
      sortOrder: z.number().int().min(0).max(1000).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const category = await prisma.category.create({ data: req.body });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'CATEGORY_CREATE',
      entityType: 'Category',
      entityId: category.id,
      after: category,
      req,
    });
    res.status(201).json({ data: category });
  }),
);

router.patch(
  '/categories/:id',
  requirePermission(PERMISSIONS.PRODUCT_MODERATE),
  validateBody(
    z.object({
      name: z.string().trim().min(2).max(100).optional(),
      icon: z.string().trim().max(60).optional(),
      parentId: z.string().uuid().nullable().optional(),
      sortOrder: z.number().int().min(0).max(1000).optional(),
      isActive: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const category = await prisma.category.update({ where: { id: req.params.id }, data: req.body });
    res.json({ data: category });
  }),
);

// -------------------------------- FORO / IA -------------------------------

router.get(
  '/forum',
  requirePermission(PERMISSIONS.FORUM_MODERATE),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const [items, total] = await Promise.all([
      prisma.forumSuggestion.findMany({
        include: { author: { select: { fullName: true, email: true } } },
        orderBy: [{ aiPriority: 'asc' }, { upvotes: 'desc' }],
        skip,
        take,
      }),
      prisma.forumSuggestion.count(),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.patch(
  '/forum/:id',
  requirePermission(PERMISSIONS.FORUM_MODERATE),
  validateBody(
    z.object({
      status: z.enum(['OPEN', 'PLANNED', 'IN_PROGRESS', 'COMPLETED', 'REJECTED']).optional(),
      isPinned: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const suggestion = await prisma.forumSuggestion.update({
      where: { id: req.params.id },
      data: req.body,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'FORUM_MODERATE',
      entityType: 'ForumSuggestion',
      entityId: suggestion.id,
      after: req.body,
      req,
    });
    res.json({ data: suggestion });
  }),
);

router.post(
  '/forum/analyze',
  requirePermission(PERMISSIONS.FORUM_MODERATE),
  asyncHandler(async (req, res) => {
    const result = await analyzeForum();
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'FORUM_AI_ANALYZE',
      entityType: 'AiInsight',
      entityId: result.insightId,
      after: { clusters: result.clusters.length, generatedBy: result.generatedBy },
      req,
    });
    res.json({ data: result });
  }),
);

// -------------------------------- TASA BCV --------------------------------

router.get(
  '/exchange-rate',
  requirePermission(PERMISSIONS.SETTINGS_MANAGE, PERMISSIONS.FINANCE_VIEW),
  asyncHandler(async (_req, res) => {
    const [current, history] = await Promise.all([getCurrentRate(), getRateHistory(30)]);
    res.json({ data: { current, history } });
  }),
);

router.post(
  '/exchange-rate/refresh',
  requireRole('MASTER'),
  asyncHandler(async (req, res) => {
    const rate = await fetchCotizaveRate();
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'EXCHANGE_RATE_REFRESH',
      entityType: 'ExchangeRate',
      entityId: rate.id,
      after: { rate: rate.rate, effectiveDate: rate.effectiveDate, source: rate.source },
      req,
    });
    res.json({ data: rate });
  }),
);

router.post(
  '/exchange-rate/manual',
  requireRole('MASTER'),
  validateBody(
    z.object({
      rate: z.number().positive().max(10_000_000),
      effectiveDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      reason: z.string().trim().min(10).max(500),
    }),
  ),
  asyncHandler(async (req, res) => {
    const rate = await setManualRate(
      req.body.rate,
      req.body.effectiveDate,
      req.user!.id,
      req.body.reason,
    );
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'EXCHANGE_RATE_MANUAL',
      entityType: 'ExchangeRate',
      entityId: rate.id,
      after: {
        rate: rate.rate,
        effectiveDate: rate.effectiveDate,
        reason: req.body.reason,
      },
      req,
    });
    res.json({ data: rate });
  }),
);

// -------------------------------- AUDITORIA / FINANZAS --------------------

router.get(
  '/audit-logs',
  requirePermission(PERMISSIONS.AUDIT_VIEW),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const action = typeof req.query.action === 'string' ? req.query.action : undefined;
    const entityType = typeof req.query.entityType === 'string' ? req.query.entityType : undefined;
    const where = {
      ...(action ? { action: { contains: action, mode: 'insensitive' as const } } : {}),
      ...(entityType ? { entityType } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: { actor: { select: { id: true, fullName: true, email: true, role: true } } },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.auditLog.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.get(
  '/finance/summary',
  requirePermission(PERMISSIONS.FINANCE_VIEW),
  asyncHandler(async (_req, res) => {
    const [wallets, vesWallets, platformLedger, deposits, withdrawals, orders] = await Promise.all([
      prisma.wallet.aggregate({
        _sum: { availableCents: true, escrowCents: true, pendingCents: true, withdrawableCents: true },
      }),
      prisma.vesWallet.aggregate({
        _sum: { availableCents: true, escrowCents: true, pendingCents: true, withdrawableCents: true },
      }),
      prisma.platformLedgerEntry.groupBy({
        by: ['type', 'currency'],
        _sum: { amountCents: true },
        _count: { _all: true },
      }),
      prisma.depositRequest.groupBy({
        by: ['status', 'currency'],
        _sum: { amountCents: true, feeCents: true },
        _count: { _all: true },
      }),
      prisma.withdrawalRequest.groupBy({
        by: ['status', 'currency'],
        _sum: { amountCents: true },
        _count: { _all: true },
      }),
      prisma.order.aggregate({
        where: { status: 'COMPLETED' },
        _sum: { totalCents: true, platformFeeCents: true },
        _count: { _all: true },
      }),
    ]);
    res.json({
      data: {
        wallets: wallets._sum,
        vesWallets: vesWallets._sum,
        platformLedger,
        deposits,
        withdrawals,
        orders,
      },
    });
  }),
);

export default router;
