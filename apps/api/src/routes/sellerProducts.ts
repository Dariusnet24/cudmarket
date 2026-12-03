import { Router } from 'express';
import { z } from 'zod';
import { ProductStatus } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { asyncHandler, conflict, forbidden, notFound, unprocessable, validateBody } from '../lib/errors';
import { authenticate, requireKyc, requireRole } from '../middleware/auth';
import { writeAudit } from '../services/auditService';

const router = Router();
router.use(authenticate, requireRole('SELLER'), requireKyc(['SELLER']));

async function sellerProfile(userId: string) {
  const seller = await prisma.sellerProfile.findUnique({ where: { userId } });
  if (!seller) throw forbidden('Perfil de vendedor no encontrado');
  if (seller.status !== 'ACTIVE') throw forbidden('Tu cuenta de vendedor está pendiente o suspendida');
  return seller;
}

function slugify(title: string) {
  const base = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 160);
  return `${base || 'producto'}-${Math.random().toString(36).slice(2, 7)}`;
}

async function resolveImages(fileIds: string[], ownerId: string) {
  const files = await prisma.fileObject.findMany({
    where: { id: { in: fileIds }, ownerId, kind: 'PRODUCT_IMAGE' },
  });
  if (files.length !== fileIds.length) throw unprocessable('Una o más imágenes no son válidas');
  return fileIds.map((id) => files.find((f) => f.id === id)!);
}

const productSchema = z.object({
  title: z.string().trim().min(8).max(180),
  description: z.string().trim().min(30).max(8000),
  categoryId: z.string().uuid(),
  condition: z.enum(['NEW', 'USED']),
  priceCents: z.number().int().min(100).max(100_000_000),
  stock: z.number().int().min(1).max(1000),
  brand: z.string().trim().max(100).optional(),
  model: z.string().trim().max(100).optional(),
  city: z.string().trim().min(2).max(100),
  state: z.string().trim().min(2).max(100),
  weightGrams: z.number().int().min(1).max(500_000).optional(),
  imageFileIds: z.array(z.string().uuid()).min(1).max(8),
  videoVerificationFileId: z.string().uuid().optional(),
  acceptedRules: z.literal(true),
});

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const seller = await sellerProfile(req.user!.id);
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const products = await prisma.product.findMany({
      where: {
        sellerId: seller.userId,
        ...(status && Object.values(ProductStatus).includes(status as ProductStatus)
          ? { status: status as ProductStatus }
          : {}),
      },
      include: {
        images: { orderBy: { sortOrder: 'asc' } },
        category: { select: { id: true, name: true, slug: true } },
        _count: { select: { orders: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json({ data: products });
  }),
);

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const seller = await sellerProfile(req.user!.id);
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, sellerId: seller.userId },
      include: { images: true, category: true },
    });
    if (!product) throw notFound('Producto no encontrado');
    res.json({ data: product });
  }),
);

router.post(
  '/',
  validateBody(productSchema),
  asyncHandler(async (req, res) => {
    const seller = await sellerProfile(req.user!.id);
    const category = await prisma.category.findUnique({ where: { id: req.body.categoryId } });
    if (!category?.isActive) throw unprocessable('Categoría inválida');
    const user = await prisma.user.findUniqueOrThrow({ where: { id: seller.userId } });
    if (seller.sellerType === 'LEGAL' && (!user.companyName || !user.rif)) {
      throw unprocessable('Completa la razón social y RIF de tu cuenta jurídica');
    }
    const images = await resolveImages(req.body.imageFileIds, seller.userId);

    let videoUrl: string | null = null;
    if (req.body.videoVerificationFileId) {
      const video = await prisma.fileObject.findFirst({
        where: {
          id: req.body.videoVerificationFileId,
          ownerId: seller.userId,
          kind: 'PRODUCT_VIDEO',
        },
      });
      if (!video) throw unprocessable('Video de verificación inválido');
      videoUrl = video.url;
    }
    if (seller.sellerType === 'NATURAL' && !videoUrl) {
      throw unprocessable(
        'Los vendedores persona natural deben subir un video mostrando el producto, la fecha de publicación y el nombre CUDMarket',
      );
    }

    const product = await prisma.product.create({
      data: {
        sellerId: seller.userId,
        categoryId: category.id,
        title: req.body.title,
        slug: slugify(req.body.title),
        description: req.body.description,
        condition: req.body.condition,
        priceCents: req.body.priceCents,
        stock: req.body.stock,
        brand: req.body.brand,
        model: req.body.model,
        city: req.body.city,
        state: req.body.state,
        weightGrams: req.body.weightGrams,
        videoUrl,
        videoVerified: false,
        status: 'PENDING_REVIEW',
        images: {
          create: images.map((image, index) => ({
            url: image.url,
            alt: req.body.title,
            sortOrder: index,
          })),
        },
      },
      include: { images: true },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PRODUCT_CREATE',
      entityType: 'Product',
      entityId: product.id,
      after: { title: product.title, priceCents: product.priceCents, status: product.status },
      req,
    });
    res.status(201).json({ data: product });
  }),
);

