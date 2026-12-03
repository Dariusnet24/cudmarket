import { Router } from 'express';
import { z } from 'zod';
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
import { authenticate, requireRole } from '../middleware/auth';
import { scannerLimiter, sensitiveLimiter } from '../middleware/rateLimit';
import { consumeQr, scanQr } from '../services/qrService';
import { assertTransition } from '../services/orderStateMachine';
import {
  releaseEscrow,
  releaseVesEscrow,
  withSerializableRetry,
} from '../services/walletService';
import { notify } from '../services/notificationService';
import { writeAudit } from '../services/auditService';
import { recalculateSellerLevel } from '../services/feeService';

const router = Router();
router.use(authenticate, requireRole('PARTNER'));

async function getPartner(userId: string) {
  const partner = await prisma.partnerProfile.findUnique({
    where: { userId },
    include: { branches: { orderBy: { createdAt: 'asc' } }, user: true },
  });
  if (!partner) throw forbidden('Perfil de aliado comercial no encontrado');
  if (partner.status !== 'ACTIVE') throw forbidden('Aliado comercial pendiente o suspendido');
  return partner;
}

async function assertBranch(partnerId: string, branchId: string) {
  const branch = await prisma.partnerBranch.findFirst({
    where: { id: branchId, partnerId, isActive: true },
  });
  if (!branch) throw forbidden('Sucursal no pertenece a tu perfil');
  return branch;
}

const orderInclude = {
  buyer: { select: { id: true, fullName: true, phone: true, email: true } },
  seller: { select: { id: true, fullName: true, phone: true } },
  product: { select: { id: true, title: true, condition: true, images: { take: 1 } } },
  pickupBranch: true,
  dropoffBranch: true,
  carrier: true,
  shipment: { include: { carrier: true } },
  inspection: true,
  trackingEvents: { orderBy: { occurredAt: 'asc' as const } },
  history: { orderBy: { createdAt: 'asc' as const } },
} as const;

router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branchIds = partner.branches.map((b) => b.id);
    const [pending, inspection, transit, ready, completed, branches, carriers, recent] =
      await Promise.all([
        prisma.order.count({
          where: { status: 'AWAITING_DROPOFF', dropoffBranchId: { in: branchIds } },
        }),
        prisma.order.count({
          where: { status: 'IN_INSPECTION', dropoffBranchId: { in: branchIds } },
        }),
        prisma.order.count({ where: { status: 'IN_TRANSIT', pickupBranchId: { in: branchIds } } }),
        prisma.order.count({
          where: { status: 'READY_FOR_PICKUP', pickupBranchId: { in: branchIds } },
        }),
        prisma.order.count({
          where: { status: 'COMPLETED', pickupBranchId: { in: branchIds } },
        }),
        prisma.partnerBranch.count({ where: { partnerId: partner.id, isActive: true } }),
        prisma.branchCarrier.count({
          where: { branchId: { in: branchIds }, isActive: true },
        }),
        prisma.order.findMany({
          where: {
            OR: [
              { dropoffBranchId: { in: branchIds } },
              { pickupBranchId: { in: branchIds } },
            ],
          },
          include: orderInclude,
          orderBy: { updatedAt: 'desc' },
          take: 10,
        }),
      ]);
    res.json({
      data: {
        metrics: { pending, inspection, transit, ready, completed, branches, carriers },
        recent,
      },
    });
  }),
);

router.get(
  '/branches',
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branches = await prisma.partnerBranch.findMany({
      where: { partnerId: partner.id },
      include: {
        carriers: { include: { carrier: true } },
        _count: { select: { dropoffOrders: true, pickupOrders: true } },
      },
      orderBy: { createdAt: 'asc' },
    });
    res.json({ data: branches });
  }),
);

