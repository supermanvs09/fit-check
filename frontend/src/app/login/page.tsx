"use client";
import { Building2, ChevronRight } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { CodeInput, SetupCode, type Setup } from "@/components/account";
import { Gate } from "@/components/gate";
import { Button, Field, Input } from "@/components/ui";
import { api, ApiError, forget, keep, renew } from "@/lib/api";
import { seal } from "@/lib/seal";

/** Only paths of this app, never another site. */
const safe = (v: string | null) => (v && /^\/(?![/\\])/.test(v) ? v : "/home");
type Step = "in" | "workspace" | "code" | "setup" | "sso";

function Login() {
  const params = useSearchParams(), refused = params.get("sso");
  const [step, setStep] = useState<Step>("in"), [email, setEmail] = useState(""), [password, setPassword] = useState(""), [slug, setSlug] = useState(""), [code, setCode] = useState(""), [list, setList] = useState<{ slug: string; name: string }[]>([]), [setup, setSetup] = useState<Setup | null>(null), [error, setError] = useState(refused ?? ""), [busy, setBusy] = useState(false);
  const enter = () => location.assign(safe(params.get("next")));
  // Somebody who is still signed in in another tab does not have to do it again.
  useEffect(() => { if (!refused) renew().then((ok) => { if (ok) location.replace(safe(new URLSearchParams(location.search).get("next"))); }, () => {}); }, [refused]);
  const go = async (where = slug) => {
    setBusy(true); setError("");
    try {
      const d = await api.open<{ token: string; expires_in: number }>("POST", "/login", { email: email.trim(), password: await seal(password), ...(where && { slug: where }), ...(code && { mfa_code: code.replace(/\s/g, "") }) });
      keep(d.token, d.expires_in);
      return enter();
    } catch (x) {
      const e = x as ApiError, d = e.data as { workspaces?: { slug: string; name: string }[]; redirect_url?: string } & Partial<Setup>;
      if (e.code === "WORKSPACE_REQUIRED") { setList(d.workspaces ?? []); setStep("workspace"); }
      else if (e.code === "MFA_REQUIRED") { setStep("code"); setCode(""); }
      else if (e.code === "MFA_SETUP_REQUIRED") { setSetup({ secret: d.secret!, otpauth_url: d.otpauth_url! }); setStep("setup"); setCode(""); }
      else if (e.code === "SSO_REQUIRED" && d?.redirect_url) return location.assign(d.redirect_url);
      else { setError(e.message); if (step === "code" || step === "setup") setCode(""); }
      forget(); setBusy(false);
    }
  };
  const again = () => { setStep("in"); setPassword(""); setSlug(""); setCode(""); setError(""); };
  const problem = error && <p role="alert" className="rounded-md bg-bad-soft px-3 py-2 text-bad-ink">{error}</p>, link = "text-brand-ink underline";
  if (step === "workspace") return (
    <Gate title="Choose a workspace" about={<>{email} belongs to more than one.</>}>
      <ul className="space-y-2">{list.map((w) => <li key={w.slug}><button type="button" disabled={busy} onClick={() => { setSlug(w.slug); void go(w.slug); }} className="flex w-full items-center gap-3 rounded-md border px-4 py-3 text-left transition-colors hover:border-line-strong hover:bg-soft disabled:opacity-60"><Building2 className="size-5 text-ink-2" /><span className="min-w-0 flex-1"><span className="block truncate font-medium">{w.name}</span><span className="block truncate text-sm text-ink-2">{w.slug}</span></span><ChevronRight className="size-4 text-ink-3" /></button></li>)}</ul>
      <div className="mt-4 space-y-4">{problem}<button type="button" className={link} onClick={again}>Use another account</button></div>
    </Gate>
  );
  if (step === "code" || step === "setup") return (
    <Gate title={step === "code" ? "Enter your code" : "Add a second step"} about={step === "code" ? "Open the authenticator app on your phone. Phone lost? Use one of your recovery codes." : "Your workspace asks everybody for a code from an authenticator app."}>
      <form className="space-y-5" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        {step === "setup" && setup && <SetupCode s={setup} />}
        <Field label={step === "code" ? "Code" : "Enter the six digits the app shows"}><CodeInput autoFocus={step === "code"} required value={code} onChange={setCode} maxLength={14} /></Field>
        {problem}
        <Button type="submit" look="primary" busy={busy} disabled={code.trim().length < 6} className="w-full">Continue</Button>
      </form>
      <p className="mt-4"><button type="button" className={link} onClick={again}>Use another account</button></p>
    </Gate>
  );
  if (step === "sso") return (
    <Gate title="Company sign-in" about="Your company's own sign-in page takes over from here.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); location.assign(`/api/v1/auth/sso/${encodeURIComponent(slug.trim().toLowerCase())}`); }}>
        <Field label="Workspace" help="The short name of your company here, for example acme."><Input autoFocus required autoCapitalize="none" spellCheck={false} pattern="[A-Za-z0-9-]+" value={slug} onChange={(e) => setSlug(e.target.value)} /></Field>
        <Button type="submit" look="primary" className="w-full">Continue</Button>
      </form>
      <p className="mt-4"><button type="button" className={link} onClick={again}>Use a password instead</button></p>
    </Gate>
  );
  return (
    <Gate title="Sign in">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <Field label="Email"><Input type="email" autoComplete="email" autoFocus required value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Password"><Input type="password" autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        {problem}
        <Button type="submit" look="primary" busy={busy} className="w-full">Sign in</Button>
      </form>
      <div className="my-5 flex items-center gap-3 text-sm text-ink-3"><span className="h-px flex-1 bg-line" />or<span className="h-px flex-1 bg-line" /></div>
      <Button className="w-full" onClick={() => { setError(""); setStep("sso"); }}><Building2 />Use your company sign-in</Button>
      <p className="mt-5 text-sm text-ink-2">Forgot your password? Ask an administrator of your workspace to set a new one.</p>
    </Gate>
  );
}
export default function Page() { return <Suspense><Login /></Suspense>; }
