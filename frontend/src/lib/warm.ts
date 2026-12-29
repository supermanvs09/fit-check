import type { QueryClient } from "@tanstack/react-query";
import { useQueryClient } from "@tanstack/react-query";
import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { api, type Query } from "./api";
import type { Can } from "./types";
import { useCan, useMe, zone } from "./hooks";
import { placeOf, PLACES, type Item } from "@/components/places";

/**
 * What a page asks first, so that the answer is already here when somebody opens it. The words must be the same as on
 * the page. If they differ, nothing breaks: the page asks itself, as if nothing had been fetched before.
 */
const page = 1, page_size = 25, MONTH = { window: "30d" }, ROOM: [string, Query?] = ["/filters"], TREND: [string, Query?] = ["/trends"];
const ASKS: Record<string, [path: string, query?: Query][]> = {
  "/home": [["/home"], TREND, ["/incidents", { view: "open", page_size: 1 }]],
  "/notifications/alerts": [["/alerts", { status: "open", page, page_size }], TREND, ["/monitor", { days: 30 }]],
  "/notifications": [["/posture/findings", { page_size: 10, assigned_to: "me" }], ["/alerts", { page_size: 10, assigned_to: "me", status: "open,acknowledged" }], ["/plans", { page_size: 10, mine: true, status: "draft,approved,not_fixed" }]],
  "/inventory": [["/dashboard/overview"]],
  "/identities": [["/identities", { identity_class: "non_human", page, page_size, sort_by: "last_active_at" }], ROOM, TREND],
  "/people": [["/identities", { identity_class: "human", page, page_size, sort_by: "display_name", sort_order: "asc" }], ROOM, TREND],
  "/credentials": [["/credentials", { page, page_size, sort_by: "score", sort_order: "asc" }], ROOM, TREND],
  "/roles": [["/roles", { page, page_size, sort_by: "holders" }], ROOM],
  "/groups": [["/groups", { page, page_size, sort_by: "members" }]],
  "/resources": [["/resources", { page, page_size, sort_by: "sensitivity" }], ROOM],
  "/changes": [["/changes/sets", { days: 30, tz: zone, page, page_size }], ["/changes/days", { days: 30, tz: zone }], ["/changes/days", { days: 90, tz: zone }]],
  "/graph": [["/graph/paths"], ["/graph"]],
  "/genome": [["/behaviour", { page_size: 1 }], ["/behaviour", { page, page_size: 24 }], ["/monitor", { days: 30 }]],
  "/genome?show=unusual": [["/anomalies/identities", { status: "new", page, page_size: 12 }]],
  "/genome?show=sign-ins": [["/activity", { service: "Directory changes", window: "30d", page, page_size }]],
  "/genome?status=ready": [["/behaviour", { page, page_size: 24, status: "ready" }]],
  "/genome?status=learning": [["/behaviour", { page, page_size: 24, status: "learning" }]],
  "/posture": [["/posture/overview", MONTH], ["/posture/subjects", { page_size: 6 }], ["/posture/checks", { state: "failing", sort_by: "failed", page_size: 6 }]],
  "/posture/scores": [["/posture/subjects", { page, page_size, sort_by: "score", sort_order: "asc" }], ["/posture/overview", MONTH], ROOM],
  "/guardrails": [["/posture/checks", { page, page_size, sort_by: "severity" }]],
  "/exposure": [["/exposure", { view: "review", page, page_size }], ["/exposure", { view: "review", verification: "live", page_size: 1 }], ["/repositories", { page_size: 100 }]],
  ...Object.fromEntries(["confirmed", "fixed", "dismissed", "filtered"].map((view) => [`/exposure?view=${view}`, [["/exposure", { view, page, page_size }]]])),
  "/exposure/history": [["/exposure", { view: "review", history: true, page, page_size }]],
  "/exposure/repositories": [["/repositories", { page, page_size }]],
  "/incidents": [["/incidents", { view: "open", page, page_size }]],
  "/incidents?assigned=nobody": [["/incidents", { view: "open", assigned: "nobody", page, page_size }]],
  "/incidents?view=resolved": [["/incidents", { view: "resolved", page, page_size }]],
  "/incidents?view=minor": [["/incidents", { view: "minor", page, page_size }]],
  "/incidents/accounts": [["/incidents/accounts", { page, page_size }]],
  "/incidents/critical": [["/incidents/critical", { page, page_size }]],
  "/incidents/rules": [["/incidents/rules", { page, page_size }]],
  "/investigations": [["/investigations", { page, page_size }], ["/anomalies/identities", { status: "new,suspicious", page_size: 50 }]],
  "/findings": [["/posture/findings/causes", { page, page_size: 50, sort_by: "risk" }], ["/posture/findings", { page, page_size, sort_by: "risk" }], ROOM, TREND],
  "/approvals": [["/plans", { status: "in_review", page, page_size }]],
  "/plans": [["/plans", { page, page_size }], ...["draft,rejected", "in_review", "approved,not_fixed", "applied"].map((status): [string, Query] => ["/plans", { status, page_size: 15 }]), ["/plans", { status: "verified,undone", page_size: 5 }]],
  "/fixed": [["/posture/findings", { status: "resolved", page, page_size, sort_by: "resolved_at" }], ROOM],
  "/reports": [["/reports", {}]],
  "/integrations": [["/connections", { page, page_size }]],
  "/settings": [["/workspace"], ["/audit", { area: "workspace,user,connection,trusted,check,plan,finding,report,record,investigation", page_size: 6 }]],
  "/settings/general": [["/workspace"]],
  "/settings/security": [["/workspace"]],
  "/users": [["/users", { page, page_size }]],
  "/access": [["/users", { page_size: 1 }]],
  "/trusted": [["/trusted", { page, page_size }]],
  "/audit": [["/audit", { page, page_size }]],
  "/account": [["/me/sessions"]],
};
/** One thing on its own page. */
const ONE: Record<string, string> = { records: "/records/", findings: "/posture/findings/", genome: "/behaviour/", plans: "/plans/", investigations: "/investigations/", incidents: "/incidents/", guardrails: "/posture/checks/", integrations: "/connections/" };
export function asks(href: string): [string, Query?][] {
  const whole = ASKS[href] ?? ASKS[href.split("?")[0]];
  if (whole && (ASKS[href] || !href.includes("?"))) return whole;
  const one = /^\/(\w+)\/([^/?#]+)$/.exec(href);
  return one && ONE[one[1]] ? [[ONE[one[1]] + one[2]]] : [];
}

const get = (qc: QueryClient, [path, query]: [string, Query?], fresh: number) => qc.prefetchQuery({ queryKey: [path, query ?? {}], queryFn: ({ signal }) => api.get(path, query, signal), staleTime: fresh, retry: false });

/** Fetches what a page needs before it is opened: at once for a link somebody points at, and bit by bit, while nothing else happens, for the tabs of the place they are in and for the menu. */
export function useWarm() {
  const qc = useQueryClient(), path = usePathname(), can = useCan(), me = useMe().data, ready = Boolean(me && !me.user.must_change_password);
  useEffect(() => {
    if (!ready) return;
    let at = "", wait: ReturnType<typeof setTimeout> | undefined;
    const over = (e: Event) => {
      const a = (e.target as Element | null)?.closest?.("a[href^='/']"), href = a?.getAttribute("href") ?? "";
      if (href === at) return;
      at = href; clearTimeout(wait);
      // A pointer that only passes over a list asks for nothing.
      if (href) wait = setTimeout(() => { for (const q of asks(href)) void get(qc, q, 15_000); }, e.type === "pointerover" ? 45 : 0);
    };
    const on = ["pointerover", "pointerdown", "focusin"];
    for (const k of on) document.addEventListener(k, over, { passive: true });
    return () => { clearTimeout(wait); for (const k of on) document.removeEventListener(k, over); };
  }, [qc, ready]);
  useEffect(() => {
    const link = (navigator as { connection?: { saveData?: boolean } }).connection;
    if (!ready || link?.saveData) return;
    let stop = false;
    const pause = (ms: number) => new Promise((r) => setTimeout(r, ms)), may = (i: Item) => !i.need || can(i.need as Can), here = placeOf(path);
    const next = [...(here?.items ?? []).filter(may).flatMap((i) => [i.href, ...(i.views ?? []).map((v) => v.href)]), ...PLACES.filter((p) => p.part && p !== here).map((p) => p.items.find(may)?.href ?? "")].filter((h) => h && h !== path);
    void (async () => {
      await pause(700);
      for (const href of next) for (const q of asks(href)) {
        while (!stop && (document.hidden || qc.isFetching())) await pause(150);
        if (stop) return;
        await get(qc, q, 120_000);
      }
      // `npm run dev` makes each page when it is first opened, which takes a moment: make them now. Built, they are all there.
      if (process.env.NODE_ENV === "development" && !made) {
        made = true;
        for (const i of PLACES.flatMap((p) => p.items).filter(may)) await fetch(i.href).catch(() => null);
      }
    })();
    return () => { stop = true; };
  }, [qc, ready, path, can]);
}
let made = false;
