import type { OrderStatus, Role } from '@prisma/client';
import { AppError } from '../lib/errors';

export const ORDER_TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  PENDING_PAYMENT: ['ESCROW_HELD', 'CANCELLED'],
  ESCROW_HELD: ['AWAITING_DROPOFF', 'CANCELLED', 'REFUNDED', 'DISPUTED'],
  AWAITING_DROPOFF: ['IN_INSPECTION', 'CANCELLED', 'REFUNDED', 'DISPUTED'],
  IN_INSPECTION: ['IN_TRANSIT', 'READY_FOR_PICKUP', 'INSPECTION_REJECTED', 'REFUNDED'],
  INSPECTION_REJECTED: ['DISPUTED', 'REFUNDED', 'COMPLETED'],
  IN_TRANSIT: ['READY_FOR_PICKUP', 'DISPUTED'],
  READY_FOR_PICKUP: ['COMPLETED', 'DISPUTED'],
  COMPLETED: [],
  DISPUTED: ['REFUNDED', 'COMPLETED'],
  CANCELLED: [],
  REFUNDED: [],
};

export function assertTransition(from: OrderStatus, to: OrderStatus) {
  if (from === to) return;
  if (!ORDER_TRANSITIONS[from]?.includes(to)) {
    throw new AppError(
      `Transición de orden no permitida: ${from} → ${to}`,
      409,
      'INVALID_ORDER_TRANSITION',
    );
  }
}

export const STATUS_LABELS: Record<OrderStatus, string> = {
  PENDING_PAYMENT: 'Pendiente de pago',
  ESCROW_HELD: 'Pago en custodia',
  AWAITING_DROPOFF: 'Esperando despacho',
  IN_INSPECTION: 'En inspección',
  INSPECTION_REJECTED: 'Inspección rechazada',
  IN_TRANSIT: 'En tránsito',
  READY_FOR_PICKUP: 'Listo para retiro',
  COMPLETED: 'Completada',
  DISPUTED: 'En disputa',
  CANCELLED: 'Cancelada',
  REFUNDED: 'Reembolsada',
};

export function canCancel(status: OrderStatus, role: Role): boolean {
  if (role === 'MASTER' || role === 'SUBADMIN') return true;
  return status === 'ESCROW_HELD' || status === 'AWAITING_DROPOFF';
}
