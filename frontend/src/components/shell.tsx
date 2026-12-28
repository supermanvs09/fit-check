"use client";
import { BellIcon, BookOpenTextIcon, CaretDoubleLeftIcon, DesktopIcon, FingerprintIcon, ListChecksIcon, ListIcon, MagnifyingGlassIcon, MoonIcon, SignOutIcon, SunIcon, XIcon } from "@phosphor-icons/react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { Dialog as RDialog } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, forget } from "@/lib/api";
import { cn } from "@/lib/cn";
import { ago } from "@/lib/format";
import { useCan, useConnections, useDebounced, useExample, useGet, useMe, useNames, useFreshAfterRead } from "@/lib/hooks";
import type { Found, Home, Todo } from "@/lib/types";
import { PasswordForm } from "./account";
import { PlatformMark, PlatformTile } from "./brand";
import { Gate } from "./gate";
import { useTheme } from "./theme";
import { Severity, usePerson } from "./labels";
import { Mark } from "./mark";
import { isOn, placeOf, PLACES, type Badges } from "./places";
import { ScopePicker } from "./scope";
import { Side } from "./side";
import { NothingYet } from "./start";
import { Today } from "./today";
import { Button, Avatar, Badge, Count, Dialog, IconButton, LinkButton, Loading, Menu, Page, Problem, Tip } from "./ui";

/** The pages inside the place you are in. */
function Inside({ badges, className }: { badges?: Badges; className?: string }) {
  const path = usePathname(), here = placeOf(path), can = useCan(), row = useRef<HTMLUListElement>(null);
  useEffect(() => { const el = row.current, on = el?.querySelector<HTMLElement>('[aria-current="page"]'); if (el && on) el.scrollLeft = on.offsetLeft - el.offsetLeft - 24; }, [path]);
  const items = here?.items.filter((i) => !i.need || can(i.need)) ?? [];
  if (!here || items.length < 2) return null;
  return (
    <nav aria-label={here.label} className={cn("min-w-0", className)}>
      <ul ref={row} className="flex w-fit max-w-full gap-0.5 overflow-x-auto [scrollbar-width:none]">
        {items.map((i) => {
          const on = isOn(path, i);
          return <li key={i.href} className="flex shrink-0 items-center"><Link href={i.href} aria-current={on ? "page" : undefined} className={cn("flex h-9 items-center gap-2 whitespace-nowrap rounded-md border px-3 font-medium transition-colors", on ? "border-line-strong bg-active text-ink" : "border-transparent text-ink-2 hover:text-ink")}>{i.label}{i.badge && badges && badges[i.badge] > 0 && <span className="num text-ink-2">{badges[i.badge] > 99 ? "99+" : badges[i.badge]}</span>}</Link></li>;
        })}
      </ul>
    </nav>
  );
}

