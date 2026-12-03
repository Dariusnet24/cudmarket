import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler, conflict, notFound, parsePagination, validateBody, forbidden, unprocessable } from '../lib/errors';
import { authenticate } from '../middleware/auth';
import { sensitiveLimiter } from '../middleware/rateLimit';
import { encryptPII, maskLast4 } from '../lib/crypto';
import { writeAudit } from '../services/auditService';
import { notify } from '../services/notificationService';
import { passwordSchema } from './auth';

const router = Router();
router.use(authenticate);

const profileSchema = z.object({
  fullName: z.string().trim().min(3).max(160).optional(),
  phone: z.string().trim().min(7).max(32).regex(/^[+0-9()\s-]+$/).nullable().optional(),
  avatarUrl: z.string().max(500).nullable().optional(),
  isLegalEntity: z.boolean().optional(),
  companyName: z.string().trim().max(200).nullable().optional(),
  rif: z.string().trim().max(32).nullable().optional(),
});

router.get(
  '/profile',
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: {
        wallet: true,
        sellerProfile: { include: { level: true } },
        partnerProfile: { include: { branches: true } },
        kycVerifications: {
          orderBy: { submittedAt: 'desc' },
          take: 1,
          select: {
            id: true,
            status: true,
            fullName: true,
            documentType: true,
            documentNumberLast4: true,
            reviewNotes: true,
            submittedAt: true,
            reviewedAt: true,
          },
        },
        agencies: { include: { branch: { include: { partner: true } } } },
      },
    });
    res.json({ data: user });
  }),
);

router.patch(
  '/profile',
  validateBody(profileSchema),
  asyncHandler(async (req, res) => {
    if (req.body.isLegalEntity) {
      const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
      const companyName = req.body.companyName ?? user?.companyName;
      const rif = req.body.rif ?? user?.rif;
      if (!companyName || !rif) {
        throw unprocessable('Para cuentas jurídicas se requiere razón social y RIF');
      }
    }
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: req.body,
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        avatarUrl: true,
        isLegalEntity: true,
        companyName: true,
        rif: true,
      },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'USER_PROFILE_UPDATE',
      entityType: 'User',
      entityId: req.user!.id,
      after: updated,
      req,
    });
    res.json({ data: updated });
  }),
);

router.get(
  '/agencies',
  asyncHandler(async (req, res) => {
    const agencies = await prisma.userAgency.findMany({
      where: { userId: req.user!.id },
      include: {
        branch: {
          include: { partner: { select: { businessName: true, phone: true } } },
        },
      },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
    });
    res.json({ data: agencies });
  }),
);

