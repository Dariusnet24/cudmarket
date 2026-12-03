import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';

export const DEFAULT_SETTINGS = {
  min_deposit_cents: Number(process.env.MIN_DEPOSIT_CENTS || 500),
  min_withdrawal_cents: Number(process.env.MIN_WITHDRAWAL_CENTS || 1000),
  deposit_fee_min_bps: Number(process.env.DEPOSIT_FEE_MIN_BPS || 15),
  deposit_fee_max_bps: Number(process.env.DEPOSIT_FEE_MAX_BPS || 30),
  default_seller_commission_bps: Number(process.env.DEFAULT_SELLER_COMMISSION_BPS || 800),
  escrow_qr_ttl_hours: Number(process.env.ESCROW_QR_TTL_HOURS || 168),
  platform_name: 'CUDMarket',
  support_email: 'soporte@cudmarket.com',
  order_auto_cancel_hours: 72,
  seller_activation_requires_kyc: true,
} as const;

export type SettingKey = keyof typeof DEFAULT_SETTINGS;

export async function getSetting<K extends SettingKey>(
  key: K,
): Promise<(typeof DEFAULT_SETTINGS)[K]> {
  const row = await prisma.platformSetting.findUnique({ where: { key } });
  if (!row) return DEFAULT_SETTINGS[key];
  return row.value as (typeof DEFAULT_SETTINGS)[K];
}

export async function getSettings(): Promise<Record<string, unknown>> {
  const rows = await prisma.platformSetting.findMany();
  const result: Record<string, unknown> = { ...DEFAULT_SETTINGS };
  for (const row of rows) result[row.key] = row.value;
  return result;
}

export async function setSetting(
  key: string,
  value: Prisma.InputJsonValue,
  updatedById: string,
  description?: string,
) {
  return prisma.platformSetting.upsert({
    where: { key },
    create: {
      key,
      value,
      category: 'GENERAL',
      description,
      updatedById,
    },
    update: { value, updatedById, description },
  });
}

export async function getNumericSetting(key: SettingKey): Promise<number> {
  const value = await getSetting(key);
  return typeof value === 'number' ? value : Number(value);
}
