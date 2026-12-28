"use client";
import { KeyIcon, LockKeyIcon } from "@phosphor-icons/react";
import { Check, Copy, Download, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { renderSVG } from "uqr";
import { api } from "@/lib/api";
import { cn } from "@/lib/cn";
import { copyText, useAct, useMe } from "@/lib/hooks";
import { seal } from "@/lib/seal";
import { Button, Dialog, Field, Input, Note, PasswordInput } from "./ui";

/** Six cells for the code of an authenticator app. One real field lies over them, so pasting, filling in and screen readers work as always. */
export function CodeInput({ value, onChange, onFull, invalid, autoFocus }: { value: string; onChange: (v: string) => void; onFull?: (v: string) => void; invalid?: boolean; autoFocus?: boolean }) {
  const [on, setOn] = useState(false);
  return (
    <span className="relative block w-full max-w-[25rem]">
      <Input value={value} autoFocus={autoFocus} required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" title="Six digits" aria-invalid={invalid || undefined} onFocus={() => setOn(true)} onBlur={() => setOn(false)} onSelect={(e) => { const t = e.currentTarget; if (t.selectionStart !== t.value.length || t.selectionEnd !== t.value.length) t.setSelectionRange(t.value.length, t.value.length); }}
        onChange={(e) => { const v = e.target.value.replace(/\D/g, "").slice(0, 6); if (v === value) return; onChange(v); if (v.length === 6) onFull?.(v); }} className="peer absolute inset-0 z-10 h-full cursor-text opacity-0 max-md:h-full" />
      <span aria-hidden className="grid grid-cols-6 gap-2 peer-hover:[&>span]:border-ink-3/60">
        {Array.from({ length: 6 }, (_, i) => <span key={i} className={cn("num grid h-12 place-items-center rounded-md border bg-surface text-xl font-medium transition-[border-color,box-shadow]", invalid ? "border-bad" : "border-line-strong", on && i === Math.min(value.length, 5) && "border-brand shadow-[0_0_0_2px_var(--brand-soft)]")}>{value[i] ? <span className="pop-in">{value[i]}</span> : on && i === value.length && <span className="h-5 w-px animate-pulse bg-ink" />}</span>)}
      </span>
    </span>
  );
}
export type Setup = { secret: string; otpauth_url: string };
/** The picture for the phone, and the same key to type. The picture is drawn here: the key goes to nobody else. */
export function SetupCode({ s }: { s: Setup }) {
  return (
    <div className="flex flex-wrap items-center gap-5">
      <div role="img" aria-label="QR code for your authenticator app" className="size-36 shrink-0 rounded-lg border bg-white p-2 shadow-btn [&_svg]:size-full" dangerouslySetInnerHTML={{ __html: renderSVG(s.otpauth_url, { border: 0 }) }} />
      <div className="min-w-0 flex-1 basis-44">
        <p>Scan this with your authenticator app. On this phone already? <a href={s.otpauth_url} className="text-brand-ink underline">Open the app</a>.</p>
        <p className="mt-3 text-sm text-ink-2">Or type this key into the app:</p>
        <p className="mt-1 flex flex-wrap items-center gap-2"><code className="font-mono text-sm">{s.secret.match(/.{1,4}/g)?.join(" ")}</code><Button size="sm" onClick={() => copyText(s.secret)}><Copy />Copy</Button></p>
      </div>
    </div>
  );
}

const Rule = ({ met, children }: { met: boolean; children: string }) => <li className={cn("flex items-center gap-2 transition-colors", met ? "text-good-ink" : "text-ink-2")}><span className={cn("grid size-4 shrink-0 place-items-center rounded-full border transition-colors", met ? "border-transparent bg-good text-white" : "border-line-strong")}>{met && <Check aria-hidden className="pop-in size-3" strokeWidth={3} />}</span>{children}<span className="sr-only">{met ? ": done" : ": not yet"}</span></li>;
export function PasswordForm({ onDone, wide }: { onDone: () => void; wide?: boolean }) {
  const [now, setNow] = useState(""), [next, setNext] = useState(""), [again, setAgain] = useState(""), big = wide ? "h-11" : "";
  const save = useAct(async () => api.post("/me/password", { current_password: await seal(now), new_password: await seal(next) }), { quiet: true, done: "Your password is changed. Other browsers were signed out.", then: onDone });
  const same = next.length > 0 && again === next;
  return (
    <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <Field label="Your password now" error={save.error?.code === "PASSWORD_WRONG" ? save.error.message : undefined}><PasswordInput icon={wide ? undefined : LockKeyIcon} autoComplete="current-password" required value={now} onChange={(e) => setNow(e.target.value)} className={big} /></Field>
      <Field label="New password" help="A few unrelated words work well." error={save.error && save.error.code !== "PASSWORD_WRONG" ? save.error.message : undefined}><PasswordInput icon={wide ? undefined : KeyIcon} autoComplete="new-password" required value={next} onChange={(e) => setNext(e.target.value)} className={big} /></Field>
      <Field label="New password again"><PasswordInput icon={wide ? undefined : KeyIcon} autoComplete="new-password" required value={again} onChange={(e) => setAgain(e.target.value)} className={big} /></Field>
      <ul className="space-y-1.5 text-sm"><Rule met={next.length >= 12}>At least 12 characters</Rule><Rule met={same}>Both are the same</Rule></ul>
      <Button type="submit" look="primary" busy={save.isPending} disabled={!now || next.length < 12 || !same} className={cn(wide && "h-11 w-full")}>Change password</Button>
    </form>
  );
}

function Recovery({ codes, onDone }: { codes: string[]; onDone: () => void }) {
  const text = codes.join("\n");
  const save = () => {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([`Recovery codes for Deep Algorithms\nEach one works once.\n\n${text}\n`], { type: "text/plain" }));
    a.download = "recovery-codes.txt"; document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
  };
  return (
    <div className="space-y-4">
      <Note tone="wait">Keep these somewhere safe now. They get you in if you lose your phone, each one works once, and they are not shown again.</Note>
      <ul className="grid grid-cols-2 gap-x-6 gap-y-1.5 rounded-md bg-sunken p-4 font-mono text-base">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <div className="flex flex-wrap gap-2"><Button onClick={() => copyText(text)}><Copy />Copy</Button><Button onClick={save}><Download />Save as a file</Button><Button look="primary" className="ml-auto" onClick={onDone}>I have saved them</Button></div>
    </div>
  );
}
/** Password, then the app, then the recovery codes. */
function TurnOn({ onDone }: { onDone: () => void }) {
  const [password, setPassword] = useState(""), [s, setS] = useState<Setup | null>(null), [code, setCode] = useState(""), [codes, setCodes] = useState<string[] | null>(null), [busy, setBusy] = useState(false), [error, setError] = useState("");
  // Nothing behind the dialog is refreshed until the recovery codes were seen.
  const run = (f: () => Promise<void>) => async (e: React.FormEvent) => { e.preventDefault(); setBusy(true); setError(""); try { await f(); } catch (x) { setError((x as Error).message); } setBusy(false); };
  if (codes) return <Recovery codes={codes} onDone={onDone} />;
  if (!s) return (
    <form className="space-y-4" onSubmit={run(async () => setS(await api.post<Setup>("/me/mfa/start", { password: await seal(password) })))}>
      <p className="text-ink-2">You need an authenticator app on your phone, such as Microsoft Authenticator, Google Authenticator, 1Password or Aegis.</p>
      <Field label="Your password" error={error}><PasswordInput icon={LockKeyIcon} autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
      <Button type="submit" look="primary" busy={busy} disabled={!password}>Continue</Button>
    </form>
  );
  return (
    <form className="space-y-5" onSubmit={run(async () => setCodes((await api.post<{ recovery_codes: string[] }>("/me/mfa/confirm", { code: code.replace(/\s/g, "") })).recovery_codes))}>
      <SetupCode s={s} />
      <Field label="Enter the six digits the app shows" error={error}><CodeInput value={code} onChange={(v) => { setCode(v); setError(""); }} invalid={Boolean(error)} /></Field>
      <Button type="submit" look="primary" busy={busy} disabled={code.replace(/\s/g, "").length !== 6}>Switch on</Button>
    </form>
  );
}
export function SecondStep() {
  const me = useMe(), on = me.data!.user.mfa_enabled, must = me.data!.workspace.mfa_required, [open, setOpen] = useState<"" | "on" | "off">(""), [password, setPassword] = useState("");
  const close = () => { setOpen(""); setPassword(""); void me.refetch(); };
  const off = useAct(async () => api.post("/me/mfa/stop", { password: await seal(password) }), { done: "The second step is off", quiet: true, then: close });
  return (
    <>
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-56 flex-1"><p className="flex items-center gap-2 font-medium">{on ? <><ShieldCheck className="size-4.5 text-good-ink" />On</> : "Off"}</p><p className="mt-0.5 text-ink-2">{on ? "You sign in with your password and a code from your phone." : "Somebody who learns your password can sign in as you. A code from your phone stops that."}{must && " This workspace asks everybody for it."}</p></div>
        {on ? <Button disabled={must} onClick={() => setOpen("off")}>Switch off</Button> : <Button look="primary" onClick={() => setOpen("on")}>Set up</Button>}
      </div>
      <Dialog open={open === "on"} onClose={close} title="A second step when you sign in"><TurnOn onDone={close} /></Dialog>
      <Dialog open={open === "off"} onClose={close} title="Switch off the second step?" about="Your password alone will be enough to sign in.">
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); off.mutate(); }}>
          <Field label="Your password" error={off.error?.message}><PasswordInput icon={LockKeyIcon} autoComplete="current-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
          <div className="flex justify-end gap-2"><Button onClick={close}>Cancel</Button><Button type="submit" look="danger" busy={off.isPending} disabled={!password}>Switch off</Button></div>
        </form>
      </Dialog>
    </>
  );
}
