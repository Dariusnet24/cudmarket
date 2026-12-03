import { Router } from 'express';
import { Prisma, ProductStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { asyncHandler, notFound, parsePagination, unprocessable } from '../lib/errors';
import { interpretSearch } from '../services/aiService';
import { catalogLimiter } from '../middleware/rateLimit';

const router = Router();

const productCardSelect = {
  id: true,
  title: true,
  slug: true,
  priceCents: true,
  condition: true,
  city: true,
  state: true,
  stock: true,
  publishedAt: true,
  images: { orderBy: { sortOrder: 'asc' as const }, take: 3, select: { url: true, alt: true } },
  category: { select: { id: true, name: true, slug: true } },
  seller: {
    select: {
      id: true,
      fullName: true,
      sellerProfile: {
        select: {
          storeName: true,
          slug: true,
          ratingAvg: true,
          ratingCount: true,
          completedOrders: true,
          level: { select: { name: true, badge: true, color: true } },
        },
      },
    },
  },
};

function toCents(value: number | undefined | null): number | undefined {
  if (value === undefined || value === null || Number.isNaN(value)) return undefined;
  return Math.round(value * 100);
}

function buildTextConditions(keywords: string[]): Prisma.ProductWhereInput[] {
  return keywords.slice(0, 8).map((keyword) => ({
    OR: [
      { title: { contains: keyword, mode: 'insensitive' } },
      { description: { contains: keyword, mode: 'insensitive' } },
      { brand: { contains: keyword, mode: 'insensitive' } },
      { model: { contains: keyword, mode: 'insensitive' } },
    ],
  }));
}

router.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const categories = await prisma.category.findMany({
      where: { isActive: true },
      include: {
        children: { where: { isActive: true }, orderBy: { sortOrder: 'asc' } },
        _count: { select: { products: { where: { status: 'ACTIVE' } } } },
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    res.json({ data: categories });
  }),
);

router.get(
  '/branches',
  asyncHandler(async (req, res) => {
    const city = typeof req.query.city === 'string' ? req.query.city : undefined;
    const search = typeof req.query.q === 'string' ? req.query.q : undefined;
    const branches = await prisma.partnerBranch.findMany({
      where: {
        isActive: true,
        partner: { status: 'ACTIVE' },
        ...(city ? { city: { equals: city, mode: 'insensitive' } } : {}),
        ...(search
          ? {
              OR: [
                { name: { contains: search, mode: 'insensitive' } },
                { address: { contains: search, mode: 'insensitive' } },
                { city: { contains: search, mode: 'insensitive' } },
                { state: { contains: search, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      include: {
        partner: { select: { businessName: true, phone: true } },
        carriers: {
          where: { isActive: true, carrier: { isActive: true } },
          include: { carrier: true },
        },
      },
      orderBy: [{ state: 'asc' }, { city: 'asc' }, { name: 'asc' }],
      take: 300,
    });
    res.json({ data: branches });
  }),
);

router.get(
  '/carriers',
  asyncHandler(async (_req, res) => {
    const carriers = await prisma.carrier.findMany({
      where: { isActive: true },
      orderBy: { name: 'asc' },
    });
    res.json({ data: carriers });
  }),
);

const productQuerySchema = z.object({
  q: z.string().max(300).optional(),
  ai: z.enum(['true', 'false']).optional(),
  category: z.string().max(120).optional(),
  condition: z.enum(['NEW', 'USED']).optional(),
  minPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  maxPrice: z.coerce.number().min(0).max(10_000_000).optional(),
  city: z.string().max(100).optional(),
  state: z.string().max(100).optional(),
  branchId: z.string().uuid().optional(),
  minRating: z.coerce.number().min(0).max(5).optional(),
  level: z.string().max(60).optional(),
  sort: z.enum(['recent', 'price_asc', 'price_desc', 'rating']).optional(),
  page: z.coerce.number().int().min(1).optional(),
  pageSize: z.coerce.number().int().min(1).max(48).optional(),
});

router.get(
  '/products',
  catalogLimiter,
  asyncHandler(async (req, res) => {
    const parsed = productQuerySchema.safeParse(req.query);
    if (!parsed.success) throw unprocessable('Filtros de búsqueda inválidos', parsed.error.issues);
    const filters = parsed.data;
    let keywords: string[] = [];
    let aiExplanation: string | null = null;
    let appliedCategory = filters.category;
    let appliedCondition = filters.condition;
    let appliedMin = filters.minPrice;
    let appliedMax = filters.maxPrice;
    let appliedCity = filters.city;

    if (filters.q?.trim() && filters.ai !== 'false') {
      const categories = await prisma.category.findMany({ where: { isActive: true }, select: { name: true } });
      const intent = await interpretSearch(filters.q, categories.map((c) => c.name));
      keywords = intent.keywords;
      aiExplanation = intent.explanation;
      appliedCategory = appliedCategory ?? intent.category ?? undefined;
      appliedCondition = appliedCondition ?? intent.condition ?? undefined;
      appliedMin = appliedMin ?? intent.minPrice ?? undefined;
      appliedMax = appliedMax ?? intent.maxPrice ?? undefined;
      appliedCity = appliedCity ?? intent.city ?? undefined;
    } else if (filters.q?.trim()) {
      keywords = filters.q
        .toLowerCase()
        .split(/\s+/)
        .filter((k) => k.length > 1)
        .slice(0, 8);
    }

    if (appliedMin !== undefined && appliedMax !== undefined && appliedMin > appliedMax) {
      throw unprocessable('El precio mínimo no puede ser mayor que el máximo');
    }

    let categoryId: string | undefined;
    if (appliedCategory) {
      const category = await prisma.category.findFirst({
        where: {
          isActive: true,
          OR: [
            { slug: { equals: appliedCategory.toLowerCase() } },
            { name: { equals: appliedCategory, mode: 'insensitive' } },
          ],
        },
      });
      categoryId = category?.id;
    }

    let branchCity: string | undefined;
    if (filters.branchId) {
      const branch = await prisma.partnerBranch.findUnique({ where: { id: filters.branchId } });
      if (branch) branchCity = branch.city;
    }

    const where: Prisma.ProductWhereInput = {
      status: ProductStatus.ACTIVE,
      stock: { gt: 0 },
      ...(categoryId ? { categoryId } : {}),
      ...(appliedCondition ? { condition: appliedCondition } : {}),
      ...(appliedMin !== undefined || appliedMax !== undefined
        ? {
            priceCents: {
              ...(appliedMin !== undefined ? { gte: toCents(appliedMin) } : {}),
              ...(appliedMax !== undefined ? { lte: toCents(appliedMax) } : {}),
            },
          }
        : {}),
      ...(appliedCity || branchCity
        ? { city: { equals: branchCity ?? appliedCity, mode: 'insensitive' } }
        : {}),
      ...(filters.state ? { state: { equals: filters.state, mode: 'insensitive' } } : {}),
      ...(filters.minRating !== undefined || filters.level
        ? {
            seller: {
              sellerProfile: {
                is: {
                  status: 'ACTIVE',
                  ...(filters.minRating !== undefined ? { ratingAvg: { gte: filters.minRating } } : {}),
                  ...(filters.level ? { level: { name: { equals: filters.level, mode: 'insensitive' } } } : {}),
                },
              },
            },
          }
        : { seller: { sellerProfile: { is: { status: 'ACTIVE' } } } }),
      ...(keywords.length ? { AND: buildTextConditions(keywords) } : {}),
    };

    const { skip, take, page, pageSize } = parsePagination({
      page: filters.page,
      pageSize: filters.pageSize,
    });
    const orderBy: Prisma.ProductOrderByWithRelationInput =
      filters.sort === 'price_asc'
        ? { priceCents: 'asc' }
        : filters.sort === 'price_desc'
          ? { priceCents: 'desc' }
          : filters.sort === 'rating'
            ? { seller: { sellerProfile: { ratingAvg: 'desc' } } }
            : { publishedAt: 'desc' };

    const [items, total] = await Promise.all([
      prisma.product.findMany({ where, select: productCardSelect, orderBy, skip, take }),
      prisma.product.count({ where }),
    ]);

    res.json({
      data: items,
      meta: {
        page,
        pageSize,
        total,
        pages: Math.ceil(total / pageSize),
        ai: {
          applied: Boolean(aiExplanation),
          explanation: aiExplanation,
          keywords,
          filters: {
            category: appliedCategory ?? null,
            condition: appliedCondition ?? null,
            minPrice: appliedMin ?? null,
            maxPrice: appliedMax ?? null,
            city: appliedCity ?? null,
          },
        },
      },
    });
  }),
);

router.get(
  '/products/:slug',
  asyncHandler(async (req, res) => {
    const product = await prisma.product.findFirst({
      where: { slug: req.params.slug, status: 'ACTIVE' },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        category: true,
        seller: {
          select: {
            id: true,
            fullName: true,
            createdAt: true,
            sellerProfile: {
              include: { level: true },
            },
          },
        },
      },
    });
    if (!product) throw notFound('Producto no disponible');
    void prisma.product
      .update({ where: { id: product.id }, data: { viewCount: { increment: 1 } } })
      .catch(() => undefined);
    const related = await prisma.product.findMany({
      where: {
        status: 'ACTIVE',
        id: { not: product.id },
        categoryId: product.categoryId,
      },
      select: productCardSelect,
      orderBy: { publishedAt: 'desc' },
      take: 4,
    });
    res.json({ data: { ...product, related } });
  }),
);

router.get(
  '/home',
  asyncHandler(async (_req, res) => {
    const [categories, featured, recent, stats] = await Promise.all([
      prisma.category.findMany({
        where: { isActive: true, parentId: null },
        include: { _count: { select: { products: { where: { status: 'ACTIVE' } } } } },
        orderBy: { sortOrder: 'asc' },
        take: 8,
      }),
      prisma.product.findMany({
        where: { status: 'ACTIVE', stock: { gt: 0 } },
        select: productCardSelect,
        orderBy: [{ seller: { sellerProfile: { ratingAvg: 'desc' } } }, { publishedAt: 'desc' }],
        take: 8,
      }),
      prisma.product.findMany({
        where: { status: 'ACTIVE', stock: { gt: 0 } },
        select: productCardSelect,
        orderBy: { publishedAt: 'desc' },
        take: 8,
      }),
      Promise.all([
        prisma.product.count({ where: { status: 'ACTIVE' } }),
        prisma.partnerBranch.count({ where: { isActive: true } }),
        prisma.sellerProfile.count({ where: { status: 'ACTIVE' } }),
        prisma.order.count({ where: { status: 'COMPLETED' } }),
      ]),
    ]);
    res.json({
      data: {
        categories,
        featured,
        recent,
        stats: {
          products: stats[0],
          branches: stats[1],
          sellers: stats[2],
          completedOrders: stats[3],
        },
      },
    });
  }),
);

export default router;
