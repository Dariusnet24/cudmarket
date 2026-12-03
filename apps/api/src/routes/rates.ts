import { Router } from 'express';
import { asyncHandler } from '../lib/errors';
import { getCurrentRate, getRateHistory } from '../services/exchangeRateService';

const router = Router();

router.get(
  '/current',
  asyncHandler(async (_req, res) => {
    const rate = await getCurrentRate();
    res.setHeader('Cache-Control', 'public, max-age=300, stale-while-revalidate=600');
    res.json({ data: rate });
  }),
);

router.get(
  '/history',
  asyncHandler(async (req, res) => {
    const limit = Number(req.query.limit) || 30;
    const history = await getRateHistory(limit);
    res.json({ data: history });
  }),
);

export default router;
