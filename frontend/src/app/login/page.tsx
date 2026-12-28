"use client";
import { ShieldCheckIcon } from "@phosphor-icons/react";
import { AlertCircle, ArrowRight, ChevronRight, Copy, Loader2 } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { CodeInput, SetupCode, type Setup } from "@/components/account";
import { Gate } from "@/components/gate";
import { Team } from "@/components/labels";
import { Button, Checkbox, Dialog, Field, Input, PasswordInput, Tag } from "@/components/ui";
import { api, ApiError, forget, keep, renew } from "@/lib/api";
import { copyText } from "@/lib/hooks";
import { seal } from "@/lib/seal";

/** Only paths of this app, never another site. */
const safe = (v: string | null) => (v && /^\/(?![/\\])/.test(v) ? v : "/home");
/** Why the company sign-in came back without a person. Only these words are shown, never text out of the address. */
const REFUSED: Record<string, string> = {
  wait: "Too many tries. Wait a minute, then try again.",
  expired: "That sign-in took too long, or it was opened in another window. Please start again.",
  refused: "Your company's sign-in page did not let you in.",
  unknown: "Your company knows you, but you have no account in this workspace yet. Ask an administrator to add you.",
  unavailable: "Single sign-on did not open for this workspace. Check the short name, or use your password.",
};
/** Two things this browser remembers for next time: the workspace used last, and the email of somebody who asked for it. */
const note = (key: string) => ({ get: () => { try { return localStorage.getItem(key) ?? ""; } catch { return ""; } }, set: (v: string) => { try { if (v) localStorage.setItem(key, v); else localStorage.removeItem(key); } catch { /* a browser that keeps nothing */ } } });
const last = note("workspace"), mine = note("email");
type Step = "in" | "workspace" | "code" | "setup" | "sso";
type Place = { slug: string; name: string };

const Problem = ({ children }: { children: string }) => (children ? <p role="alert" className="pop-in flex items-start gap-2.5 rounded-md bg-bad-soft px-3 py-2.5 text-bad-ink"><AlertCircle aria-hidden className="mt-0.5 size-4 shrink-0" /><span>{children}</span></p> : null);
const Back = ({ onClick, children }: { onClick: () => void; children: string }) => <Button look="quiet" className="w-full" onClick={onClick}>{children}</Button>;

