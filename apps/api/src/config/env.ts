import 'dotenv/config';
import { z } from 'zod';

const boolish = z
  .string()
  .optional()
  .transform((v) => v === 'true' || v === '1');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_URL: z.string().url().default('http://localhost:5173'),
  API_URL: z.string().url().default('http://localhost:4000'),
  PUBLIC_WEB_URL: z.string().url().default('http://localhost:5173'),
  DATABASE_URL: z.string().min(1),
  JWT_ACCESS_SECRET: z.string().min(32),
  JWT_REFRESH_SECRET: z.string().min(32),
  QR_ENCRYPTION_KEY: z.string().min(16),
  QR_HMAC_SECRET: z.string().min(32),
  PII_ENCRYPTION_KEY: z.string().min(16),
  ACCESS_TOKEN_TTL: z.string().default('15m'),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  COOKIE_DOMAIN: z.string().optional().default(''),
  COOKIE_SECURE: boolish,
  ALLOWED_ORIGINS: z.string().optional().default(''),
  TRUST_PROXY: z.coerce.number().int().min(0).max(10).default(1),
  DEEPSEEK_API_KEY: z.string().optional().default(''),
  DEEPSEEK_BASE_URL: z.string().url().default('https://api.deepseek.com'),
  DEEPSEEK_MODEL: z.string().default('deepseek-chat'),
  COTIZAVE_API_URL: z.string().url().default('https://api.cotizave.com/v1/fx/public/rates'),
  COTIZAVE_API_KEY: z.string().optional().default(''),
  EXCHANGE_RATE_FALLBACK: z.coerce.number().positive().optional(),
  EXCHANGE_RATE_CACHE_MINUTES: z.coerce.number().int().min(1).max(1440).default(10),
  STORAGE_DRIVER: z.enum(['local', 's3']).default('local'),
  UPLOAD_DIR: z.string().default('uploads'),
  MAX_UPLOAD_MB: z.coerce.number().int().min(1).max(100).default(25),
  S3_ENDPOINT: z.string().optional().default(''),
  S3_REGION: z.string().default('auto'),
  S3_BUCKET: z.string().optional().default(''),
  S3_ACCESS_KEY_ID: z.string().optional().default(''),
  S3_SECRET_ACCESS_KEY: z.string().optional().default(''),
  S3_PUBLIC_URL: z.string().optional().default(''),
  SMTP_URL: z.string().optional().default(''),
  EMAIL_FROM: z.string().default('no-reply@cudmarket.com'),
  MIN_DEPOSIT_CENTS: z.coerce.number().int().positive().default(500),
  MIN_WITHDRAWAL_CENTS: z.coerce.number().int().positive().default(1000),
  DEPOSIT_FEE_MIN_BPS: z.coerce.number().int().min(1).max(1000).default(15),
  DEPOSIT_FEE_MAX_BPS: z.coerce.number().int().min(1).max(1000).default(30),
  DEFAULT_SELLER_COMMISSION_BPS: z.coerce.number().int().min(0).max(3000).default(800),
  ESCROW_QR_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(168),
  SEED_MASTER_EMAIL: z.string().email().default('admin@cudmarket.com'),
  SEED_MASTER_PASSWORD: z.string().optional().default(''),
  SEED_DEMO_DATA: boolish,
  LOG_LEVEL: z.string().default('info'),
  RAILWAY_PUBLIC_DOMAIN: z.string().optional().default(''),
  RAILWAY_ENVIRONMENT_NAME: z.string().optional().default(''),
  ALLOW_RAILWAY_DYNAMIC_ORIGINS: z
    .string()
    .optional()
    .default('true')
    .transform((v) => v !== 'false' && v !== '0'),
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `${i.path.join('.')}: ${i.message}`)
      .join('; ');
    // No se imprimen valores para no filtrar secretos en logs.
    throw new Error(`Configuración de entorno inválida: ${issues}`);
  }
  if (
    parsed.data.NODE_ENV === 'production' &&
    parsed.data.DEPOSIT_FEE_MIN_BPS > parsed.data.DEPOSIT_FEE_MAX_BPS
  ) {
    throw new Error('DEPOSIT_FEE_MIN_BPS no puede ser mayor que DEPOSIT_FEE_MAX_BPS');
  }
  return parsed.data;
}

export const env = loadEnv();

export const isProduction = env.NODE_ENV === 'production';

export function splitOrigins(value: string): string[] {
  return value
    .split(',')
    .map((o) => o.trim().replace(/\/+$/, ''))
    .filter(Boolean);
}

/**
 * Orígenes confiables:
 * - cudmarket.com y cualquier subdominio (https).
 * - localhost en desarrollo.
 * - dominios públicos/privados de Railway inyectados por variables.
 * - *.up.railway.app (si ALLOW_RAILWAY_DYNAMIC_ORIGINS no es false).
 * - ALLOWED_ORIGINS explícito.
 */
export function buildAllowedOrigins(): string[] {
  const origins = new Set<string>([
    env.APP_URL.replace(/\/+$/, ''),
    env.API_URL.replace(/\/+$/, ''),
    env.PUBLIC_WEB_URL.replace(/\/+$/, ''),
    'https://cudmarket.com',
    'https://www.cudmarket.com',
  ]);

  for (const origin of splitOrigins(env.ALLOWED_ORIGINS)) origins.add(origin);

  if (env.RAILWAY_PUBLIC_DOMAIN) {
    origins.add(`https://${env.RAILWAY_PUBLIC_DOMAIN.replace(/\/+$/, '')}`);
  }

  for (const [key, value] of Object.entries(process.env)) {
    if (!value) continue;
    if (
      (key.endsWith('_URL') || key.endsWith('_DOMAIN') || key.endsWith('_PUBLIC_DOMAIN')) &&
      /^https?:\/\//i.test(value)
    ) {
      try {
        origins.add(new URL(value).origin);
      } catch {
        // Ignorar variables que no sean URLs válidas.
      }
    }
  }

  if (!isProduction) {
    origins.add('http://localhost:5173');
    origins.add('http://localhost:4000');
    origins.add('http://127.0.0.1:5173');
    origins.add('http://127.0.0.1:4000');
  }

  return [...origins];
}

const railwayRegex = /^https:\/\/[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.up\.railway\.app$/i;
const cudmarketRegex = /^https:\/\/(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)*cudmarket\.com$/i;

export function isAllowedOrigin(origin: string | undefined | null): boolean {
  if (!origin) return true; // peticiones server-to-server sin Origin
  const normalized = origin.replace(/\/+$/, '');
  if (buildAllowedOrigins().includes(normalized)) return true;
  if (cudmarketRegex.test(normalized)) return true;
  if (env.ALLOW_RAILWAY_DYNAMIC_ORIGINS && railwayRegex.test(normalized)) return true;
  return false;
}
