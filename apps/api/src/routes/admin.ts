import { Router } from 'express';
import { randomUUID } from 'node:crypto';import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  conflict,
  forbidden,
  notFound,
  parsePagination,
  unprocessable,
  validateBody,
} from '../lib/errors';
import { authenticate, requirePermission, requireRole } from '../middleware/auth';
import { PERMISSIONS } from '../lib/permissions';
import { restoreProductStock } from '../services/inventoryService';
import { writeAudit } from '../services/auditService';
import { notify } from '../services/notificationService';
import {
  adjustmentCredit,
  adjustmentVesCredit,
  creditDeposit,
  creditVesDeposit,
  releaseEscrow,
  releaseVesEscrow,
  releaseWithdrawalReservation,
  releaseVesWithdrawalReservation,
  settleWithdrawal,
  settleVesWithdrawal,
  refundEscrow,
  refundVesEscrow,
  withSerializableRetry,
} from '../services/walletService';

const router = Router();
router.use(authenticate, requireRole('SUBADMIN', 'MASTER'));

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const [
      users,
      sellers,
      activeProducts,
      pendingKyc,
      pendingDeposits,
      pendingWithdrawals,
      openAppeals,
      ordersByStatus,
      completedAgg,
      liabilities,
      vesLiabilities,
      platformByType,
      daily,
      recentOrders,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.sellerProfile.count({ where: { status: 'ACTIVE' } }),
      prisma.product.count({ where: { status: 'ACTIVE' } }),
      prisma.kycVerification.count({ where: { status: 'PENDING' } }),
      prisma.depositRequest.count({ where: { status: 'PENDING' } }),
      prisma.withdrawalRequest.count({ where: { status: { in: ['PENDING', 'APPROVED'] } } }),
      prisma.appeal.count({ where: { status: { in: ['OPEN', 'UNDER_REVIEW'] } } }),
      prisma.order.groupBy({ by: ['status'], _count: { _all: true } }),
      prisma.order.aggregate({
        where: { status: 'COMPLETED' },
        _sum: { totalCents: true, platformFeeCents: true },
        _count: { _all: true },
      }),
      prisma.wallet.aggregate({
        _sum: {
          availableCents: true,
          escrowCents: true,
          pendingCents: true,
          withdrawableCents: true,
        },
      }),
      prisma.vesWallet.aggregate({
        _sum: {
          availableCents: true,
          escrowCents: true,
          pendingCents: true,
          withdrawableCents: true,
        },
      }),
      prisma.platformLedgerEntry.groupBy({
        by: ['type', 'currency'],
        _sum: { amountCents: true },
      }),
      prisma.$queryRaw<Array<{ day: Date; orders: number; gmv: number }>>`
        SELECT date_trunc('day', "createdAt") AS day,
               COUNT(*)::int AS orders,
               COALESCE(SUM("totalCents"), 0)::int AS gmv
        FROM "Order"
        WHERE "createdAt" >= NOW() - INTERVAL '7 days'
        GROUP BY 1
        ORDER BY 1 ASC
      `,
      prisma.order.findMany({
        orderBy: { createdAt: 'desc' },
        take: 8,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          totalCents: true,
          createdAt: true,
          productTitle: true,
          buyer: { select: { fullName: true } },
          seller: { select: { fullName: true } },
        },
      }),
    ]);
    const canFinance =
      req.user!.role === 'MASTER' || req.user!.permissions.includes(PERMISSIONS.FINANCE_VIEW);
    res.json({
      data: {
        metrics: {
          users,
          sellers,
          activeProducts,
          pendingKyc,
          pendingDeposits,
          pendingWithdrawals,
          openAppeals,
          completedOrders: completedAgg._count._all,
          gmvCents: completedAgg._sum.totalCents ?? 0,
          commissionCents: completedAgg._sum.platformFeeCents ?? 0,
          ordersByStatus: Object.fromEntries(
            ordersByStatus.map((o) => [o.status, o._count._all]),
          ),
        },
        ...(canFinance
          ? {
              finance: {
                liabilities: liabilities._sum,
                vesLiabilities: vesLiabilities._sum,
                platformRevenueByType: Object.fromEntries(
                  platformByType.map((p) => [
                    `${p.type}:${p.currency}`,
                    p._sum.amountCents ?? 0,
                  ]),
                ),
              },
            }
          : {}),
        daily,
        recentOrders,
      },
    });
  }),
);

