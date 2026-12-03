import { describe, expect, it } from 'vitest';
import {
  calculateDepositFee,
  calculateOrderAmounts,
  calculateOrderAmountsVes,
} from '../src/services/feeService';
import {
  convertUsdCentsToVesCents,
  convertVesCentsToUsdCents,
} from '../src/services/exchangeRateService';

describe('computeDepositFee', () => {
  it('calcula 0.30% para montos bajos', () => {
    const result = calculateDepositFee(10_000, 30);
    expect(result.feeCents).toBe(30);
    expect(result.netCents).toBe(9_970);
  });

  it('calcula 0.15% para montos altos', () => {
    const result = calculateDepositFee(1_000_000, 15);
    expect(result.feeCents).toBe(1_500);
    expect(result.netCents).toBe(998_500);
  });

  it('redondea el fee hacia arriba al centavo', () => {
    expect(calculateDepositFee(333, 30).feeCents).toBe(1);
  });

  it('rechaza montos inválidos', () => {
    expect(() => calculateDepositFee(0, 30)).toThrow();
    expect(() => calculateDepositFee(-10, 30)).toThrow();
    expect(() => calculateDepositFee(100, -1)).toThrow();
  });
});

describe('calculateOrderAmounts', () => {
  it('calcula comisión y neto del vendedor', () => {
    const result = calculateOrderAmounts(100_000, 1, 500, 800);
    expect(result.subtotalCents).toBe(100_000);
    expect(result.platformFeeCents).toBe(8_000);
    expect(result.sellerNetCents).toBe(92_000);
    expect(result.totalCents).toBe(100_500);
  });

  it('no cobra comisión sobre el envío', () => {
    const result = calculateOrderAmounts(50_000, 2, 1_200, 500);
    expect(result.platformFeeCents).toBe(5_000);
    expect(result.totalCents).toBe(101_200);
  });

  it('aplica comisión reducida por nivel', () => {
    const bronze = calculateOrderAmounts(100_000, 1, 0, 800);
    const diamond = calculateOrderAmounts(100_000, 1, 0, 250);
    expect(diamond.sellerNetCents).toBeGreaterThan(bronze.sellerNetCents);
  });
});

describe('equivalencia USD/VES con tasa congelada', () => {
  it('convierte $100 a Bs con la tasa BCV de 934,30', () => {
    expect(convertUsdCentsToVesCents(10_000, 934.3)).toBe(9_343_000);
  });

  it('redondea al centavo de bolívar', () => {
    expect(convertUsdCentsToVesCents(333, 934.2954)).toBe(311_120);
  });

  it('convierte Bs a USD para equivalencias de saldo', () => {
    expect(convertVesCentsToUsdCents(9_343_000, 934.3)).toBe(10_000);
  });

  it('congela la equivalencia de la orden y conserva el neto del vendedor', () => {
    const usd = calculateOrderAmounts(10_000, 1, 0, 800);
    const ves = calculateOrderAmountsVes(usd, 934.3);
    expect(ves.subtotalVesCents).toBe(9_343_000);
    expect(ves.platformFeeVesCents).toBe(747_440);
    expect(ves.sellerNetVesCents).toBe(8_595_560);
    expect(ves.totalVesCents).toBe(9_343_000);
  });

  it('no altera la equivalencia si la tasa cambia después', () => {
    const usd = calculateOrderAmounts(10_000, 1, 500, 800);
    const frozen = calculateOrderAmountsVes(usd, 934.3);
    const recalculatedAtNewRate = calculateOrderAmountsVes(usd, 1_050.75);
    expect(frozen.totalVesCents).not.toBe(recalculatedAtNewRate.totalVesCents);
    expect(frozen.totalVesCents).toBe(9_810_150);
    expect(frozen.sellerNetVesCents).toBe(8_595_560);
  });
});
