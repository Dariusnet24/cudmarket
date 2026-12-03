import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  conflict,
  notFound,
  parsePagination,
  validateBody,
} from '../lib/errors';
import { authenticate, optionalAuth } from '../middleware/auth';
import { sensitiveLimiter } from '../middleware/rateLimit';

const router = Router();

function clean(text: string) {
  return text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim();
}

router.get(
  '/',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const sort = req.query.sort === 'recent' ? 'recent' : 'top';
    const status = typeof req.query.status === 'string' ? req.query.status : undefined;
    const where = {
      ...(status ? { status: status as never } : { status: { in: ['OPEN', 'PLANNED', 'IN_PROGRESS', 'COMPLETED'] as never[] } }),
    };
    const [items, total] = await Promise.all([
      prisma.forumSuggestion.findMany({
        where,
        include: {
          author: { select: { id: true, fullName: true, avatarUrl: true } },
          _count: { select: { comments: true } },
          ...(req.user
            ? { votes: { where: { userId: req.user.id }, select: { id: true } } }
            : {}),
        },
        orderBy: sort === 'top' ? [{ isPinned: 'desc' }, { upvotes: 'desc' }, { createdAt: 'desc' }] : [{ createdAt: 'desc' }],
        skip,
        take,
      }),
      prisma.forumSuggestion.count({ where }),
    ]);
    res.json({
      data: items.map((item) => ({ ...item, hasVoted: 'votes' in item ? item.votes.length > 0 : false, votes: undefined })),
      meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) },
    });
  }),
);

router.get(
  '/insights/latest',
  asyncHandler(async (_req, res) => {
    const insight = await prisma.aiInsight.findFirst({
      where: { scope: 'FORUM' },
      orderBy: { createdAt: 'desc' },
    });
    if (!insight) return res.json({ data: null });
    res.json({ data: { result: insight.result, model: insight.model, createdAt: insight.createdAt } });
  }),
);

router.get(
  '/:id',
  optionalAuth,
  asyncHandler(async (req, res) => {
    const suggestion = await prisma.forumSuggestion.findUnique({
      where: { id: req.params.id },
      include: {
        author: { select: { id: true, fullName: true, avatarUrl: true } },
        comments: {
          include: { author: { select: { id: true, fullName: true, avatarUrl: true } } },
          orderBy: { createdAt: 'asc' },
          take: 100,
        },
        ...(req.user ? { votes: { where: { userId: req.user.id }, select: { id: true } } } : {}),
      },
    });
    if (!suggestion) throw notFound('Sugerencia no encontrada');
    res.json({
      data: {
        ...suggestion,
        hasVoted: 'votes' in suggestion ? suggestion.votes.length > 0 : false,
        votes: undefined,
      },
    });
  }),
);

router.use(authenticate);

router.post(
  '/',
  sensitiveLimiter,
  validateBody(
    z.object({
      title: z.string().trim().min(8).max(180),
      body: z.string().trim().min(20).max(5000),
      category: z.enum(['GENERAL', 'PAGOS', 'ENVIOS', 'BUSQUEDA', 'SEGURIDAD', 'UX', 'SOPORTE']).default('GENERAL'),
    }),
  ),
  asyncHandler(async (req, res) => {
    const suggestion = await prisma.forumSuggestion.create({
      data: {
        authorId: req.user!.id,
        title: clean(req.body.title),
        body: clean(req.body.body),
        category: req.body.category,
      },
    });
    res.status(201).json({ data: suggestion });
  }),
);

router.post(
  '/:id/vote',
  sensitiveLimiter,
  asyncHandler(async (req, res) => {
    const suggestion = await prisma.forumSuggestion.findUnique({ where: { id: req.params.id } });
    if (!suggestion) throw notFound('Sugerencia no encontrada');
    const existing = await prisma.forumVote.findUnique({
      where: { suggestionId_userId: { suggestionId: suggestion.id, userId: req.user!.id } },
    });
    const result = await prisma.$transaction(async (tx) => {
      if (existing) {
        await tx.forumVote.delete({ where: { id: existing.id } });
        const updated = await tx.forumSuggestion.update({
          where: { id: suggestion.id },
          data: { upvotes: { decrement: 1 } },
        });
        return { voted: false, upvotes: Math.max(0, updated.upvotes) };
      }
      await tx.forumVote.create({
        data: { suggestionId: suggestion.id, userId: req.user!.id },
      });
      const updated = await tx.forumSuggestion.update({
        where: { id: suggestion.id },
        data: { upvotes: { increment: 1 } },
      });
      return { voted: true, upvotes: updated.upvotes };
    });
    res.json({ data: result });
  }),
);

router.post(
  '/:id/comments',
  sensitiveLimiter,
  validateBody(z.object({ body: z.string().trim().min(2).max(2000) })),
  asyncHandler(async (req, res) => {
    const suggestion = await prisma.forumSuggestion.findUnique({ where: { id: req.params.id } });
    if (!suggestion) throw notFound('Sugerencia no encontrada');
    if (suggestion.status === 'REJECTED') throw conflict('La sugerencia está cerrada');
    const comment = await prisma.forumComment.create({
      data: {
        suggestionId: suggestion.id,
        authorId: req.user!.id,
        body: clean(req.body.body),
      },
      include: { author: { select: { id: true, fullName: true, avatarUrl: true } } },
    });
    res.status(201).json({ data: comment });
  }),
);

export default router;
