import type { components } from "./schema";

export type Schemas = components["schemas"];
export type Problem = Schemas["Problem"];

/** ApiError carries an RFC 9457 problem document from the API. */
export class ApiError extends Error {
  status: number;
  code: string;
  fields: Record<string, string>;
  requestId?: string;
  constructor(p: Partial<Problem> & { status: number }) {
    super(p.detail || p.title || `HTTP ${p.status}`);
    this.status = p.status;
    this.code = p.code || "unknown";
    this.fields = (p.errors as Record<string, string>) || {};
    this.requestId = p.requestId;
  }
  get forbidden() {
    return this.status === 403 && this.code !== "demo.read_only";
  }
  get demoReadOnly() {
    return this.code === "demo.read_only";
  }
}

export const API_BASE = "/api/v1";

type Query = Record<string, string | number | boolean | undefined | null>;

export function withQuery(path: string, q?: Query) {
  if (!q) return path;
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(q)) {
    if (v !== undefined && v !== null && v !== "") sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `${path}${path.includes("?") ? "&" : "?"}${s}` : path;
}

let refreshing: Promise<boolean> | null = null;

async function refreshSession(): Promise<boolean> {
  if (!refreshing) {
    refreshing = fetch(`${API_BASE}/auth/refresh`, {
      method: "POST",
      credentials: "same-origin",
      headers: { "X-ZeitWerk-Client": "web" },
    })
      .then((r) => r.ok)
      .catch(() => false)
      .finally(() => {
        setTimeout(() => (refreshing = null), 0);
      });
  }
  return refreshing;
}

export interface RequestOptions {
  method?: string;
  body?: unknown;
  query?: Query;
  idempotencyKey?: string;
  signal?: AbortSignal;
  raw?: boolean;
}

/** api performs a request against the ZeitWerk API with cookie auth and one silent refresh. */
export async function api<T = unknown>(path: string, opts: RequestOptions = {}, retried = false): Promise<T> {
  const method = opts.method || "GET";
  const headers: Record<string, string> = { Accept: "application/json" };
  if (method !== "GET") headers["X-ZeitWerk-Client"] = "web";
  if (opts.body !== undefined) headers["Content-Type"] = "application/json";
  if (opts.idempotencyKey) headers["Idempotency-Key"] = opts.idempotencyKey;
  const res = await fetch(API_BASE + withQuery(path, opts.query), {
    method,
    headers,
    credentials: "same-origin",
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
    signal: opts.signal,
  });
  if (res.status === 401 && !retried && !path.startsWith("/auth/")) {
    if (await refreshSession()) return api<T>(path, opts, true);
    if (typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
      // The session is gone: drop the hint cookie so "/" shows the landing page again.
      document.cookie = "zw_auth=; path=/; max-age=0; samesite=lax";
      const here = window.location.pathname + window.location.search;
      window.location.assign(here === "/" ? "/" : `/login?next=${encodeURIComponent(here)}`);
    }
  }
  if (!res.ok) {
    let p: Partial<Problem> = {};
    try {
      p = await res.json();
    } catch {
      /* not JSON */
    }
    throw new ApiError({ ...p, status: res.status });
  }
  if (opts.raw) return res as unknown as T;
  if (res.status === 204) return undefined as T;
  return (await res.json()) as T;
}

/** newIdempotencyKey returns a random key for one logical write. */
export function newIdempotencyKey() {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return Math.random().toString(36).slice(2) + Date.now().toString(36);
}
