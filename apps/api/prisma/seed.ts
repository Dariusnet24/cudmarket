import 'dotenv/config';
import argon2 from 'argon2';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const DEFAULT_SETTINGS: Array<{ key: string; value: unknown; description: string }> = [
  { key: 'min_deposit_cents', value: 500, description: 'Monto mínimo de depósito (centavos USD)' },
  { key: 'min_withdrawal_cents', value: 1000, description: 'Monto mínimo de retiro (centavos USD)' },
  { key: 'deposit_fee_min_bps', value: 15, description: 'Fee mínimo de depósito en puntos base' },
  { key: 'deposit_fee_max_bps', value: 30, description: 'Fee máximo de depósito en puntos base' },
  { key: 'default_seller_commission_bps', value: 800, description: 'Comisión por defecto de ventas' },
  { key: 'escrow_qr_ttl_hours', value: 168, description: 'Vigencia de QR de custodia' },
  { key: 'platform_name', value: 'CUDMarket', description: 'Nombre de la plataforma' },
  { key: 'support_email', value: 'soporte@cudmarket.com', description: 'Correo de soporte' },
  { key: 'order_auto_cancel_hours', value: 72, description: 'Horas antes de autocancelar' },
  { key: 'seller_activation_requires_kyc', value: true, description: 'KYC obligatorio para vender' },
];

const CATEGORIES = [
  { name: 'Tecnología', slug: 'tecnologia', icon: 'Cpu', sortOrder: 1 },
  { name: 'Teléfonos', slug: 'telefonos', icon: 'Smartphone', sortOrder: 2 },
  { name: 'Computación', slug: 'computacion', icon: 'Laptop', sortOrder: 3 },
  { name: 'Hogar', slug: 'hogar', icon: 'Home', sortOrder: 4 },
  { name: 'Moda', slug: 'moda', icon: 'Shirt', sortOrder: 5 },
  { name: 'Vehículos', slug: 'vehiculos', icon: 'Car', sortOrder: 6 },
  { name: 'Deportes', slug: 'deportes', icon: 'Dumbbell', sortOrder: 7 },
  { name: 'Herramientas', slug: 'herramientas', icon: 'Wrench', sortOrder: 8 },
  { name: 'Juguetes', slug: 'juguetes', icon: 'Gamepad2', sortOrder: 9 },
  { name: 'Otros', slug: 'otros', icon: 'Package', sortOrder: 10 },
];

const LEVELS = [
  { name: 'Bronce', badge: 'Bronce', color: '#A97142', minVolumeCents: 0, minRating: 0, minCompletedOrders: 0, commissionBps: 800, benefits: 'Publicación estándar y soporte por correo.', sortOrder: 1 },
  { name: 'Plata', badge: 'Plata', color: '#9CA3AF', minVolumeCents: 100_000, minRating: 4, minCompletedOrders: 5, commissionBps: 650, benefits: 'Comisión reducida y prioridad de revisión.', sortOrder: 2 },
  { name: 'Oro', badge: 'Oro', color: '#D4AF37', minVolumeCents: 500_000, minRating: 4.3, minCompletedOrders: 25, commissionBps: 500, benefits: 'Mayor exposición en búsquedas y soporte prioritario.', sortOrder: 3 },
  { name: 'Platino', badge: 'Platino', color: '#A7C7E7', minVolumeCents: 2_000_000, minRating: 4.6, minCompletedOrders: 100, commissionBps: 350, benefits: 'Insignia premium y revisión express.', sortOrder: 4 },
  { name: 'Diamante', badge: 'Diamante', color: '#7DD3FC', minVolumeCents: 7_500_000, minRating: 4.8, minCompletedOrders: 300, commissionBps: 250, benefits: 'Comisión mínima, soporte dedicado y destacados.', sortOrder: 5 },
];

