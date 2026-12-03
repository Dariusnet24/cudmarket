import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { env } from '../config/env';
import { logger } from '../lib/logger';
import { AppError } from '../lib/errors';

const DEFAULT_URL = 'https://api.cotizave.com/v1/fx/public/rates';
const CACHE_MS = env.EXCHANGE_RATE_CACHE_MINUTES * 60_000;
const MAX_AGE_MS = 12 * 3600_000;

export interface RateSnapshot {
  id: string | null;
  base: 'USD';
  quote: 'VES';
  market: 'bcv';
  rate: number;
  effectiveDate: string;
  fetchedAt: string;
  source: string;
  isManual: boolean;
  stale: boolean;
}

let memory: { value: RateSnapshot; expiresAt: number } | null = null;

function normalizeRate(value: unknown): number {
  const n = typeof value === 'string' ? Number(value) : Number(value);
  if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) {
    throw new AppError('Tasa BCV inválida recibida del proveedor', 502, 'INVALID_EXCHANGE_RATE');
  }
  return Math.round(n * 10_000) / 10_000;
}

function toSnapshot(
  row: {
    id: string;
    rate: Prisma.Decimal;
    effectiveDate: Date;
    fetchedAt: Date;
    source: string;
    isManual: boolean;
  },
  stale = false,
): RateSnapshot {
  return {
    id: row.id,
    base: 'USD',
    quote: 'VES',
    market: 'bcv',
    rate: Number(row.rate),
    effectiveDate: row.effectiveDate.toISOString().slice(0, 10),
    fetchedAt: row.fetchedAt.toISOString(),
    source: row.source,
    isManual: row.isManual,
    stale,
  };
}

/**
 * Consulta la tasa de referencia BCV en Cotizave.
 * Endpoint público, sin API key. Se persiste un histórico diario.
 */