const todoLink = (t: Todo) => (t.kind === "alert" ? `/alerts?open=${t.id}` : t.kind === "anomaly" ? `/behaviour/${t.subject_id}` : t.kind === "leak" ? "/exposure" : `/plans/${t.id}`);
const TODO: Record<Todo["kind"], string> = { plan_review: "Approve", plan_apply: "Carry out", alert: "Alert", anomaly: "Unusual", leak: "Secret in code" };
/** What waits for a decision, from every page. */
function Bells({ home }: { home?: Home }) {
  const [open, setOpen] = useState(false), n = useNames(), person = usePerson(), w = home?.waiting, total = w ? w.alerts + w.plans_review + w.plans_apply + w.anomalies + w.leaks : 0;
  return (
    <>
      <span className="relative">
        <IconButton label={total ? `Waiting for you: ${total}` : "Nothing waits for you"} onClick={() => setOpen(true)}><BellIcon className="!size-5" /></IconButton>
        {total > 0 && <span className={cn("pointer-events-none absolute right-1.5 top-1.5 size-2 rounded-full ring-2 ring-frame max-md:ring-surface", w!.critical_alerts ? "bg-bad" : "bg-wait")} />}
      </span>
      <Dialog side open={open} onClose={() => setOpen(false)} title={<span className="flex items-center gap-3">Waiting for you{total > 0 && <Count n={total} on className="text-sm" />}</span>} about="The most urgent first."
        footer={<><LinkButton href="/plans" onClick={() => setOpen(false)}>All fixes</LinkButton><LinkButton look="primary" href="/alerts" onClick={() => setOpen(false)}>All alerts</LinkButton></>}>
        {!home ? <Loading className="p-0" /> : home.todo.length === 0 ? <p className="text-ink-2">Nothing waits. New alerts and fixes to approve will show up here.</p> : (
          <ul className="-mx-3 -mt-2">
            {home.todo.map((t) => (
              <li key={t.kind + t.id} className="border-b last:border-0">
                <Link href={todoLink(t)} onClick={() => setOpen(false)} className="pick flex gap-3 rounded-md px-3 py-3.5">
                  <PlatformTile name={t.platform} type={t.type} className="mt-0.5" />
                  <span className="min-w-0 flex-1"><span className="block font-medium">{t.title}</span>{t.detail && <span className="line-clamp-2 text-ink-2">{t.kind === "plan_review" ? t.detail.replace(/\S+@\S+/, person) : t.detail}</span>}<span className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-ink-2"><Severity value={t.severity} />{n.short(t.platform)}{t.kind.startsWith("plan") && <Badge tone="wait">{TODO[t.kind]}</Badge>}</span></span>
                  <span className="shrink-0 text-sm text-ink-3">{ago(t.at)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </Dialog>
    </>
  );
}

/** ⌘K: go anywhere, find anything. */
function Finder({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [text, setText] = useState(""), [at, setAt] = useState(0), router = useRouter(), q = useDebounced(text.trim(), 180), n = useNames(), can = useCan();
  const hits = useGet<Found>(open && q.length > 1 ? "/search" : null, { q }), low = text.trim().toLowerCase();
  const found = useMemo(() => {
    const pages = PLACES.flatMap((p) => p.items).filter((i) => (!i.need || can(i.need)) && (!low || `${i.label} ${i.words ?? ""}`.toLowerCase().includes(low))).slice(0, low ? 5 : 24).map((i) => ({ key: i.href, label: i.label, sub: "", icon: <i.icon className="size-[18px]" />, to: i.href }));
    if (low.length < 2) return pages;
    const mark = (p: string) => <PlatformMark name={p} className="size-3.5" />;
    return [
      ...(hits.data?.objects ?? []).map((o) => ({ key: o.id, label: o.name, sub: [n.type(o.type), o.connection_name].filter(Boolean).join(", "), icon: o.kind === "principal" || o.platform ? mark(o.platform) : <FingerprintIcon />, to: `/records/${o.id}`, tile: true })),
      ...(hits.data?.checks ?? []).map((c) => ({ key: c.rule_id, label: c.name, sub: `Control ${c.rule_id}`, icon: <ListChecksIcon className="size-[18px]" />, to: `/controls/${c.rule_id}` })),
      ...pages,
    ];
  }, [low, hits.data, n, can]);
  const close = () => { setText(""); setAt(0); onClose(); }, pick = (i: number) => { const f = found[i]; if (f) { close(); router.push(f.to); } };
  return (
    <RDialog.Root open={open} onOpenChange={(v) => !v && close()}>
      <RDialog.Portal>
        <RDialog.Overlay className="fade-in fixed inset-0 z-50 bg-black/35 dark:bg-black/60" />
        <RDialog.Content aria-describedby={undefined} className="pop-in fixed left-1/2 top-[12vh] z-50 w-[calc(100vw-1.5rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-xl bg-surface shadow-pop dark:border">
          <RDialog.Title className="sr-only">Search</RDialog.Title>
          <div className="flex items-center gap-2.5 border-b px-4">
            <MagnifyingGlassIcon className="size-5 text-ink-3" aria-hidden />
            <input autoFocus role="combobox" aria-expanded aria-controls="find" aria-label="Search identities, credentials, controls and pages" value={text} placeholder="Search identities, credentials, controls and pages" className="h-14 flex-1 bg-transparent text-md outline-none max-md:text-[16px]"
              onChange={(e) => { setText(e.target.value); setAt(0); }}
              onKeyDown={(e) => { if (e.key === "ArrowDown") { e.preventDefault(); setAt((a) => Math.min(found.length - 1, a + 1)); } else if (e.key === "ArrowUp") { e.preventDefault(); setAt((a) => Math.max(0, a - 1)); } else if (e.key === "Enter") { e.preventDefault(); pick(at); } }} />
          </div>
          <ul id="find" role="listbox" aria-label="Results" className="max-h-[55vh] overflow-y-auto p-2">
            {found.map((f, i) => (
              <li key={f.key} role="option" aria-selected={i === at} ref={i === at ? (el) => el?.scrollIntoView({ block: "nearest" }) : undefined} onClick={() => pick(i)} onPointerMove={() => setAt(i)} className={cn("flex cursor-pointer items-center gap-3 rounded-md px-3 py-2", i === at && "bg-sunken")}>
                <span className={cn("grid size-6 shrink-0 place-items-center text-ink-2", "tile" in f && "rounded-[6px] border bg-white text-[#111318]")}>{f.icon}</span>
                <span className="truncate font-medium">{f.label}</span>
                <span className="ml-auto max-w-[45%] shrink-0 truncate pl-3 text-sm text-ink-2">{f.sub}</span>
              </li>
            ))}
          </ul>
          {!found.length && <p role="status" className="px-3 pb-8 pt-4 text-center text-ink-2">{hits.isFetching || q !== text.trim() ? "Searching…" : <>Nothing found for “{text}”.</>}</p>}
        </RDialog.Content>
      </RDialog.Portal>
    </RDialog.Root>
  );
}

const PHONE = ["Home", "Inventory", "Posture", "Threats"];
export function Shell({ children }: { children: React.ReactNode }) {
  const me = useMe(), home = useGet<Home>(me.data && !me.data.user.must_change_password ? "/home" : null, undefined, { every: 60_000 }), path = usePathname();
  useFreshAfterRead();
  const [find, setFind] = useState(false), [drawer, setDrawer] = useState(false), [theme, setTheme] = useTheme();
  const main = useRef<HTMLElement>(null), seen = useRef<Record<string, number>>({}), back = useRef(false), menu = useRef<HTMLElement>(null), [rail, setRail] = useState(false), [small, setSmall] = useState(false);
  // A tablet has no room for the wide menu beside a page: there it starts narrow, and opened it lies over the page until something is chosen.
  useEffect(() => {
    const m = matchMedia("(width < 64rem)"), set = () => { setSmall(m.matches); setRail(m.matches || localStorage.getItem("menu") === "narrow"); };
    set(); m.addEventListener("change", set);
    return () => m.removeEventListener("change", set);
  }, []);
  const over = small && !rail, fold = () => { setRail(!rail); if (!small) localStorage.setItem("menu", rail ? "wide" : "narrow"); };
  useEffect(() => {
    if (!over) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !menu.current?.contains(e.target as Node) && !(e.target as Element).closest?.("[role=menu]")) setRail(true); };
    addEventListener("pointerdown", away); addEventListener("keydown", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("keydown", away); };
  }, [over]);
  const out = async () => { try { await api.open("POST", "/logout"); } catch { /* the cookie is worthless without the server anyway */ } forget(); location.assign("/login"); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFind((v) => !v); } }, p = () => { back.current = true; }, f = () => setFind(true);
    addEventListener("keydown", k); addEventListener("popstate", p); addEventListener("find", f);
    return () => { removeEventListener("keydown", k); removeEventListener("popstate", p); removeEventListener("find", f); };
  }, []);
  const first = useRef(true);
  useEffect(() => {
    // On wide screens the page scrolls inside its panel, so the panel keeps the place the window would have kept.
    if (first.current) { first.current = false; return; }
    main.current?.focus({ preventScroll: true });
    if (main.current) main.current.scrollTop = back.current ? (seen.current[path] ?? 0) : 0;
    back.current = false;
  }, [path]);
  if (me.error && me.error.status !== 401) return <div className="mx-auto max-w-lg pt-24"><Problem error={me.error} retry={() => me.refetch()} /></div>;
  if (!me.data) return <div className="flex min-h-dvh items-center justify-center" role="status" aria-label="Loading"><Mark className="size-12 animate-pulse" /></div>;
  if (me.data.user.must_change_password) return <Gate title="Choose your password" about="Somebody else made the one you signed in with." who={me.data.user.full_name || me.data.user.email}><PasswordForm wide onDone={() => location.assign("/home")} /><Button look="quiet" className="mt-2 w-full" onClick={out}><SignOutIcon />Sign out</Button></Gate>;
  const { user, workspace } = me.data, b = home.data?.waiting, waiting = b ? b.alerts + b.plans_review : 0, here = placeOf(path);
  return (
    <div className="min-h-dvh max-md:bg-surface md:flex md:h-dvh md:gap-3 md:overflow-hidden md:p-2.5 print:block print:h-auto print:overflow-visible print:p-0">
      <title>{`${waiting ? `(${waiting}) ` : ""}${here ? here.items.find((i) => isOn(path, i))!.label : workspace.name} · Deep Algorithms`}</title>
      <a href="#main" className="sr-only z-[80] rounded-md bg-brand px-3 py-2 text-on-brand focus:not-sr-only focus:fixed focus:left-3 focus:top-3">Skip to content</a>
      <div className={cn("hidden shrink-0 md:flex print:hidden", small && "relative z-40 w-[76px]")}>
      <aside ref={menu} aria-label="Main menu" data-rail={rail || undefined} className={cn("relative flex shrink-0 flex-col rounded-2xl border bg-side transition-[width] duration-200", rail ? "w-[76px]" : "w-[268px]", over && "shadow-pop")}>
        <Side badges={b} rail={rail} onPick={over ? () => setRail(true) : undefined} />
        <Tip side="right" text={rail ? "Wider menu" : "Narrow menu"}><button type="button" aria-label={rail ? "Wider menu" : "Narrow menu"} aria-expanded={!rail} onClick={fold} className="absolute -right-3.5 top-[24px] z-30 grid size-7 place-items-center rounded-full border bg-surface text-ink-2 shadow-btn transition-colors hover:border-line-strong hover:text-ink"><CaretDoubleLeftIcon className={cn("size-3.5 transition-transform", rail && "rotate-180")} /></button></Tip>
      </aside>
      </div>
      <div className="min-w-0 md:flex md:flex-1 md:flex-col">
        <header className="shrink-0 max-md:sticky max-md:top-0 max-md:z-20 max-md:border-b max-md:bg-surface max-md:px-3 md:pl-4 md:pr-1 print:hidden">
          <div className="flex h-14 items-center gap-1.5">
            <span className="flex items-center gap-2.5 md:hidden"><Mark className="size-7" /><span className="max-w-[34vw] truncate text-md font-medium">{here && here.items.length > 1 ? here.label : workspace.name}</span></span>
            <Today className="shrink-0 max-md:hidden" />
            {rail && <Inside badges={b} className="ml-3 max-lg:hidden" />}
            <span className="flex-1" />
            <Example tight={rail} />
            <button type="button" onClick={() => setFind(true)} className={cn("mr-1.5 flex h-10 w-60 items-center gap-2.5 rounded-md border bg-surface px-3 text-ink-3 transition-colors hover:border-line-strong max-lg:w-44 max-md:hidden", rail && "max-2xl:w-40")}><MagnifyingGlassIcon className="size-[18px]" />Search<kbd aria-hidden className="ml-auto rounded-sm bg-sunken px-1.5 font-sans text-xs max-lg:hidden">⌘K</kbd></button>
            <IconButton label="Search" className="md:hidden" onClick={() => setFind(true)}><MagnifyingGlassIcon className="!size-5" /></IconButton>
            <ScopePicker className="md:mr-1" />
            <Bells home={home.data} />
            <Menu align="end" trigger={<button type="button" className="rounded-full p-1 transition-colors hover:bg-active"><span className="sr-only">Your account</span><Avatar name={user.full_name} /></button>}
              items={[
                { label: <span className="min-w-0"><span className="block truncate font-medium">{user.full_name}</span><span className="block truncate text-sm text-ink-2">{user.email}</span><span className="block truncate text-sm text-ink-2">{workspace.name}</span></span>, href: "/account" },
                null,
                { label: "Light", icon: <SunIcon />, disabled: theme === "light", onSelect: () => setTheme("light") }, { label: "Dark", icon: <MoonIcon />, disabled: theme === "dark", onSelect: () => setTheme("dark") }, { label: "Same as this device", icon: <DesktopIcon />, disabled: theme === "system", onSelect: () => setTheme("system") },
                null,
                { label: "How this works", icon: <BookOpenTextIcon />, href: "/help" }, { label: "Sign out", icon: <SignOutIcon />, onSelect: out },
              ]} />
          </div>
          <Inside badges={b} className={cn("-mx-3 px-3 pb-2 lg:hidden", !rail && !over && "md:hidden")} />
        </header>
        <main id="main" ref={main} tabIndex={-1} onScroll={(e) => { seen.current[path] = e.currentTarget.scrollTop; }} className="outline-none md:min-h-0 md:flex-1 md:overflow-y-auto md:rounded-2xl md:border md:bg-surface print:overflow-visible print:border-0"><Filled>{children}</Filled></main>
      </div>
      <nav aria-label="Main, mobile" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t bg-surface px-1 pb-[env(safe-area-inset-bottom)] md:hidden print:hidden">
        {PHONE.map((name) => PLACES.find((p) => p.label === name)!).map((p) => {
          const on = p === here, n = p.badge && b ? b[p.badge] : 0;
          return (
            <Link key={p.label} href={p.items[0].href} aria-current={on ? "page" : undefined} className={cn("relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium", on ? "text-ink before:absolute before:inset-x-5 before:top-0 before:h-0.5 before:rounded-b before:bg-ink" : "text-ink-3")}>
              <p.icon weight={on ? "fill" : "regular"} className="size-[22px]" />{p.label}
              {n > 0 && <span className="num absolute left-[calc(50%+4px)] top-1 rounded-full bg-ink px-1 text-[10px] font-semibold leading-4 text-surface">{n > 99 ? "99+" : n}</span>}
            </Link>
          );
        })}
        <button type="button" onClick={() => setDrawer(true)} className="flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium text-ink-3"><ListIcon className="size-[22px]" />More</button>
      </nav>
      <RDialog.Root open={drawer} onOpenChange={setDrawer}>
        <RDialog.Portal>
          <RDialog.Overlay className="fade-in fixed inset-0 z-50 bg-black/35 dark:bg-black/60" />
          <RDialog.Content aria-describedby={undefined} className="sheet-in fixed inset-y-2 right-2 z-50 flex w-[19rem] max-w-[calc(100vw-1rem)] flex-col overflow-hidden rounded-2xl border bg-side shadow-pop"><RDialog.Title className="sr-only">Menu</RDialog.Title><RDialog.Close aria-label="Close menu" className="absolute right-3 top-4 z-10 grid size-10 place-items-center rounded-md bg-side text-ink-2"><XIcon className="size-5" /></RDialog.Close><Side badges={b} onGo={() => setDrawer(false)} /></RDialog.Content>
        </RDialog.Portal>
      </RDialog.Root>
      <Finder open={find} onClose={() => setFind(false)} />
    </div>
  );
}
/** A page about data has nothing to say before a platform is connected, so it says what it will hold instead of showing zeros. */
function Filled({ children }: { children: React.ReactNode }) {
  const path = usePathname(), list = useConnections().data, item = placeOf(path)?.items.find((i) => i.href === path);
  return list && !list.length && item?.empty ? <Page wide title={item.label === "Non-human" ? "Identities" : item.label}><NothingYet about={item.empty} /></Page> : children;
}
/** Says so plainly when what is on the screen was made up to show the product, and leads back to the real workspace. */
function Example({ tight }: { tight: boolean }) {
  const list = useConnections().data, x = useExample(), look = "mr-1.5 inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-md px-3 font-medium";
  if (x.inside) return <button type="button" disabled={x.going} onClick={x.leave} title={x.home ? `Back to ${x.home}` : "Back to your own workspace"} className={cn(look, "bg-active text-ink transition-colors hover:bg-line-strong")}><SignOutIcon aria-hidden className="size-[18px] text-ink-2" /><span className="max-sm:sr-only">Leave the example</span></button>;
  if (!list?.length || !list.every((c) => c.is_example)) return null;
  return <Tip text="Made-up identities to try things with. Nothing here belongs to a real company."><Link href="/integrations" className={cn("mr-1.5 inline-flex h-7 items-center whitespace-nowrap rounded-sm bg-active px-2.5 text-sm font-medium text-ink-2 hover:text-ink max-xl:hidden", tight && "max-2xl:hidden")}>Example data</Link></Tip>;
}