router.get(
  '/users',
  requirePermission(PERMISSIONS.USER_MANAGE, PERMISSIONS.KYC_REVIEW),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const role = typeof req.query.role === 'string' ? req.query.role : undefined;
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const kycStatus = typeof req.query.kycStatus === 'string' ? req.query.kycStatus : undefined;
    const where = {
      ...(q
        ? {
            OR: [
              { email: { contains: q, mode: 'insensitive' as const } },
              { fullName: { contains: q, mode: 'insensitive' as const } },
              { companyName: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
      ...(role ? { role: role as never } : {}),
      ...(status ? { status: status as never } : {}),
      ...(kycStatus ? { kycStatus: kycStatus as never } : {}),
    };
    const [items, total] = await Promise.all([
      prisma.user.findMany({
        where,
        select: {
          id: true,
          email: true,
          fullName: true,
          phone: true,
          role: true,
          status: true,
          kycStatus: true,
          isLegalEntity: true,
          companyName: true,
          createdAt: true,
          lastLoginAt: true,
          wallet: true,
          vesWallet: true,
          sellerProfile: { select: { id: true, storeName: true, status: true } },
          partnerProfile: { select: { id: true, businessName: true, status: true } },
          _count: { select: { ordersBought: true, ordersSold: true } },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.user.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.get(
  '/users/:id',
  requirePermission(PERMISSIONS.USER_MANAGE, PERMISSIONS.KYC_REVIEW),
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        id: true,
        email: true,
        fullName: true,
        phone: true,
        role: true,
        status: true,
        kycStatus: true,
        isLegalEntity: true,
        companyName: true,
        rif: true,
        avatarUrl: true,
        createdAt: true,
        lastLoginAt: true,
        wallet: true,
        vesWallet: true,
        sellerProfile: { include: { level: true } },
        partnerProfile: { include: { branches: true } },
        kycVerifications: {
          orderBy: { submittedAt: 'desc' },
          select: {
            id: true,
            status: true,
            fullName: true,
            documentType: true,
            documentNumberLast4: true,
            address: true,
            reviewNotes: true,
            submittedAt: true,
            reviewedAt: true,
          },
        },
        ordersBought: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, orderNumber: true, status: true, totalCents: true, createdAt: true },
        },
        ordersSold: {
          orderBy: { createdAt: 'desc' },
          take: 5,
          select: { id: true, orderNumber: true, status: true, totalCents: true, createdAt: true },
        },
      },
    });
    if (!user) throw notFound('Usuario no encontrado');
    res.json({ data: user });
  }),
);

router.patch(
  '/users/:id/status',
  requirePermission(PERMISSIONS.USER_MANAGE),
  validateBody(
    z.object({
      status: z.enum(['ACTIVE', 'SUSPENDED', 'BANNED']),
      reason: z.string().trim().min(5).max(1000),
    }),
  ),
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw notFound('Usuario no encontrado');
    if (target.role === 'MASTER') throw forbidden('No se puede modificar al Administrador Master');
    if (target.role === 'SUBADMIN' && req.user!.role !== 'MASTER') {
      throw forbidden('Solo el Master puede gestionar sub-administradores');
    }
    if (target.id === req.user!.id) throw conflict('No puedes cambiar tu propio estado');
    const updated = await prisma.user.update({
      where: { id: target.id },
      data: { status: req.body.status },
    });
    if (req.body.status !== 'ACTIVE') {
      await prisma.refreshSession.updateMany({
        where: { userId: target.id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
    }
    await notify(target.id, {
      type: 'ACCOUNT_STATUS',
      title: 'Estado de cuenta actualizado',
      body: `Tu cuenta ahora está ${req.body.status}. Motivo: ${req.body.reason}`,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'USER_STATUS_UPDATE',
      entityType: 'User',
      entityId: target.id,
      before: { status: target.status },
      after: { status: updated.status, reason: req.body.reason },
      req,
    });
    res.json({ data: { id: updated.id, status: updated.status } });
  }),
);

router.post(
  '/users/:id/credit',
  requirePermission(PERMISSIONS.WALLET_ADJUST),
  validateBody(
    z.object({
      amountCents: z.number().int().min(100).max(2_000_000_000),
      currency: z.enum(['USD', 'VES']).default('USD'),
      reason: z.string().trim().min(10).max(1000),
      withdrawable: z.boolean().default(true),
    }),
  ),
  asyncHandler(async (req, res) => {
    const target = await prisma.user.findUnique({ where: { id: req.params.id } });
    if (!target) throw notFound('Usuario no encontrado');
    if (target.status !== 'ACTIVE') throw conflict('El usuario no está activo');
    const referenceId = randomUUID();
    const idempotencyKey =
      req.get('idempotency-key')?.slice(0, 80) ?? `manual-credit:${referenceId}`;
    const balances = await withSerializableRetry(async (tx) => {
      const result =
        req.body.currency === 'VES'
          ? await adjustmentVesCredit(tx, {
              userId: target.id,
              amountCents: req.body.amountCents,
              referenceId,
              idempotencyKey,
              description: req.body.reason,
              withdrawable: req.body.withdrawable,
            })
          : await adjustmentCredit(tx, {
              userId: target.id,
              amountCents: req.body.amountCents,
              referenceId,
              idempotencyKey,
              description: req.body.reason,
              withdrawable: req.body.withdrawable,
            });
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ADMIN_WALLET_CREDIT',
          entityType: 'Wallet',
          entityId: target.id,
          after: {
            currency: req.body.currency,
            amountCents: req.body.amountCents,
            withdrawable: req.body.withdrawable,
            reason: req.body.reason,
            referenceId,
            idempotencyKey,
          },
          req,
        },
        tx,
      );
      return result;
    });
    await notify(target.id, {
      type: 'WALLET_CREDIT',
      title: 'Saldo acreditado',
      body: `Un administrador acreditó ${req.body.currency === 'VES' ? 'Bs. ' : '$'}${(req.body.amountCents / 100).toFixed(2)} en tu wallet ${req.body.currency}. Motivo: ${req.body.reason}`,
    });
    res.json({ data: balances });
  }),
);

router.get(
  '/kyc',
  requirePermission(PERMISSIONS.KYC_REVIEW),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const status = typeof req.query.status === 'string' ? req.query.status : 'PENDING';
    const where = { status: status as never };
    const [items, total] = await Promise.all([
      prisma.kycVerification.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              email: true,
              fullName: true,
              phone: true,
              role: true,
              status: true,
              createdAt: true,
              isLegalEntity: true,
              companyName: true,
            },
          },
        },
        orderBy: { submittedAt: 'asc' },
        skip,
        take,
      }),
      prisma.kycVerification.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.post(
  '/kyc/:id/review',
  requirePermission(PERMISSIONS.KYC_REVIEW),
  validateBody(
    z.object({
      approve: z.boolean(),
      notes: z.string().trim().min(5).max(1000),
    }),
  ),
  asyncHandler(async (req, res) => {
    const kyc = await prisma.kycVerification.findUnique({
      where: { id: req.params.id },
      include: { user: true },
    });
    if (!kyc) throw notFound('KYC no encontrado');
    if (kyc.status !== 'PENDING') throw conflict('Este KYC ya fue revisado');
    const updated = await prisma.$transaction(async (tx) => {
      const result = await tx.kycVerification.updateMany({
        where: { id: kyc.id, status: 'PENDING' },
        data: {
          status: req.body.approve ? 'APPROVED' : 'REJECTED',
          reviewedById: req.user!.id,
          reviewNotes: req.body.notes,
          reviewedAt: new Date(),
        },
      });
      if (result.count !== 1) throw conflict('El KYC ya fue revisado por otro administrador');
      await tx.user.update({
        where: { id: kyc.userId },
        data: { kycStatus: req.body.approve ? 'APPROVED' : 'REJECTED' },
      });
      return tx.kycVerification.findUniqueOrThrow({ where: { id: kyc.id } });
    });
    await notify(kyc.userId, {
      type: 'KYC_REVIEW',
      title: req.body.approve ? 'KYC aprobado' : 'KYC rechazado',
      body: req.body.approve
        ? 'Tu identidad fue verificada. Ya puedes operar con custodia.'
        : `Tu KYC fue rechazado: ${req.body.notes}`,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: req.body.approve ? 'KYC_APPROVE' : 'KYC_REJECT',
      entityType: 'KycVerification',
      entityId: kyc.id,
      before: { status: kyc.status },
      after: { status: updated.status, notes: req.body.notes },
      req,
    });
    res.json({ data: updated });
  }),
);

