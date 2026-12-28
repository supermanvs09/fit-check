"use client";
import { FolderGit2, History } from "lucide-react";
import { api } from "@/lib/api";
import { ago } from "@/lib/format";
import { HOST, useAct, useCan } from "@/lib/hooks";
import type { Repo } from "@/lib/types";
import { PlatformTile } from "@/components/brand";
import { Closed } from "@/components/leak";
import { FilterBar, ListTable, useList } from "@/components/lists";
import { Button, Page } from "@/components/ui";

export default function Repositories() {
  const can = useCan()("exposure");
  const list = useList<Repo, unknown>(can ? "/repositories" : null, { fields: [{ many: true, key: "host", param: "code_host", label: "Code on", options: Object.entries(HOST) }] }), scan = useAct((r: Repo) => api.post(`/repositories/${r.id}/history`, {}), { done: "Asked for. The scanner takes it with its next run." });
  if (!can) return <Closed />;
  return (
    <Page wide back={{ href: "/exposure", label: "Credential exposure" }} title="Repositories" about="The repositories your scanner reads. It delivers what it finds; asking for the whole history puts a repository in its queue.">
      <FilterBar list={list} placeholder="Name of a repository" />
      <ListTable<Repo> list={list} id={(r) => r.id} label="Repositories" head={["Repository", "Open", "Found in all", "Last scanned", "History", { label: "", className: "w-40" }]} empty={{ title: "No repositories yet", text: "They appear when the scanner reports for the first time.", icon: FolderGit2 }}
        row={(r) => <><td><div className="flex items-center gap-3"><PlatformTile name={r.code_host} tip /><div className="min-w-0"><p className="truncate font-medium">{r.path}</p><p className="text-sm text-ink-2">{r.default_branch}, {r.is_private ? "private" : "public"}</p></div></div></td><td className="num">{r.open || <span className="text-ink-3">–</span>}</td><td className="num text-ink-2">{r.total || "–"}</td><td className="whitespace-nowrap text-ink-2">{r.last_scanned_at ? ago(r.last_scanned_at) : "Never"}</td><td className="text-ink-2">{r.history_status === "done" ? `Searched ${ago(r.history_at)}` : r.history_status === "queued" ? "In the queue" : r.history_status === "running" ? "Searching now" : r.history_status === "failed" ? "Failed" : "Not searched"}</td><td className="text-right">{!["queued", "running"].includes(r.history_status ?? "") && <Button size="sm" busy={scan.isPending && scan.variables?.id === r.id} onClick={() => scan.mutate(r)}><History />{r.history_status === "done" ? "Search again" : "Search history"}</Button>}</td></>} />
    </Page>
  );
}
