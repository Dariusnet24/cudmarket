import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import { prisma } from '../lib/prisma';
import { AppError, conflict } from '../lib/errors';
import { logger } from '../lib/logger';

export interface WalletBalances {
  availableCents: number;
  escrowCents: number;
  pendingCents: number;
  withdrawableCents: number;
}

export type TxClient = Prisma.TransactionClient;

export function isRetryableTransactionError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return error.code === 'P2034' || error.code === 'P2028';
  }
  return false;
}

export async function withSerializableRetry<T>(
  fn: (tx: TxClient) => Promise<T>,
  attempts = 4,
): Promise<T> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await prisma.$transaction(fn, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 20_000,
      });
    } catch (error) {
      lastError = error;
      if (!isRetryableTransactionError(error) || i === attempts - 1) throw error;
      await new Promise((resolve) => setTimeout(resolve, 40 * 2 ** i + Math.random() * 50));
    }
  }
  throw lastError;
}

export async function ensureWallet(tx: TxClient, userId: string) {
  return tx.wallet.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

interface LedgerInput {
  walletId: string;
  userId: string;
  type: Prisma.LedgerEntryCreateInput['type'];
  direction: Prisma.LedgerEntryCreateInput['direction'];
  amountCents: number;
  balances: WalletBalances;
  referenceType?: string;
  referenceId?: string;
  description: string;
  idempotencyKey: string;
  metadata?: Prisma.InputJsonValue;
}

export async function appendLedger(tx: TxClient, input: LedgerInput) {
  const existing = await tx.ledgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return existing;
  return tx.ledgerEntry.create({
    data: {
      walletId: input.walletId,
      userId: input.userId,
      type: input.type,
      direction: input.direction,
      amountCents: input.amountCents,
      availableAfterCents: input.balances.availableCents,
      escrowAfterCents: input.balances.escrowCents,
      pendingAfterCents: input.balances.pendingCents,
      withdrawableAfterCents: input.balances.withdrawableCents,
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
    },
  });
}

export async function platformEntry(
  tx: TxClient,
  input: {
    type: string;
    direction: 'CREDIT' | 'DEBIT';
    amountCents: number;
    currency?: 'USD' | 'VES';
    referenceType?: string;
    referenceId?: string;
    description: string;
    idempotencyKey: string;
    metadata?: Prisma.InputJsonValue;
  },
) {
  const existing = await tx.platformLedgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return existing;
  return tx.platformLedgerEntry.create({
    data: {
      type: input.type,
      direction: input.direction,
      amountCents: input.amountCents,
      currency: input.currency ?? 'USD',
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
    },
  });
}

/** Retiene fondos del comprador en escrow y reduce el saldo retirable si aplica. */
export async function holdEscrow(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    orderId: string;
    orderNumber: string;
  },
) {
  await ensureWallet(tx, params.userId);
  const before = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  const nonWithdrawable = Math.max(0, before.availableCents - before.withdrawableCents);
  const withdrawableSpentCents = Math.max(0, params.amountCents - nonWithdrawable);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "availableCents" = "availableCents" - ${params.amountCents},
        "withdrawableCents" = GREATEST(
          0,
          "withdrawableCents" - GREATEST(0, ${params.amountCents} - ("availableCents" - "withdrawableCents"))
        ),
        "escrowCents" = "escrowCents" + ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "availableCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) {
    throw conflict('Saldo disponible insuficiente para cubrir la orden');
  }
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ESCROW_HOLD',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    balances,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Custodia de orden ${params.orderNumber}`,
    idempotencyKey: `escrow-hold:${params.orderId}`,
  });
  return { ...balances, withdrawableSpentCents };
}

