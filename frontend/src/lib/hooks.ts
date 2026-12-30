"use client";
import { ended } from "./outcome";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { toast } from "sonner";
import { api, ApiError, forget, type Query } from "./api";
import type { Can, Place, Filters, Home, Me, Meta, Sample, Settings } from "./types";

export function useGet<T>(path: string | null, query?: Query, o: { every?: number | ((data?: T, error?: ApiError | null) => number); keep?: boolean; stale?: number } = {}) {
  return useQuery<T, ApiError>({
    queryKey: [path, query ?? {}],
    queryFn: ({ signal }) => api.get<T>(path!, query, signal),
    enabled: path !== null,
    refetchInterval: typeof o.every === "function" ? ((f) => (q: { state: { data?: T; error: ApiError | null } }) => f(q.state.data, q.state.error))(o.every) : o.every,
    staleTime: o.stale,
    placeholderData: o.keep === false ? undefined : keepPreviousData,
  });
}

/** Runs an action, says what happened, and refreshes everything the action may have touched. */
export function useAct<V = void, R = unknown>(fn: (v: V) => Promise<R>, o: { done?: string | ((r: R, v: V) => string | null); then?: (r: R, v: V) => void; quiet?: boolean } = {}) {
  const qc = useQueryClient();
  return useMutation<R, ApiError, V>({
    mutationFn: fn,
    onMutate: () => ended(""),
    onSuccess: async (r, v) => {
      const text = typeof o.done === "function" ? o.done(r, v) : o.done;
      if (text) toast.success(text);
      o.then?.(r, v);
      await qc.invalidateQueries();
      ended("ok");
    },
    onError: (e) => { ended("no"); if (!o.quiet) toast.error(e.message); },
  });
}

export const useMe = () => useGet<Me>("/me", undefined, { stale: 60_000 });
export function useCan() {
  const { data } = useMe();
  // Nothing real can be connected to the example company, so the buttons for it are not there either.
  return useCallback((c: Can) => Boolean(data?.user.capabilities.includes(c)) && !(c === "integrations" && data?.workspace.example), [data]);
}
export const useHome = () => useGet<Home>("/home", undefined, { every: 60_000 });
const moving = (list?: Place[]) => (list ?? []).filter((c) => ["queued", "running"].includes(c.last_run?.status ?? ""));
/** What every connection is called and whether it is being read. The numbers of each are on the page of the integrations. */
export const useConnections = () => useGet<Place[]>("/connections/names", undefined, { every: (d) => (moving(d).length ? 5_000 : 60_000) });
/** When a read ends, every number on the page may be old. */
export function useFreshAfterRead() {
  const list = useConnections().data, qc = useQueryClient(), now = moving(list).map((c) => `${c.id}:${c.last_run!.id}`).join(","), before = useRef("");
  useEffect(() => { const still = now.split(","); if (before.current.split(",").some((x) => x && !still.includes(x))) void qc.invalidateQueries(); before.current = now; }, [now, qc]);
}
export const useFilters = () => useGet<Filters>("/filters", undefined, { stale: 60_000 });

/** The example company: a second, separate workspace with invented data that shows every page. */
export function useExample(on = true) {
  const qc = useQueryClient(), router = useRouter(), me = useMe().data, can = Boolean(me?.user.capabilities.includes("integrations"));
  const q = useGet<Sample>(on ? "/example" : null, undefined, { every: (d) => (d?.state === "preparing" ? 1_000 : 0), stale: 30_000 });
  const go = useMutation<unknown, ApiError, "open" | "close">({
    // The token says which workspace it is for, so a new one is fetched and nothing of the other one is kept.
    mutationFn: async (to) => { await api.post(`/example/${to}`, {}); forget(); },
    onSuccess: async () => { router.push("/home"); await qc.resetQueries(); },
    onError: (e) => { toast.error(e.message); },
  });
  const make = useAct(() => api.post("/example", {})), drop = useAct(() => api.del("/example"), { done: "The example company is gone" });
  return { ...q.data, inside: Boolean(me?.workspace.example), can, loaded: Boolean(q.data), make: () => make.mutate(), making: make.isPending, open: () => go.mutate("open"), leave: () => go.mutate("close"), going: go.isPending, drop: () => drop.mutate(), dropping: drop.isPending };
}
/** Places where source code is kept that are not connected themselves. */
export const HOST: Record<string, string> = { github: "GitHub", gitlab: "GitLab", bitbucket: "Bitbucket", azure_devops: "Azure DevOps", codecommit: "AWS CodeCommit" };
/** Where the threat detection looks besides the platforms that are connected here. */
const ELSEWHERE: Record<string, string> = { active_directory: "Active Directory", windows: "Windows", defender: "Microsoft Defender", m365: "Microsoft 365", incident: "Incident" };
/** Names of platforms and of every type of object, from the server, so that both sides use the same words. */
export function useNames() {
  const { data } = useGet<Meta>("/meta", undefined, { stale: Infinity });
  return useMemo(() => {
    const platforms = Object.fromEntries((data?.platforms ?? []).map((p) => [p.key, p])), types = Object.assign({}, ...(data?.platforms ?? []).map((p) => p.types)) as Record<string, string>;
    return {
      meta: data, platform: (k?: string | null) => (k ? platforms[k]?.name ?? HOST[k] ?? ELSEWHERE[k] ?? k : ""), short: (k?: string | null) => (k ? platforms[k]?.short ?? (k === "codecommit" ? "CodeCommit" : HOST[k]) ?? ELSEWHERE[k] ?? k : ""), of: (k: string) => platforms[k],
      type: (t?: string | null) => (t ? types[t] ?? t.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : ""), pillar: (k: string) => data?.pillars.find((p) => p.code === k)?.name ?? k, category: (k: string) => data?.categories.find((c) => c.code === k)?.name ?? k,
      kind: (k: string, n = 1) => data?.subject_types[k]?.[n === 1 ? 0 : 1] ?? k.replace(/_/g, " "),
    };
  }, [data]);
}