router.get(
  '/sellers',
  requirePermission(PERMISSIONS.SELLER_MANAGE),
  asyncHandler(async (req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const sellers = await prisma.sellerProfile.findMany({
      where: { ...(status ? { status: status as never } : {}) },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            fullName: true,
            phone: true,
            kycStatus: true,
            status: true,
            isLegalEntity: true,
            companyName: true,
          },
        },
        level: true,
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ data: sellers });
  }),
);

router.post(
  '/sellers/:id/review',
  requirePermission(PERMISSIONS.SELLER_MANAGE),
  validateBody(z.object({ approve: z.boolean(), notes: z.string().trim().min(5).max(1000) })),
  asyncHandler(async (req, res) => {
    const seller = await prisma.sellerProfile.findUnique({
      where: { id: req.params.id },
      include: { user: true },
    });
    if (!seller) throw notFound('Vendedor no encontrado');
    if (seller.status !== 'PENDING') throw conflict('La solicitud ya fue revisada');
    if (req.body.approve && seller.user.kycStatus !== 'APPROVED') {
      throw unprocessable('El usuario debe tener KYC aprobado');
    }
    const defaultLevel = await prisma.sellerLevel.findFirst({
      where: { isActive: true },
      orderBy: { sortOrder: 'asc' },
    });
    const updated = await prisma.$transaction(async (tx) => {
      const profile = await tx.sellerProfile.update({
        where: { id: seller.id },
        data: {
          status: req.body.approve ? 'ACTIVE' : 'SUSPENDED',
          reviewNotes: req.body.notes,
          ...(req.body.approve && defaultLevel ? { levelId: defaultLevel.id } : {}),
        },
      });
      if (req.body.approve) {
        await tx.user.update({ where: { id: seller.userId }, data: { role: 'SELLER' } });
      }
      return profile;
    });
    await notify(seller.userId, {
      type: 'SELLER_REVIEW',
      title: req.body.approve ? 'Cuenta de vendedor aprobada' : 'Solicitud de vendedor rechazada',
      body: req.body.approve
        ? 'Ya puedes publicar productos. Recuerda que cada anuncio pasa por revisión.'
        : `Motivo: ${req.body.notes}`,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: req.body.approve ? 'SELLER_APPROVE' : 'SELLER_REJECT',
      entityType: 'SellerProfile',
      entityId: seller.id,
      after: { status: updated.status, notes: req.body.notes },
      req,
    });
    res.json({ data: updated });
  }),
);