/** Devuelve fondos retenidos al comprador (cancelación o reembolso). */
export async function refundEscrow(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    orderId: string;
    orderNumber: string;
    reason: string;
    withdrawableRestoreCents?: number;
  },
) {
  const restoreWithdrawable = Math.max(0, params.withdrawableRestoreCents ?? 0);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "availableCents" = "availableCents" + ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" + ${restoreWithdrawable},
        "escrowCents" = "escrowCents" - ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "escrowCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No hay fondos en custodia suficientes para reembolsar');
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ESCROW_REFUND',
    direction: 'CREDIT',
    amountCents: params.amountCents,
    balances,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Reembolso orden ${params.orderNumber}: ${params.reason}`.slice(0, 300),
    idempotencyKey: `escrow-refund:${params.orderId}`,
  });
  return balances;
}

/**
 * Libera el escrow: sellerNet al vendedor (retirable), comisión y envío quedan
 * registrados en la contabilidad de la plataforma.
 */
export async function releaseEscrow(
  tx: TxClient,
  params: {
    buyerId: string;
    sellerId: string;
    totalCents: number;
    sellerNetCents: number;
    platformFeeCents: number;
    shippingCents: number;
    orderId: string;
    orderNumber: string;
  },
) {
  const buyerRows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "escrowCents" = "escrowCents" - ${params.totalCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.buyerId}::uuid
      AND "escrowCents" >= ${params.totalCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const buyerBalances = buyerRows[0];
  if (!buyerBalances) throw conflict('El escrow ya fue liberado o está inconsistente');

  await ensureWallet(tx, params.sellerId);
  const sellerRows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "availableCents" = "availableCents" + ${params.sellerNetCents},
        "withdrawableCents" = "withdrawableCents" + ${params.sellerNetCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.sellerId}::uuid
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const sellerBalances = sellerRows[0];
  if (!sellerBalances) throw conflict('No se pudo acreditar al vendedor');

  const buyerWallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.buyerId } });
  const sellerWallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.sellerId } });

  await appendLedger(tx, {
    walletId: buyerWallet.id,
    userId: params.buyerId,
    type: 'ESCROW_RELEASE',
    direction: 'DEBIT',
    amountCents: params.totalCents,
    balances: buyerBalances,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Liberación de custodia orden ${params.orderNumber}`,
    idempotencyKey: `escrow-release-buyer:${params.orderId}`,
  });
  await appendLedger(tx, {
    walletId: sellerWallet.id,
    userId: params.sellerId,
    type: 'SALE_EARNING',
    direction: 'CREDIT',
    amountCents: params.sellerNetCents,
    balances: sellerBalances,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Venta completada orden ${params.orderNumber}`,
    idempotencyKey: `sale-earning:${params.orderId}`,
  });
  if (params.platformFeeCents > 0) {
    await platformEntry(tx, {
      type: 'PLATFORM_COMMISSION',
      direction: 'CREDIT',
      amountCents: params.platformFeeCents,
      referenceType: 'ORDER',
      referenceId: params.orderId,
      description: `Comisión orden ${params.orderNumber}`,
      idempotencyKey: `platform-commission:${params.orderId}`,
    });
  }
  if (params.shippingCents > 0) {
    await platformEntry(tx, {
      type: 'SHIPPING_COLLECTED',
      direction: 'CREDIT',
      amountCents: params.shippingCents,
      referenceType: 'ORDER',
      referenceId: params.orderId,
      description: `Flete cobrado orden ${params.orderNumber}`,
      idempotencyKey: `platform-shipping:${params.orderId}`,
    });
  }
  return { buyerBalances, sellerBalances };
}

export async function creditDeposit(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    feeCents: number;
    netCents: number;
    depositId: string;
  },
) {
  await ensureWallet(tx, params.userId);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "availableCents" = "availableCents" + ${params.netCents},
        "totalDepositedCents" = "totalDepositedCents" + ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No se pudo acreditar el depósito');
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'DEPOSIT_CREDIT',
    direction: 'CREDIT',
    amountCents: params.netCents,
    balances,
    referenceType: 'DEPOSIT',
    referenceId: params.depositId,
    description: 'Depósito aprobado (neto de fee)',
    idempotencyKey: `deposit-credit:${params.depositId}`,
  });
  if (params.feeCents > 0) {
    await platformEntry(tx, {
      type: 'DEPOSIT_FEE',
      direction: 'CREDIT',
      amountCents: params.feeCents,
      referenceType: 'DEPOSIT',
      referenceId: params.depositId,
      description: 'Fee de depósito aprobado',
      idempotencyKey: `platform-deposit-fee:${params.depositId}`,
    });
  }
  return balances;
}

export async function adjustmentCredit(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    referenceId: string;
    idempotencyKey?: string;
    description: string;
    withdrawable: boolean;
  },
) {
  await ensureWallet(tx, params.userId);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "availableCents" = "availableCents" + ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" + ${params.withdrawable ? params.amountCents : 0},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No se pudo acreditar el ajuste');
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  const idempotencyKey = params.idempotencyKey ?? `adjustment-credit:${params.referenceId}`;
  await appendLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ADJUSTMENT_CREDIT',
    direction: 'CREDIT',
    amountCents: params.amountCents,
    balances,
    referenceType: 'ADJUSTMENT',
    referenceId: params.referenceId,
    description: params.description.slice(0, 300),
    idempotencyKey,
  });
  await platformEntry(tx, {
    type: 'ADJUSTMENT_CREDIT',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    referenceType: 'ADJUSTMENT',
    referenceId: params.referenceId,
    description: `Crédito manual a usuario: ${params.description}`.slice(0, 300),
    idempotencyKey: `platform-${idempotencyKey}`,
  });
  return balances;
}

export async function reserveWithdrawal(
  tx: TxClient,
  params: { userId: string; amountCents: number; withdrawalId: string },
) {
  await ensureWallet(tx, params.userId);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "availableCents" = "availableCents" - ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" - ${params.amountCents},
        "pendingCents" = "pendingCents" + ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "availableCents" >= ${params.amountCents}
      AND "withdrawableCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) {
    throw conflict(
      'Solo puedes retirar saldo proveniente de ventas completadas o créditos verificados por un administrador',
    );
  }
  const updatedWallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendLedger(tx, {
    walletId: updatedWallet.id,
    userId: params.userId,
    type: 'WITHDRAWAL_DEBIT',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    balances,
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: 'Solicitud de retiro (fondos reservados)',
    idempotencyKey: `withdrawal-reserve:${params.withdrawalId}`,
  });
  return balances;
}

export async function releaseWithdrawalReservation(
  tx: TxClient,
  params: { userId: string; amountCents: number; withdrawalId: string; reason: string },
) {
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "Wallet"
    SET "availableCents" = "availableCents" + ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" + ${params.amountCents},
        "pendingCents" = "pendingCents" - ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "pendingCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No hay reserva pendiente para liberar');
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ADJUSTMENT_CREDIT',
    direction: 'CREDIT',
    amountCents: params.amountCents,
    balances,
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: `Retiro rechazado/cancelado: ${params.reason}`.slice(0, 300),
    idempotencyKey: `withdrawal-release:${params.withdrawalId}`,
  });
  return balances;
}

export async function settleWithdrawal(
  tx: TxClient,
  params: { userId: string; amountCents: number; withdrawalId: string },
) {
  const wallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  if (wallet.pendingCents < params.amountCents) {
    throw conflict('Reserva pendiente insuficiente');
  }
  await tx.wallet.update({
    where: { userId: params.userId },
    data: {
      pendingCents: { decrement: params.amountCents },
      totalWithdrawnCents: { increment: params.amountCents },
      version: { increment: 1 },
    },
  });
  const updatedWallet = await tx.wallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendLedger(tx, {
    walletId: updatedWallet.id,
    userId: params.userId,
    type: 'WITHDRAWAL_DEBIT',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    balances: {
      availableCents: updatedWallet.availableCents,
      escrowCents: updatedWallet.escrowCents,
      pendingCents: updatedWallet.pendingCents,
      withdrawableCents: updatedWallet.withdrawableCents,
    },
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: 'Retiro pagado; reserva liquidada',
    idempotencyKey: `withdrawal-settle:${params.withdrawalId}`,
  });
  await platformEntry(tx, {
    type: 'WITHDRAWAL_PAID',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: 'Retiro pagado al usuario',
    idempotencyKey: `platform-withdrawal-paid:${params.withdrawalId}`,
  });
  return updatedWallet;
}

// ----------------------------- WALLET VES ---------------------------------

export async function ensureVesWallet(tx: TxClient, userId: string) {
  return tx.vesWallet.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

interface VesLedgerInput {
  walletId: string;
  userId: string;
  type: Prisma.VesLedgerEntryCreateInput['type'];
  direction: Prisma.VesLedgerEntryCreateInput['direction'];
  amountCents: number;
  balances: WalletBalances;
  exchangeRate?: number;
  referenceType?: string;
  referenceId?: string;
  description: string;
  idempotencyKey: string;
  metadata?: Prisma.InputJsonValue;
}

export async function appendVesLedger(tx: TxClient, input: VesLedgerInput) {
  const existing = await tx.vesLedgerEntry.findUnique({
    where: { idempotencyKey: input.idempotencyKey },
  });
  if (existing) return existing;
  return tx.vesLedgerEntry.create({
    data: {
      walletId: input.walletId,
      userId: input.userId,
      type: input.type,
      direction: input.direction,
      amountCents: input.amountCents,
      availableAfterCents: input.balances.availableCents,
      escrowAfterCents: input.balances.escrowCents,
      pendingAfterCents: input.balances.pendingCents,
      withdrawableAfterCents: input.balances.withdrawableCents,
      exchangeRate:
        input.exchangeRate === undefined
          ? undefined
          : new Prisma.Decimal(input.exchangeRate.toFixed(4)),
      referenceType: input.referenceType,
      referenceId: input.referenceId,
      description: input.description,
      idempotencyKey: input.idempotencyKey,
      metadata: input.metadata,
    },
  });
}

export async function holdVesEscrow(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    orderId: string;
    orderNumber: string;
    exchangeRate: number;
  },
) {
  await ensureVesWallet(tx, params.userId);
  const before = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  const nonWithdrawable = Math.max(0, before.availableCents - before.withdrawableCents);
  const withdrawableSpentCents = Math.max(0, params.amountCents - nonWithdrawable);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "availableCents" = "availableCents" - ${params.amountCents},
        "withdrawableCents" = GREATEST(
          0,
          "withdrawableCents" - GREATEST(0, ${params.amountCents} - ("availableCents" - "withdrawableCents"))
        ),
        "escrowCents" = "escrowCents" + ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "availableCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('Saldo disponible en bolívares insuficiente para cubrir la orden');
  const wallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendVesLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ESCROW_HOLD',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    balances,
    exchangeRate: params.exchangeRate,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Custodia de orden ${params.orderNumber}`,
    idempotencyKey: `ves-escrow-hold:${params.orderId}`,
  });
  return { ...balances, withdrawableSpentCents };
}