router.patch(
  '/branches/:branchId',
  validateBody(
    z.object({
      phone: z.string().trim().max(32).optional(),
      email: z.string().email().max(254).optional(),
      openingHours: z.string().trim().max(200).optional(),
      acceptsPickup: z.boolean().optional(),
      acceptsDropoff: z.boolean().optional(),
      latitude: z.number().min(-90).max(90).nullable().optional(),
      longitude: z.number().min(-180).max(180).nullable().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branch = await assertBranch(partner.id, req.params.branchId);
    const updated = await prisma.partnerBranch.update({
      where: { id: branch.id },
      data: req.body,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PARTNER_BRANCH_UPDATE',
      entityType: 'PartnerBranch',
      entityId: branch.id,
      after: req.body,
      req,
    });
    res.json({ data: updated });
  }),
);

router.get(
  '/carriers',
  asyncHandler(async (_req, res) => {
    const carriers = await prisma.carrier.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    res.json({ data: carriers });
  }),
);

router.post(
  '/branches/:branchId/carriers',
  validateBody(z.object({ carrierId: z.string().uuid() })),
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branch = await assertBranch(partner.id, req.params.branchId);
    const carrier = await prisma.carrier.findUnique({ where: { id: req.body.carrierId } });
    if (!carrier?.isActive) throw notFound('Transportadora no disponible');
    const link = await prisma.branchCarrier.upsert({
      where: { branchId_carrierId: { branchId: branch.id, carrierId: carrier.id } },
      create: { branchId: branch.id, carrierId: carrier.id, createdById: req.user!.id },
      update: { isActive: true },
    });
    res.status(201).json({ data: link });
  }),
);

router.delete(
  '/branches/:branchId/carriers/:carrierId',
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branch = await assertBranch(partner.id, req.params.branchId);
    await prisma.branchCarrier.updateMany({
      where: { branchId: branch.id, carrierId: req.params.carrierId },
      data: { isActive: false },
    });
    res.status(204).end();
  }),
);

router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branchIds = partner.branches.map((b) => b.id);
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    if (branchId && !branchIds.includes(branchId)) throw forbidden('Sucursal no autorizada');
    const scope = branchId
      ? { OR: [{ dropoffBranchId: branchId }, { pickupBranchId: branchId }] }
      : { OR: [{ dropoffBranchId: { in: branchIds } }, { pickupBranchId: { in: branchIds } }] };
    const where = {
      AND: [scope, ...(status ? [{ status: status as never }] : [])],
    };
    const [items, total] = await Promise.all([
      prisma.order.findMany({
        where,
        include: orderInclude,
        orderBy: { updatedAt: 'desc' },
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
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branchIds = partner.branches.map((b) => b.id);
    const order = await prisma.order.findFirst({
      where: {
        id: req.params.id,
        OR: [{ dropoffBranchId: { in: branchIds } }, { pickupBranchId: { in: branchIds } }],
      },
      include: orderInclude,
    });
    if (!order) throw notFound('Orden no encontrada en tus sucursales');
    res.json({ data: order });
  }),
);

router.post(
  '/scan',
  scannerLimiter,
  validateBody(
    z.object({
      token: z.string().min(20).max(12_000),
      expectedPurpose: z.enum(['SELLER_DROP_OFF', 'BUYER_PICKUP']),
      branchId: z.string().uuid().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const scanned = await scanQr({
      partnerUserId: req.user!.id,
      token: req.body.token,
      expectedPurpose: req.body.expectedPurpose,
      branchId: req.body.branchId,
    });
    const { payload, order, tokenRow } = scanned;

    if (req.body.expectedPurpose === 'SELLER_DROP_OFF' && order.status !== 'IN_INSPECTION') {
      assertTransition(order.status, 'IN_INSPECTION');
      await prisma.$transaction([
        prisma.order.update({
          where: { id: order.id },
          data: { status: 'IN_INSPECTION', inspectionAt: new Date() },
        }),
        prisma.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus: 'IN_INSPECTION',
            note: 'QR de vendedor escaneado por aliado comercial',
            actorId: req.user!.id,
          },
        }),
      ]);
      await notify(order.buyerId, {
        type: 'ORDER_IN_INSPECTION',
        title: 'Tu pedido está en inspección',
        body: `El aliado comercial está verificando el producto de la orden ${order.orderNumber}.`,
        data: { orderId: order.id },
      });
      await writeAudit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        action: 'QR_SELLER_SCAN',
        entityType: 'Order',
        entityId: order.id,
        after: { status: 'IN_INSPECTION', purpose: req.body.expectedPurpose },
        req,
      });
    }

    res.json({
      data: {
        order: {
          id: order.id,
          orderNumber: order.orderNumber,
          status: order.status,
          deliveryMethod: order.deliveryMethod,
          productTitle: order.productTitle,
          buyer: {
            fullName: (payload.data.b as any)?.n,
            phone: (payload.data.b as any)?.p,
            deliveryMethod: (payload.data.b as any)?.m,
            pickupBranch: order.pickupBranch,
            notes: (payload.data.b as any)?.nt,
          },
          totalCents: order.totalCents,
          paymentCurrency: order.paymentCurrency,
          totalVesCents: order.totalVesCents,
          seller: order.seller,
          pickupBranch: order.pickupBranch,
          dropoffBranch: order.dropoffBranch,
          trackingCode: order.trackingCode,
          inspection: order.inspection,
          tokenExpiresAt: tokenRow.expiresAt,
        },
        payloadPurpose: payload.purpose,
      },
    });
  }),
);

