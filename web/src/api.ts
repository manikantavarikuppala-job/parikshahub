// Thin client for the gateway API. Errors come back as { error: { message } } and are thrown as Error.

export interface Session {
  token: string;
  role: string;
}

const KEY = 'parikshahub.session';

export function loadSession(scope: string): Session | null {
  try {
    const raw = localStorage.getItem(`${KEY}.${scope}`);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function saveSession(scope: string, s: Session | null): void {
  try {
    if (s) localStorage.setItem(`${KEY}.${scope}`, JSON.stringify(s));
    else localStorage.removeItem(`${KEY}.${scope}`);
  } catch {
    /* storage unavailable: the session just won't survive a reload */
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; token?: string; file?: File } = {}): Promise<T> {
  const headers: Record<string, string> = {};
  if (opts.token) headers.authorization = `Bearer ${opts.token}`;
  let body: BodyInit | undefined;
  if (opts.file) {
    headers['content-type'] = opts.file.type;
    body = opts.file;
  } else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`/api${path}`, { method: opts.method ?? 'GET', headers, body });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data?.error?.message ?? `Request failed (${res.status})`);
  return data as T;
}

/** Downloads a protected file (e.g. the admit card PDF) and opens it. */
export async function download(path: string, token: string): Promise<void> {
  const res = await fetch(`/api${path}`, { headers: { authorization: `Bearer ${token}` } });
  if (!res.ok) throw new Error((await res.json().catch(() => null))?.error?.message ?? 'Download failed');
  const url = URL.createObjectURL(await res.blob());
  window.open(url, '_blank');
}
