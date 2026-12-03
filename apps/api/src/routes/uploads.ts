import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { asyncHandler, forbidden, notFound, unprocessable } from '../lib/errors';
import { authenticate } from '../middleware/auth';
import { uploadLimiter } from '../middleware/rateLimit';
import { env } from '../config/env';
import { fetchUpload, isPublicKind, storeUpload } from '../services/storageService';
import { prisma } from '../lib/prisma';
import { PERMISSIONS } from '../lib/permissions';
import { writeAudit } from '../services/auditService';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: env.MAX_UPLOAD_MB * 1024 * 1024, files: 1, fields: 4 },
});

const kindSchema = z.enum([
  'KYC_DOCUMENT',
  'SELFIE',
  'PRODUCT_IMAGE',
  'PRODUCT_VIDEO',
  'DEPOSIT_PROOF',
  'APPEAL_EVIDENCE',
  'AVATAR',
  'INSPECTION_PHOTO',
]);

function assertKindAllowed(role: string, kind: z.infer<typeof kindSchema>) {
  if (['PRODUCT_IMAGE', 'PRODUCT_VIDEO'].includes(kind) && role !== 'SELLER') {
    throw forbidden('Solo los vendedores pueden subir imágenes o videos de producto');
  }
  if (kind === 'INSPECTION_PHOTO' && role !== 'PARTNER') {
    throw forbidden('Solo los aliados comerciales pueden subir fotos de inspección');
  }
}

router.post(
  '/',
  authenticate,
  uploadLimiter,
  upload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw unprocessable('Debes adjuntar un archivo en el campo "file"');
    const kindResult = kindSchema.safeParse(req.body?.kind);
    if (!kindResult.success) throw unprocessable('Tipo de archivo (kind) inválido');
    assertKindAllowed(req.user!.role, kindResult.data);
    if (kindResult.data === 'PRODUCT_VIDEO' && req.user!.role !== 'SELLER') {
      throw forbidden('Solo vendedores pueden subir video de verificación');
    }
    const file = await storeUpload({
      ownerId: req.user!.id,
      kind: kindResult.data,
      buffer: req.file.buffer,
      mimeType: req.file.mimetype,
      originalName: req.file.originalname,
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'FILE_UPLOAD',
      entityType: 'FileObject',
      entityId: file.id,
      after: { kind: file.kind, size: file.sizeBytes, mime: file.mimeType },
      req,
    });
    res.status(201).json({
      data: {
        id: file.id,
        url: file.url,
        kind: file.kind,
        mimeType: file.mimeType,
        sizeBytes: file.sizeBytes,
      },
    });
  }),
);

router.get(
  '/:id/public',
  asyncHandler(async (req, res) => {
    const file = await prisma.fileObject.findUnique({ where: { id: req.params.id } });
    if (!file || !isPublicKind(file.kind)) throw notFound('Archivo no encontrado');
    const result = await fetchUpload(file);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400, immutable');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (result.size) res.setHeader('Content-Length', String(result.size));
    result.stream.pipe(res);
  }),
);

router.use(authenticate);

function canAccessFile(
  user: NonNullable<import('express').Request['user']>,
  ownerId: string,
  kind: string,
): boolean {
  if (user.id === ownerId) return true;
  if (user.role === 'MASTER') return true;
  if (user.role !== 'SUBADMIN') return false;
  const map: Record<string, string> = {
    KYC_DOCUMENT: PERMISSIONS.KYC_REVIEW,
    SELFIE: PERMISSIONS.KYC_REVIEW,
    DEPOSIT_PROOF: PERMISSIONS.DEPOSIT_REVIEW,
    PRODUCT_VIDEO: PERMISSIONS.PRODUCT_MODERATE,
    APPEAL_EVIDENCE: PERMISSIONS.APPEAL_RESOLVE,
    INSPECTION_PHOTO: PERMISSIONS.ORDER_VIEW_ALL,
  };
  const permission = map[kind];
  return Boolean(permission && user.permissions.includes(permission));
}

router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const file = await prisma.fileObject.findUnique({ where: { id: req.params.id } });
    if (!file) throw notFound('Archivo no encontrado');
    if (!canAccessFile(req.user!, file.ownerId, file.kind)) throw forbidden('No puedes acceder a este archivo');
    const result = await fetchUpload(file);
    res.setHeader('Content-Type', result.contentType);
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Disposition', `inline; filename="${file.id}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (result.size) res.setHeader('Content-Length', String(result.size));
    result.stream.pipe(res);
  }),
);

export default router;
