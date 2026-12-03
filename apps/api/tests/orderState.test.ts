import { describe, expect, it } from 'vitest';
import { assertTransition, canCancel, ORDER_TRANSITIONS } from '../src/services/orderStateMachine';
import { localSearchIntent } from '../src/services/aiService';

describe('máquina de estados de orden', () => {
  it('permite el flujo feliz de una orden', () => {
    const flow = [
      'ESCROW_HELD',
      'AWAITING_DROPOFF',
      'IN_INSPECTION',
      'READY_FOR_PICKUP',
      'COMPLETED',
    ] as const;
    for (let i = 0; i < flow.length - 1; i += 1) {
      expect(() => assertTransition(flow[i], flow[i + 1])).not.toThrow();
    }
  });

  it('bloquea transiciones inválidas', () => {
    expect(() => assertTransition('COMPLETED', 'IN_TRANSIT')).toThrow();
    expect(() => assertTransition('ESCROW_HELD', 'COMPLETED')).toThrow();
    expect(() => assertTransition('REFUNDED', 'COMPLETED')).toThrow();
  });

  it('no permite salir de estados terminales', () => {
    expect(ORDER_TRANSITIONS.COMPLETED).toHaveLength(0);
    expect(ORDER_TRANSITIONS.REFUNDED).toHaveLength(0);
    expect(ORDER_TRANSITIONS.CANCELLED).toHaveLength(0);
  });

  it('solo permite cancelar antes del despacho', () => {
    expect(canCancel('ESCROW_HELD', 'BUYER')).toBe(true);
    expect(canCancel('AWAITING_DROPOFF', 'SELLER')).toBe(true);
    expect(canCancel('IN_INSPECTION', 'BUYER')).toBe(false);
    expect(canCancel('READY_FOR_PICKUP', 'BUYER')).toBe(false);
  });
});

describe('búsqueda local con IA fallback', () => {
  it('interpreta condición y rango de precio', () => {
    const intent = localSearchIntent('laptop usada de 300 a 500');
    expect(intent.condition).toBe('USED');
    expect(intent.minPrice).toBe(300);
    expect(intent.maxPrice).toBe(500);
    expect(intent.keywords.length).toBeGreaterThan(0);
  });

  it('normaliza errores de escritura y sinónimos', () => {
    const intent = localSearchIntent('nesesito un celular barato');
    expect(intent.keywords).toContain('celular');
    expect(intent.keywords).toContain('smartphone');
  });

  it('detecta precio máximo', () => {
    const intent = localSearchIntent('audifonos hasta 80');
    expect(intent.maxPrice).toBe(80);
  });
});
