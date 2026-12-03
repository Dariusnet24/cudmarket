import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import {
  asyncHandler,
  conflict,
  forbidden,
  notFound,
  parsePagination,
  unprocessable,
  validateBody,
} from '../lib/errors';
import { authenticate, requireKyc } from '../middleware/auth';
import { financialLimiter, sensitiveLimiter } from '../middleware/rateLimit';
import { computeDepositQuote } from '../services/feeService';
import { getNumericSetting, getSettings } from '../services/settingsService';
import { decryptPII, encryptPII, maskLast4 } from '../lib/crypto';
import { writeAudit } from '../services/auditService';
import { notify } from '../services/notificationService';
import {
  reserveWithdrawal,
  releaseWithdrawalReservation,
  reserveVesWithdrawal,
  releaseVesWithdrawalReservation,
  getVesWalletSummary,
  withSerializableRetry,
} from '../services/walletService';
import {
  convertVesCentsToUsdCents,
  getCurrentRate,
} from '../services/exchangeRateService';

const router = Router();
router.use(authenticate);

async function getWallet(userId: string) {
  return prisma.wallet.upsert({
    where: { userId },
    create: { userId },
    update: {},
  });
}

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const [wallet, vesWallet, recent, vesRecent, rate] = await Promise.all([
      getWallet(req.user!.id),
      getVesWalletSummary(req.user!.id),
      prisma.ledgerEntry.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      prisma.vesLedgerEntry.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 10,
      }),
      getCurrentRate(),
    ]);
    res.json({ data: { wallet, vesWallet, recent, vesRecent, rate } });
  }),
);

