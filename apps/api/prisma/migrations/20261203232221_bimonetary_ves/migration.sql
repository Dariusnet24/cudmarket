/*
  Warnings:

  - The `currency` column on the `PlatformBankAccount` table would be dropped and recreated. This will lead to data loss if there is data in the column.

*/
-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('USD', 'VES');

-- AlterTable
ALTER TABLE "DepositRequest" ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'USD',
ADD COLUMN     "exchangeRate" DECIMAL(18,4),
ADD COLUMN     "usdEquivalentCents" INTEGER;

-- AlterTable
ALTER TABLE "Order" ADD COLUMN     "buyerVesWithdrawableSpentCents" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN     "exchangeRate" DECIMAL(18,4),
ADD COLUMN     "paymentCurrency" "Currency" NOT NULL DEFAULT 'USD',
ADD COLUMN     "platformFeeVesCents" INTEGER,
ADD COLUMN     "sellerNetVesCents" INTEGER,
ADD COLUMN     "shippingVesCents" INTEGER,
ADD COLUMN     "subtotalVesCents" INTEGER,
ADD COLUMN     "totalVesCents" INTEGER;

-- AlterTable
ALTER TABLE "PlatformBankAccount" ALTER COLUMN "currency" DROP DEFAULT;
ALTER TABLE "PlatformBankAccount"
  ALTER COLUMN "currency" TYPE "Currency"
  USING ("currency"::text)::"Currency";
ALTER TABLE "PlatformBankAccount" ALTER COLUMN "currency" SET DEFAULT 'USD'::"Currency";

-- AlterTable
ALTER TABLE "PlatformLedgerEntry" ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'USD';

-- AlterTable
ALTER TABLE "UserBankAccount" ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'USD';

-- AlterTable
ALTER TABLE "WithdrawalRequest" ADD COLUMN     "currency" "Currency" NOT NULL DEFAULT 'USD',
ADD COLUMN     "exchangeRate" DECIMAL(18,4);

-- CreateTable
CREATE TABLE "VesWallet" (
    "id" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "availableCents" INTEGER NOT NULL DEFAULT 0,
    "escrowCents" INTEGER NOT NULL DEFAULT 0,
    "pendingCents" INTEGER NOT NULL DEFAULT 0,
    "withdrawableCents" INTEGER NOT NULL DEFAULT 0,
    "totalDepositedCents" INTEGER NOT NULL DEFAULT 0,
    "totalWithdrawnCents" INTEGER NOT NULL DEFAULT 0,
    "version" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "VesWallet_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "VesLedgerEntry" (
    "id" UUID NOT NULL,
    "walletId" UUID NOT NULL,
    "userId" UUID NOT NULL,
    "type" "LedgerType" NOT NULL,
    "direction" "LedgerDirection" NOT NULL,
    "amountCents" INTEGER NOT NULL,
    "availableAfterCents" INTEGER NOT NULL,
    "escrowAfterCents" INTEGER NOT NULL,
    "pendingAfterCents" INTEGER NOT NULL,
    "withdrawableAfterCents" INTEGER NOT NULL,
    "exchangeRate" DECIMAL(18,4),
    "referenceType" VARCHAR(40),
    "referenceId" UUID,
    "description" VARCHAR(300) NOT NULL,
    "idempotencyKey" VARCHAR(120) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "VesLedgerEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangeRate" (
    "id" UUID NOT NULL,
    "base" VARCHAR(3) NOT NULL DEFAULT 'USD',
    "quote" VARCHAR(3) NOT NULL DEFAULT 'VES',
    "market" VARCHAR(32) NOT NULL DEFAULT 'bcv',
    "rate" DECIMAL(18,4) NOT NULL,
    "source" VARCHAR(40) NOT NULL DEFAULT 'cotizave',
    "effectiveDate" DATE NOT NULL,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "isManual" BOOLEAN NOT NULL DEFAULT false,
    "raw" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExchangeRate_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "VesWallet_userId_key" ON "VesWallet"("userId");

-- CreateIndex
CREATE INDEX "VesWallet_updatedAt_idx" ON "VesWallet"("updatedAt");

-- CreateIndex
CREATE UNIQUE INDEX "VesLedgerEntry_idempotencyKey_key" ON "VesLedgerEntry"("idempotencyKey");

-- CreateIndex
CREATE INDEX "VesLedgerEntry_walletId_createdAt_idx" ON "VesLedgerEntry"("walletId", "createdAt");

-- CreateIndex
CREATE INDEX "VesLedgerEntry_userId_createdAt_idx" ON "VesLedgerEntry"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "VesLedgerEntry_referenceType_referenceId_idx" ON "VesLedgerEntry"("referenceType", "referenceId");

-- CreateIndex
CREATE INDEX "ExchangeRate_market_effectiveDate_idx" ON "ExchangeRate"("market", "effectiveDate");

-- CreateIndex
CREATE INDEX "ExchangeRate_fetchedAt_idx" ON "ExchangeRate"("fetchedAt");

-- AddForeignKey
ALTER TABLE "VesWallet" ADD CONSTRAINT "VesWallet_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "VesLedgerEntry" ADD CONSTRAINT "VesLedgerEntry_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "VesWallet"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
