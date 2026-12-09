import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import {
  apiRequest,
  consumeSessionNotice,
  getStoredToken,
  setSessionNotice,
  setStoredToken,
  UNAUTHORIZED_EVENT,
} from '../../services/api';
import type { LoginResponse, UserSummary } from '../../types/api';

interface AuthContextValue {
  user: UserSummary | null;
  loading: boolean;
  sessionNotice: string | null;
  clearSessionNotice: () => void;
  login: (email: string, password: string) => Promise<UserSummary>;
  logout: () => Promise<void>;
  refreshUser: () => Promise<void>;
  hasPermission: (...perms: string[]) => boolean;
  hasRole: (...roles: string[]) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [sessionNotice, setSessionNoticeState] = useState<string | null>(() => consumeSessionNotice());

  const clearSessionNotice = useCallback(() => {
    setSessionNotice(null);
    setSessionNoticeState(null);
  }, []);

  const refreshUser = useCallback(async () => {
    const token = getStoredToken();
    if (!token) {
      setUser(null);
      setLoading(false);
      return;
    }
    try {
      const me = await apiRequest<UserSummary>('/api/auth/me');
      setUser(me);
    } catch {
      setStoredToken(null);
      setUser(null);
      const pendingNotice = consumeSessionNotice();
      setSessionNoticeState(
        pendingNotice || 'Your session has expired or was invalidated. Please sign in again.',
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const handleUnauthorized = (event: Event) => {
      const detail = (event as CustomEvent<{ message?: string }>).detail;
      setStoredToken(null);
      setUser(null);
      setSessionNoticeState(
        detail?.message || 'Your session has expired or been signed out. Please sign in again.',
      );
    };
    window.addEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
    return () => window.removeEventListener(UNAUTHORIZED_EVENT, handleUnauthorized);
  }, []);

  const login = useCallback(async (email: string, password: string): Promise<UserSummary> => {
    const res = await apiRequest<LoginResponse>('/api/auth/login', {
      method: 'POST',
      body: { email, password },
      skipAuth: true,
    });
    clearSessionNotice();
    setStoredToken(res.access_token);
    setUser(res.user);
    return res.user;
  }, [clearSessionNotice]);

  const logout = useCallback(async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // Clear local session regardless
    } finally {
      clearSessionNotice();
      setStoredToken(null);
      setUser(null);
    }
  }, [clearSessionNotice]);

  const hasPermission = useCallback(
    (...perms: string[]) => {
      if (!user) return false;
      return perms.some((p) => user.permissions.includes(p));
    },
    [user],
  );

  const hasRole = useCallback(
    (...roles: string[]) => {
      if (!user) return false;
      return roles.some((r) => user.roles.includes(r));
    },
    [user],
  );

  const value = useMemo(
    () => ({
      user,
      loading,
      sessionNotice,
      clearSessionNotice,
      login,
      logout,
      refreshUser,
      hasPermission,
      hasRole,
    }),
    [user, loading, sessionNotice, clearSessionNotice, login, logout, refreshUser, hasPermission, hasRole],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