export async function refundVesEscrow(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    orderId: string;
    orderNumber: string;
    reason: string;
    withdrawableRestoreCents?: number;
    exchangeRate?: number;
  },
) {
  const restoreWithdrawable = Math.max(0, params.withdrawableRestoreCents ?? 0);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "availableCents" = "availableCents" + ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" + ${restoreWithdrawable},
        "escrowCents" = "escrowCents" - ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "escrowCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No hay fondos en custodia suficientes para reembolsar en bolívares');
  const wallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendVesLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ESCROW_REFUND',
    direction: 'CREDIT',
    amountCents: params.amountCents,
    balances,
    exchangeRate: params.exchangeRate,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Reembolso orden ${params.orderNumber}: ${params.reason}`.slice(0, 300),
    idempotencyKey: `ves-escrow-refund:${params.orderId}`,
  });
  return balances;
}

export async function releaseVesEscrow(
  tx: TxClient,
  params: {
    buyerId: string;
    sellerId: string;
    totalVesCents: number;
    sellerNetVesCents: number;
    platformFeeVesCents: number;
    shippingVesCents: number;
    orderId: string;
    orderNumber: string;
    exchangeRate: number;
  },
) {
  const buyerRows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "escrowCents" = "escrowCents" - ${params.totalVesCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.buyerId}::uuid
      AND "escrowCents" >= ${params.totalVesCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const buyerBalances = buyerRows[0];
  if (!buyerBalances) throw conflict('El escrow en bolívares ya fue liberado o está inconsistente');

  await ensureVesWallet(tx, params.sellerId);
  const sellerRows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "availableCents" = "availableCents" + ${params.sellerNetVesCents},
        "withdrawableCents" = "withdrawableCents" + ${params.sellerNetVesCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.sellerId}::uuid
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const sellerBalances = sellerRows[0];
  if (!sellerBalances) throw conflict('No se pudo acreditar al vendedor en bolívares');

  const buyerWallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.buyerId } });
  const sellerWallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.sellerId } });
  await appendVesLedger(tx, {
    walletId: buyerWallet.id,
    userId: params.buyerId,
    type: 'ESCROW_RELEASE',
    direction: 'DEBIT',
    amountCents: params.totalVesCents,
    balances: buyerBalances,
    exchangeRate: params.exchangeRate,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Liberación de custodia orden ${params.orderNumber}`,
    idempotencyKey: `ves-escrow-release-buyer:${params.orderId}`,
  });
  await appendVesLedger(tx, {
    walletId: sellerWallet.id,
    userId: params.sellerId,
    type: 'SALE_EARNING',
    direction: 'CREDIT',
    amountCents: params.sellerNetVesCents,
    balances: sellerBalances,
    exchangeRate: params.exchangeRate,
    referenceType: 'ORDER',
    referenceId: params.orderId,
    description: `Venta completada orden ${params.orderNumber}`,
    idempotencyKey: `ves-sale-earning:${params.orderId}`,
  });
  if (params.platformFeeVesCents > 0) {
    await platformEntry(tx, {
      type: 'PLATFORM_COMMISSION',
      direction: 'CREDIT',
      currency: 'VES',
      amountCents: params.platformFeeVesCents,
      referenceType: 'ORDER',
      referenceId: params.orderId,
      description: `Comisión orden ${params.orderNumber}`,
      idempotencyKey: `ves-platform-commission:${params.orderId}`,
    });
  }
  if (params.shippingVesCents > 0) {
    await platformEntry(tx, {
      type: 'SHIPPING_COLLECTED',
      direction: 'CREDIT',
      currency: 'VES',
      amountCents: params.shippingVesCents,
      referenceType: 'ORDER',
      referenceId: params.orderId,
      description: `Flete cobrado orden ${params.orderNumber}`,
      idempotencyKey: `ves-platform-shipping:${params.orderId}`,
    });
  }
  return { buyerBalances, sellerBalances };
}

