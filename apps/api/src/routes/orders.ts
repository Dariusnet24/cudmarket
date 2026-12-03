import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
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
import { authenticate, requireKyc } from '../middleware/auth';
import { financialLimiter, sensitiveLimiter } from '../middleware/rateLimit';
import {
  calculateOrderAmounts,
  calculateOrderAmountsVes,
  recalculateSellerLevel,
} from '../services/feeService';
import { getNumericSetting } from '../services/settingsService';
import {
  withSerializableRetry,
  holdEscrow,
  refundEscrow,
  releaseEscrow,
  holdVesEscrow,
  refundVesEscrow,
  releaseVesEscrow,
} from '../services/walletService';
import { writeAudit } from '../services/auditService';
import { notify } from '../services/notificationService';
import { assertTransition } from '../services/orderStateMachine';
import { issueQr } from '../services/qrService';
import { markSoldIfEmpty, restoreProductStock } from '../services/inventoryService';
import { getCurrentRate } from '../services/exchangeRateService';

const router = Router();
router.use(authenticate);

function orderNumber() {
  const date = new Date();
  const ymd = `${String(date.getUTCFullYear()).slice(-2)}${String(date.getUTCMonth() + 1).padStart(2, '0')}${String(date.getUTCDate()).padStart(2, '0')}`;
  const random = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `CUD-${ymd}-${random}`;
}

const orderInclude = {
  product: {
    select: {
      id: true,
      title: true,
      slug: true,
      condition: true,
      images: { take: 1, orderBy: { sortOrder: 'asc' as const } },
    },
  },
  buyer: { select: { id: true, fullName: true, phone: true, email: true } },
  seller: {
    select: {
      id: true,
      fullName: true,
      phone: true,
      sellerProfile: { select: { storeName: true, slug: true, ratingAvg: true, level: true } },
    },
  },
  pickupBranch: { select: { id: true, name: true, address: true, city: true, state: true, phone: true, code: true } },
  dropoffBranch: { select: { id: true, name: true, address: true, city: true, state: true, phone: true, code: true } },
  carrier: { select: { id: true, name: true, code: true, trackingUrl: true } },
  shipment: { include: { carrier: true } },
  inspection: true,
  review: true,
  appeal: { select: { id: true, reference: true, status: true, type: true } },
  history: { orderBy: { createdAt: 'asc' as const }, take: 50 },
  trackingEvents: { orderBy: { occurredAt: 'asc' as const } },
} as const;

async function getOrderForUser(orderId: string, user: NonNullable<import('express').Request['user']>) {
  const order = await prisma.order.findUnique({ where: { id: orderId }, include: orderInclude });
  if (!order) throw notFound('Orden no encontrada');
  const admin = user.role === 'MASTER' || user.role === 'SUBADMIN';
  if (!admin && order.buyerId !== user.id && order.sellerId !== user.id) {
    throw forbidden('No tienes acceso a esta orden');
  }
  return order;
}