router.post(
  '/agencies',
  validateBody(
    z.object({
      branchId: z.string().uuid(),
      label: z.string().trim().max(80).optional(),
      isDefault: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const branch = await prisma.partnerBranch.findUnique({ where: { id: req.body.branchId } });
    if (!branch || !branch.isActive) throw notFound('Sucursal no disponible');
    const existingCount = await prisma.userAgency.count({ where: { userId: req.user!.id } });
    const shouldDefault = req.body.isDefault || existingCount === 0;
    if (shouldDefault) {
      await prisma.userAgency.updateMany({
        where: { userId: req.user!.id },
        data: { isDefault: false },
      });
    }
    const agency = await prisma.userAgency.upsert({
      where: { userId_branchId: { userId: req.user!.id, branchId: branch.id } },
      create: {
        userId: req.user!.id,
        branchId: branch.id,
        label: req.body.label,
        isDefault: shouldDefault,
      },
      update: { label: req.body.label, isDefault: shouldDefault },
      include: { branch: true },
    });
    res.status(201).json({ data: agency });
  }),
);

router.delete(
  '/agencies/:branchId',
  asyncHandler(async (req, res) => {
    const deleted = await prisma.userAgency.deleteMany({
      where: { userId: req.user!.id, branchId: req.params.branchId },
    });
    if (!deleted.count) throw notFound('Agencia no asociada');
    const first = await prisma.userAgency.findFirst({
      where: { userId: req.user!.id },
      orderBy: { createdAt: 'asc' },
    });
    if (first) {
      await prisma.userAgency.updateMany({
        where: { userId: req.user!.id },
        data: { isDefault: false },
      });
      await prisma.userAgency.update({ where: { id: first.id }, data: { isDefault: true } });
    }
    res.status(204).end();
  }),
);

router.get(
  '/bank-accounts',
  asyncHandler(async (req, res) => {
    const accounts = await prisma.userBankAccount.findMany({
      where: { userId: req.user!.id },
      orderBy: [{ isDefault: 'desc' }, { createdAt: 'desc' }],
    });
    res.json({
      data: accounts.map((a) => ({
        id: a.id,
        currency: a.currency,
        bankName: a.bankName,
        accountHolder: a.accountHolder,
        accountNumberLast4: a.accountNumberLast4,
        accountType: a.accountType,
        documentId: a.documentId,
        isDefault: a.isDefault,
      })),
    });
  }),
);

router.post(
  '/bank-accounts',
  sensitiveLimiter,
  validateBody(
    z.object({
      currency: z.enum(['USD', 'VES']).default('USD'),
      bankName: z.string().trim().min(2).max(120),
      accountHolder: z.string().trim().min(3).max(180),
      accountNumber: z.string().trim().regex(/^[0-9]{6,30}$/, 'Número de cuenta inválido'),
      accountType: z.enum(['AHORRO', 'CORRIENTE']),
      documentId: z.string().trim().max(32).optional(),
      isDefault: z.boolean().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    if (req.body.isDefault) {
      await prisma.userBankAccount.updateMany({
        where: { userId: req.user!.id },
        data: { isDefault: false },
      });
    }
    const account = await prisma.userBankAccount.create({
      data: {
        userId: req.user!.id,
        currency: req.body.currency,
        bankName: req.body.bankName,
        accountHolder: req.body.accountHolder,
        accountNumberEncrypted: encryptPII(req.body.accountNumber),
        accountNumberLast4: maskLast4(req.body.accountNumber),
        accountType: req.body.accountType,
        documentId: req.body.documentId,
        isDefault: req.body.isDefault ?? false,
      },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'BANK_ACCOUNT_CREATE',
      entityType: 'UserBankAccount',
      entityId: account.id,
      after: { bankName: account.bankName, last4: account.accountNumberLast4, currency: account.currency },
      req,
    });
    res.status(201).json({
      data: { ...account, accountNumberEncrypted: undefined, accountNumberLast4: account.accountNumberLast4 },
    });
  }),
);

router.delete(
  '/bank-accounts/:id',
  asyncHandler(async (req, res) => {
    const deleted = await prisma.userBankAccount.deleteMany({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!deleted.count) throw notFound('Cuenta no encontrada');
    res.status(204).end();
  }),
);

router.get(
  '/kyc',
  asyncHandler(async (req, res) => {
    const [user, kyc] = await Promise.all([
      prisma.user.findUnique({ where: { id: req.user!.id }, select: { kycStatus: true } }),
      prisma.kycVerification.findFirst({
        where: { userId: req.user!.id },
        orderBy: { submittedAt: 'desc' },
        select: {
          id: true,
          status: true,
          fullName: true,
          documentType: true,
          documentNumberLast4: true,
          rifEncrypted: true,
          address: true,
          reviewNotes: true,
          submittedAt: true,
          reviewedAt: true,
          documentFrontUrl: true,
          documentBackUrl: true,
          selfieUrl: true,
        },
      }),
    ]);
    res.json({
      data: {
        kycStatus: user?.kycStatus,
        submission: kyc
          ? { ...kyc, rifEncrypted: undefined, hasRif: Boolean(kyc.rifEncrypted) }
          : null,
      },
    });
  }),
);

router.post(
  '/kyc',
  sensitiveLimiter,
  validateBody(
    z.object({
      fullName: z.string().trim().min(3).max(160),
      documentType: z.enum(['CEDULA', 'PASSPORT', 'RIF']),
      documentNumber: z.string().trim().min(5).max(24).regex(/^[A-Za-z0-9-]+$/),
      rif: z.string().trim().min(6).max(32).regex(/^[A-Za-z0-9-]+$/).optional(),
      birthDate: z.string().datetime().or(z.string().date()).optional(),
      address: z.string().trim().max(500).optional(),
      documentFrontFileId: z.string().uuid(),
      documentBackFileId: z.string().uuid().optional(),
      selfieFileId: z.string().uuid(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw notFound('Usuario no encontrado');
    const current = await prisma.kycVerification.findFirst({
      where: { userId: user.id, status: 'PENDING' },
    });
    if (current) throw conflict('Ya tienes una verificación KYC pendiente de revisión');
    if (user.kycStatus === 'APPROVED') throw conflict('Tu KYC ya está aprobado');

    const fileIds = [req.body.documentFrontFileId, req.body.selfieFileId];
    if (req.body.documentBackFileId) fileIds.push(req.body.documentBackFileId);
    const files = await prisma.fileObject.findMany({
      where: { id: { in: fileIds }, ownerId: user.id },
    });
    if (files.length !== fileIds.length) throw unprocessable('Los documentos deben ser archivos cargados por ti');
    const front = files.find((f) => f.id === req.body.documentFrontFileId);
    const selfie = files.find((f) => f.id === req.body.selfieFileId);
    const back = files.find((f) => f.id === req.body.documentBackFileId);
    if (!front || front.kind !== 'KYC_DOCUMENT' || !selfie || selfie.kind !== 'SELFIE') {
      throw unprocessable('Tipos de archivo KYC inválidos');
    }

    const submission = await prisma.$transaction(async (tx) => {
      const kyc = await tx.kycVerification.create({
        data: {
          userId: user.id,
          fullName: req.body.fullName,
          documentType: req.body.documentType,
          documentNumberEncrypted: encryptPII(req.body.documentNumber),
          documentNumberLast4: maskLast4(req.body.documentNumber),
          rifEncrypted: req.body.rif ? encryptPII(req.body.rif) : null,
          birthDate: req.body.birthDate ? new Date(req.body.birthDate) : null,
          address: req.body.address,
          documentFrontUrl: front.url,
          documentBackUrl: back?.url,
          selfieUrl: selfie.url,
          status: 'PENDING',
        },
      });
      await tx.user.update({ where: { id: user.id }, data: { kycStatus: 'PENDING' } });
      return kyc;
    });
    await writeAudit({
      actorId: user.id,
      actorRole: user.role,
      action: 'KYC_SUBMIT',
      entityType: 'KycVerification',
      entityId: submission.id,
      after: { status: 'PENDING', documentLast4: submission.documentNumberLast4 },
      req,
    });
    res.status(201).json({
      data: {
        id: submission.id,
        status: submission.status,
        submittedAt: submission.submittedAt,
      },
    });
  }),
);

router.post(
  '/seller-application',
  sensitiveLimiter,
  validateBody(
    z.object({
      storeName: z.string().trim().min(3).max(160),
      sellerType: z.enum(['NATURAL', 'LEGAL']),
      bio: z.string().trim().max(1000).optional(),
      acceptedSellerTerms: z.literal(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      include: { sellerProfile: true },
    });
    if (!user) throw notFound();
    if (user.kycStatus !== 'APPROVED') {
      throw forbidden('Debes tener el KYC aprobado para solicitar ser vendedor');
    }
    if (user.sellerProfile) throw conflict('Ya existe un perfil de vendedor');
    if (user.role !== 'BUYER') throw conflict('Tu rol actual no permite solicitar vendedor');
    if (req.body.sellerType === 'LEGAL' && (!user.companyName || !user.rif)) {
      throw unprocessable('Actualiza tu razón social y RIF antes de solicitar cuenta jurídica');
    }
    const baseSlug = req.body.storeName
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 140);
    const slug = `${baseSlug || 'tienda'}-${Math.random().toString(36).slice(2, 6)}`;
    const profile = await prisma.sellerProfile.create({
      data: {
        userId: user.id,
        storeName: req.body.storeName,
        slug,
        sellerType: req.body.sellerType,
        bio: req.body.bio,
        status: 'PENDING',
      },
    });
    await notify(user.id, {
      type: 'SELLER_APPLICATION',
      title: 'Solicitud de vendedor recibida',
      body: 'Revisaremos tu solicitud. Te notificaremos cuando sea aprobada.',
    });
    await writeAudit({
      actorId: user.id,
      actorRole: user.role,
      action: 'SELLER_APPLY',
      entityType: 'SellerProfile',
      entityId: profile.id,
      after: { storeName: profile.storeName, sellerType: profile.sellerType },
      req,
    });
    res.status(201).json({ data: profile });
  }),
);

router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const [items, total, unread] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.notification.count({ where: { userId: req.user!.id } }),
      prisma.notification.count({ where: { userId: req.user!.id, readAt: null } }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, unread } });
  }),
);

router.post(
  '/notifications/read',
  validateBody(z.object({ ids: z.array(z.string().uuid()).max(100).optional() })),
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: {
        userId: req.user!.id,
        ...(req.body.ids?.length ? { id: { in: req.body.ids } } : { readAt: null }),
      },
      data: { readAt: new Date() },
    });
    res.json({ data: { ok: true } });
  }),
);

export default router;