export async function creditVesDeposit(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    feeCents: number;
    netCents: number;
    depositId: string;
    exchangeRate: number;
  },
) {
  await ensureVesWallet(tx, params.userId);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "availableCents" = "availableCents" + ${params.netCents},
        "totalDepositedCents" = "totalDepositedCents" + ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No se pudo acreditar el depósito en bolívares');
  const wallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendVesLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'DEPOSIT_CREDIT',
    direction: 'CREDIT',
    amountCents: params.netCents,
    balances,
    exchangeRate: params.exchangeRate,
    referenceType: 'DEPOSIT',
    referenceId: params.depositId,
    description: 'Depósito en bolívares aprobado (neto de fee)',
    idempotencyKey: `ves-deposit-credit:${params.depositId}`,
  });
  if (params.feeCents > 0) {
    await platformEntry(tx, {
      type: 'DEPOSIT_FEE',
      direction: 'CREDIT',
      currency: 'VES',
      amountCents: params.feeCents,
      referenceType: 'DEPOSIT',
      referenceId: params.depositId,
      description: 'Fee de depósito en bolívares aprobado',
      idempotencyKey: `ves-platform-deposit-fee:${params.depositId}`,
    });
  }
  return balances;
}

export async function adjustmentVesCredit(
  tx: TxClient,
  params: {
    userId: string;
    amountCents: number;
    referenceId: string;
    idempotencyKey?: string;
    description: string;
    withdrawable: boolean;
    exchangeRate?: number;
  },
) {
  await ensureVesWallet(tx, params.userId);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "availableCents" = "availableCents" + ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" + ${params.withdrawable ? params.amountCents : 0},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No se pudo acreditar el ajuste en bolívares');
  const wallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  const idempotencyKey = params.idempotencyKey ?? `ves-adjustment-credit:${params.referenceId}`;
  await appendVesLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ADJUSTMENT_CREDIT',
    direction: 'CREDIT',
    amountCents: params.amountCents,
    balances,
    exchangeRate: params.exchangeRate,
    referenceType: 'ADJUSTMENT',
    referenceId: params.referenceId,
    description: params.description.slice(0, 300),
    idempotencyKey,
  });
  await platformEntry(tx, {
    type: 'ADJUSTMENT_CREDIT',
    direction: 'DEBIT',
    currency: 'VES',
    amountCents: params.amountCents,
    referenceType: 'ADJUSTMENT',
    referenceId: params.referenceId,
    description: `Crédito manual en Bs a usuario: ${params.description}`.slice(0, 300),
    idempotencyKey: `ves-platform-${idempotencyKey}`,
  });
  return balances;
}