function Login() {
  const params = useSearchParams(), refused = params.get("sso"), pass = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState<Step>(refused ? "sso" : "in"), [email, setEmail] = useState(""), [password, setPassword] = useState(""), [slug, setSlug] = useState(""), [code, setCode] = useState(""), [spare, setSpare] = useState(false), [list, setList] = useState<Place[]>([]), [setup, setSetup] = useState<Setup | null>(null), [error, setError] = useState(refused ? REFUSED[refused] ?? REFUSED.unavailable : ""), [busy, setBusy] = useState(false), [help, setHelp] = useState(false), [stay, setStay] = useState(false);
  // Somebody who is still signed in in another tab does not have to do it again.
  useEffect(() => { if (!refused) renew().then((ok) => { if (ok) location.replace(safe(new URLSearchParams(location.search).get("next"))); }, () => {}); }, [refused]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the last workspace is known only to the browser
  useEffect(() => { if (refused) setSlug((s) => s || last.get()); }, [refused]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- as above
  useEffect(() => { const m = mine.get(); if (m) { setEmail((e) => e || m); setStay(true); if (!refused) pass.current?.focus(); } }, [refused]);
  const go = async (where = slug, digits = code) => {
    setBusy(true); setError("");
    try {
      const d = await api.open<{ token: string; expires_in: number }>("POST", "/login", { email: email.trim(), password: await seal(password), ...(where && { slug: where }), ...(digits && { mfa_code: digits.replace(/\s/g, "") }) });
      keep(d.token, d.expires_in);
      if (where) last.set(where);
      mine.set(stay ? email.trim() : "");
      return location.assign(safe(params.get("next")));
    } catch (x) {
      const e = x as ApiError, d = e.data as { workspaces?: Place[]; redirect_url?: string } & Partial<Setup>;
      if (e.code === "WORKSPACE_REQUIRED") { const was = last.get(); setList([...(d.workspaces ?? [])].sort((a, b) => Number(b.slug === was) - Number(a.slug === was))); setStep("workspace"); }
      else if (e.code === "MFA_REQUIRED") { setStep("code"); setCode(""); }
      else if (e.code === "MFA_SETUP_REQUIRED") { setSetup({ secret: d.secret!, otpauth_url: d.otpauth_url! }); setStep("setup"); setCode(""); }
      else if (e.code === "SSO_REQUIRED" && d?.redirect_url) return location.assign(d.redirect_url);
      else { setError(e.message); setCode(""); if (step === "in") requestAnimationFrame(() => pass.current?.select()); }
      forget(); setBusy(false);
    }
  };
  const again = () => { setStep("in"); setPassword(""); setSlug(""); setCode(""); setSpare(false); setError(""); };
  if (step === "workspace") return (
    <Gate title="Choose a workspace" about="You belong to more than one." who={email} onOther={again}>
      <ul className="space-y-2.5">{list.map((w, i) => (
        <li key={w.slug}><button type="button" autoFocus={!i} disabled={busy} onClick={() => { setSlug(w.slug); void go(w.slug); }} className="lift item flex w-full items-center gap-3.5 rounded-lg border bg-surface px-4 py-3.5 text-left hover:bg-soft disabled:opacity-60">
          <Team name={w.name} letters={2} className="size-10 rounded-md text-base" />
          <span className="min-w-0 flex-1"><span className="block truncate text-md font-medium">{w.name}</span><span className="block truncate text-ink-2">{w.slug}</span></span>
          {w.slug === last.get() && <Tag hue={232}>Last used</Tag>}
          {busy && w.slug === slug ? <Loader2 aria-label="Opening" className="size-4 animate-spin text-ink-2" /> : <ChevronRight aria-hidden className="size-4 text-ink-3" />}
        </button></li>
      ))}</ul>
      {error && <div className="mt-4"><Problem>{error}</Problem></div>}
    </Gate>
  );
  if (step === "code" || step === "setup") return (
    <Gate title={step === "code" ? "Enter your code" : "Add a second step"} about={step === "setup" ? "Your workspace asks everybody for a code from an authenticator app." : spare ? "One of the recovery codes you kept when you switched the second step on. Each works once." : "Open the authenticator app on your phone."} who={email} onOther={again}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        {step === "setup" && setup && <SetupCode s={setup} />}
        {spare ? <Field label="Recovery code"><Input key="spare" autoFocus required value={code} onChange={(e) => { setCode(e.target.value); setError(""); }} maxLength={14} autoCapitalize="none" autoComplete="off" spellCheck={false} placeholder="xxxx-xxxx" aria-invalid={Boolean(error) || undefined} className="h-11 font-mono" /></Field>
          : <Field label={step === "code" ? "Six digits" : "Enter the six digits the app shows"}><CodeInput autoFocus={step === "code"} invalid={Boolean(error)} value={code} onChange={(v) => { setCode(v); setError(""); }} onFull={(v) => { if (!busy) void go(slug, v); }} /></Field>}
        <Problem>{error}</Problem>
        <Button type="submit" look="primary" busy={busy} disabled={code.trim().length < 6} className="h-11 w-full">Continue</Button>
      </form>
      {step === "code" && <Button look="quiet" className="mt-2 w-full" onClick={() => { setSpare(!spare); setCode(""); setError(""); }}>{spare ? "Use the app instead" : "Phone lost? Use a recovery code"}</Button>}
    </Gate>
  );
  if (step === "sso") return (
    <Gate title="Single sign-on" about="You continue on your company's own sign-in page.">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); const s = slug.trim().toLowerCase(); setBusy(true); last.set(s); location.assign(`/api/v1/auth/sso/${encodeURIComponent(s)}`); }}>
        <Field label="Workspace" help="The short name of your company here, for example acme."><Input autoFocus required autoCapitalize="none" autoComplete="organization" spellCheck={false} pattern="[A-Za-z0-9\-]+" title="Letters, digits and dashes" value={slug} onChange={(e) => { setSlug(e.target.value); setError(""); }} className="h-11" /></Field>
        <Problem>{error}</Problem>
        <Button type="submit" look="primary" busy={busy} className="h-11 w-full">Continue</Button>
      </form>
      <div className="mt-2"><Back onClick={again}>Use a password instead</Back></div>
    </Gate>
  );
  const typed = (set: (v: string) => void) => (e: React.ChangeEvent<HTMLInputElement>) => { set(e.target.value); setError(""); };
  return (
    <Gate title="Welcome" about="Sign in to access the platform" foot="No account yet? Ask your administrator.">
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Email"><Input type="email" placeholder="name@company.com" autoComplete="username" autoFocus required value={email} onChange={typed(setEmail)} aria-invalid={Boolean(error) || undefined} className="h-11" /></Field>
        <div className="relative">
          <Field label="Password"><PasswordInput ref={pass} autoComplete="current-password" required value={password} onChange={typed(setPassword)} aria-invalid={Boolean(error) || undefined} className="h-11" /></Field>
          <button type="button" onClick={() => setHelp(true)} className="absolute right-0 top-0 rounded-sm text-brand-ink hover:underline">Forgot password?</button>
        </div>
        <Checkbox checked={stay} onChange={setStay} label="Remember my email" />
        <Problem>{error}</Problem>
        <Button type="submit" look="primary" busy={busy} className="group h-11 w-full">Sign in<ArrowRight aria-hidden className="size-4 transition-transform duration-200 group-hover:translate-x-0.5" /></Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-sm text-ink-2"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <Button className="h-11 w-full" onClick={() => { setError(""); setSlug(last.get()); setStep("sso"); }}><ShieldCheckIcon />Continue with SSO</Button>
      <Dialog open={help} onClose={() => setHelp(false)} title="Forgot your password?" about="An administrator of your workspace sets a new one for you. No email is sent from here." footer={<><Button onClick={() => setHelp(false)}>Close</Button><Button look="primary" onClick={() => copyText(`Hello, I cannot sign in to Deep Algorithms${email ? ` with ${email.trim()}` : ""}. Could you open Users and roles, press the three dots beside my name and choose "Set a new password"? Thank you.`, "Copied. Send it to your administrator.")}><Copy />Copy a message for them</Button></>}>
        <ol className="space-y-4">{["Ask the person who gave you access.", "They open Users and roles and choose “Set a new password” beside your name.", "You sign in with it once, and then choose your own."].map((t, i) => <li key={t} className="flex items-start gap-3"><span className="num grid size-6 shrink-0 place-items-center rounded-full border text-sm text-ink-2">{i + 1}</span><span className="pt-0.5">{t}</span></li>)}</ol>
      </Dialog>
    </Gate>
  );
}
export default function Page() { return <Suspense><Login /></Suspense>; }
