import QRCode from 'qrcode';
import { randomUUID } from 'node:crypto';
import type { OrderStatus, QrPurpose } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { createQrToken, verifyQrToken, type QrPayload } from '../lib/crypto';
import { AppError, forbidden, notFound } from '../lib/errors';
import { getNumericSetting } from './settingsService';
import type { TxClient } from './walletService';

const SCANNABLE_STATUSES: OrderStatus[] = [
  'ESCROW_HELD',
  'AWAITING_DROPOFF',
  'IN_INSPECTION',
  'IN_TRANSIT',
  'READY_FOR_PICKUP',
  'INSPECTION_REJECTED',
  'DISPUTED',
];

export async function issueQr(params: {
  userId: string;
  orderId: string;
  purpose: QrPurpose;
  branchId?: string;
}) {
  const order = await prisma.order.findUnique({
    where: { id: params.orderId },
    include: {
      buyer: { select: { id: true, fullName: true, phone: true, email: true } },
      seller: { select: { id: true, fullName: true } },
      pickupBranch: true,
      dropoffBranch: true,
    },
  });
  if (!order) throw notFound('Orden no encontrada');
  if (!SCANNABLE_STATUSES.includes(order.status)) {
    throw new AppError('La orden no está en un estado que permita generar QR', 409, 'INVALID_ORDER_STATE');
  }

  if (params.purpose === 'BUYER_PICKUP') {
    if (order.buyerId !== params.userId) throw forbidden('Solo el comprador puede generar su QR de retiro');
  } else {
    if (order.sellerId !== params.userId) throw forbidden('Solo el vendedor puede generar el QR de despacho');
  }

  let dropoffBranchId = order.dropoffBranchId;
  if (params.purpose === 'SELLER_DROP_OFF') {
    if (params.branchId) {
      const branch = await prisma.partnerBranch.findUnique({
        where: { id: params.branchId },
        include: { partner: true },
      });
      if (!branch || !branch.isActive || !branch.acceptsDropoff || branch.partner.status !== 'ACTIVE') {
        throw new AppError('Sucursal de despacho inválida o inactiva', 422, 'INVALID_BRANCH');
      }
      dropoffBranchId = branch.id;
    }
    if (!dropoffBranchId) {
      throw new AppError('Selecciona una sucursal aliada para despachar el producto', 422, 'BRANCH_REQUIRED');
    }
    const newDropoff = params.branchId && order.dropoffBranchId !== params.branchId;
    if (newDropoff || order.status === 'ESCROW_HELD') {
      await prisma.$transaction(async (tx) => {
        await tx.order.update({
          where: { id: order.id },
          data: {
            dropoffBranchId,
            ...(order.status === 'ESCROW_HELD' ? { status: 'AWAITING_DROPOFF' } : {}),
          },
        });
        if (order.status === 'ESCROW_HELD') {
          await tx.orderStatusHistory.create({
            data: {
              orderId: order.id,
              fromStatus: 'ESCROW_HELD',
              toStatus: 'AWAITING_DROPOFF',
              note: 'Vendedor generó el QR de despacho',
              actorId: params.userId,
            },
          });
        }
      });
    }
  }

  const ttlHours = await getNumericSetting('escrow_qr_ttl_hours');
  const expiresAt = new Date(Date.now() + ttlHours * 3600_000);

  let tokenRow = await prisma.qrToken.findFirst({
    where: {
      orderId: order.id,
      purpose: params.purpose,
      usedAt: null,
      revokedAt: null,
      expiresAt: { gt: new Date(Date.now() + 60_000) },
    },
    orderBy: { createdAt: 'desc' },
  });
  if (!tokenRow) {
    tokenRow = await prisma.qrToken.create({
      data: {
        orderId: order.id,
        purpose: params.purpose,
        issuedToUserId: params.userId,
        expiresAt,
        jti: randomUUID(),
      },
    });
  }

  const branch = params.purpose === 'BUYER_PICKUP' ? order.pickupBranch : order.dropoffBranch;
  const compactBranch = (value: typeof order.pickupBranch | null) =>
    value
      ? {
          n: value.name,
          a: value.address,
          c: value.city,
          s: value.state,
          t: value.phone,
          cod: value.code,
        }
      : null;
  const data: Record<string, unknown> = {
    b: {
      n: order.buyer.fullName,
      p: order.buyer.phone,
      m: order.deliveryMethod,
      nt: order.buyerNotes?.slice(0, 300) ?? null,
    },
    pk: compactBranch(order.pickupBranch),
    ttl: order.productTitle.slice(0, 120),
    amt: order.totalCents,
    cur: order.paymentCurrency,
    amtv: order.totalVesCents,
  };
  if (params.purpose === 'SELLER_DROP_OFF') {
    data.dp = compactBranch(branch);
    data.tc = order.trackingCode ?? null;
  }

  const payload: QrPayload = {
    jti: tokenRow.jti,
    purpose: params.purpose,
    orderId: order.id,
    orderNumber: order.orderNumber,
    issuedTo: params.userId,
    iat: Math.floor(Date.now() / 1000),
    exp: Math.floor(tokenRow.expiresAt.getTime() / 1000),
    data,
  };

  const token = createQrToken(payload);
  const image = await QRCode.toDataURL(token, {
    errorCorrectionLevel: 'M',
    margin: 1,
    width: 640,
    color: { dark: '#0B1220', light: '#FFFFFF' },
  });

  return {
    orderId: order.id,
    orderNumber: order.orderNumber,
    purpose: params.purpose,
    branch,
    token,
    image,
    expiresAt: tokenRow.expiresAt,
    usedAt: tokenRow.usedAt,
  };
}