export async function reserveVesWithdrawal(
  tx: TxClient,
  params: { userId: string; amountCents: number; withdrawalId: string; exchangeRate?: number },
) {
  await ensureVesWallet(tx, params.userId);
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "availableCents" = "availableCents" - ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" - ${params.amountCents},
        "pendingCents" = "pendingCents" + ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "availableCents" >= ${params.amountCents}
      AND "withdrawableCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) {
    throw conflict(
      'Solo puedes retirar bolívares provenientes de ventas completadas o créditos verificados por un administrador',
    );
  }
  const wallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendVesLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'WITHDRAWAL_DEBIT',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    balances,
    exchangeRate: params.exchangeRate,
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: 'Solicitud de retiro en Bs (fondos reservados)',
    idempotencyKey: `ves-withdrawal-reserve:${params.withdrawalId}`,
  });
  return balances;
}

export async function releaseVesWithdrawalReservation(
  tx: TxClient,
  params: { userId: string; amountCents: number; withdrawalId: string; reason: string },
) {
  const rows = await tx.$queryRaw<WalletBalances[]>`
    UPDATE "VesWallet"
    SET "availableCents" = "availableCents" + ${params.amountCents},
        "withdrawableCents" = "withdrawableCents" + ${params.amountCents},
        "pendingCents" = "pendingCents" - ${params.amountCents},
        "version" = "version" + 1,
        "updatedAt" = NOW()
    WHERE "userId" = ${params.userId}::uuid
      AND "pendingCents" >= ${params.amountCents}
    RETURNING "availableCents", "escrowCents", "pendingCents", "withdrawableCents"
  `;
  const balances = rows[0];
  if (!balances) throw conflict('No hay reserva pendiente en Bs para liberar');
  const wallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendVesLedger(tx, {
    walletId: wallet.id,
    userId: params.userId,
    type: 'ADJUSTMENT_CREDIT',
    direction: 'CREDIT',
    amountCents: params.amountCents,
    balances,
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: `Retiro en Bs rechazado/cancelado: ${params.reason}`.slice(0, 300),
    idempotencyKey: `ves-withdrawal-release:${params.withdrawalId}`,
  });
  return balances;
}

