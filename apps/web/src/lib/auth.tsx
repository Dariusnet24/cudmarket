import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { User } from '../types';
import {
  api,
  authRequest,
  bootstrapSession,
  clearCsrf,
  csrfRequest,
  apiUrl,
  setAccessToken,
  setCsrf,
} from './api';

interface AuthContextValue {
  user: User | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  register: (input: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
  }) => Promise<void>;
  logout: () => Promise<void>;
  reload: () => Promise<void>;
  updateUser: (patch: Partial<User>) => void;
  hasPermission: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    const me = await api.get<{ data: User }>('/api/v1/auth/me');
    setUser(me.data);
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const session = await bootstrapSession();
        if (session && active) await loadMe();
      } catch {
        if (active) {
          setUser(null);
          setAccessToken(null);
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [loadMe]);

  const login = useCallback(
    async (email: string, password: string) => {
      const result = await authRequest<{
        data: { accessToken: string; csrfToken: string; user: User };
      }>('/api/v1/auth/login', { email, password });
      setAccessToken(result.data.accessToken);
      setCsrf(result.data.csrfToken);
      setUser(result.data.user);
      await loadMe().catch(() => undefined);
    },
    [loadMe],
  );

  const register = useCallback(
    async (input: { email: string; password: string; fullName: string; phone?: string }) => {
      const result = await authRequest<{
        data: { accessToken: string; csrfToken: string; user: User };
      }>('/api/v1/auth/register', { ...input, acceptTerms: true });
      setAccessToken(result.data.accessToken);
      setCsrf(result.data.csrfToken);
      setUser(result.data.user);
      await loadMe().catch(() => undefined);
    },
    [loadMe],
  );

  const logout = useCallback(async () => {
    try {
      let csrf = sessionStorage.getItem('cud_csrf');
      if (!csrf) csrf = await csrfRequest();
      await fetch(apiUrl('/api/v1/auth/logout'), {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-CSRF-Token': csrf },
      });
    } catch {
      // logout local es suficiente
    } finally {
      setAccessToken(null);
      clearCsrf();
      document.cookie = 'cud_session=; Max-Age=0; path=/';
      setUser(null);
    }
  }, []);

  const reload = useCallback(async () => {
    await loadMe();
  }, [loadMe]);

  const updateUser = useCallback((patch: Partial<User>) => {
    setUser((previous) => (previous ? { ...previous, ...patch } : previous));
  }, []);

  const hasPermission = useCallback(
    (permission: string) => {
      if (!user) return false;
      if (user.role === 'MASTER') return true;
      return (user.permissions ?? []).includes(permission);
    },
    [user],
  );

  const value = useMemo(
    () => ({ user, loading, login, register, logout, reload, updateUser, hasPermission }),
    [user, loading, login, register, logout, reload, updateUser, hasPermission],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth debe usarse dentro de AuthProvider');
  return context;
}