const FEE_TIERS = [
  { label: 'Micro depósito', minAmountCents: 0, maxAmountCents: 9_999, feeBps: 30, sortOrder: 1 },
  { label: 'Depósito estándar', minAmountCents: 10_000, maxAmountCents: 49_999, feeBps: 24, sortOrder: 2 },
  { label: 'Depósito medio', minAmountCents: 50_000, maxAmountCents: 199_999, feeBps: 20, sortOrder: 3 },
  { label: 'Depósito alto', minAmountCents: 200_000, maxAmountCents: null, feeBps: 15, sortOrder: 4 },
];

const CARRIERS = [
  { name: 'MRW', code: 'MRW', baseFeeCents: 500, phone: '0800-6789' },
  { name: 'Zoom', code: 'ZOOM', baseFeeCents: 600, phone: '0800-9666' },
  { name: 'DHL Express', code: 'DHL', baseFeeCents: 1200, phone: '0800-3450' },
  { name: 'Delivery Aliado', code: 'LOCAL', baseFeeCents: 300, phone: null },
];

async function main() {
  console.log('Sembrando configuración de CUDMarket...');

  for (const setting of DEFAULT_SETTINGS) {
    await prisma.platformSetting.upsert({
      where: { key: setting.key },
      create: {
        key: setting.key,
        value: setting.value as never,
        category: 'GENERAL',
        description: setting.description,
      },
      update: {},
    });
  }

  if ((await prisma.sellerLevel.count()) === 0) {
    for (const level of LEVELS) {
      await prisma.sellerLevel.create({ data: level });
    }
    console.log(`Niveles de vendedor creados: ${LEVELS.length}`);
  }

  if ((await prisma.depositFeeTier.count()) === 0) {
    for (const tier of FEE_TIERS) {
      await prisma.depositFeeTier.create({ data: { ...tier, isActive: true } });
    }
    console.log(`Bandas de fee creadas: ${FEE_TIERS.length}`);
  }

  if ((await prisma.category.count()) === 0) {
    for (const category of CATEGORIES) {
      await prisma.category.create({ data: { ...category, isActive: true } });
    }
    console.log(`Categorías creadas: ${CATEGORIES.length}`);
  }

  if ((await prisma.carrier.count()) === 0) {
    for (const carrier of CARRIERS) {
      await prisma.carrier.create({ data: { ...carrier, isActive: true } });
    }
    console.log(`Transportadoras creadas: ${CARRIERS.length}`);
  }

  const masterEmail = (process.env.SEED_MASTER_EMAIL || 'admin@cudmarket.com').toLowerCase();
  const masterPassword = process.env.SEED_MASTER_PASSWORD || '';
  const existingMaster = await prisma.user.findUnique({ where: { email: masterEmail } });
  if (!existingMaster) {
    if (!masterPassword || masterPassword.length < 12) {
      throw new Error(
        'Define SEED_MASTER_PASSWORD (mínimo 12 caracteres, con mayúscula, minúscula, número y símbolo) para crear el Administrador Master.',
      );
    }
    const passwordHash = await argon2.hash(masterPassword, {
      type: argon2.argon2id,
      memoryCost: 19_456,
      timeCost: 2,
      parallelism: 1,
    });
    await prisma.user.create({
      data: {
        email: masterEmail,
        fullName: 'Administrador Master',
        passwordHash,
        role: 'MASTER',
        status: 'ACTIVE',
        emailVerifiedAt: new Date(),
        kycStatus: 'APPROVED',
        wallet: { create: {} },
      },
    });
    console.log(`Administrador Master creado: ${masterEmail}`);
  } else if (existingMaster.role !== 'MASTER') {
    await prisma.user.update({ where: { id: existingMaster.id }, data: { role: 'MASTER' } });
    console.log(`Usuario existente promovido a Master: ${masterEmail}`);
  } else {
    console.log(`Administrador Master ya existe: ${masterEmail}`);
  }

  console.log('Seed completado.');
}

main()
  .catch((error) => {
    console.error('Error en seed:', error);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