export async function settleVesWithdrawal(
  tx: TxClient,
  params: { userId: string; amountCents: number; withdrawalId: string; exchangeRate?: number },
) {
  const wallet = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  if (wallet.pendingCents < params.amountCents) {
    throw conflict('Reserva pendiente en Bs insuficiente');
  }
  await tx.vesWallet.update({
    where: { userId: params.userId },
    data: {
      pendingCents: { decrement: params.amountCents },
      totalWithdrawnCents: { increment: params.amountCents },
      version: { increment: 1 },
    },
  });
  const updated = await tx.vesWallet.findUniqueOrThrow({ where: { userId: params.userId } });
  await appendVesLedger(tx, {
    walletId: updated.id,
    userId: params.userId,
    type: 'WITHDRAWAL_DEBIT',
    direction: 'DEBIT',
    amountCents: params.amountCents,
    balances: updated,
    exchangeRate: params.exchangeRate,
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: 'Retiro en Bs pagado; reserva liquidada',
    idempotencyKey: `ves-withdrawal-settle:${params.withdrawalId}`,
  });
  await platformEntry(tx, {
    type: 'WITHDRAWAL_PAID',
    direction: 'DEBIT',
    currency: 'VES',
    amountCents: params.amountCents,
    referenceType: 'WITHDRAWAL',
    referenceId: params.withdrawalId,
    description: 'Retiro en bolívares pagado al usuario',
    idempotencyKey: `ves-platform-withdrawal-paid:${params.withdrawalId}`,
  });
  return updated;
}

export async function getVesWalletSummary(userId: string) {
  return prisma.vesWallet.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

export async function getWalletSummary(userId: string) {
  const wallet = await prisma.wallet.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
  return wallet;
}

export async function createIdempotencyKey(prefix: string): Promise<string> {
  return `${prefix}:${randomUUID()}`;
}

export function assertPositiveAmount(amount: number) {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new AppError('Monto inválido', 422, 'INVALID_AMOUNT');
  }
}

export function logWalletError(error: unknown, context: string) {
  logger.error({ err: error, context }, 'Wallet operation failed');
}
