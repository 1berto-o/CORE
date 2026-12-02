import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from './api';

export type Session = {
  user: {
    id: string;
    email: string;
    name: string;
    status: string;
    isPlatformAdmin?: boolean;
    permissions: string[];
  };
  context: {
    organizationId: string;
    organizationName: string;
    companyId?: string | null;
    companyName?: string | null;
    branchId?: string | null;
    branchName?: string | null;
  };
  organizations: Array<{ id: string; name: string; slug: string }>;
};

type AuthState = {
  session: Session | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  switchContext: (payload: {
    organizationId: string;
    companyId?: string;
    branchId?: string;
  }) => Promise<void>;
  hasPermission: (...codes: string[]) => boolean;
};

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const data = await api<Session>('/auth/me');
      setSession(data);
    } catch {
      try {
        const data = await api<Session>('/auth/refresh', { method: 'POST' });
        setSession(data);
      } catch {
        setSession(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const login = useCallback(async (email: string, password: string) => {
    const data = await api<Session>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
    setSession(data);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api('/auth/logout', { method: 'POST' });
    } finally {
      setSession(null);
    }
  }, []);

  const switchContext = useCallback(
    async (payload: { organizationId: string; companyId?: string; branchId?: string }) => {
      const data = await api<Session>('/auth/switch-context', {
        method: 'POST',
        body: payload,
      });
      setSession(data);
    },
    [],
  );

  const hasPermission = useCallback(
    (...codes: string[]) => {
      if (!session) return false;
      return codes.every((c) => session.user.permissions.includes(c));
    },
    [session],
  );

  const value = useMemo(
    () => ({ session, loading, login, logout, refresh, switchContext, hasPermission }),
    [session, loading, login, logout, refresh, switchContext, hasPermission],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used within AuthProvider');
  return ctx;
}