router.get(
  '/ves-ledger',
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    const where = { userId: req.user!.id, ...(type ? { type: type as never } : {}) };
    const [items, total] = await Promise.all([
      prisma.vesLedgerEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.vesLedgerEntry.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.get(
  '/ledger',
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    const where = { userId: req.user!.id, ...(type ? { type: type as never } : {}) };
    const [items, total] = await Promise.all([
      prisma.ledgerEntry.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.ledgerEntry.count({ where }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.get(
  '/deposit-info',
  asyncHandler(async (_req, res) => {
    const [banks, tiers, minDeposit, minWithdrawal, feeMin, feeMax, rate] = await Promise.all([
      prisma.platformBankAccount.findMany({
        where: { isActive: true },
        orderBy: { createdAt: 'asc' },
      }),
      prisma.depositFeeTier.findMany({
        where: { isActive: true },
        orderBy: [{ sortOrder: 'asc' }, { minAmountCents: 'asc' }],
      }),
      getNumericSetting('min_deposit_cents'),
      getNumericSetting('min_withdrawal_cents'),
      getNumericSetting('deposit_fee_min_bps'),
      getNumericSetting('deposit_fee_max_bps'),
      getCurrentRate(),
    ]);
    res.json({
      data: {
        minDepositCents: minDeposit,
        minWithdrawalCents: minWithdrawal,
        feeRange: { minBps: feeMin, maxBps: feeMax },
        tiers,
        rate,
        banks: banks.map((b) => ({
          id: b.id,
          bankName: b.bankName,
          accountHolder: b.accountHolder,
          accountNumber: decryptPII(b.accountNumberEncrypted),
          accountType: b.accountType,
          rif: b.rif,
          currency: b.currency,
          instructions: b.instructions,
        })),
      },
    });
  }),
);

router.post(
  '/deposit-quote',
  validateBody(
    z.object({
      amountCents: z.number().int().positive().max(2_000_000_000),
      currency: z.enum(['USD', 'VES']).default('USD'),
    }),
  ),
  asyncHandler(async (req, res) => {
    const quote = await computeDepositQuote(req.body.amountCents, req.body.currency);
    const settings = await getSettings();
    res.json({
      data: {
        ...quote,
        amountCents: req.body.amountCents,
        currency: req.body.currency,
        minDepositCents: settings.min_deposit_cents,
        feeRange: {
          minBps: settings.deposit_fee_min_bps,
          maxBps: settings.deposit_fee_max_bps,
        },
      },
    });
  }),
);

router.post(
  '/deposits',
  financialLimiter,
  validateBody(
    z.object({
      amountCents: z.number().int().positive().max(2_000_000_000),
      bankAccountId: z.string().uuid(),
      senderName: z.string().trim().min(3).max(180),
      senderBank: z.string().trim().min(2).max(120),
      senderAccount: z.string().trim().regex(/^[0-9]{6,30}$/),
      bankReference: z.string().trim().min(3).max(100),
      proofFileId: z.string().uuid().optional(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const bank = await prisma.platformBankAccount.findFirst({
      where: { id: req.body.bankAccountId, isActive: true },
    });
    if (!bank) throw notFound('Cuenta bancaria oficial no disponible');
    const currency = bank.currency;
    const quote = await computeDepositQuote(req.body.amountCents, currency);
    if (currency === 'VES' && !quote.exchangeRate) {
      throw conflict('No se pudo obtener la tasa BCV para el depósito en bolívares');
    }
    let proofUrl: string | null = null;
    if (req.body.proofFileId) {
      const file = await prisma.fileObject.findFirst({
        where: { id: req.body.proofFileId, ownerId: req.user!.id, kind: 'DEPOSIT_PROOF' },
      });
      if (!file) throw unprocessable('Comprobante inválido');
      proofUrl = file.url;
    }
    const duplicate = await prisma.depositRequest.findUnique({
      where: {
        userId_bankReference: { userId: req.user!.id, bankReference: req.body.bankReference },
      },
    });
    if (duplicate) throw conflict('Ya existe un depósito con esa referencia bancaria');

    const deposit = await prisma.depositRequest.create({
      data: {
        userId: req.user!.id,
        currency,
        amountCents: req.body.amountCents,
        feeBps: quote.feeBps,
        feeCents: quote.feeCents,
        netCents: quote.netCents,
        exchangeRate: quote.exchangeRate,
        usdEquivalentCents: quote.usdEquivalentCents,
        senderName: req.body.senderName,
        senderBank: req.body.senderBank,
        senderAccountEncrypted: encryptPII(req.body.senderAccount),
        senderAccountLast4: maskLast4(req.body.senderAccount),
        bankReference: req.body.bankReference,
        proofUrl,
        bankAccountId: bank.id,
      },
    });
    const amountLabel =
      currency === 'VES'
        ? `Bs. ${(req.body.amountCents / 100).toLocaleString('es-VE', { minimumFractionDigits: 2 })}`
        : `$${(req.body.amountCents / 100).toFixed(2)}`;
    await notify(req.user!.id, {
      type: 'DEPOSIT_PENDING',
      title: 'Depósito en verificación',
      body: `Registramos tu depósito de ${amountLabel}. Un administrador validará la transferencia.`,
      data: { depositId: deposit.id, currency },
    });
    await writeAudit({
      actorId: req.user!.id,
      actorRole: req.user!.role,
      action: 'DEPOSIT_REQUEST',
      entityType: 'DepositRequest',
      entityId: deposit.id,
      after: {
        currency,
        amountCents: deposit.amountCents,
        feeBps: deposit.feeBps,
        feeCents: deposit.feeCents,
        netCents: deposit.netCents,
        exchangeRate: deposit.exchangeRate,
        usdEquivalentCents: deposit.usdEquivalentCents,
        bankReference: deposit.bankReference,
      },
      req,
    });
    res.status(201).json({
      data: {
        id: deposit.id,
        status: deposit.status,
        currency,
        amountCents: deposit.amountCents,
        feeCents: deposit.feeCents,
        netCents: deposit.netCents,
        exchangeRate: deposit.exchangeRate,
        usdEquivalentCents: deposit.usdEquivalentCents,
        createdAt: deposit.createdAt,
      },
    });
  }),
);

router.get(
  '/deposits',
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const [items, total] = await Promise.all([
      prisma.depositRequest.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.depositRequest.count({ where: { userId: req.user!.id } }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.post(
  '/withdrawals',
  requireKyc(['BUYER', 'SELLER']),
  financialLimiter,
  validateBody(
    z.object({
      amountCents: z.number().int().positive().max(1_000_000_000),
      bankAccountId: z.string().uuid(),
    }),
  ),
  asyncHandler(async (req, res) => {
    const account = await prisma.userBankAccount.findFirst({
      where: { id: req.body.bankAccountId, userId: req.user!.id },
    });
    if (!account) throw notFound('Cuenta bancaria no encontrada');
    const currency = account.currency;
    const min = await getNumericSetting('min_withdrawal_cents');
    let rateSnapshot: Awaited<ReturnType<typeof getCurrentRate>> | null = null;
    if (currency === 'VES') {
      rateSnapshot = await getCurrentRate();
      const usdEquivalent = convertVesCentsToUsdCents(req.body.amountCents, rateSnapshot.rate);
      if (usdEquivalent < min) {
        throw unprocessable(
          `El retiro mínimo equivale a $${(min / 100).toFixed(2)} (Bs. ${((min * rateSnapshot.rate) / 100).toFixed(2)} a la tasa actual)`,
        );
      }
    } else if (req.body.amountCents < min) {
      throw unprocessable(`El retiro mínimo es de $${(min / 100).toFixed(2)}`);
    }

    if (currency === 'VES') {
      const vesWallet = await getVesWalletSummary(req.user!.id);
      if (vesWallet.withdrawableCents < req.body.amountCents) {
        throw conflict(
          'Solo puedes retirar bolívares de ventas completadas o créditos verificados por un administrador',
        );
      }
    } else {
      const wallet = await getWallet(req.user!.id);
      if (wallet.withdrawableCents < req.body.amountCents) {
        throw conflict(
          'Solo puedes retirar ganancias de ventas completadas o saldo acreditado por un administrador',
        );
      }
    }

    const withdrawal = await withSerializableRetry(async (tx) => {
      const created = await tx.withdrawalRequest.create({
        data: {
          userId: req.user!.id,
          currency,
          amountCents: req.body.amountCents,
          feeCents: 0,
          netCents: req.body.amountCents,
          exchangeRate: rateSnapshot?.rate,
          bankName: account.bankName,
          accountHolder: account.accountHolder,
          accountNumberEncrypted: account.accountNumberEncrypted,
          accountNumberLast4: account.accountNumberLast4,
          accountType: account.accountType,
          documentId: account.documentId,
          status: 'PENDING',
        },
      });
      if (currency === 'VES' && rateSnapshot) {
        await reserveVesWithdrawal(tx, {
          userId: req.user!.id,
          amountCents: req.body.amountCents,
          withdrawalId: created.id,
          exchangeRate: rateSnapshot.rate,
        });
      } else {
        await reserveWithdrawal(tx, {
          userId: req.user!.id,
          amountCents: req.body.amountCents,
          withdrawalId: created.id,
        });
      }
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'WITHDRAWAL_REQUEST',
          entityType: 'WithdrawalRequest',
          entityId: created.id,
          after: {
            currency,
            amountCents: created.amountCents,
            exchangeRate: created.exchangeRate,
            bankName: created.bankName,
            accountLast4: created.accountNumberLast4,
          },
          req,
        },
        tx,
      );
      return created;
    });

    const amountLabel =
      currency === 'VES'
        ? `Bs. ${(withdrawal.amountCents / 100).toLocaleString('es-VE', { minimumFractionDigits: 2 })}`
        : `$${(withdrawal.amountCents / 100).toFixed(2)}`;
    await notify(req.user!.id, {
      type: 'WITHDRAWAL_PENDING',
      title: 'Retiro en revisión',
      body: `Tu solicitud de retiro por ${amountLabel} está pendiente de aprobación.`,
      data: { withdrawalId: withdrawal.id, currency },
    });
    res.status(201).json({
      data: {
        id: withdrawal.id,
        status: withdrawal.status,
        currency,
        amountCents: withdrawal.amountCents,
        netCents: withdrawal.netCents,
        exchangeRate: withdrawal.exchangeRate,
        createdAt: withdrawal.createdAt,
      },
    });
  }),
);

router.get(
  '/withdrawals',
  asyncHandler(async (req, res) => {
    const { skip, take, page, pageSize } = parsePagination(req.query as Record<string, unknown>);
    const [items, total] = await Promise.all([
      prisma.withdrawalRequest.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        skip,
        take,
      }),
      prisma.withdrawalRequest.count({ where: { userId: req.user!.id } }),
    ]);
    res.json({ data: items, meta: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
  }),
);

router.post(
  '/withdrawals/:id/cancel',
  sensitiveLimiter,
  asyncHandler(async (req, res) => {
    const withdrawal = await prisma.withdrawalRequest.findFirst({
      where: { id: req.params.id, userId: req.user!.id },
    });
    if (!withdrawal) throw notFound('Retiro no encontrado');
    if (withdrawal.status !== 'PENDING') throw conflict('Solo puedes cancelar retiros pendientes');
    await withSerializableRetry(async (tx) => {
      const changed = await tx.withdrawalRequest.updateMany({
        where: { id: withdrawal.id, status: 'PENDING' },
        data: { status: 'CANCELLED', reviewedAt: new Date(), reviewNotes: 'Cancelado por el usuario' },
      });
      if (changed.count !== 1) throw conflict('El retiro ya fue procesado');
      if (withdrawal.currency === 'VES') {
        await releaseVesWithdrawalReservation(tx, {
          userId: withdrawal.userId,
          amountCents: withdrawal.amountCents,
          withdrawalId: withdrawal.id,
          reason: 'Cancelado por el usuario',
        });
      } else {
        await releaseWithdrawalReservation(tx, {
          userId: withdrawal.userId,
          amountCents: withdrawal.amountCents,
          withdrawalId: withdrawal.id,
          reason: 'Cancelado por el usuario',
        });
      }
      await writeAudit(
        {
          actorId: req.user!.id,
          actorRole: req.user!.role,
          action: 'WITHDRAWAL_CANCEL',
          entityType: 'WithdrawalRequest',
          entityId: withdrawal.id,
          after: { status: 'CANCELLED' },
          req,
        },
        tx,
      );
    });
    res.json({ data: { status: 'CANCELLED' } });
  }),
);

export default router;