export async function fetchCotizaveRate(): Promise<RateSnapshot> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15_000);
  try {
    const headers: Record<string, string> = {
      Accept: 'application/json',
      'User-Agent': 'CUDMarket/1.0 (+https://cudmarket.com)',
    };
    if (env.COTIZAVE_API_KEY) headers['X-API-Key'] = env.COTIZAVE_API_KEY;
    const response = await fetch(env.COTIZAVE_API_URL || DEFAULT_URL, {
      headers,
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new AppError(
        `No se pudo consultar Cotizave (${response.status})`,
        502,
        'COTIZAVE_UNAVAILABLE',
      );
    }
    const body = (await response.json()) as {
      rates?: Array<{
        market?: string;
        base?: string;
        mid?: number;
        updated_at?: string;
        effective_date?: string;
      }>;
      updated_at?: string;
    };
    const reference = body.rates?.find(
      (item) => item.market === 'reference' && (item.base === 'USD' || !item.base),
    );
    if (!reference) {
      throw new AppError('Cotizave no devolvió la tasa de referencia BCV', 502, 'RATE_NOT_FOUND');
    }
    const rate = normalizeRate(reference.mid);
    const effectiveDate = reference.effective_date
      ? new Date(`${reference.effective_date}T00:00:00.000Z`)
      : new Date(`${new Date().toISOString().slice(0, 10)}T00:00:00.000Z`);
    if (Number.isNaN(effectiveDate.getTime())) {
      throw new AppError('Fecha efectiva de tasa inválida', 502, 'INVALID_RATE_DATE');
    }
    const existing = await prisma.exchangeRate.findFirst({
      where: {
        base: 'USD',
        quote: 'VES',
        market: 'bcv',
        effectiveDate,
        isManual: false,
      },
      orderBy: { fetchedAt: 'desc' },
    });
    const row =
      existing && Number(existing.rate) === rate
        ? await prisma.exchangeRate.update({
            where: { id: existing.id },
            data: {
              fetchedAt: new Date(),
              raw: JSON.parse(JSON.stringify(reference)) as Prisma.InputJsonValue,
            },
          })
        : await prisma.exchangeRate.create({
            data: {
              base: 'USD',
              quote: 'VES',
              market: 'bcv',
              rate: new Prisma.Decimal(rate.toFixed(4)),
              source: 'cotizave',
              effectiveDate,
              raw: JSON.parse(JSON.stringify(reference)) as Prisma.InputJsonValue,
            },
          });
    const snapshot = toSnapshot(row);
    memory = { value: snapshot, expiresAt: Date.now() + CACHE_MS };
    logger.info(
      { rate, effectiveDate: snapshot.effectiveDate, source: 'cotizave' },
      'Tasa BCV actualizada',
    );
    return snapshot;
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError('Cotizave no respondió', 502, 'COTIZAVE_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
  }
}

export async function getCurrentRate(options: { forceRefresh?: boolean } = {}): Promise<RateSnapshot> {
  if (!options.forceRefresh && memory && memory.expiresAt > Date.now()) {
    return memory.value;
  }
  const latest = await prisma.exchangeRate.findFirst({
    where: { base: 'USD', quote: 'VES', market: 'bcv' },
    orderBy: [{ fetchedAt: 'desc' }],
  });
  const isFresh =
    latest &&
    Date.now() - latest.fetchedAt.getTime() < MAX_AGE_MS &&
    Date.now() - latest.effectiveDate.getTime() < MAX_AGE_MS;
  if (latest && isFresh && !options.forceRefresh) {
    const snapshot = toSnapshot(latest, false);
    memory = { value: snapshot, expiresAt: Date.now() + CACHE_MS };
    return snapshot;
  }
  try {
    return await fetchCotizaveRate();
  } catch (error) {
    if (latest) {
      logger.warn({ err: error }, 'Cotizave no disponible; se usa última tasa conocida');
      const snapshot = toSnapshot(latest, true);
      memory = { value: snapshot, expiresAt: Date.now() + Math.min(CACHE_MS, 60_000) };
      return snapshot;
    }
    const fallback = Number(env.EXCHANGE_RATE_FALLBACK || 0);
    if (Number.isFinite(fallback) && fallback > 0) {
      logger.warn({ rate: fallback }, 'Usando EXCHANGE_RATE_FALLBACK');
      return {
        id: null,
        base: 'USD',
        quote: 'VES',
        market: 'bcv',
        rate: normalizeRate(fallback),
        effectiveDate: new Date().toISOString().slice(0, 10),
        fetchedAt: new Date().toISOString(),
        source: 'fallback',
        isManual: false,
        stale: true,
      };
    }
    throw new AppError(
      'La tasa BCV no está disponible. Un administrador debe configurarla manualmente.',
      503,
      'EXCHANGE_RATE_UNAVAILABLE',
    );
  }
}

export async function setManualRate(
  rate: number,
  effectiveDate: string,
  createdById: string,
  reason: string,
): Promise<RateSnapshot> {
  const normalized = normalizeRate(rate);
  const date = new Date(`${effectiveDate}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new AppError('Fecha efectiva inválida', 422, 'INVALID_RATE_DATE');
  }
  const row = await prisma.exchangeRate.create({
    data: {
      base: 'USD',
      quote: 'VES',
      market: 'bcv',
      rate: new Prisma.Decimal(normalized.toFixed(4)),
      source: 'manual',
      effectiveDate: date,
      isManual: true,
      raw: { reason, createdById },
    },
  });
  const snapshot = toSnapshot(row);
  memory = { value: snapshot, expiresAt: Date.now() + CACHE_MS };
  return snapshot;
}

export function convertUsdCentsToVesCents(usdCents: number, rate: number): number {
  if (!Number.isInteger(usdCents) || usdCents < 0) throw new Error('Monto USD inválido');
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('Tasa inválida');
  return Math.round(usdCents * rate);
}

export function convertVesCentsToUsdCents(vesCents: number, rate: number): number {
  if (!Number.isInteger(vesCents) || vesCents < 0) throw new Error('Monto VES inválido');
  if (!Number.isFinite(rate) || rate <= 0) throw new Error('Tasa inválida');
  return Math.round(vesCents / rate);
}

export async function getRateHistory(limit = 30) {
  const rows = await prisma.exchangeRate.findMany({
    where: { base: 'USD', quote: 'VES', market: 'bcv' },
    orderBy: { fetchedAt: 'desc' },
    take: Math.min(100, Math.max(1, limit)),
  });
  return rows.map((row) => toSnapshot(row));
}
