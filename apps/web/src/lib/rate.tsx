import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from './api';

export interface ExchangeRate {
  id: string | null;
  base: 'USD';
  quote: 'VES';
  market: 'bcv';
  rate: number;
  effectiveDate: string;
  fetchedAt: string;
  source: string;
  isManual: boolean;
  stale: boolean;
}

interface RateContextValue {
  rate: ExchangeRate | null;
  loading: boolean;
  error: string | null;
  refresh: () => Promise<void>;
}

const RateContext = createContext<RateContextValue | null>(null);

export function RateProvider({ children }: { children: ReactNode }) {
  const [rate, setRate] = useState<ExchangeRate | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    try {
      const result = await api.get<{ data: ExchangeRate }>('/api/v1/rates/current');
      setRate(result.data);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo obtener la tasa BCV');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(refresh, 30 * 60_000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const value = useMemo(() => ({ rate, loading, error, refresh }), [rate, loading, error, refresh]);
  return <RateContext.Provider value={value}>{children}</RateContext.Provider>;
}

export function useRate() {
  const context = useContext(RateContext);
  if (!context) throw new Error('useRate debe usarse dentro de RateProvider');
  return context;
}