router.post(
  '/inspections',
  scannerLimiter,
  validateBody(
    z.object({
      token: z.string().min(20).max(12_000),
      branchId: z.string().uuid().optional(),
      matchesImages: z.boolean(),
      hasDamage: z.boolean(),
      isNew: z.boolean(),
      conditionNotes: z.string().trim().min(10).max(2000),
      accepted: z.boolean(),
      rejectionReason: z.string().trim().max(1000).optional(),
      photoFileIds: z.array(z.string().uuid()).max(8).optional(),
      carrierId: z.string().uuid().optional(),
      trackingNumber: z.string().trim().min(3).max(100).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const scanned = await scanQr({
      partnerUserId: req.user!.id,
      token: req.body.token,
      expectedPurpose: 'SELLER_DROP_OFF',
      branchId: req.body.branchId,
    });
    const { order, tokenRow } = scanned;
    if (!['IN_INSPECTION', 'AWAITING_DROPOFF'].includes(order.status)) {
      throw conflict('La orden no está en inspección');
    }
    if (!order.dropoffBranchId) throw conflict('La orden no tiene sucursal de despacho');
    if (!req.body.accepted && !req.body.rejectionReason) {
      throw unprocessable('Indica el motivo del rechazo');
    }
    let photos: string[] = [];
    if (req.body.photoFileIds?.length) {
      const files = await prisma.fileObject.findMany({
        where: {
          id: { in: req.body.photoFileIds },
          ownerId: req.user!.id,
          kind: 'INSPECTION_PHOTO',
        },
      });
      if (files.length !== req.body.photoFileIds.length) {
        throw unprocessable('Fotos de inspección inválidas');
      }
      photos = files.map((f) => f.url);
    }

    let carrierId = order.carrierId;
    let trackingNumber = req.body.trackingNumber ?? order.trackingCode ?? undefined;
    if (req.body.accepted && order.deliveryMethod === 'SHIPPING') {
      carrierId = req.body.carrierId ?? order.carrierId;
      if (!carrierId || !trackingNumber) {
        throw unprocessable('Para despachar un envío se requiere transportadora y número de tracking');
      }
      const carrier = await prisma.carrier.findUnique({ where: { id: carrierId } });
      if (!carrier?.isActive) throw unprocessable('Transportadora inválida');
      const link = await prisma.branchCarrier.findFirst({
        where: { branchId: order.dropoffBranchId, carrierId, isActive: true },
      });
      if (!link) throw unprocessable('La transportadora no está asociada a esta sucursal');
    }

    const nextStatus = !req.body.accepted
      ? 'INSPECTION_REJECTED'
      : order.deliveryMethod === 'SHIPPING'
        ? 'IN_TRANSIT'
        : 'READY_FOR_PICKUP';

    const updated = await withSerializableRetry(async (tx) => {
      const current = await tx.order.findUniqueOrThrow({ where: { id: order.id } });
      if (!['IN_INSPECTION', 'AWAITING_DROPOFF'].includes(current.status)) {
        throw conflict('La orden cambió de estado');
      }
      assertTransition(current.status, nextStatus);
      const changed = await tx.order.updateMany({
        where: { id: order.id, status: { in: ['IN_INSPECTION', 'AWAITING_DROPOFF'] } },
        data: {
          status: nextStatus,
          ...(req.body.accepted && order.deliveryMethod === 'SHIPPING'
            ? { shippedAt: new Date(), carrierId, trackingCode: trackingNumber }
            : {}),
          ...(req.body.accepted && order.deliveryMethod === 'PICKUP' ? { readyAt: new Date() } : {}),
        },
      });
      if (changed.count !== 1) throw conflict('No se pudo actualizar la orden');
      await tx.inspection.create({
        data: {
          orderId: order.id,
          partnerId: req.user!.id,
          branchId: order.dropoffBranchId!,
          matchesImages: req.body.matchesImages,
          hasDamage: req.body.hasDamage,
          isNew: req.body.isNew,
          conditionNotes: req.body.conditionNotes,
          photos: photos.length ? photos : undefined,
          accepted: req.body.accepted,
          rejectionReason: req.body.rejectionReason,
        },
      });
      await consumeQr(tx, tokenRow.id, req.user!.id);

      if (req.body.accepted && order.deliveryMethod === 'SHIPPING' && carrierId && trackingNumber) {
        await tx.shipment.create({
          data: {
            orderId: order.id,
            carrierId,
            trackingNumber,
            status: 'IN_TRANSIT',
            shippedAt: new Date(),
            events: {
              create: {
                orderId: order.id,
                status: 'IN_TRANSIT',
                description: 'Producto inspeccionado y despachado por aliado comercial',
                location: order.dropoffBranch?.name,
                actorId: req.user!.id,
              },
            },
          },
        });
      } else {
        await tx.trackingEvent.create({
          data: {
            orderId: order.id,
            status: nextStatus,
            description: req.body.accepted
              ? 'Producto verificado y listo para retiro en sucursal'
              : `Inspección rechazada: ${req.body.rejectionReason}`,
            location: order.dropoffBranch?.name,
            actorId: req.user!.id,
          },
        });
      }
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: current.status,
          toStatus: nextStatus,
          note: req.body.accepted
            ? 'Inspección física aprobada'
            : `Inspección rechazada: ${req.body.rejectionReason}`,
          actorId: req.user!.id,
        },
      });
      await notify(
        order.buyerId,
        req.body.accepted
          ? {
              type: 'ORDER_INSPECTION_PASSED',
              title: order.deliveryMethod === 'SHIPPING' ? 'Pedido despachado' : 'Pedido listo para retiro',
              body:
                order.deliveryMethod === 'SHIPPING'
                  ? `La orden ${order.orderNumber} fue verificada y está en tránsito.`
                  : `La orden ${order.orderNumber} te espera en ${order.pickupBranch.name}. Presenta tu QR de retiro.`,
              data: { orderId: order.id },
            }
          : {
              type: 'ORDER_INSPECTION_REJECTED',
              title: 'Inspección rechazada',
              body: `La orden ${order.orderNumber} no pasó la inspección. Puedes abrir una apelación.`,
              data: { orderId: order.id },
            },
        tx,
      );
      await notify(
        order.sellerId,
        {
          type: 'ORDER_INSPECTION_RESULT',
          title: req.body.accepted ? 'Producto aceptado en sucursal' : 'Producto rechazado en inspección',
          body: req.body.accepted
            ? `La orden ${order.orderNumber} pasó la inspección.`
            : `La orden ${order.orderNumber} fue rechazada: ${req.body.rejectionReason}`,
          data: { orderId: order.id },
        },
        tx,
      );
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ORDER_INSPECTION',
          entityType: 'Order',
          entityId: order.id,
          after: {
            accepted: req.body.accepted,
            matchesImages: req.body.matchesImages,
            hasDamage: req.body.hasDamage,
            isNew: req.body.isNew,
            status: nextStatus,
          },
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
  '/tracking',
  validateBody(
    z.object({
      orderId: z.string().uuid(),
      status: z.enum(['CREATED', 'PICKED_UP', 'IN_TRANSIT', 'OUT_FOR_DELIVERY', 'DELIVERED', 'FAILED']),
      description: z.string().trim().min(3).max(500),
      location: z.string().trim().max(200).optional(),
      trackingNumber: z.string().trim().max(100).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const partner = await getPartner(req.user!.id);
    const branchIds = partner.branches.map((b) => b.id);
    const order = await prisma.order.findFirst({
      where: {
        id: req.body.orderId,
        OR: [{ dropoffBranchId: { in: branchIds } }, { pickupBranchId: { in: branchIds } }],
      },
      include: { shipment: true },
    });
    if (!order) throw notFound('Orden no encontrada');
    if (!['IN_TRANSIT', 'READY_FOR_PICKUP'].includes(order.status)) {
      throw conflict('La orden no está en tránsito');
    }
    if (!order.shipment) throw conflict('La orden no tiene envío registrado');
    const delivered = req.body.status === 'DELIVERED';
    await prisma.$transaction(async (tx) => {
      await tx.trackingEvent.create({
        data: {
          orderId: order.id,
          shipmentId: order.shipment!.id,
          status: req.body.status,
          description: req.body.description,
          location: req.body.location,
          actorId: req.user!.id,
        },
      });
      await tx.shipment.update({
        where: { id: order.shipment!.id },
        data: {
          status: req.body.status,
          ...(req.body.trackingNumber ? { trackingNumber: req.body.trackingNumber } : {}),
          ...(delivered ? { deliveredAt: new Date() } : {}),
        },
      });
      if (delivered) {
        assertTransition(order.status, 'READY_FOR_PICKUP');
        await tx.order.update({
          where: { id: order.id },
          data: { status: 'READY_FOR_PICKUP', readyAt: new Date() },
        });
        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus: 'READY_FOR_PICKUP',
            note: 'Envío entregado en sucursal de retiro',
            actorId: req.user!.id,
          },
        });
        await notify(order.buyerId, {
          type: 'ORDER_READY_FOR_PICKUP',
          title: 'Tu pedido llegó a la sucursal',
          body: `La orden ${order.orderNumber} está lista para retiro. Presenta tu QR.`,
          data: { orderId: order.id },
        });
      }
    });
    res.json({ data: { ok: true } });
  }),
);