router.get(
  '/products',
  requirePermission(PERMISSIONS.PRODUCT_MODERATE),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const status = typeof req.query.status === 'string' ? req.query.status : 'PENDING_REVIEW';
    const where = { status: status as never };
    const [items, total] = await Promise.all([
      prisma.product.findMany({
        where,
        include: {
          images: { orderBy: { sortOrder: 'asc' } },
          category: true,
          seller: {
            select: {
              id: true,
              fullName: true,
              sellerProfile: { select: { storeName: true, sellerType: true, status: true } },
            },
          },
        },
        orderBy: { createdAt: 'asc' },
        skip,
        take,
      }),
      prisma.product.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.post(
  '/products/:id/review',
  requirePermission(PERMISSIONS.PRODUCT_MODERATE),
  validateBody(z.object({ approve: z.boolean(), reason: z.string().trim().max(1000).optional() })),
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findUnique({
      where: { id: req.params.id },
      include: { seller: { include: { sellerProfile: true } } },
    });
    if (!product) throw notFound('Producto no encontrado');
    if (!['PENDING_REVIEW', 'PAUSED', 'REJECTED'].includes(product.status)) {
      throw conflict('El producto no está pendiente de revisión');
    }
    if (product.seller.sellerProfile?.sellerType === 'NATURAL' && !product.videoUrl) {
      throw unprocessable('Falta el video obligatorio de verificación para persona natural');
    }
    if (req.body.approve && product.seller.sellerProfile?.status !== 'ACTIVE') {
      throw unprocessable('El vendedor no está activo');
    }
    const updated = await prisma.product.update({
      where: { id: product.id },
      data: {
        status: req.body.approve ? 'ACTIVE' : 'REJECTED',
        publishedAt: req.body.approve ? new Date() : null,
        videoVerified: req.body.approve ? Boolean(product.videoUrl) : false,
        rejectionReason: req.body.approve ? null : req.body.reason,
      },
    });
    await notify(product.sellerId, {
      type: 'PRODUCT_REVIEW',
      title: req.body.approve ? 'Producto publicado' : 'Producto rechazado',
      body: req.body.approve
        ? `"${product.title}" ya está visible en CUDMarket.`
        : `"${product.title}" fue rechazado: ${req.body.reason ?? 'incumple las políticas'}`,
      data: { productId: product.id },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: req.body.approve ? 'PRODUCT_APPROVE' : 'PRODUCT_REJECT',
      entityType: 'Product',
      entityId: product.id,
      before: { status: product.status },
      after: { status: updated.status, reason: req.body.reason },
      req,
    });
    res.json({ data: updated });
  }),
);

async function adminOrder(orderId: string) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: { seller: { include: { sellerProfile: true } } } });
  if (!order) throw notFound('Orden no encontrada');
  return order;
}

