"use client";
import { AppWindowIcon, PencilSimpleIcon, UsersIcon, XCircleIcon } from "@phosphor-icons/react";
import { Activity } from "lucide-react";
import { ago, dateTime, dayMonth, int, percent } from "@/lib/format";
import { useParam } from "@/lib/hooks";
import type { Event, Watch } from "@/lib/types";
import { Lines } from "@/components/charts";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { PlatformTile } from "@/components/brand";
import { changed, Result } from "@/components/record";
import { Stats } from "@/components/stats";
import { Fresh, useWatch } from "@/components/watch";
import { Empty, LinkButton, Load, Page, Panel, Segmented } from "@/components/ui";
import Link from "next/link";

const sum = (d: Watch["days"], ...k: (keyof Omit<Watch["days"][number], "date">)[]) => d.reduce((n, x) => n + k.reduce((m, y) => m + x[y], 0), 0);
/** What the NHI monitor reads from the sign-in log: how much there is per day, and what was changed in the directory. */
export default function SignIns() {
  const [about, setAbout] = useParam("who", "app"), q = useWatch(30), user = about === "user";
  const list = useList<Event>("/activity", { fixed: { service: "Directory changes", window: "30d" }, fields: [{ key: "result", label: "Result", options: [["success", "Done"], ["denied", "Refused"], ["error", "Failed"]] }] });
  return (
    <Page wide title="Sign-ins and changes" about="What the NHI monitor reads from Entra ID: every sign-in of an app or a person, and every change to the directory.">
      <Fresh />
      <Load q={q}>{(w) => {
        if (!w.connections.length) return <Panel><Empty icon={Activity} title="No sign-ins yet" action={<LinkButton href="/activity">See the activity</LinkButton>}>They show up here once the NHI monitor reads a connection. Calls of your other platforms are under activity.</Empty></Panel>;
        const all = sum(w.days, "apps", "apps_failed", "users", "users_failed"), bad = sum(w.days, "apps_failed", "users_failed");
        return (
          <>
            <Stats label="Sign-ins in numbers" items={[{ key: "a", label: "By apps", icon: AppWindowIcon, value: int(sum(w.days, "apps", "apps_failed")), note: "In 30 days" }, { key: "u", label: "By people", icon: UsersIcon, value: int(sum(w.days, "users", "users_failed")), note: "In 30 days" }, { key: "f", label: "Failed", icon: XCircleIcon, value: int(bad), note: all ? `${percent(Math.round((bad / all) * 1000) / 10)} of all` : "" }, { key: "c", label: "Directory changes", icon: PencilSimpleIcon, value: int(sum(w.days, "changes")), note: "In 30 days" }]} />
            <Panel className="mt-4" title="Sign-ins per day" about={w.connections.map((c) => c.newest_at && `${c.name}: up to ${dateTime(c.newest_at)}, checked ${ago(c.checked_at)}`).filter(Boolean).join("; ")} actions={<Segmented label="Whose sign-ins" value={user ? "user" : "app"} onChange={(v) => setAbout(v === "app" ? "" : v)} items={[{ key: "app", label: "Apps" }, { key: "user", label: "People" }]} />}>
              <Lines area height={230} label={`Sign-ins per day by ${user ? "people" : "apps"}`} data={w.days} series={user ? [{ key: "users", label: "Signed in", color: "var(--series-1)" }, { key: "users_failed", label: "Failed", color: "var(--series-2)" }] : [{ key: "apps", label: "Signed in", color: "var(--series-1)" }, { key: "apps_failed", label: "Failed", color: "var(--series-2)" }]} when={dayMonth} />
            </Panel>
            <h2 className="mb-3 mt-8 text-md font-semibold">Changes to the directory</h2>
            <FilterBar list={list} placeholder="Who, or what was changed" />
            <ListTable<Event> list={list} id={(e) => e.id} label="Changes to the directory" head={["Change", "On", { label: "By", cut: 1 }, { label: "Result", cut: 2 }, "When"]} empty={{ title: "No changes in 30 days", text: "New roles, members, permissions and secrets show up here.", icon: Activity }}
              row={(e) => (<>
                <td><p className="max-w-72 truncate font-medium" title={changed(e)}>{changed(e)}</p></td><td><span className="block max-w-56 truncate" title={e.resource ?? undefined}>{e.resource ?? "–"}</span></td>
                <td><span className="flex items-center gap-2.5"><PlatformTile name={e.platform} type={e.type} className="size-7" />{e.principal_id ? <Link href={`/genome/${e.principal_id}`} className="max-w-48 truncate hover:underline" title={e.actor}>{e.actor}</Link> : <span className="max-w-48 truncate">{e.actor}</span>}</span></td>
                <td><Result value={e.result} code={e.error_code} done="Done" /></td><td className="whitespace-nowrap text-ink-2"><time dateTime={e.at} title={dateTime(e.at)}>{ago(e.at)}</time></td></>)} />
          </>
        );
      }}</Load>
    </Page>
  );
}
