import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { getNumericSetting } from './settingsService';
import { AppError } from '../lib/errors';
import {
  convertUsdCentsToVesCents,
  convertVesCentsToUsdCents,
  getCurrentRate,
} from './exchangeRateService';

export interface FeeResult {
  feeBps: number;
  feeCents: number;
  netCents: number;
  usdEquivalentCents?: number;
  exchangeRate?: number;
  currency?: 'USD' | 'VES';
}

export function calculateDepositFee(amountCents: number, feeBps: number): FeeResult {
  if (!Number.isInteger(amountCents) || amountCents <= 0) {
    throw new AppError('Monto inválido', 422, 'INVALID_AMOUNT');
  }
  if (!Number.isInteger(feeBps) || feeBps < 0 || feeBps > 1000) {
    throw new AppError('Porcentaje de fee inválido', 422, 'INVALID_FEE');
  }
  const feeCents = Math.ceil((amountCents * feeBps) / 10000);
  const netCents = amountCents - feeCents;
  if (netCents <= 0) throw new AppError('El fee supera el monto del depósito', 422, 'FEE_TOO_HIGH');
  return { feeBps, feeCents, netCents };
}

/**
 * Selecciona la banda escalonada activa. Si no hay bandas configuradas usa una
 * interpolación lineal entre el fee mínimo y máximo (0.15% - 0.30%).
 */
export async function resolveDepositFeeBps(amountCents: number): Promise<number> {
  const tiers = await prisma.depositFeeTier.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'asc' }, { minAmountCents: 'asc' }],
  });
  const minBps = await getNumericSetting('deposit_fee_min_bps');
  const maxBps = await getNumericSetting('deposit_fee_max_bps');
  const lowerBound = Math.max(1, Math.min(minBps, maxBps));
  const upperBound = Math.max(minBps, maxBps);

  if (tiers.length > 0) {
    const tier = tiers.find(
      (t) =>
        amountCents >= t.minAmountCents &&
        (t.maxAmountCents === null || amountCents <= t.maxAmountCents),
    );
    if (tier) return Math.min(upperBound, Math.max(lowerBound, tier.feeBps));
    const last = tiers[tiers.length - 1];
    if (last) return Math.min(upperBound, Math.max(lowerBound, last.feeBps));
  }

  // Fallback determinista: montos bajos pagan el máximo, montos altos el mínimo.
  const LOW = 10_000; // $100
  const HIGH = 200_000; // $2,000
  if (amountCents <= LOW) return upperBound;
  if (amountCents >= HIGH) return lowerBound;
  const ratio = (amountCents - LOW) / (HIGH - LOW);
  return Math.round(upperBound - ratio * (upperBound - lowerBound));
}

export async function computeDepositQuote(
  amountCents: number,
  currency: 'USD' | 'VES' = 'USD',
): Promise<FeeResult> {
  const minDeposit = await getNumericSetting('min_deposit_cents');
  if (currency === 'VES') {
    const currentRate = await getCurrentRate();
    const usdEquivalentCents = convertVesCentsToUsdCents(amountCents, currentRate.rate);
    if (usdEquivalentCents < minDeposit) {
      throw new AppError(
        `El depósito mínimo equivale a $${(minDeposit / 100).toFixed(2)} (Bs. ${((minDeposit * currentRate.rate) / 100).toFixed(2)} a la tasa actual)`,
        422,
        'BELOW_MIN_DEPOSIT',
      );
    }
    const feeBps = await resolveDepositFeeBps(usdEquivalentCents);
    const feeResult = calculateDepositFee(amountCents, feeBps);
    return {
      ...feeResult,
      usdEquivalentCents,
      exchangeRate: currentRate.rate,
      currency: 'VES',
    };
  }
  if (amountCents < minDeposit) {
    throw new AppError(
      `El depósito mínimo es de $${(minDeposit / 100).toFixed(2)}`,
      422,
      'BELOW_MIN_DEPOSIT',
    );
  }
  const feeBps = await resolveDepositFeeBps(amountCents);
  return { ...calculateDepositFee(amountCents, feeBps), usdEquivalentCents: amountCents, currency: 'USD' };
}

export async function resolveCommissionBps(userId: string): Promise<number> {
  const seller = await prisma.sellerProfile.findUnique({
    where: { userId },
    include: { level: true },
  });
  if (seller?.level?.isActive) return seller.level.commissionBps;
  return getNumericSetting('default_seller_commission_bps');
}

export function calculateOrderAmounts(
  unitPriceCents: number,
  quantity: number,
  shippingCents: number,
  commissionBps: number,
) {
  const subtotalCents = unitPriceCents * quantity;
  const platformFeeCents = Math.round((subtotalCents * commissionBps) / 10000);
  const sellerNetCents = subtotalCents - platformFeeCents;
  const totalCents = subtotalCents + shippingCents;
  return {
    subtotalCents,
    shippingCents,
    platformFeeCents,
    sellerNetCents,
    totalCents,
    commissionBps,
  };
}

/**
 * Equivalencia congelada al momento de la compra. Los montos en Bs se
 * almacenan en centavos de VES y no se recalculan si la tasa BCV cambia.
 */
export function calculateOrderAmountsVes(
  usdAmounts: ReturnType<typeof calculateOrderAmounts>,
  exchangeRate: number,
) {
  const subtotalVesCents = convertUsdCentsToVesCents(usdAmounts.subtotalCents, exchangeRate);
  const platformFeeVesCents = convertUsdCentsToVesCents(
    usdAmounts.platformFeeCents,
    exchangeRate,
  );
  const sellerNetVesCents = subtotalVesCents - platformFeeVesCents;
  const shippingVesCents = convertUsdCentsToVesCents(usdAmounts.shippingCents, exchangeRate);
  const totalVesCents = subtotalVesCents + shippingVesCents;
  return {
    subtotalVesCents,
    platformFeeVesCents,
    sellerNetVesCents,
    shippingVesCents,
    totalVesCents,
  };
}

/**
 * Sube al vendedor al mejor nivel activo cuyos umbrales cumple. No baja de nivel
 * automáticamente para no castigar retroactivamente, salvo que un admin lo haga.
 */
export async function recalculateSellerLevel(userId: string): Promise<string | null> {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId } });
  if (!seller) return null;
  const levels = await prisma.sellerLevel.findMany({
    where: { isActive: true },
    orderBy: [{ sortOrder: 'desc' }, { commissionBps: 'asc' }],
  });
  const eligible = levels.find(
    (level) =>
      seller.salesVolumeCents >= level.minVolumeCents &&
      seller.ratingAvg >= level.minRating &&
      seller.completedOrders >= level.minCompletedOrders,
  );
  if (!eligible) return seller.levelId;
  if (seller.levelId === eligible.id) return eligible.id;
  await prisma.sellerProfile.update({
    where: { userId },
    data: { levelId: eligible.id },
  });
  return eligible.id;
}

export function commissionRange() {
  return {
    minBps: env.DEPOSIT_FEE_MIN_BPS,
    maxBps: env.DEPOSIT_FEE_MAX_BPS,
  };
}