router.post(
  '/pickup',
  scannerLimiter,
  validateBody(
    z.object({
      token: z.string().min(20).max(12_000),
      branchId: z.string().uuid().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const scanned = await scanQr({
      partnerUserId: req.user!.id,
      token: req.body.token,
      expectedPurpose: 'BUYER_PICKUP',
      branchId: req.body.branchId,
    });
    const { order, tokenRow } = scanned;
    if (order.status !== 'READY_FOR_PICKUP') {
      throw conflict('La orden no está lista para retiro');
    }

    const result = await withSerializableRetry(async (tx) => {
      const changed = await tx.order.updateMany({
        where: { id: order.id, status: 'READY_FOR_PICKUP' },
        data: { status: 'COMPLETED', completedAt: new Date() },
      });
      if (changed.count !== 1) throw conflict('La orden ya fue retirada o cambió de estado');
      await consumeQr(tx, tokenRow.id, req.user!.id);
      if (order.paymentCurrency === 'VES' && order.totalVesCents && order.sellerNetVesCents !== null) {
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
      const product = await tx.product.findUnique({ where: { id: order.productId } });
      if (product && product.stock <= 0) {
        await tx.product.update({ where: { id: product.id }, data: { status: 'SOLD' } });
      }
      await tx.orderStatusHistory.create({
        data: {
          orderId: order.id,
          fromStatus: 'READY_FOR_PICKUP',
          toStatus: 'COMPLETED',
          note: 'Entrega verificada con QR del comprador. Escrow liberado.',
          actorId: req.user!.id,
        },
      });
      await tx.trackingEvent.create({
        data: {
          orderId: order.id,
          status: 'DELIVERED',
          description: 'Producto entregado al comprador; fondos liberados al vendedor',
          location: order.pickupBranch.name,
          actorId: req.user!.id,
        },
      });
      await notify(
        order.buyerId,
        {
          type: 'ORDER_COMPLETED',
          title: 'Entrega completada',
          body: `Retiraste la orden ${order.orderNumber}. Ya puedes calificar al vendedor.`,
          data: { orderId: order.id },
        },
        tx,
      );
      await notify(
        order.sellerId,
        {
          type: 'ESCROW_RELEASED',
          title: 'Fondos liberados',
          body: `La orden ${order.orderNumber} fue entregada. ${order.paymentCurrency === 'VES' ? 'Bs. ' : '$'}${((order.paymentCurrency === 'VES' ? (order.sellerNetVesCents ?? 0) : order.sellerNetCents) / 100).toFixed(2)} acreditaron en tu wallet ${order.paymentCurrency}.`,
          data: { orderId: order.id, amountCents: order.sellerNetCents, currency: order.paymentCurrency },
        },
        tx,
      );
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'ORDER_COMPLETE_RELEASE_ESCROW',
          entityType: 'Order',
          entityId: order.id,
          after: {
            status: 'COMPLETED',
            sellerNetCents: order.sellerNetCents,
            platformFeeCents: order.platformFeeCents,
            totalCents: order.totalCents,
          paymentCurrency: order.paymentCurrency,
          totalVesCents: order.totalVesCents,
          },
          req,
        },
        tx,
      );
      return tx.order.findUniqueOrThrow({ where: { id: order.id }, include: orderInclude });
    });
    await recalculateSellerLevel(order.sellerId);
    res.json({ data: result });
  }),
);

export default router;