router.post(
  '/',
  requireKyc(['BUYER', 'SELLER']),
  financialLimiter,
  validateBody(
    z.object({
      productId: z.string().uuid(),
      quantity: z.number().int().min(1).max(20),
      deliveryMethod: z.enum(['PICKUP', 'SHIPPING']),
      pickupBranchId: z.string().uuid(),
      carrierId: z.string().uuid().optional(),
      buyerNotes: z.string().trim().max(1000).optional(),
      paymentCurrency: z.enum(['USD', 'VES']).default('USD'),
    }),
  ),
  asyncHandler(async (req, res) => {
    const idempotencyKey = req.get('idempotency-key')?.slice(0, 100);
    if (idempotencyKey) {
      const existing = await prisma.order.findUnique({ where: { clientRequestId: idempotencyKey } });
      if (existing) {
        if (existing.buyerId !== req.user!.id) throw conflict('Clave de idempotencia inválida');
        const full = await prisma.order.findUnique({ where: { id: existing.id }, include: orderInclude });
        return res.status(200).json({ data: full, meta: { idempotent: true } });
      }
    }

    const product = await prisma.product.findUnique({
      where: { id: req.body.productId },
      include: {
        images: { take: 1, orderBy: { sortOrder: 'asc' } },
        seller: {
          include: {
            sellerProfile: { include: { level: true } },
          },
        },
      },
    });
    if (!product || product.status !== 'ACTIVE' || product.stock < req.body.quantity) {
      throw conflict('Producto no disponible o stock insuficiente');
    }
    if (product.sellerId === req.user!.id) throw unprocessable('No puedes comprar tu propio producto');
    if (!product.seller.sellerProfile || product.seller.sellerProfile.status !== 'ACTIVE') {
      throw conflict('El vendedor no está activo');
    }
    if (product.seller.status !== 'ACTIVE') throw conflict('El vendedor no está disponible');

    const pickupBranch = await prisma.partnerBranch.findUnique({
      where: { id: req.body.pickupBranchId },
      include: { partner: true },
    });
    if (!pickupBranch?.isActive || !pickupBranch.acceptsPickup || pickupBranch.partner.status !== 'ACTIVE') {
      throw unprocessable('Sucursal de retiro inválida o inactiva');
    }

    let carrier = null;
    if (req.body.deliveryMethod === 'SHIPPING') {
      if (!req.body.carrierId) throw unprocessable('Selecciona una transportadora para envío');
      carrier = await prisma.carrier.findUnique({ where: { id: req.body.carrierId } });
      if (!carrier?.isActive) throw unprocessable('Transportadora inválida');
      const association = await prisma.branchCarrier.findFirst({
        where: { branchId: pickupBranch.id, carrierId: carrier.id, isActive: true },
      });
      if (!association) throw unprocessable('La transportadora no opera en la sucursal seleccionada');
    }

    const shippingCents = carrier?.baseFeeCents ?? 0;
    const commissionBps =
      product.seller.sellerProfile.level?.commissionBps ??
      (await getNumericSetting('default_seller_commission_bps'));
    const amounts = calculateOrderAmounts(
      product.priceCents,
      req.body.quantity,
      shippingCents,
      commissionBps,
    );
    const paymentCurrency = req.body.paymentCurrency;
    const rateSnapshot = paymentCurrency === 'VES' ? await getCurrentRate() : null;
    const vesAmounts = rateSnapshot
      ? calculateOrderAmountsVes(amounts, rateSnapshot.rate)
      : null;
    if (vesAmounts && vesAmounts.totalVesCents > 2_000_000_000) {
      throw unprocessable('El monto en bolívares excede el máximo operativo permitido');
    }

    const order = await withSerializableRetry(async (tx) => {
      if (idempotencyKey) {
        const already = await tx.order.findUnique({ where: { clientRequestId: idempotencyKey } });
        if (already) return tx.order.findUniqueOrThrow({ where: { id: already.id }, include: orderInclude });
      }
      const stockUpdate = await tx.product.updateMany({
        where: { id: product.id, status: 'ACTIVE', stock: { gte: req.body.quantity } },
        data: { stock: { decrement: req.body.quantity } },
      });
      if (stockUpdate.count !== 1) throw conflict('El stock cambió. Intenta nuevamente.');
      await markSoldIfEmpty(tx, product.id);

      const created = await tx.order.create({
        data: {
          orderNumber: orderNumber(),
          clientRequestId: idempotencyKey,
          buyerId: req.user!.id,
          sellerId: product.sellerId,
          productId: product.id,
          quantity: req.body.quantity,
          currency: paymentCurrency,
          unitPriceCents: product.priceCents,
          subtotalCents: amounts.subtotalCents,
          shippingCents,
          platformFeeCents: amounts.platformFeeCents,
          sellerNetCents: amounts.sellerNetCents,
          totalCents: amounts.totalCents,
          commissionBps,
          paymentCurrency,
          exchangeRate: rateSnapshot
            ? new Prisma.Decimal(rateSnapshot.rate.toFixed(4))
            : null,
          ...(vesAmounts
            ? {
                totalVesCents: vesAmounts.totalVesCents,
                subtotalVesCents: vesAmounts.subtotalVesCents,
                shippingVesCents: vesAmounts.shippingVesCents,
                platformFeeVesCents: vesAmounts.platformFeeVesCents,
                sellerNetVesCents: vesAmounts.sellerNetVesCents,
              }
            : {}),
          status: 'PENDING_PAYMENT',
          escrowStatus: 'NONE',
          deliveryMethod: req.body.deliveryMethod,
          carrierId: carrier?.id,
          pickupBranchId: pickupBranch.id,
          buyerNotes: req.body.buyerNotes,
          productTitle: product.title,
          productImageUrl: product.images[0]?.url,
        },
      });
      const hold =
        paymentCurrency === 'VES' && rateSnapshot && vesAmounts
          ? await holdVesEscrow(tx, {
              userId: req.user!.id,
              amountCents: vesAmounts.totalVesCents,
              orderId: created.id,
              orderNumber: created.orderNumber,
              exchangeRate: rateSnapshot.rate,
            })
          : await holdEscrow(tx, {
              userId: req.user!.id,
              amountCents: amounts.totalCents,
              orderId: created.id,
              orderNumber: created.orderNumber,
            });
      await tx.order.update({
        where: { id: created.id },
        data: {
          status: 'ESCROW_HELD',
          escrowStatus: 'HELD',
          ...(paymentCurrency === 'VES'
            ? { buyerVesWithdrawableSpentCents: hold.withdrawableSpentCents }
            : { buyerWithdrawableSpentCents: hold.withdrawableSpentCents }),
          escrowHeldAt: new Date(),
        },
      });
      await tx.orderStatusHistory.createMany({
        data: [
          { orderId: created.id, fromStatus: null, toStatus: 'PENDING_PAYMENT', actorId: req.user!.id },
          {
            orderId: created.id,
            fromStatus: 'PENDING_PAYMENT',
            toStatus: 'ESCROW_HELD',
            note: 'Fondos retenidos en custodia',
            actorId: req.user!.id,
          },
        ],
      });
      await notify(
        product.sellerId,
        {
          type: 'ORDER_CREATED',
          title: 'Nueva venta con custodia',
          body: `Recibiste la orden ${created.orderNumber}. Prepara el producto y genera tu QR de despacho.`,
          data: { orderId: created.id, orderNumber: created.orderNumber },
        },
        tx,
      );
      await notify(
        req.user!.id,
        {
          type: 'ORDER_CREATED',
          title: 'Compra protegida',
          body: `Los fondos de la orden ${created.orderNumber} están en custodia hasta que retires el producto.`,
          data: { orderId: created.id, orderNumber: created.orderNumber },
        },
        tx,
      );
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ORDER_CREATE_ESCROW',
          entityType: 'Order',
          entityId: created.id,
          after: {
            orderNumber: created.orderNumber,
            totalCents: amounts.totalCents,
            sellerNetCents: amounts.sellerNetCents,
            commissionBps,
          },
          req,
        },
        tx,
      );
      return tx.order.findUniqueOrThrow({ where: { id: created.id }, include: orderInclude });
    });

    res.status(201).json({ data: order });
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const role = req.query.role === 'seller' ? 'seller' : 'buyer';
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const where =
      role === 'seller'
        ? { sellerId: req.user!.id, ...(status ? { status: status as never } : {}) }
        : { buyerId: req.user!.id, ...(status ? { status: status as never } : {}) };
    const [items, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: orderInclude,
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
  '/:id',
  asyncHandler(async (req, res) => {
    const order = await getOrderForUser(req.params.id, req.user!);
    res.json({ data: order });
  }),
);

router.get(
  '/:id/qr',
  sensitiveLimiter,
  asyncHandler(async (req, res) => {
    const order = await prisma.order.findUnique({ where: { id: req.params.id } });
    if (!order) throw notFound('Orden no encontrada');
    if (order.buyerId !== req.user!.id && order.sellerId !== req.user!.id) {
      throw forbidden('No tienes acceso a esta orden');
    }
    const purpose = req.query.purpose === 'SELLER_DROP_OFF' ? 'SELLER_DROP_OFF' : 'BUYER_PICKUP';
    if (purpose === 'BUYER_PICKUP' && order.buyerId !== req.user!.id) {
      throw forbidden('Solo el comprador puede generar su QR de retiro');
    }
    if (purpose === 'SELLER_DROP_OFF' && order.sellerId !== req.user!.id) {
      throw forbidden('Solo el vendedor puede generar el QR de despacho');
    }
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const qr = await issueQr({
      userId: req.user!.id,
      orderId: order.id,
      purpose,
      branchId,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'QR_ISSUE',
      entityType: 'Order',
      entityId: order.id,
      after: { purpose, expiresAt: qr.expiresAt },
      req,
    });
    res.json({ data: qr });
  }),
);

router.post(
  '/:id/cancel',
  sensitiveLimiter,
  validateBody(z.object({ reason: z.string().trim().min(5).max(1000) })),
  asyncHandler(async (req, res) => {
    const order = await getOrderForUser(req.params.id, req.user!);
    if (!['ESCROW_HELD', 'AWAITING_DROPOFF'].includes(order.status)) {
      throw conflict('La orden ya avanzó y no puede cancelarse directamente. Abre una apelación.');
    }
    if (req.user!.role === 'SUBADMIN' || req.user!.role === 'MASTER') {
      throw forbidden('Usa el panel administrativo para reembolsar una orden');
    }
    const updated = await withSerializableRetry(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { id: order.id, status: { in: ['ESCROW_HELD', 'AWAITING_DROPOFF'] } },
        data: {
          status: 'REFUNDED',
          escrowStatus: 'REFUNDED',
          cancelledAt: new Date(),
          refundedAt: new Date(),
          cancelReason: req.body.reason,
        },
      });
      if (changed.count !== 1) throw conflict('La orden cambió de estado. Recarga e intenta de nuevo.');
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
          note: req.body.reason,
          actorId: req.user!.id,
        },
      });
      await notify(
        order.sellerId,
        {
          type: 'ORDER_REFUNDED',
          title: 'Orden cancelada y reembolsada',
          body: `La orden ${order.orderNumber} fue cancelada. Los fondos regresaron al comprador.`,
          data: { orderId: order.id },
        },
        tx,
      );
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ORDER_CANCEL_REFUND',
          entityType: 'Order',
          entityId: order.id,
          before: { status: order.status, escrowStatus: order.escrowStatus },
          after: { status: 'REFUNDED', refundAmountCents: order.totalCents, reason: req.body.reason },
          req,
        },
        tx,
      );
      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
    });
    res.json({ data: updated });
  }),
);