/** Which platforms or connections this person looks at. The server keeps it and applies it to every page. */
export function useScope() {
  const q = useGet<Settings>("/settings", undefined, { stale: 60_000 }), s = q.data?.settings;
  const save = useAct((v: { platforms?: string[]; connections?: string[] }) => api.put("/settings", { selected_platforms: v.platforms ?? [], selected_connection_ids: v.connections ?? [] }));
  return { ready: Boolean(s), platforms: s?.platforms.selected ?? [], connections: s?.connections.selected ?? [], all: Boolean(s) && !s!.platforms.selected.length && !s!.connections.selected.length, set: save.mutate, busy: save.isPending };
}

/** State that lives in the address bar, so a view can be reloaded, shared and reached with the back button. */
export function useParam(name: string, fallback = ""): [string, (v: string) => void] {
  const params = useSearchParams(), set = useSetParams();
  return [params.get(name) ?? fallback, useCallback((v: string) => set({ [name]: v === fallback ? "" : v }), [set, name, fallback])];
}
/** Change several address parameters in one step. Empty removes one. Anything but the page number starts at page one again. */
export function useSetParams(): (v: Record<string, string>) => void {
  const params = useSearchParams(), router = useRouter(), path = usePathname();
  return useCallback((v) => {
    // Two changes in one press: the second starts from the first, not from the address that is still shown.
    const from = `${path}?${params}`, q = new URLSearchParams(asked?.from === from ? asked.to : params.toString());
    for (const [k, x] of Object.entries(v)) if (x) q.set(k, x); else q.delete(k);
    if (!("page" in v)) q.delete("page");
    const mine = asked = { from, to: q.toString() };
    queueMicrotask(() => { if (asked === mine) asked = null; });
    router.replace(`${path}${q.size ? `?${q}` : ""}`, { scroll: false });
  }, [params, router, path]);
}
let asked: { from: string; to: string } | null = null;

export function useDebounced<T>(value: T, ms = 250): T {
  const [v, set] = useState(value);
  useEffect(() => { const t = setTimeout(() => set(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}
/** State that starts over when `key` changes, for example the ticked rows when the filter does. */
export function useFor<T>(key: string, start: T): [T, (v: T) => void] {
  const [s, set] = useState({ key, v: start });
  return [s.key === key ? s.v : start, (v) => set({ key, v })];
}
/** Whether the window fits a media query, for parts that are a pane when there is room and a drawer when there is not. */
export function useFits(media: string): boolean {
  return useSyncExternalStore((told) => { const m = matchMedia(media); m.addEventListener("change", told); return () => m.removeEventListener("change", told); }, () => matchMedia(media).matches, () => true);
}
/** Copies and says so, or says why not. */
export function copyText(text: string, what = "Copied") {
  navigator.clipboard.writeText(text).then(() => toast.success(what), () => toast.error("The browser did not allow copying"));
}
/** Where this browser is, so that the server cuts the days where the reader does. */
export const zone = typeof Intl === "undefined" ? "UTC" : Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
/** The width something has now, to draw for exactly that. */
export function useWidth() {
  const [w, set] = useState(0), [el, ref] = useState<HTMLElement | null>(null);
  useEffect(() => { if (!el) return; const o = new ResizeObserver(([e]) => set(Math.floor(e.contentRect.width))); o.observe(el); return () => o.disconnect(); }, [el]);
  return [w, ref] as const;
}
