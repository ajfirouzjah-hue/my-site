import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, loginRequest, logoutRequest, otpVerifyRequest, registerRequest, restoreSession, subscribeAuth, type PlatformUser } from './api';

interface AuthValue {
  user: PlatformUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<PlatformUser>;
  otpLogin: (phone: string, code: string, name?: string) => Promise<PlatformUser>;
  register: (name: string, email: string, password: string) => Promise<PlatformUser>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
  can: (perm: string) => boolean;
}

const AuthContext = createContext<AuthValue>({
  user: null,
  loading: true,
  login: async () => {
    throw new Error('AuthProvider missing');
  },
  otpLogin: async () => {
    throw new Error('AuthProvider missing');
  },
  register: async () => {
    throw new Error('AuthProvider missing');
  },
  logout: async () => {},
  refresh: async () => {},
  can: () => false,
});

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<PlatformUser | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    const unsub = subscribeAuth((u) => {
      if (alive) setUser(u);
    });
    restoreSession()
      .then((u) => {
        if (alive) {
          setUser(u);
          setLoading(false);
        }
      })
      .catch(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
      unsub();
    };
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    const u = await loginRequest(email, password);
    setUser(u);
    return u;
  }, []);

  const otpLogin = useCallback(async (phone: string, code: string, name?: string) => {
    const u = await otpVerifyRequest(phone, code, name);
    setUser(u);
    return u;
  }, []);

  const register = useCallback(async (name: string, email: string, password: string) => {
    const u = await registerRequest(name, email, password);
    setUser(u);
    return u;
  }, []);

  const logout = useCallback(async () => {
    await logoutRequest();
    setUser(null);
  }, []);

  const refresh = useCallback(async () => {
    try {
      const r = await api<{ user: PlatformUser }>('/api/auth/me');
      setUser(r.user);
    } catch {
      /* session gone */
    }
  }, []);

  const can = useCallback((perm: string) => Boolean(user && (user.is_super || user.permissions.includes(perm))), [user]);

  const value = useMemo<AuthValue>(() => ({ user, loading, login, otpLogin, register, logout, refresh, can }), [user, loading, login, otpLogin, register, logout, refresh, can]);
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthValue {
  return useContext(AuthContext);
}
