import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { prisma } from './lib/prisma';
import { initStorage } from './services/storageService';
import { startMaintenanceJobs, stopMaintenanceJobs } from './services/maintenanceService';

async function main() {
  await prisma.$connect();
  await initStorage();
  startMaintenanceJobs();
  const app = createApp();
  const server = app.listen(env.PORT, '0.0.0.0', () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'CUDMarket API iniciada');
  });

  server.requestTimeout = 30_000;
  server.headersTimeout = 35_000;
  server.keepAliveTimeout = 30_000;

  const shutdown = async (signal: string) => {
    logger.info({ signal }, 'Apagando servidor');
    stopMaintenanceJobs();
    server.close(async () => {
      await prisma.$disconnect().catch(() => undefined);
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 15_000).unref();
  };
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('unhandledRejection', (reason) => {
    logger.error({ reason }, 'Unhandled rejection');
  });
  process.on('uncaughtException', (error) => {
    logger.fatal({ error }, 'Uncaught exception');
    process.exit(1);
  });
}

main().catch((error) => {
  logger.fatal({ error }, 'No se pudo iniciar la API');
  process.exit(1);
});
