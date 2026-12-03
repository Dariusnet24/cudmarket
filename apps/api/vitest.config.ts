import { defineConfig } from 'vitest/config';

const base64Key = Buffer.alloc(32, 7).toString('base64');

export default defineConfig({
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    env: {
      NODE_ENV: 'test',
      DATABASE_URL: 'postgresql://test:test@localhost:5432/test?schema=public',
      JWT_ACCESS_SECRET: 'test-access-secret-with-more-than-32-characters-0000',
      JWT_REFRESH_SECRET: 'test-refresh-secret-with-more-than-32-characters-000',
      QR_ENCRYPTION_KEY: base64Key,
      QR_HMAC_SECRET: 'test-hmac-secret-with-more-than-32-characters-000000',
      PII_ENCRYPTION_KEY: base64Key,
      APP_URL: 'http://localhost:5173',
      API_URL: 'http://localhost:4000',
      PUBLIC_WEB_URL: 'http://localhost:5173',
      COOKIE_SECURE: 'false',
      LOG_LEVEL: 'silent',
    },
  },
});
