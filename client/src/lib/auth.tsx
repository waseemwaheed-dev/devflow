import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, onSession, refreshAccessToken, setSession } from '../api/client';
import type { User } from '../api/types';

interface AuthState {
  user: User | null;
  loading: boolean;
  login(email: string, password: string): Promise<void>;
  register(name: string, email: string, password: string): Promise<void>;
  logout(): Promise<void>;
  refresh(): Promise<boolean>;
  setUser(user: User): void;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const qc = useQueryClient();

  useEffect(() => {
    const off = onSession((s) => setUser(s?.user ?? null));
    // Restore the session from the refresh cookie on page load.
    refreshAccessToken().finally(() => setLoading(false));
    return () => {
      off();
    };
  }, []);

  const value: AuthState = {
    user,
    loading,
    async login(email, password) {
      setSession(await api('/auth/login', { method: 'POST', body: { email, password } }));
    },
    async register(name, email, password) {
      setSession(await api('/auth/register', { method: 'POST', body: { name, email, password } }));
    },
    async logout() {
      await api('/auth/logout', { method: 'POST' }).catch(() => undefined);
      setSession(null);
      qc.clear();
    },
    async refresh() {
      return !!(await refreshAccessToken());
    },
    setUser,
  };
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
