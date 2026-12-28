"use client";
import { FlaskIcon } from "@phosphor-icons/react";
import { useState } from "react";
import { api } from "@/lib/api";
import { int, percent, plural } from "@/lib/format";
import { useAct, useCan, useGet, useMe } from "@/lib/hooks";
import type { Workspace } from "@/lib/types";
import { Line, Lines, Section } from "@/components/setting";
import { Badge, Confirm, LinkButton, Load, Note, Page, Switch } from "@/components/ui";

export default function Security() {
  const q = useGet<Workspace>("/workspace");
  return <Page title="Sign-in and security" about="How people get into this workspace, and how long they stay signed in."><Load q={q}>{(w) => <View w={w} />}</Load></Page>;
}
const span = (h: number) => (h % 24 ? plural(h, "hour") : plural(h / 24, "day"));
function View({ w }: { w: Workspace }) {
  const me = useMe(), can = useCan(), may = can("users") && !w.example, [ask, setAsk] = useState(false), p = w.people, part = p.active ? p.second_step / p.active : 0;
  const save = useAct((on: boolean) => api.patch("/workspace", { mfa_required: on }), { done: (_, on) => (on ? "On. Whoever has none sets it up at the next sign-in." : "Off. Everybody decides alone now."), then: () => { setAsk(false); void me.refetch(); } });
  return (
    <>
      {w.example && <Note icon={FlaskIcon} className="mb-5">This is the example company. Its settings can be read, not changed.</Note>}
      <Section title="Second step" about="After the password, a code from an app on the phone. It stops who learned a password." actions={can("users") && <LinkButton size="sm" href="/users">See who has one</LinkButton>}>
        <Lines>
          <li className="px-5 py-4"><Switch checked={w.mfa_required} disabled={!may || save.isPending} onChange={(v) => (v ? setAsk(true) : save.mutate(false))} label="Everybody needs a second step" help={w.mfa_required ? "Nobody can switch their own off." : "Now each person decides alone."} /></li>
          <Line stack name="How far you are" about={`${int(p.second_step)} of ${plural(p.active, "person", "people")} have one. Company sign-in counts.`}><div className="flex w-full items-center gap-3"><span aria-hidden className="h-2 min-w-0 flex-1 overflow-hidden rounded-full bg-[var(--track)]"><span className="block h-full rounded-full bg-[var(--progress)]" style={{ width: `${part * 100}%` }} /></span><span className="num font-medium">{percent(Math.round(part * 100))}</span></div></Line>
        </Lines>
      </Section>
      <Section title="Company sign-in" about="People sign in with the account they have at work. Who leaves the company cannot get in any more.">
        <Lines>{w.sso ? <><Line name="Provider" about="Who checks the password">{w.sso.name}<Badge tone="good">On</Badge></Line><Line name="Address of the provider" stack><code className="text-sm">{w.sso.issuer}</code></Line></> : <Line name="Not set up" about="Works with every provider that speaks OpenID Connect, such as Entra ID, Okta or PingOne. The person who runs the server adds it, because its secret is kept there."><Badge>Off</Badge></Line>}</Lines>
      </Section>
      <Section title="Staying signed in" about="After that, everybody signs in again.">
        <Lines><Line name="Without doing anything" about="Counts in every open window" fixed="NHI_SESSION_IDLE_MINUTES">{w.session.idle_minutes ? plural(w.session.idle_minutes, "minute") : "No limit"}</Line><Line name="At the longest" about="Even when somebody works all the time" fixed="NHI_SESSION_MAX_HOURS">{span(w.session.max_hours)}</Line></Lines>
      </Section>
      <Section title="Passwords" about="These hold for everybody and are built in.">
        <Lines><Line name="Length" about="Common words and the own name are refused">At least {w.password.min_length} characters</Line><Line name="Wrong tries" about="The account is locked after that. An administrator can open it again at once.">{w.password.tries} tries, then {plural(w.password.lock_minutes, "minute")}</Line></Lines>
      </Section>
      <Confirm open={ask} onClose={() => setAsk(false)} onYes={() => save.mutate(true)} busy={save.isPending} title="Ask everybody for a second step?" yes="Yes, ask everybody">{p.password_only ? `${plural(p.password_only, "person", "people")} without one ${p.password_only === 1 ? "sets" : "set"} it up at the next sign-in. They need an authenticator app on their phone. Nobody is signed out now.` : "Everybody has one already. From now on nobody can switch it off."}</Confirm>
    </>
  );
}