router.patch(
  '/:id',
  validateBody(
    productSchema.partial().extend({
      acceptedRules: z.literal(true).optional(),
      keepImageUrls: z.array(z.string().max(500)).max(8).optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const seller = await sellerProfile(req.user!.id);
    const existing = await prisma.product.findFirst({
      where: { id: req.params.id, sellerId: seller.userId },
      include: { images: true },
    });
    if (!existing) throw notFound('Producto no encontrado');
    if (['SOLD', 'ARCHIVED'].includes(existing.status)) {
      throw conflict('Este producto ya no puede editarse');
    }
    if (req.body.categoryId) {
      const category = await prisma.category.findUnique({ where: { id: req.body.categoryId } });
      if (!category?.isActive) throw unprocessable('Categoría inválida');
    }
    let images: Awaited<ReturnType<typeof resolveImages>> | undefined;
    let keptImages: Array<{ url: string }> = [];
    if (req.body.imageFileIds?.length) {
      images = await resolveImages(req.body.imageFileIds, seller.userId);
    }
    if (req.body.keepImageUrls?.length) {
      const allowed = new Set(existing.images.map((image) => image.url));
      if (req.body.keepImageUrls.some((url: string) => !allowed.has(url))) {
        throw unprocessable('Las imágenes existentes no pertenecen a este producto');
      }
      keptImages = req.body.keepImageUrls.map((url: string) => ({ url }));
    }
    if (
      (req.body.imageFileIds !== undefined || req.body.keepImageUrls !== undefined) &&
      (images?.length ?? 0) + keptImages.length === 0
    ) {
      throw unprocessable('El producto debe conservar al menos una imagen');
    }
    if ((images?.length ?? 0) + keptImages.length > 8) {
      throw unprocessable('El producto admite un máximo de 8 imágenes');
    }
    let videoUrl = existing.videoUrl;
    if (req.body.videoVerificationFileId) {
      const video = await prisma.fileObject.findFirst({
        where: {
          id: req.body.videoVerificationFileId,
          ownerId: seller.userId,
          kind: 'PRODUCT_VIDEO',
        },
      });
      if (!video) throw unprocessable('Video de verificación inválido');
      videoUrl = video.url;
    }
    if (seller.sellerType === 'NATURAL' && !videoUrl) {
      throw unprocessable('El video de verificación es obligatorio para persona natural');
    }

    const { imageFileIds, videoVerificationFileId, acceptedRules, keepImageUrls, ...data } = req.body;
    const updated = await prisma.$transaction(async (tx) => {
      if (images || keptImages.length > 0) {
        await tx.productImage.deleteMany({ where: { productId: existing.id } });
        const finalImages = [
          ...keptImages.map((image, index) => ({
            url: image.url,
            alt: data.title ?? existing.title,
            sortOrder: index,
          })),
          ...(images ?? []).map((image, index) => ({
            url: image.url,
            alt: data.title ?? existing.title,
            sortOrder: keptImages.length + index,
          })),
        ];
        await tx.productImage.createMany({
          data: finalImages.map((image) => ({ productId: existing.id, ...image })),
        });
      }
      return tx.product.update({
        where: { id: existing.id },
        data: {
          ...data,
          videoUrl,
          status: 'PENDING_REVIEW',
          videoVerified: req.body.videoVerificationFileId ? false : existing.videoVerified,
          publishedAt: null,
        },
        include: { images: true },
      });
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'PRODUCT_UPDATE',
      entityType: 'Product',
      entityId: updated.id,
      before: { title: existing.title, priceCents: existing.priceCents },
      after: { title: updated.title, priceCents: updated.priceCents, status: updated.status },
      req,
    });
    res.json({ data: updated });
  }),
);

router.post(
  '/:id/pause',
  asyncHandler(async (req, res) => {
    const seller = await sellerProfile(req.user!.id);
    const product = await prisma.product.updateMany({
      where: { id: req.params.id, sellerId: seller.userId, status: 'ACTIVE' },
      data: { status: 'PAUSED' },
    });
    if (!product.count) throw conflict('Solo puedes pausar productos activos');
    res.json({ data: { status: 'PAUSED' } });
  }),
);

router.post(
  '/:id/resume',
  asyncHandler(async (req, res) => {
    const seller = await sellerProfile(req.user!.id);
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, sellerId: seller.userId },
    });
    if (!product) throw notFound('Producto no encontrado');
    if (product.status !== 'PAUSED') throw conflict('Solo puedes reenviar a revisión productos pausados');
    const updated = await prisma.product.update({
      where: { id: product.id },
      data: { status: 'PENDING_REVIEW' },
    });
    res.json({ data: updated });
  }),
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const seller = await sellerProfile(req.user!.id);
    const product = await prisma.product.findFirst({
      where: { id: req.params.id, sellerId: seller.userId },
      include: { _count: { select: { orders: true } } },
    });
    if (!product) throw notFound('Producto no encontrado');
    if (product._count.orders > 0) {
      throw conflict('No puedes eliminar un producto con órdenes; archívalo en su lugar');
    }
    await prisma.product.update({
      where: { id: product.id },
      data: { status: 'ARCHIVED' },
    });
    res.status(204).end();
  }),
);

export default router;
