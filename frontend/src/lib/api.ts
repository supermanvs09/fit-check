import { send as out } from "./send";

/**
 * One way to talk to the server. Errors arrive as ApiError with a sentence that can be shown to a person.
 * The access token lives only in this tab's memory. The refresh token is a cookie that scripts cannot read.
 */
export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public data?: unknown) {
    super(message);
  }
}
export type Query = Record<string, string | number | boolean | string[] | null | undefined>;
type Answer<T> = { success: boolean; message: string; data?: T; error?: string };

export function url(path: string, query?: Query): string {
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(query ?? {})) if (Array.isArray(v)) { if (v.length) q.set(k, v.join(",")); } else if (v !== undefined && v !== null && v !== "") q.set(k, String(v));
  const s = q.toString();
  return `/api/v1${path}${s ? `?${s}` : ""}`;
}

let token = "", until = 0;
export const keep = (t: string, seconds: number) => { token = t; until = Date.now() + seconds * 1000; };
export const forget = () => { token = ""; until = 0; };

async function send(method: string, address: string, body?: unknown, signal?: AbortSignal, auth = true): Promise<Response> {
  const headers: Record<string, string> = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (auth && token) headers.Authorization = `Bearer ${token}`;
  try {
    return await out(address, { method, headers, body: body === undefined ? undefined : JSON.stringify(body), credentials: "same-origin", signal });
  } catch (e) {
    if ((e as Error).name === "AbortError") throw e;
    throw new ApiError(0, "OFFLINE", "The server cannot be reached. Check your connection and try again.");
  }
}
async function read<T>(r: Response): Promise<T> {
  const text = await r.text();
  let a: Answer<T> | null = null;
  try { a = text ? JSON.parse(text) : null; } catch { /* a proxy answered instead of the service */ }
  if (r.ok && a) return a.data as T;
  throw new ApiError(r.status, a?.error ?? "ERROR", a?.message || (r.status >= 500 ? "The server had a problem. Nothing was changed; please try again." : "That did not work."), a?.data);
}

/** Only one tab at a time may trade the refresh cookie, because each one works once. */
let waiting: Promise<boolean> | null = null;
export function renew(): Promise<boolean> {
  waiting ??= (async () => {
    const trade = async () => {
      if (token && until - Date.now() > 30_000) return true;
      const r = await send("POST", "/api/v1/refresh", undefined, undefined, false);
      if (!r.ok) { if (r.status < 500 && r.status !== 429) forget(); return false; }
      const d = await read<{ token: string; expires_in: number }>(r);
      keep(d.token, d.expires_in);
      return true;
    };
    try { return "locks" in navigator ? await navigator.locks.request("nhi-session", trade) : await trade(); } finally { waiting = null; }
  })();
  return waiting;
}
/** Leaves for the door, and comes back to the same page afterwards. */
export function toDoor() {
  if (typeof window === "undefined" || location.pathname === "/login") return;
  forget();
  location.assign(`/login?next=${encodeURIComponent(location.pathname + location.search)}`);
}

async function call(method: string, address: string, body?: unknown, signal?: AbortSignal): Promise<Response> {
  if (!token || until - Date.now() < 20_000) await renew();
  let r = await send(method, address, body, signal);
  if (r.status === 401) {
    until = 0;
    if (await renew()) r = await send(method, address, body, signal);
    if (r.status === 401) toDoor();
  }
  return r;
}
export const api = {
  get: async <T,>(path: string, query?: Query, signal?: AbortSignal) => read<T>(await call("GET", url(path, query), undefined, signal)),
  post: async <T = unknown,>(path: string, body: unknown = {}) => read<T>(await call("POST", url(path), body)),
  patch: async <T = unknown,>(path: string, body: unknown) => read<T>(await call("PATCH", url(path), body)),
  put: async <T = unknown,>(path: string, body: unknown) => read<T>(await call("PUT", url(path), body)),
  del: async <T = unknown,>(path: string) => read<T>(await call("DELETE", url(path))),
  /** Requests before anybody is signed in. */
  open: async <T = unknown,>(method: "GET" | "POST", path: string, body?: unknown) => read<T>(await send(method, url(path), body, undefined, false)),
  /** Sends files and tells how many bytes have left. Only XMLHttpRequest can say that. */
  upload: async <T = unknown,>(path: string, form: FormData, sent: (bytes: number) => void): Promise<T> => {
    const go = () => new Promise<Response>((done, no) => {
      const x = new XMLHttpRequest();
      x.open("POST", url(path)); x.setRequestHeader("Accept", "application/json"); if (token) x.setRequestHeader("Authorization", `Bearer ${token}`);
      x.upload.onprogress = (e) => sent(e.loaded);
      x.onload = () => done(new Response(x.responseText, { status: x.status }));
      x.onerror = () => no(new ApiError(0, "OFFLINE", "The connection was lost. Check it, then add the same files again: those that arrived are recognised."));
      x.send(form);
    });
    if (!token || until - Date.now() < 60_000) { until = 0; await renew(); }
    let r = await go();
    if (r.status === 401) { until = 0; if (await renew()) r = await go(); if (r.status === 401) toDoor(); }
    return read<T>(r);
  },
  /** Fetches a file with the token and hands it to the browser to save. */
  save: async (path: string, name: string) => {
    const r = await call("GET", url(path));
    if (!r.ok) await read(r);
    const a = document.createElement("a"), at = URL.createObjectURL(await r.blob());
    a.href = at; a.download = /filename="([^"]+)"/.exec(r.headers.get("Content-Disposition") ?? "")?.[1] ?? name;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(at), 60_000);
  },
};