router.post(
  '/:id/review',
  sensitiveLimiter,
  validateBody(
    z.object({
      rating: z.number().int().min(1).max(5),
      communicationRating: z.number().int().min(1).max(5).optional(),
      comment: z.string().trim().max(1500).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const order = await getOrderForUser(req.params.id, req.user!);
    if (order.buyerId !== req.user!.id) throw forbidden('Solo el comprador puede calificar');
    if (order.status !== 'COMPLETED') throw conflict('Solo puedes calificar una orden completada');
    if (order.review) throw conflict('Esta orden ya fue calificada');
    const review = await prisma.$transaction(async (tx) => {
      const created = await tx.review.create({
        data: {
          orderId: order.id,
          buyerId: order.buyerId,
          sellerId: order.sellerId,
          rating: req.body.rating,
          communicationRating: req.body.communicationRating,
          comment: req.body.comment,
        },
      });
      const agg = await tx.review.aggregate({
        where: { sellerId: order.sellerId },
        _avg: { rating: true },
        _count: { _all: true },
      });
      await tx.sellerProfile.update({
        where: { userId: order.sellerId },
        data: {
          ratingAvg: Number((agg._avg.rating ?? 0).toFixed(2)),
          ratingCount: agg._count._all,
        },
      });
      await notify(
        order.sellerId,
        {
          type: 'REVIEW_RECEIVED',
          title: 'Nueva calificación',
          body: `Recibiste ${req.body.rating}/5 estrellas por la orden ${order.orderNumber}.`,
          data: { orderId: order.id, reviewId: created.id },
        },
        tx,
      );
      return created;
    });
    await recalculateSellerLevel(order.sellerId);
    res.status(201).json({ data: review });
  }),
);

router.post(
  '/:id/review/reply',
  sensitiveLimiter,
  validateBody(z.object({ reply: z.string().trim().min(3).max(1000) })),
  asyncHandler(async (req, res) => {
    const order = await getOrderForUser(req.params.id, req.user!);
    if (order.sellerId !== req.user!.id) throw forbidden('Solo el vendedor puede responder');
    if (!order.review) throw notFound('La orden no tiene calificación');
    const review = await prisma.review.update({
      where: { id: order.review.id },
      data: { sellerReply: req.body.reply },
    });
    res.json({ data: review });
  }),
);

export default router;
