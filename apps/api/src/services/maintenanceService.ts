import { prisma } from '../lib/prisma';
import { logger } from '../lib/logger';
import { getNumericSetting } from './settingsService';
import { refundEscrow, refundVesEscrow, withSerializableRetry } from './walletService';
import { restoreProductStock } from './inventoryService';
import { notify } from './notificationService';
import { writeAudit } from './auditService';
import { getCurrentRate } from './exchangeRateService';

let timer: NodeJS.Timeout | null = null;
let running = false;

/**
 * Cancela órdenes que nunca fueron despachadas dentro del plazo configurado y
 * devuelve los fondos. El update condicional evita dobles ejecuciones entre
 * réplicas. Se ejecuta cada 10 minutos.
 */
export async function autoCancelStaleOrders(): Promise<number> {
  if (running) return 0;
  running = true;
  try {
    const hours = await getNumericSetting('order_auto_cancel_hours');
    const cutoff = new Date(Date.now() - hours * 3600_000);
    const stale = await prisma.order.findMany({
      where: {
        status: { in: ['ESCROW_HELD', 'AWAITING_DROPOFF'] },
        escrowStatus: 'HELD',
        createdAt: { lt: cutoff },
      },
      select: {
        id: true,
        orderNumber: true,
        buyerId: true,
        sellerId: true,
        productId: true,
        quantity: true,
        totalCents: true,
        paymentCurrency: true,
        totalVesCents: true,
        exchangeRate: true,
        buyerWithdrawableSpentCents: true,
        buyerVesWithdrawableSpentCents: true,
        status: true,
      },
      take: 50,
    });
    let cancelled = 0;
    for (const order of stale) {
      try {
        await withSerializableRetry(async (tx) => {
          const changed = await tx.order.updateMany({
            where: { id: order.id, escrowStatus: 'HELD', status: order.status },
            data: {
              status: 'REFUNDED',
              escrowStatus: 'REFUNDED',
              refundedAt: new Date(),
              cancelReason: `Autocancelación por inactividad (${hours} h)`,
            },
          });
          if (changed.count !== 1) return;
          await refundEscrow(tx, {
            userId: order.buyerId,
            amountCents: order.totalCents,
            orderId: order.id,
            orderNumber: order.orderNumber,
            reason: 'Autocancelación por inactividad',
            withdrawableRestoreCents: order.buyerWithdrawableSpentCents,
          });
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
              note: `Autocancelación por inactividad (${hours} h)`,
            },
          });
          await notify(
            order.buyerId,
            {
              type: 'ORDER_AUTO_CANCELLED',
              title: 'Orden autocancelada',
              body: `La orden ${order.orderNumber} no fue despachada a tiempo y fue reembolsada.`,
              data: { orderId: order.id },
            },
            tx,
          );
          await notify(
            order.sellerId,
            {
              type: 'ORDER_AUTO_CANCELLED',
              title: 'Orden autocancelada por inactividad',
              body: `La orden ${order.orderNumber} superó el plazo de despacho y fue reembolsada.`,
              data: { orderId: order.id },
            },
            tx,
          );
          await writeAudit(
            {
              actorId: null,
              actorRole: 'SYSTEM',
              action: 'ORDER_AUTO_CANCEL',
              entityType: 'Order',
              entityId: order.id,
              after: { status: 'REFUNDED', totalCents: order.totalCents, hours },
            },
            tx,
          );
          cancelled += 1;
        });
      } catch (error) {
        logger.warn({ err: error, orderId: order.id }, 'No se pudo autocancelar la orden');
      }
    }
    if (cancelled > 0) logger.info({ cancelled }, 'Órdenes autocanceladas por inactividad');
    return cancelled;
  } catch (error) {
    logger.warn({ err: error }, 'Error en job de autocancelación');
    return 0;
  } finally {
    running = false;
  }
}

export function startMaintenanceJobs() {
  if (process.env.DISABLE_MAINTENANCE_JOBS === 'true') return;
  timer = setInterval(() => {
    void autoCancelStaleOrders();
  }, 10 * 60_000);
  setTimeout(() => {
    void getCurrentRate().catch((error) => logger.warn({ err: error }, 'No se pudo cargar tasa BCV inicial'));
  }, 8_000).unref();
  setInterval(() => {
    void getCurrentRate().catch((error) =>
      logger.warn({ err: error }, 'No se pudo actualizar tasa BCV'),
    );
  }, 6 * 3600_000).unref();
  timer.unref();
  setTimeout(() => void autoCancelStaleOrders(), 45_000).unref();
  logger.info('Jobs de mantenimiento iniciados (autocancelación de órdenes)');
}

export function stopMaintenanceJobs() {
  if (timer) clearInterval(timer);
  timer = null;
}
