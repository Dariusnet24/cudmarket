#!/usr/bin/env node
/**
 * Genera secretos criptográficos para CUDMarket.
 * Uso: node scripts/generate-secrets.mjs
 * No sobrescribe archivos; imprime las variables listas para copiar a Railway.
 */
import { randomBytes } from 'node:crypto';

const base64url = (bytes) => randomBytes(bytes).toString('base64url');

console.log('# CUDMarket — secretos generados ' + new Date().toISOString());
console.log('# Copia estas variables en Railway. NO las subas a GitHub.');
console.log('');
console.log('JWT_ACCESS_SECRET=' + base64url(64));
console.log('JWT_REFRESH_SECRET=' + base64url(64));
console.log('QR_ENCRYPTION_KEY=' + randomBytes(32).toString('base64'));
console.log('QR_HMAC_SECRET=' + base64url(64));
console.log('PII_ENCRYPTION_KEY=' + randomBytes(32).toString('base64'));
console.log('SEED_MASTER_PASSWORD=' + 'Cud' + base64url(12).replace(/[-_]/g, 'x') + '9!');
console.log('');
console.log('# Opcional: DEEPSEEK_API_KEY, S3_* (Cloudflare R2).');
