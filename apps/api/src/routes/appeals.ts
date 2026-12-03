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
import { authenticate } from '../middleware/auth';
import { sensitiveLimiter } from '../middleware/rateLimit';
import { writeAudit } from '../services/auditService';
import { notify } from '../services/notificationService';

const router = Router();
router.use(authenticate);

function reference() {
  return `APL-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

const appealInclude = {
  order: {
    select: {
      id: true,
      orderNumber: true,
      productTitle: true,
      totalCents: true,
      status: true,
      buyerId: true,
      sellerId: true,
    },
  },
  openedBy: { select: { id: true, fullName: true, role: true } },
  against: { select: { id: true, fullName: true, role: true } },
  evidence: true,
  messages: { orderBy: { createdAt: 'asc' as const } },
} as const;

router.post(
  '/',
  sensitiveLimiter,
  validateBody(
    z.object({
      type: z.enum(['ORDER', 'REPUTATION']),
      orderId: z.string().uuid().optional(),
      againstUserId: z.string().uuid().optional(),
      subject: z.string().trim().min(8).max(180),
      description: z.string().trim().min(30).max(5000),
      evidenceFileIds: z.array(z.string().uuid()).max(8).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    if (req.body.type === 'ORDER' && !req.body.orderId) {
      throw unprocessable('Indica la orden de la apelación');
    }
    let order = null;
    if (req.body.orderId) {
      order = await prisma.order.findUnique({ where: { id: req.body.orderId } });
      if (!order) throw notFound('Orden no encontrada');
      if (order.buyerId !== req.user!.id && order.sellerId !== req.user!.id) {
        throw forbidden('No participaste en esta orden');
      }
      if (['COMPLETED', 'REFUNDED', 'CANCELLED'].includes(order.status)) {
        throw conflict('Las órdenes finalizadas no admiten nuevas disputas; contacta a soporte');
      }
      const existing = await prisma.appeal.findUnique({ where: { orderId: order.id } });
      if (existing) throw conflict('Esta orden ya tiene una apelación abierta');
    }
    if (req.body.type === 'REPUTATION' && !req.body.againstUserId) {
      throw unprocessable('Indica el usuario contra quien apelas');
    }
    let evidenceUrls: string[] = [];
    if (req.body.evidenceFileIds?.length) {
      const files = await prisma.fileObject.findMany({
        where: {
          id: { in: req.body.evidenceFileIds },
          ownerId: req.user!.id,
          kind: 'APPEAL_EVIDENCE',
        },
      });
      if (files.length !== req.body.evidenceFileIds.length) throw unprocessable('Evidencias inválidas');
      evidenceUrls = files.map((f) => f.url);
    }

    const appeal = await prisma.$transaction(async (tx) => {
      const created = await tx.appeal.create({
        data: {
          reference: reference(),
          orderId: order?.id,
          openedById: req.user!.id,
          againstUserId: req.body.againstUserId ?? (order ? (order.buyerId === req.user!.id ? order.sellerId : order.buyerId) : undefined),
          type: req.body.type,
          subject: req.body.subject,
          description: req.body.description,
          previousOrderStatus: order?.status,
          evidence: evidenceUrls.length
            ? { create: evidenceUrls.map((url) => ({ url, mimeType: null })) }
            : undefined,
        },
        include: appealInclude,
      });
      if (order && ['ESCROW_HELD', 'AWAITING_DROPOFF', 'IN_INSPECTION', 'IN_TRANSIT', 'READY_FOR_PICKUP', 'INSPECTION_REJECTED'].includes(order.status)) {
        await tx.order.update({ where: { id: order.id }, data: { status: 'DISPUTED' } });
        await tx.orderStatusHistory.create({
          data: {
            orderId: order.id,
            fromStatus: order.status,
            toStatus: 'DISPUTED',
            note: `Apelación ${created.reference} abierta`,
            actorId: req.user!.id,
          },
        });
        await tx.qrToken.updateMany({
          where: { orderId: order.id, usedAt: null, revokedAt: null },
          data: { revokedAt: new Date() },
        });
      }
      return created;
    });
    if (appeal.againstUserId) {
      await notify(appeal.againstUserId, {
        type: 'APPEAL_OPENED',
        title: 'Se abrió una apelación',
        body: `Apelación ${appeal.reference}: ${appeal.subject}`,
        data: { appealId: appeal.id },
      });
    }
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'APPEAL_CREATE',
      entityType: 'Appeal',
      entityId: appeal.id,
      after: { type: appeal.type, orderId: appeal.orderId, reference: appeal.reference },
      req,
    });
    res.status(201).json({ data: appeal });
  }),
);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const where = {
      OR: [{ openedById: req.user!.id }, { againstUserId: req.user!.id }],
    };
    const [items, total] = await Promise.all([
      prisma.appeal.findMany({
        where,
        include: appealInclude,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.appeal.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

async function getAppeal(id: string, userId: string) {
  const appeal = await prisma.appeal.findUnique({ where: { id }, include: appealInclude });
  if (!appeal) throw notFound('Apelación no encontrada');
  if (appeal.openedById !== userId && appeal.againstUserId !== userId) {
    throw forbidden('No tienes acceso a esta apelación');
  }
  return appeal;
}

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    res.json({ data: await getAppeal(req.params.id, req.user!.id) });
  }),
);

router.post(
  '/:id/messages',
  sensitiveLimiter,
  validateBody(z.object({ body: z.string().trim().min(2).max(3000) })),
  asyncHandler(async (req, res) => {
    const appeal = await getAppeal(req.params.id, req.user!.id);
    if (['RESOLVED_BUYER', 'RESOLVED_SELLER', 'REJECTED', 'WITHDRAWN'].includes(appeal.status)) {
      throw conflict('La apelación ya está cerrada');
    }
    const message = await prisma.appealMessage.create({
      data: { appealId: appeal.id, authorId: req.user!.id, body: req.body.body },
    });
    const recipientId = appeal.openedById === req.user!.id ? appeal.againstUserId : appeal.openedById;
    if (recipientId) {
      await notify(recipientId, {
        type: 'APPEAL_MESSAGE',
        title: 'Nuevo mensaje en apelación',
        body: req.body.body.slice(0, 300),
        data: { appealId: appeal.id },
      });
    }
    res.status(201).json({ data: message });
  }),
);

router.post(
  '/:id/withdraw',
  asyncHandler(async (req, res) => {
    const appeal = await getAppeal(req.params.id, req.user!.id);
    if (appeal.openedById !== req.user!.id) throw forbidden('Solo quien abrió la apelación puede retirarla');
    if (!['OPEN', 'UNDER_REVIEW'].includes(appeal.status)) throw conflict('La apelación ya está cerrada');
    const updated = await prisma.$transaction(async (tx) => {
      const updated = await tx.appeal.update({
        where: { id: appeal.id },
        data: { status: 'WITHDRAWN' },
      });
      if (appeal.orderId) {
        const order = await tx.order.findUnique({ where: { id: appeal.orderId } });
        if (order?.status === 'DISPUTED') {
          await tx.order.update({ where: { id: order.id }, data: { status: appeal.previousOrderStatus ?? 'INSPECTION_REJECTED' } });
          await tx.orderStatusHistory.create({
            data: {
              orderId: order.id,
              fromStatus: 'DISPUTED',
              toStatus: appeal.previousOrderStatus ?? 'INSPECTION_REJECTED',
              note: 'Apelación retirada por el usuario',
              actorId: req.user!.id,
            },
          });
        }
      }
      return updated;
    });
    res.json({ data: updated });
  }),
);

export default router;
