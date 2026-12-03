import type { Prisma } from '@prisma/client';
import type { TxClient } from './walletService';

/** Restaura inventario y reactiva el producto si había quedado SOLD. */
export async function restoreProductStock(
  tx: TxClient,
  productId: string,
  quantity: number,
): Promise<void> {
  const product = await tx.product.update({
    where: { id: productId },
    data: { stock: { increment: quantity } },
  });
  if (product.status === 'SOLD') {
    await tx.product.update({ where: { id: productId }, data: { status: 'ACTIVE' } });
  }
}

/** Marca SOLD cuando el inventario llega a cero tras una compra. */
export async function markSoldIfEmpty(tx: TxClient, productId: string): Promise<void> {
  const product = await tx.product.findUnique({ where: { id: productId } });
  if (product && product.stock <= 0 && product.status === 'ACTIVE') {
    await tx.product.update({ where: { id: productId }, data: { status: 'SOLD' } });
  }
}