router.get(
  '/orders',
  requirePermission(PERMISSIONS.ORDER_VIEW_ALL),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    const where = {
      ...(status ? { status: status as never } : {}),
      ...(q
        ? {
            OR: [
              { orderNumber: { contains: q, mode: 'insensitive' as const } },
              { productTitle: { contains: q, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: {
          buyer: { select: { id: true, fullName: true, email: true } },
          seller: { select: { id: true, fullName: true, email: true } },
          pickupBranch: { select: { name: true, city: true } },
          dropoffBranch: { select: { name: true, city: true } },
          inspection: true,
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.order.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.get(
  '/orders/:id',
  requirePermission(PERMISSIONS.ORDER_VIEW_ALL),
  asyncHandler(async (req, res) => {
    const order = await prisma.order.findUnique({
      where: { id: req.params.id },
      include: {
        buyer: { select: { id: true, fullName: true, email: true, phone: true, kycStatus: true } },
        seller: { select: { id: true, fullName: true, email: true, phone: true } },
        product: true,
        pickupBranch: true,
        dropoffBranch: true,
        carrier: true,
        inspection: true,
        shipment: true,
        trackingEvents: { orderBy: { occurredAt: 'asc' } },
        history: { orderBy: { createdAt: 'asc' } },
        appeal: true,
        review: true,
      },
    });
    if (!order) throw notFound('Orden no encontrada');
    res.json({ data: order });
  }),
);

router.post(
  '/orders/:id/refund',
  requirePermission(PERMISSIONS.APPEAL_RESOLVE),
  validateBody(z.object({ reason: z.string().trim().min(5).max(1000) })),
  asyncHandler(async (req, res) => {
    const order = await adminOrder(req.params.id);
    if (order.escrowStatus !== 'HELD') throw conflict('La orden no tiene fondos retenidos');
    const updated = await withSerializableRetry(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { id: order.id, escrowStatus: 'HELD' },
        data: {
          status: 'REFUNDED',
          escrowStatus: 'REFUNDED',
          refundedAt: new Date(),
          refundReason: req.body.reason,
        },
      });
      if (changed.count !== 1) throw conflict('La orden ya fue procesada');
      if (order.paymentCurrency === 'VES' && order.totalVesCents) {
        await refundVesEscrow(tx, {
          userId: order.buyerId,
          amountCents: order.totalVesCents,
          orderId: order.id,
          orderNumber: order.orderNumber,
          reason: req.body.reason,
          withdrawableRestoreCents: order.buyerVesWithdrawableSpentCents,
          exchangeRate: order.exchangeRate ? Number(order.exchangeRate) : undefined,
        });
      } else {
        await refundEscrow(tx, {
          userId: order.buyerId,
          amountCents: order.totalCents,
          orderId: order.id,
          orderNumber: order.orderNumber,
          reason: req.body.reason,
          withdrawableRestoreCents: order.buyerWithdrawableSpentCents,
        });
      }
      await restoreProductStock(tx, order.productId, order.quantity);
      await tx.qrToken.updateMany({
        where: { orderId: order.id, usedAt: null, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: 'REFUNDED',
          note: `Reembolso administrativo: ${req.body.reason}`,
          actorId: req.user!.id,
        },
      });
      await notify(order.buyerId, {
        type: 'ORDER_REFUNDED_ADMIN',
        title: 'Reembolso aprobado',
        body: `La orden ${order.orderNumber} fue reembolsada. El saldo ya está en tu wallet.`,
        data: { orderId: order.id },
      });
      await notify(order.sellerId, {
        type: 'ORDER_REFUNDED_ADMIN',
        title: 'Orden reembolsada por administración',
        body: `La orden ${order.orderNumber} fue reembolsada. Motivo: ${req.body.reason}`,
        data: { orderId: order.id },
      });
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ADMIN_ORDER_REFUND',
          entityType: 'Order',
          entityId: order.id,
          before: { status: order.status, escrowStatus: order.escrowStatus },
          after: {
            currency: order.paymentCurrency,
            status: 'REFUNDED',
            amountCents: order.paymentCurrency === 'VES' ? order.totalVesCents : order.totalCents,
            reason: req.body.reason,
          },
          req,
        },
        tx,
      );
      return tx.order.findUniqueOrThrow({ where: { id: order.id } });
    });
    res.json({ data: updated });
  }),
);

router.post(
  '/orders/:id/release',
  requirePermission(PERMISSIONS.APPEAL_RESOLVE),
  validateBody(z.object({ reason: z.string().trim().min(5).max(1000) })),
  asyncHandler(async (req, res) => {
    const order = await adminOrder(req.params.id);
    if (order.escrowStatus !== 'HELD') throw conflict('La orden no tiene fondos retenidos');
    const updated = await withSerializableRetry(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { id: order.id, escrowStatus: 'HELD' },
        data: { status: 'COMPLETED', escrowStatus: 'RELEASED', completedAt: new Date() },
      });
      if (changed.count !== 1) throw conflict('La orden ya fue procesada');
      if (
        order.paymentCurrency === 'VES' &&
        order.totalVesCents &&
        order.sellerNetVesCents !== null
      ) {
        await releaseVesEscrow(tx, {
          buyerId: order.buyerId,
          sellerId: order.sellerId,
          totalVesCents: order.totalVesCents,
          sellerNetVesCents: order.sellerNetVesCents,
          platformFeeVesCents: order.platformFeeVesCents ?? 0,
          shippingVesCents: order.shippingVesCents ?? 0,
          orderId: order.id,
          orderNumber: order.orderNumber,
          exchangeRate: order.exchangeRate ? Number(order.exchangeRate) : 0,
        });
      } else {
        await releaseEscrow(tx, {
          buyerId: order.buyerId,
          sellerId: order.sellerId,
          totalCents: order.totalCents,
          sellerNetCents: order.sellerNetCents,
          platformFeeCents: order.platformFeeCents,
          shippingCents: order.shippingCents,
          orderId: order.id,
          orderNumber: order.orderNumber,
        });
      }
      await tx.sellerProfile.update({
        where: { userId: order.sellerId },
        data: {
          completedOrders: { increment: 1 },
          salesVolumeCents: { increment: order.subtotalCents },
          totalRevenueCents: { increment: order.sellerNetCents },
        },
      });
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: order.status,
          toStatus: 'COMPLETED',
          note: `Liberación administrativa: ${req.body.reason}`,
          actorId: req.user!.id,
        },
      });
      await notify(order.sellerId, {
        type: 'ESCROW_RELEASED_ADMIN',
        title: 'Fondos liberados por administración',
        body: `La orden ${order.orderNumber} fue resuelta a tu favor.`,
        data: { orderId: order.id },
      });
      await notify(order.buyerId, {
        type: 'ORDER_COMPLETED_ADMIN',
        title: 'Orden resuelta',
        body: `La orden ${order.orderNumber} fue liberada al vendedor. Motivo: ${req.body.reason}`,
        data: { orderId: order.id },
      });
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ADMIN_ORDER_RELEASE',
          entityType: 'Order',
          entityId: order.id,
          before: { status: order.status, escrowStatus: order.escrowStatus },
          after: {
            currency: order.paymentCurrency,
            status: 'COMPLETED',
            sellerNetCents: order.paymentCurrency === 'VES' ? order.sellerNetVesCents : order.sellerNetCents,
            reason: req.body.reason,
          },
          req,
        },
        tx,
      );
      return tx.order.findUniqueOrThrow({ where: { id: order.id } });
    });
    res.json({ data: updated });
  }),
);

