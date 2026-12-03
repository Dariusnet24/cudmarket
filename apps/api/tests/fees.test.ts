import { describe, expect, it } from 'vitest';
import { calculateDepositFee, calculateOrderAmounts } from '../src/services/feeService';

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
