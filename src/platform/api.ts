// Platform API client: bearer access token in memory, rotating HttpOnly refresh
// cookie, automatic refresh-on-401, typed errors and authenticated downloads.
export interface PlatformUser {
  id: number;
  email: string;
  name: string;
  roles: { key: string; name: string; clan_id: number | null }[];
  permissions: string[];
  clan_ids: number[];
  is_super: boolean;
  /** v1.24 access standard: creator (سازنده, level 5), super_admin (4), security (3), staff (2), member (1) */
  is_creator?: boolean;
  is_security?: boolean;
  is_top?: boolean;
  level?: number;
  unread: number;
}

export interface ApiError extends Error {
  status?: number;
  code?: string;
}

const envBase = (import.meta as unknown as { env?: Record<string, string> }).env?.VITE_API_BASE;
export const API_BASE =
  envBase || (typeof location !== 'undefined' && location.port === '5173' ? 'http://127.0.0.1:8787' : '');

let accessToken: string | null = null;
let currentUser: PlatformUser | null = null;
let refreshPromise: Promise<boolean> | null = null;
const listeners = new Set<(user: PlatformUser | null) => void>();

function emit() {
  for (const fn of listeners) fn(currentUser);
}

export function subscribeAuth(fn: (user: PlatformUser | null) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export function getCurrentUser(): PlatformUser | null {
  return currentUser;
}

export function clearSession() {
  accessToken = null;
  currentUser = null;
  emit();
}

async function tryRefresh(): Promise<boolean> {
  if (refreshPromise) return refreshPromise;
  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE}/api/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
        headers: { 'X-Requested-With': 'nasab' },
      });
      if (!res.ok) {
        clearSession();
        return false;
      }
      const data = await res.json();
      accessToken = data.access_token;
      currentUser = data.user;
      emit();
      return true;
    } catch {
      clearSession();
      return false;
    } finally {
      refreshPromise = null;
    }
  })();
  return refreshPromise;
}

interface ApiOptions {
  method?: string;
  body?: unknown;
  auth?: boolean;
  raw?: boolean;
  retry?: boolean;
}

export async function api<T = any>(path: string, opts: ApiOptions = {}): Promise<T> {
  const { method = 'GET', body, auth = true, raw = false, retry = true } = opts;
  const headers: Record<string, string> = {};
  if (auth && accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      headers,
      credentials: 'include',
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    const err = new Error('ارتباط با سرور برقرار نشد. مطمئن شوید سرور محلی اجراست.') as ApiError;
    err.code = 'network';
    throw err;
  }
  if (res.status === 401 && auth && retry) {
    const ok = await tryRefresh();
    if (ok) return api<T>(path, { ...opts, retry: false });
  }
  if (!res.ok) {
    let message = `خطای سرور (${res.status})`;
    let code = 'error';
    try {
      const data = await res.json();
      message = data?.error?.message || message;
      code = data?.error?.code || code;
    } catch {
      /* ignore */
    }
    const err = new Error(message) as ApiError;
    err.status = res.status;
    err.code = code;
    throw err;
  }
  if (raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

export async function loginRequest(email: string, password: string): Promise<PlatformUser> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ email, password }),
    });
  } catch {
    throw new Error('ارتباط با سرور برقرار نشد. آیا سرور محلی اجراست؟');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'ورود ناموفق بود.');
  accessToken = data.access_token;
  currentUser = data.user;
  emit();
  return data.user as PlatformUser;
}

export interface OtpRequestResult { ok: boolean; purpose: 'login' | 'register'; phone_masked: string; expires_in: number; debug_code?: string }

/** Phone login step 1: request a one-time verification code for the given mobile number. */
export async function otpRequestCode(phone: string): Promise<OtpRequestResult> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/auth/otp/request`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ phone }),
    });
  } catch {
    throw new Error('ارتباط با سرور برقرار نشد. آیا سرور محلی اجراست؟');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'ارسال کد تأیید ناموفق بود.');
  return data as OtpRequestResult;
}

/** Phone step 2: verify the code and open a session (creates a member account for new phones). */
export async function otpVerifyRequest(phone: string, code: string, name?: string): Promise<PlatformUser> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/auth/otp/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ phone, code, ...(name ? { name } : {}) }),
    });
  } catch {
    throw new Error('ارتباط با سرور برقرار نشد. آیا سرور محلی اجراست؟');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'کد تأیید نادرست است.');
  accessToken = data.access_token;
  currentUser = data.user;
  emit();
  return data.user as PlatformUser;
}

/** Email registration: creates a member account and opens a session. */
export async function registerRequest(name: string, email: string, password: string): Promise<PlatformUser> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({ name, email, password }),
    });
  } catch {
    throw new Error('ارتباط با سرور برقرار نشد. آیا سرور محلی اجراست؟');
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error?.message || 'ثبت‌نام ناموفق بود.');
  accessToken = data.access_token;
  currentUser = data.user;
  emit();
  return data.user as PlatformUser;
}

/** Whether Google OAuth is configured on the server (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET). */
export async function googleAuthStatus(): Promise<{ enabled: boolean }> {
  try {
    const res = await fetch(`${API_BASE}/api/auth/google/status`, { credentials: 'include' });
    if (!res.ok) return { enabled: false };
    const data = await res.json().catch(() => ({}));
    return { enabled: Boolean(data.enabled) };
  } catch {
    return { enabled: false };
  }
}

export function googleStartUrl(): string {
  return `${API_BASE}/api/auth/google/start`;
}

export async function logoutRequest(): Promise<void> {
  try {
    await fetch(`${API_BASE}/api/auth/logout`, { method: 'POST', credentials: 'include', headers: { 'X-Requested-With': 'nasab' } });
  } catch {
    /* ignore */
  }
  clearSession();
}

export async function restoreSession(): Promise<PlatformUser | null> {
  // The non-HttpOnly hint cookie tells us whether a refresh cookie probably exists,
  // avoiding a noisy 401 request for first-time visitors.
  if (typeof document !== 'undefined' && !/(?:^|;\s*)nasab_session=1/.test(document.cookie)) return null;
  const ok = await tryRefresh();
  return ok ? currentUser : null;
}

export async function downloadWithAuth(path: string, filename: string): Promise<void> {
  const res = await api<Response>(path, { raw: true });
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function assetUrl(path?: string | null): string {
  if (!path) return '';
  if (/^(https?:|data:|blob:)/.test(path)) return path;
  return `${API_BASE}${path.startsWith('/') ? '' : '/'}${path}`;
}
