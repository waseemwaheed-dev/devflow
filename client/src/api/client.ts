import type { User } from './types';

/**
 * Fetch wrapper. The access token lives only in memory; the refresh token is an httpOnly
 * cookie. A 401 triggers one shared refresh attempt and a single retry.
 */
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public details?: unknown,
  ) {
    super(message);
  }
}

let accessToken: string | null = null;
let refreshing: Promise<string | null> | null = null;
type SessionListener = (session: { user: User; accessToken: string } | null) => void;
const listeners = new Set<SessionListener>();

export const getAccessToken = () => accessToken;
export function setSession(session: { user: User; accessToken: string } | null) {
  accessToken = session?.accessToken ?? null;
  listeners.forEach((l) => l(session));
}
export function onSession(listener: SessionListener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function refreshAccessToken(): Promise<string | null> {
  refreshing ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'include' })
    .then(async (res) => {
      if (!res.ok) {
        setSession(null);
        return null;
      }
      const data = (await res.json()) as { user: User; accessToken: string };
      setSession(data);
      return data.accessToken;
    })
    .catch(() => null)
    .finally(() => {
      refreshing = null;
    });
  return refreshing;
}

interface RequestOptions {
  method?: string;
  body?: unknown;
  form?: FormData;
  query?: Record<string, string | number | boolean | undefined | null>;
  raw?: boolean;
}

export async function api<T = unknown>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const url = new URL(`/api${path}`, window.location.origin);
  for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v));

  const headers: Record<string, string> = {};
  if (accessToken) headers.Authorization = `Bearer ${accessToken}`;
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';

  const res = await fetch(url, {
    method: opts.method ?? 'GET',
    headers,
    credentials: 'include',
    body: opts.form ?? (opts.body !== undefined ? JSON.stringify(opts.body) : undefined),
  });

  if (res.status === 401 && !retried && !path.startsWith('/auth/')) {
    const token = await refreshAccessToken();
    if (token) return api<T>(path, opts, true);
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new ApiError(res.status, data.error ?? res.statusText, data.details);
  }
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** Downloads an authenticated file by fetching it as a blob. */
export async function downloadFile(path: string, fileName: string, inline = false) {
  const res = await api<Response>(path + (inline ? '?inline=1' : ''), { raw: true });
  const url = URL.createObjectURL(await res.blob());
  if (inline) {
    window.open(url, '_blank', 'noopener');
  } else {
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    a.click();
  }
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const errorMessage = (err: unknown) => (err instanceof Error ? err.message : 'Something went wrong');