router.get(
  '/appeals',
  requirePermission(PERMISSIONS.APPEAL_RESOLVE),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const where = { ...(status ? { status: status as never } : {}) };
    const [items, total] = await Promise.all([
      prisma.appeal.findMany({
        where,
        include: {
          order: { select: { id: true, orderNumber: true, status: true, totalCents: true, escrowStatus: true } },
          openedBy: { select: { id: true, fullName: true, email: true, role: true } },
          against: { select: { id: true, fullName: true, email: true, role: true } },
          evidence: true,
          _count: { select: { messages: true } },
        },
        orderBy: { createdAt: 'asc' },
        skip,
        take,
      }),
      prisma.appeal.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.post(
  '/appeals/:id/resolve',
  requirePermission(PERMISSIONS.APPEAL_RESOLVE),
  validateBody(
    z.object({
      outcome: z.enum(['BUYER', 'SELLER', 'REJECTED']),
      resolution: z.string().trim().min(10).max(3000),
    }),
  ),
  asyncHandler(async (req, res) => {
    const appeal = await prisma.appeal.findUnique({
      where: { id: req.params.id },
      include: { order: true },
    });
    if (!appeal) throw notFound('Apelación no encontrada');
    if (!['OPEN', 'UNDER_REVIEW'].includes(appeal.status)) throw conflict('La apelación ya está cerrada');

    const updated = await withSerializableRetry(async (tx) => {
      if (appeal.order) {
        const order = await tx.order.findUniqueOrThrow({ where: { id: appeal.order.id } });
        if (order.escrowStatus === 'HELD' && req.body.outcome === 'BUYER') {
          await tx.order.update({
            where: { id: order.id },
            data: {
              status: 'REFUNDED',
              escrowStatus: 'REFUNDED',
              refundedAt: new Date(),
              refundReason: req.body.resolution,
            },
          });
          if (order.paymentCurrency === 'VES' && order.totalVesCents) {
            await refundVesEscrow(tx, {
              userId: order.buyerId,
              amountCents: order.totalVesCents,
              orderId: order.id,
              orderNumber: order.orderNumber,
              reason: 'Resolución de apelación a favor del comprador',
              withdrawableRestoreCents: order.buyerVesWithdrawableSpentCents,
              exchangeRate: order.exchangeRate ? Number(order.exchangeRate) : undefined,
            });
          } else {
            await refundEscrow(tx, {
              userId: order.buyerId,
              amountCents: order.totalCents,
              orderId: order.id,
              orderNumber: order.orderNumber,
              reason: 'Resolución de apelación a favor del comprador',
              withdrawableRestoreCents: order.buyerWithdrawableSpentCents,
            });
          }
          await restoreProductStock(tx, order.productId, order.quantity);
        } else if (order.escrowStatus === 'HELD' && req.body.outcome === 'SELLER') {
          await tx.order.update({
            where: { id: order.id },
            data: { status: 'COMPLETED', escrowStatus: 'RELEASED', completedAt: new Date() },
          });
          if (
            order.paymentCurrency === 'VES' &&
            order.totalVesCents &&
            order.sellerNetVesCents !== null
          ) {
            await releaseVesEscrow(tx, {
              buyerId: order.buyerId,
              sellerId: order.sellerId,
              totalVesCents: order.totalVesCents,
              sellerNetVesCents: order.sellerNetVesCents,
              platformFeeVesCents: order.platformFeeVesCents ?? 0,
              shippingVesCents: order.shippingVesCents ?? 0,
              orderId: order.id,
              orderNumber: order.orderNumber,
              exchangeRate: order.exchangeRate ? Number(order.exchangeRate) : 0,
            });
          } else {
            await releaseEscrow(tx, {
              buyerId: order.buyerId,
              sellerId: order.sellerId,
              totalCents: order.totalCents,
              sellerNetCents: order.sellerNetCents,
              platformFeeCents: order.platformFeeCents,
              shippingCents: order.shippingCents,
              orderId: order.id,
              orderNumber: order.orderNumber,
            });
          }
          await tx.sellerProfile.update({
            where: { userId: order.sellerId },
            data: {
              completedOrders: { increment: 1 },
              salesVolumeCents: { increment: order.subtotalCents },
              totalRevenueCents: { increment: order.sellerNetCents },
            },
          });
        } else if (req.body.outcome === 'REJECTED' && order.status === 'DISPUTED') {
          await tx.order.update({
            where: { id: order.id },
            data: { status: appeal.previousOrderStatus ?? 'INSPECTION_REJECTED' },
          });
        }
        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus:
              req.body.outcome === 'BUYER'
                ? 'REFUNDED'
                : req.body.outcome === 'SELLER'
                  ? 'COMPLETED'
                  : appeal.previousOrderStatus ?? order.status,
            note: `Resolución de apelación: ${req.body.resolution}`,
            actorId: req.user!.id,
          },
        });
      }
      await tx.appealMessage.create({
        data: {
          appealId: appeal.id,
          authorId: req.user!.id,
          body: `Resolución administrativa (${req.body.outcome}): ${req.body.resolution}`,
          isInternal: true,
        },
      });
      return tx.appeal.update({
        where: { id: appeal.id },
        data: {
          status:
            req.body.outcome === 'BUYER'
              ? 'RESOLVED_BUYER'
              : req.body.outcome === 'SELLER'
                ? 'RESOLVED_SELLER'
                : 'REJECTED',
          resolution: req.body.resolution,
          resolvedById: req.user!.id,
          resolvedAt: new Date(),
        },
        include: { evidence: true, order: true },
      });
    });
    await notify(appeal.openedById, {
      type: 'APPEAL_RESOLVED',
      title: 'Apelación resuelta',
      body: req.body.resolution.slice(0, 500),
      data: { appealId: appeal.id },
    });
    if (appeal.againstUserId) {
      await notify(appeal.againstUserId, {
        type: 'APPEAL_RESOLVED',
        title: 'Apelación resuelta',
        body: req.body.resolution.slice(0, 500),
        data: { appealId: appeal.id },
      });
    }
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'APPEAL_RESOLVE',
      entityType: 'Appeal',
      entityId: appeal.id,
      before: { status: appeal.status },
      after: { status: updated.status, outcome: req.body.outcome, resolution: req.body.resolution },
      req,
    });
    res.json({ data: updated });
  }),
);

