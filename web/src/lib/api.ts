// REST client for the Awaaz API.
// The access token lives in memory; the refresh token in localStorage (rotated on every refresh,
// reuse is detected by the API). A 401 triggers one refresh and a retry.
export const API_URL = process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000';

export type Role = 'owner' | 'customer';
export interface Session { accessToken: string; refreshToken: string; role: Role }

const KEY = 'awaaz.session';
let session: Session | null = null;
const listeners = new Set<(s: Session | null) => void>();

export function loadSession(): Session | null {
  if (session || typeof window === 'undefined') return session;
  try { session = JSON.parse(localStorage.getItem(KEY) ?? 'null'); } catch { session = null; }
  return session;
}
export function setSession(s: Session | null) {
  session = s;
  if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY);
  listeners.forEach((l) => l(s));
}
export const onSession = (l: (s: Session | null) => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) { super(message); }
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  const s = loadSession();
  if (!s) return false;
  refreshing ??= (async () => {
    try {
      const r = await fetch(`${API_URL}/api/v1/auth/refresh`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refreshToken: s.refreshToken }),
      });
      if (!r.ok) { setSession(null); return false; }
      const b = await r.json();
      setSession({ accessToken: b.accessToken, refreshToken: b.refreshToken, role: b.role });
      return true;
    } catch { return false; } finally { setTimeout(() => { refreshing = null; }, 0); }
  })();
  return refreshing;
}

export async function api<T = any>(path: string, init: RequestInit & { json?: unknown } = {}, retry = true): Promise<T> {
  const s = loadSession();
  const headers: Record<string, string> = { ...(init.headers as Record<string, string>) };
  if (s) headers.Authorization = `Bearer ${s.accessToken}`;
  let body = init.body;
  if (init.json !== undefined) { headers['Content-Type'] = 'application/json'; body = JSON.stringify(init.json); }
  let r: Response;
  try {
    r = await fetch(`${API_URL}/api/v1${path}`, { ...init, headers, body });
  } catch {
    throw new ApiError(0, 'NETWORK', 'The server is not reachable');
  }
  if (r.status === 401 && retry && s && (await refresh())) return api<T>(path, init, false);
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, data?.error?.code ?? 'ERROR', data?.error?.message ?? r.statusText, data?.error?.details);
  return data as T;
}

export async function logout() {
  const s = loadSession();
  if (s) await api('/auth/logout', { method: 'POST', json: { refreshToken: s.refreshToken } }).catch(() => undefined);
  setSession(null);
}