export interface ScannedQr {
  payload: QrPayload;
  tokenRow: {
    id: string;
    jti: string;
    orderId: string;
    purpose: QrPurpose;
    usedAt: Date | null;
    revokedAt: Date | null;
    expiresAt: Date;
  };
  order: Awaited<ReturnType<typeof loadOrderForScan>>;
}

function loadOrderForScan(orderId: string) {
  return prisma.order.findUniqueOrThrow({
    where: { id: orderId },
    include: {
      buyer: { select: { id: true, fullName: true, phone: true, email: true, kycStatus: true } },
      seller: { select: { id: true, fullName: true, phone: true } },
      product: { select: { id: true, title: true, condition: true } },
      pickupBranch: { include: { partner: { select: { id: true, userId: true } } } },
      dropoffBranch: { include: { partner: { select: { id: true, userId: true } } } },
      inspection: true,
      qrTokens: true,
      shipment: { include: { carrier: true } },
    },
  });
}

async function getPartner(userId: string) {
  const partner = await prisma.partnerProfile.findUnique({
    where: { userId },
    include: { branches: true },
  });
  if (!partner) throw forbidden('Perfil de aliado comercial no encontrado');
  if (partner.status !== 'ACTIVE') throw forbidden('Aliado comercial no activo');
  return partner;
}

export async function scanQr(params: {
  partnerUserId: string;
  token: string;
  expectedPurpose: QrPurpose;
  branchId?: string;
}): Promise<ScannedQr> {
  let payload: QrPayload;
  try {
    payload = verifyQrToken(params.token);
  } catch (error) {
    throw new AppError(
      error instanceof Error ? error.message : 'QR inválido',
      422,
      'INVALID_QR',
    );
  }
  if (payload.purpose !== params.expectedPurpose) {
    throw new AppError('El tipo de QR no corresponde a la operación', 422, 'WRONG_QR_TYPE');
  }
  const partner = await getPartner(params.partnerUserId);
  const order = await loadOrderForScan(payload.orderId);
  if (!order) throw notFound('Orden no encontrada');
  if (!SCANNABLE_STATUSES.includes(order.status)) {
    throw new AppError('La orden no admite escaneo en su estado actual', 409, 'INVALID_ORDER_STATE');
  }

  const branchId = params.branchId || partner.branches[0]?.id;
  if (!branchId || !partner.branches.some((b) => b.id === branchId)) {
    throw forbidden('La sucursal no pertenece a tu perfil de aliado');
  }
  const branch = partner.branches.find((b) => b.id === branchId)!;

  if (params.expectedPurpose === 'SELLER_DROP_OFF') {
    if (order.dropoffBranchId !== branch.id) {
      throw forbidden('Esta orden fue dirigida a otra sucursal de despacho');
    }
    if (!['AWAITING_DROPOFF', 'ESCROW_HELD', 'IN_INSPECTION', 'INSPECTION_REJECTED'].includes(order.status)) {
      throw new AppError('La orden ya fue despachada o no está pendiente de inspección', 409, 'INVALID_ORDER_STATE');
    }
  } else {
    if (order.pickupBranchId !== branch.id) {
      throw forbidden('Esta orden debe retirarse en otra sucursal');
    }
    if (!['READY_FOR_PICKUP', 'IN_TRANSIT', 'DISPUTED', 'INSPECTION_REJECTED'].includes(order.status)) {
      throw new AppError('La orden aún no está lista para retiro', 409, 'NOT_READY');
    }
  }

  const tokenRow = await prisma.qrToken.findUnique({ where: { jti: payload.jti } });
  if (!tokenRow) throw notFound('QR no registrado');
  if (tokenRow.usedAt) throw new AppError('Este QR ya fue utilizado', 409, 'QR_ALREADY_USED');
  if (tokenRow.revokedAt) throw new AppError('Este QR fue revocado', 409, 'QR_REVOKED');
  if (tokenRow.expiresAt.getTime() < Date.now()) {
    throw new AppError('Este QR expiró; solicita uno nuevo', 409, 'QR_EXPIRED');
  }
  if (tokenRow.orderId !== order.id) throw new AppError('QR inconsistente', 409, 'QR_MISMATCH');
  const expectedIssuer =
    params.expectedPurpose === 'BUYER_PICKUP' ? order.buyerId : order.sellerId;
  if (tokenRow.issuedToUserId !== expectedIssuer) {
    throw new AppError('El QR no fue emitido para el titular de esta orden', 409, 'QR_ISSUER_MISMATCH');
  }

  return {
    payload,
    tokenRow: {
      id: tokenRow.id,
      jti: tokenRow.jti,
      orderId: tokenRow.orderId,
      purpose: tokenRow.purpose,
      usedAt: tokenRow.usedAt,
      revokedAt: tokenRow.revokedAt,
      expiresAt: tokenRow.expiresAt,
    },
    order,
  };
}

export async function consumeQr(tx: TxClient, qrId: string, usedByUserId: string) {
  const result = await tx.qrToken.updateMany({
    where: { id: qrId, usedAt: null, revokedAt: null },
    data: { usedAt: new Date(), usedByUserId },
  });
  if (result.count !== 1) {
    throw new AppError('El QR ya fue utilizado o revocado', 409, 'QR_ALREADY_USED');
  }
}

export async function revokeOrderQr(orderId: string, purpose?: QrPurpose) {
  await prisma.qrToken.updateMany({
    where: { orderId, ...(purpose ? { purpose } : {}), usedAt: null, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}