// ------------------------- DEPOSITS / WITHDRAWALS -------------------------

router.get(
  '/deposits',
  requirePermission(PERMISSIONS.DEPOSIT_REVIEW, PERMISSIONS.FINANCE_VIEW),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const status = typeof req.query.status === 'string' ? req.query.status : 'PENDING';
    const where = { status: status as never };
    const [items, total] = await Promise.all([
      prisma.depositRequest.findMany({
        where,
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true, kycStatus: true } },
          bankAccount: { select: { bankName: true, accountNumberLast4: true } },
          reviewedBy: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'asc' },
        skip,
        take,
      }),
      prisma.depositRequest.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.post(
  '/deposits/:id/review',
  requirePermission(PERMISSIONS.DEPOSIT_REVIEW),
  validateBody(
    z.object({
      approve: z.boolean(),
      notes: z.string().trim().min(5).max(1000),
    }),
  ),
  asyncHandler(async (req, res) => {
    const deposit = await prisma.depositRequest.findUnique({ where: { id: req.params.id } });
    if (!deposit) throw notFound('Depósito no encontrado');
    if (deposit.status !== 'PENDING') throw conflict('El depósito ya fue revisado');
    const updated = await withSerializableRetry(async (tx) => {
      const changed = await tx.depositRequest.updateMany({
        where: { id: deposit.id, status: 'PENDING' },
        data: {
          status: req.body.approve ? 'APPROVED' : 'REJECTED',
          reviewedById: req.user!.id,
          reviewNotes: req.body.notes,
          reviewedAt: new Date(),
        },
      });
      if (changed.count !== 1) throw conflict('El depósito ya fue revisado');
      if (req.body.approve) {
        if (deposit.currency === 'VES') {
          if (!deposit.exchangeRate) throw conflict('El depósito en Bs no tiene tasa congelada');
          await creditVesDeposit(tx, {
            userId: deposit.userId,
            amountCents: deposit.amountCents,
            feeCents: deposit.feeCents,
            netCents: deposit.netCents,
            depositId: deposit.id,
            exchangeRate: Number(deposit.exchangeRate),
          });
        } else {
          await creditDeposit(tx, {
            userId: deposit.userId,
            amountCents: deposit.amountCents,
            feeCents: deposit.feeCents,
            netCents: deposit.netCents,
            depositId: deposit.id,
          });
        }
      }
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: req.body.approve ? 'DEPOSIT_APPROVE' : 'DEPOSIT_REJECT',
          entityType: 'DepositRequest',
          entityId: deposit.id,
          before: { status: deposit.status },
          after: {
            status: req.body.approve ? 'APPROVED' : 'REJECTED',
            amountCents: deposit.amountCents,
            feeCents: deposit.feeCents,
            netCents: deposit.netCents,
          },
          req,
        },
        tx,
      );
      return tx.depositRequest.findUniqueOrThrow({ where: { id: deposit.id } });
    });
    await notify(deposit.userId, {
      type: 'DEPOSIT_REVIEW',
      title: req.body.approve ? 'Depósito acreditado' : 'Depósito rechazado',
      body: req.body.approve
        ? `Acreditamos ${deposit.currency === 'VES' ? 'Bs. ' : '$'}${(deposit.netCents / 100).toFixed(2)} en tu wallet ${deposit.currency} (fee: ${deposit.currency === 'VES' ? 'Bs. ' : '$'}${(deposit.feeCents / 100).toFixed(2)}).`
        : `Tu depósito fue rechazado: ${req.body.notes}`,
      data: { depositId: deposit.id, currency: deposit.currency },
    });
    res.json({ data: updated });
  }),
);

