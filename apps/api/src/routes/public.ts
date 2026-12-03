import { Router } from 'express';
import { prisma } from '../lib/prisma';
import { asyncHandler, notFound } from '../lib/errors';
import { getSettings } from '../services/settingsService';
import { isAllowedOrigin } from '../config/env';

const router = Router();

router.get('/', (_req, res) => {
  res.json({
    data: {
      name: 'CUDMarket',
      domain: 'cudmarket.com',
      description: 'Marketplace con custodia de fondos y validación QR en sucursales aliadas.',
      version: '1.0.0',
      status: 'operational',
    },
  });
});

router.get(
  '/config',
  asyncHandler(async (_req, res) => {
    const settings = await getSettings();
    res.json({
      data: {
        platformName: settings.platform_name,
        supportEmail: settings.support_email,
        minDepositCents: settings.min_deposit_cents,
        minWithdrawalCents: settings.min_withdrawal_cents,
        feeRange: {
          minBps: settings.deposit_fee_min_bps,
          maxBps: settings.deposit_fee_max_bps,
        },
        currency: 'USD',
      },
    });
  }),
);

router.get('/origin-check', (req, res) => {
  const origin = typeof req.query.origin === 'string' ? req.query.origin : req.headers.origin;
  res.json({ data: { origin, allowed: isAllowedOrigin(origin) } });
});

router.get(
  '/sellers/:slug',
  asyncHandler(async (req, res) => {
    const seller = await prisma.sellerProfile.findUnique({
      where: { slug: req.params.slug },
      include: {
        level: true,
        user: { select: { id: true, fullName: true, createdAt: true, status: true } },
      },
    });
    if (!seller || seller.status !== 'ACTIVE' || seller.user.status !== 'ACTIVE') {
      throw notFound('Vendedor no encontrado');
    }
    const [products, reviews, totalProducts] = await Promise.all([
      prisma.product.findMany({
        where: { sellerId: seller.userId, status: 'ACTIVE', stock: { gt: 0 } },
        include: { images: { orderBy: { sortOrder: 'asc' }, take: 1 }, category: true },
        orderBy: { publishedAt: 'desc' },
        take: 24,
      }),
      prisma.review.findMany({
        where: { sellerId: seller.userId },
        include: { buyer: { select: { fullName: true } } },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.product.count({ where: { sellerId: seller.userId, status: 'ACTIVE' } }),
    ]);
    res.json({
      data: {
        seller: {
          id: seller.id,
          userId: seller.userId,
          storeName: seller.storeName,
          slug: seller.slug,
          bio: seller.bio,
          sellerType: seller.sellerType,
          ratingAvg: seller.ratingAvg,
          ratingCount: seller.ratingCount,
          completedOrders: seller.completedOrders,
          level: seller.level,
          memberSince: seller.user.createdAt,
        },
        products,
        reviews: reviews.map((r) => ({
          id: r.id,
          rating: r.rating,
          communicationRating: r.communicationRating,
          comment: r.comment,
          sellerReply: r.sellerReply,
          createdAt: r.createdAt,
          buyerName: r.buyer.fullName
            .split(' ')
            .map((part, idx) => (idx === 0 ? part : `${part[0]}.`))
            .join(' '),
        })),
        totalProducts,
      },
    });
  }),
);

export default router;
