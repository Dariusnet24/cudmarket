import { CreateBucketCommand, GetObjectCommand, HeadBucketCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import type { FileKind } from '@prisma/client';
import { env, isProduction } from '../config/env';
import { prisma } from '../lib/prisma';
import { AppError } from '../lib/errors';
import { logger } from '../lib/logger';

const EXT_BY_MIME: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

const IMAGE_KINDS: FileKind[] = ['PRODUCT_IMAGE', 'AVATAR'];
const DOC_KINDS: FileKind[] = ['KYC_DOCUMENT', 'SELFIE', 'DEPOSIT_PROOF', 'APPEAL_EVIDENCE', 'INSPECTION_PHOTO'];

export function isPublicKind(kind: FileKind): boolean {
  return IMAGE_KINDS.includes(kind);
}

export function allowedMimesForKind(kind: FileKind): string[] {
  if (kind === 'PRODUCT_VIDEO') return ['video/mp4', 'video/quicktime', 'video/webm'];
  if (kind === 'KYC_DOCUMENT') return ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  if (kind === 'SELFIE') return ['image/jpeg', 'image/png', 'image/webp'];
  if (DOC_KINDS.includes(kind)) return ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
  return ['image/jpeg', 'image/png', 'image/webp'];
}

function hasSignature(buffer: Buffer, mime: string): boolean {
  if (buffer.length < 12) return false;
  switch (mime) {
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/png':
      return buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    case 'image/webp':
      return buffer.subarray(0, 4).toString() === 'RIFF' && buffer.subarray(8, 12).toString() === 'WEBP';
    case 'application/pdf':
      return buffer.subarray(0, 5).toString() === '%PDF-';
    case 'video/mp4':
    case 'video/quicktime':
      return buffer.subarray(4, 8).toString() === 'ftyp';
    case 'video/webm':
      return buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3;
    default:
      return false;
  }
}

function uploadRoot(): string {
  return path.isAbsolute(env.UPLOAD_DIR)
    ? env.UPLOAD_DIR
    : path.resolve(process.cwd(), env.UPLOAD_DIR);
}

let s3: S3Client | null = null;
function s3Client(): S3Client {
  if (!s3) {
    if (!env.S3_ENDPOINT || !env.S3_BUCKET || !env.S3_ACCESS_KEY_ID || !env.S3_SECRET_ACCESS_KEY) {
      throw new AppError('Almacenamiento S3 no configurado', 500, 'STORAGE_NOT_CONFIGURED');
    }
    s3 = new S3Client({
      region: env.S3_REGION,
      endpoint: env.S3_ENDPOINT,
      forcePathStyle: true,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }
  return s3;
}

export async function initStorage() {
  if (env.STORAGE_DRIVER === 'local') {
    await fsp.mkdir(uploadRoot(), { recursive: true });
    logger.info({ dir: uploadRoot() }, 'Almacenamiento local listo');
    return;
  }
  try {
    await s3Client().send(new HeadBucketCommand({ Bucket: env.S3_BUCKET }));
  } catch {
    try {
      await s3Client().send(new CreateBucketCommand({ Bucket: env.S3_BUCKET }));
    } catch (error) {
      logger.warn({ error }, 'No se pudo verificar/crear el bucket S3; revisa credenciales');
    }
  }
}

export async function storeUpload(input: {
  ownerId: string;
  kind: FileKind;
  buffer: Buffer;
  mimeType: string;
  originalName: string;
}) {
  const allowed = allowedMimesForKind(input.kind);
  if (!allowed.includes(input.mimeType)) {
    throw new AppError(
      `Tipo de archivo no permitido para ${input.kind}. Permitidos: ${allowed.join(', ')}`,
      422,
      'INVALID_FILE_TYPE',
    );
  }
  if (!hasSignature(input.buffer, input.mimeType)) {
    throw new AppError('El contenido del archivo no coincide con su tipo declarado', 422, 'INVALID_FILE_SIGNATURE');
  }
  const ext = EXT_BY_MIME[input.mimeType] ?? 'bin';
  const now = new Date();
  const key = `${input.kind.toLowerCase()}/${now.getUTCFullYear()}/${String(now.getUTCMonth() + 1).padStart(2, '0')}/${randomUUID()}.${ext}`;
  const storage = env.STORAGE_DRIVER;

  if (storage === 'local') {
    const target = path.resolve(uploadRoot(), key);
    if (!target.startsWith(uploadRoot() + path.sep)) {
      throw new AppError('Ruta de almacenamiento inválida', 500, 'STORAGE_PATH_INVALID');
    }
    await fsp.mkdir(path.dirname(target), { recursive: true });
    await fsp.writeFile(target, input.buffer, { mode: 0o600 });
  } else {
    await s3Client().send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: key,
        Body: input.buffer,
        ContentType: input.mimeType,
        ServerSideEncryption: 'AES256',
        Metadata: { owner: input.ownerId, kind: input.kind },
      }),
    );
  }

  const created = await prisma.fileObject.create({
    data: {
      ownerId: input.ownerId,
      kind: input.kind,
      storage,
      storageKey: key,
      url: '',
      mimeType: input.mimeType,
      sizeBytes: input.buffer.length,
    },
  });
  const url = isPublicKind(input.kind)
    ? `/api/v1/files/${created.id}/public`
    : `/api/v1/files/${created.id}`;
  return prisma.fileObject.update({ where: { id: created.id }, data: { url } });
}

export async function fetchUpload(file: { storage: string; storageKey: string; mimeType: string }) {
  if (file.storage === 'local') {
    const target = path.resolve(uploadRoot(), file.storageKey);
    if (!target.startsWith(uploadRoot() + path.sep) || !fs.existsSync(target)) {
      throw new AppError('Archivo no encontrado', 404, 'FILE_NOT_FOUND');
    }
    return { stream: fs.createReadStream(target), contentType: file.mimeType, size: fs.statSync(target).size };
  }
  const response = await s3Client().send(
    new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: file.storageKey }),
  );
  if (!response.Body) throw new AppError('Archivo no encontrado', 404, 'FILE_NOT_FOUND');
  return {
    stream: response.Body as NodeJS.ReadableStream,
    contentType: response.ContentType ?? file.mimeType,
    size: response.ContentLength,
  };
}

/** Borra físicamente uploads huérfanos (nunca se usa para evidencia financiera). */
export async function deleteUpload(storage: string, key: string) {
  if (isProduction) return;
  if (storage === 'local') {
    const target = path.resolve(uploadRoot(), key);
    if (target.startsWith(uploadRoot() + path.sep)) await fsp.unlink(target).catch(() => undefined);
  }
}