router.get(
  '/withdrawals',
  requirePermission(PERMISSIONS.WITHDRAWAL_REVIEW, PERMISSIONS.FINANCE_VIEW),
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const where = { ...(status ? { status: status as never } : {}) };
    const [items, total] = await Promise.all([
      prisma.withdrawalRequest.findMany({
        where,
        include: {
          user: { select: { id: true, fullName: true, email: true, phone: true, kycStatus: true } },
          reviewedBy: { select: { fullName: true } },
        },
        orderBy: { createdAt: 'asc' },
        skip,
        take,
      }),
      prisma.withdrawalRequest.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.post(
  '/withdrawals/:id/review',
  requirePermission(PERMISSIONS.WITHDRAWAL_REVIEW),
  validateBody(
    z.object({
      action: z.enum(['APPROVE', 'REJECT', 'PAID']),
      notes: z.string().trim().min(5).max(1000),
      paymentReference: z.string().trim().max(120).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const withdrawal = await prisma.withdrawalRequest.findUnique({ where: { id: req.params.id } });
    if (!withdrawal) throw notFound('Retiro no encontrado');
    const allowed: Record<string, string[]> = {
      APPROVE: ['PENDING'],
      REJECT: ['PENDING', 'APPROVED'],
      PAID: ['PENDING', 'APPROVED'],
    };
    if (!allowed[req.body.action]?.includes(withdrawal.status)) {
      throw conflict(`No se puede ejecutar ${req.body.action} en estado ${withdrawal.status}`);
    }
    const updated = await withSerializableRetry(async (tx) => {
      const nextStatus = req.body.action === 'APPROVE' ? 'APPROVED' : req.body.action === 'REJECT' ? 'REJECTED' : 'PAID';
      const changed = await tx.withdrawalRequest.updateMany({
        where: { id: withdrawal.id, status: { in: allowed[req.body.action] as never[] } },
        data: {
          status: nextStatus as never,
          reviewedById: req.user!.id,
          reviewNotes: req.body.notes,
          reviewedAt: new Date(),
          ...(req.body.action === 'PAID'
            ? { paidAt: new Date(), paymentReference: req.body.paymentReference ?? null }
            : {}),
        },
      });
      if (changed.count !== 1) throw conflict('El retiro ya fue procesado');
      if (req.body.action === 'REJECT') {
        if (withdrawal.currency === 'VES') {
          await releaseVesWithdrawalReservation(tx, {
            userId: withdrawal.userId,
            amountCents: withdrawal.amountCents,
            withdrawalId: withdrawal.id,
            reason: req.body.notes,
          });
        } else {
          await releaseWithdrawalReservation(tx, {
            userId: withdrawal.userId,
            amountCents: withdrawal.amountCents,
            withdrawalId: withdrawal.id,
            reason: req.body.notes,
          });
        }
      }
      if (req.body.action === 'PAID') {
        if (withdrawal.currency === 'VES') {
          await settleVesWithdrawal(tx, {
            userId: withdrawal.userId,
            amountCents: withdrawal.amountCents,
            withdrawalId: withdrawal.id,
            exchangeRate: withdrawal.exchangeRate ? Number(withdrawal.exchangeRate) : undefined,
          });
        } else {
          await settleWithdrawal(tx, {
            userId: withdrawal.userId,
            amountCents: withdrawal.amountCents,
            withdrawalId: withdrawal.id,
          });
        }
      }
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: `WITHDRAWAL_${req.body.action}`,
          entityType: 'WithdrawalRequest',
          entityId: withdrawal.id,
          before: { status: withdrawal.status },
          after: {
            status: nextStatus,
            amountCents: withdrawal.amountCents,
            notes: req.body.notes,
            paymentReference: req.body.paymentReference,
          },
          req,
        },
        tx,
      );
      return tx.withdrawalRequest.findUniqueOrThrow({ where: { id: withdrawal.id } });
    });
    await notify(withdrawal.userId, {
      type: 'WITHDRAWAL_REVIEW',
      title:
        req.body.action === 'PAID'
          ? 'Retiro pagado'
          : req.body.action === 'APPROVE'
            ? 'Retiro aprobado'
            : 'Retiro rechazado',
      body:
        req.body.action === 'PAID'
          ? `Transferimos ${withdrawal.currency === 'VES' ? 'Bs. ' : '$'}${(withdrawal.netCents / 100).toFixed(2)} a tu cuenta terminada en ${withdrawal.accountNumberLast4}.`
          : req.body.notes,
      data: { withdrawalId: withdrawal.id, currency: withdrawal.currency },
    });
    res.json({ data: updated });
  }),
);

export default router;
