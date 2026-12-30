import { api, ApiError } from "./api";

/**
 * Adds log files to a case. Small ones travel in batches through the backend. Where the assessment service keeps its files in
 * S3, a large one goes there straight from the browser in pieces, each confirmed, and each sent again when it was lost.
 */
export type Chosen = { file: File; path: string };
export type Result = { path: string; status: string; note?: string };
export type Seen = { sent: number; total: number; current?: { name: string; at: number; of: number } };
const GB = 1024 ** 3, BATCH = 200 * 1024 ** 2, MANY = 100, LARGE = 16 * 1024 ** 2, WORKERS = 3, TRIES = 5;
export const MOST = 5 * GB;
export const SAVED = ["uploaded", "storing"];
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms)), sum = (l: Chosen[]) => l.reduce((n, x) => n + x.file.size, 0), gb = (n: number) => `${(n / GB).toFixed(1)} GB`;

/** Why these cannot be added in one go. */
export function tooMuch(list: Chosen[]): string {
  const big = list.find((x) => x.file.size > MOST), all = sum(list);
  return big ? `${big.file.name} has ${gb(big.file.size)}. At most 5 GB can be added at once, so split this file first.` : all > MOST ? `These files have ${gb(all)} together. At most 5 GB can be added at once. Choose fewer, then add the others.` : "";
}

export async function upload(id: string, list: Chosen[], seen: (s: Seen) => void): Promise<Result[]> {
  const at = `/assessment/cases/${id}`, total = sum(list), ways = await api.get<{ direct?: boolean }>("/assessment/upload-config").catch(() => ({ direct: false }));
  const large = ways?.direct ? list.filter((x) => x.file.size >= LARGE) : [], out: Result[] = [];
  const batches = list.filter((x) => !large.includes(x)).reduce<Chosen[][]>((a, x) => { const b = a.at(-1); if (b && b.length < MANY && sum(b) + x.file.size <= BATCH) b.push(x); else a.push([x]); return a; }, []);
  let sent = 0;
  for (const b of batches) {
    const form = new FormData(), before = sent, part = sum(b);
    for (const x of b) form.append("files", x.file, x.file.name);
    form.append("paths", JSON.stringify(b.map((x) => x.path)));
    const d = await api.upload<{ results?: Result[]; error?: string }>(`${at}/upload`, form, (n) => seen({ sent: before + Math.min(part, n), total }));
    if (d?.error && !d.results?.length) throw new ApiError(502, "NOT_SAVED", "The files could not be saved. Please add them again.");
    out.push(...(d?.results ?? []).map((r) => (r.status === "error" ? { ...r, note: "This file could not be saved. Please add it again." } : r)));
    seen({ sent: (sent = before + part), total });
  }
  for (const [i, x] of large.entries()) {
    const before = sent, current = { name: x.file.name, at: i + 1, of: large.length }; let live = true;
    seen({ sent, total, current });
    try { const r = await direct(at, x, (n) => { if (live) seen({ sent: before + n, total, current }); }); out.push({ path: x.path, status: r?.status ?? "uploaded" }); }
    catch (e) { out.push({ path: x.path, status: "error", note: e instanceof ApiError && e.code !== "ASSESSMENT_SERVICE_ERROR" ? e.message : "Part of this file did not arrive, although it was tried several times. Please add it again." }); }
    live = false; seen({ sent: (sent = before + x.file.size), total });
  }
  return out;
}

type Piece = { n: number; url: string; size: number };
async function direct(at: string, { file, path }: Chosen, seen: (bytes: number) => void): Promise<{ status?: string }> {
  const plan = await api.post<{ upload_id: string; key: string; part_size: number; parts: Piece[] }>(`${at}/uploads`, { path, size: file.size }), ref = { upload_id: plan.upload_id, key: plan.key };
  const done = new Map<number, number>(), moving = new Map<number, number>(); let stopped = false;
  const tell = () => seen(Math.min(file.size, [...done.values(), ...moving.values()].reduce((a, b) => a + b, 0)));
  const state = () => api.get<{ urls: Piece[]; missing: number[] }>(`${at}/uploads/parts`, ref);
  const put = (p: Piece) => new Promise<string>((ok, no) => {
    const x = new XMLHttpRequest(), from = (p.n - 1) * plan.part_size;
    x.open("PUT", p.url); x.upload.onprogress = (e) => { moving.set(p.n, e.loaded); tell(); };
    x.onload = () => (x.status >= 200 && x.status < 300 ? ok(x.getResponseHeader("ETag") ?? "") : no(new Error(String(x.status)))); x.onerror = () => no(new Error("lost"));
    x.send(file.slice(from, from + p.size));
  });
  const piece = async (p: Piece) => {
    for (let i = 1; ; i++) try {
      const etag = await put(p), a = await api.post<{ confirmed: boolean }>(`${at}/uploads/ack`, { ...ref, n: p.n, etag });
      if (!a.confirmed) throw new Error("not confirmed");
      moving.delete(p.n); done.set(p.n, p.size); return tell();
    } catch (e) {
      moving.delete(p.n); tell();
      if (i >= TRIES) stopped = true;
      if (stopped) throw e;
      await wait(1000 * 2 ** (i - 1));
      if (stopped) throw e;
      p = { ...p, url: (await state().catch(() => null))?.urls.find((u) => u.n === p.n)?.url ?? p.url }; // the old address may have run out
    }
  };
  const all = async (l: Piece[]) => { let k = 0; await Promise.all(Array.from({ length: Math.min(WORKERS, l.length) }, async () => { while (!stopped && k < l.length) await piece(l[k++]); })); };
  try {
    await all(plan.parts);
    for (let round = 0; ; round++) try { return await api.post(`${at}/uploads/complete`, { ...ref, path }); } catch (e) {
      const s = e instanceof ApiError ? e.status : 0;
      // Joining a very large file can take longer than an answer may: it is asked again.
      if ([0, 502, 503, 504].includes(s) && round < 20) { await wait(5000); continue; }
      if (s !== 409 || round > 21) throw e;
      const now = await state(); now.missing.forEach((n) => done.delete(n)); tell(); await all(now.urls);
    }
  } catch (e) { await api.post(`${at}/uploads/abort`, ref).catch(() => null); throw e; }
}
