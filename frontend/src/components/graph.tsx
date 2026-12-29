"use client";
import { Background, Controls, type Edge, Handle, MarkerType, type Node, type NodeProps, Position, ReactFlow, useReactFlow } from "@xyflow/react";
import "@xyflow/react/dist/base.css";
import { useEffect, useMemo, useState, useRef } from "react";
import { cn } from "@/lib/cn";
import { useNames } from "@/lib/hooks";
import type { Graph, GraphNode } from "@/lib/types";
import { PlatformTile } from "./brand";
import { Score } from "./labels";
import { RELATION } from "./record";

type Data = { n: GraphNode; type: string; focus: boolean; on: boolean; dim: boolean };
const W = 232, H = 58, GAP_X = 116, GAP_Y = 16, TALL = 12;

function Item({ data: { n, type, focus, on, dim } }: NodeProps<Node<Data>>) {
  return (
    <div className={cn("flex items-center gap-2.5 rounded-lg border bg-surface px-2.5 text-left shadow-btn item transition-[opacity,border-color] hover:border-ink-3", focus && "border-brand", on && "outline-2 outline-offset-2 outline-brand", dim && "opacity-35")} style={{ width: W, height: H }}>
      <Handle type="target" position={Position.Left} isConnectable={false} className="!opacity-0" /><PlatformTile name={n.platform} type={n.native_type} className="size-8" />
      <span className="min-w-0 flex-1"><span className="block truncate font-medium leading-snug" title={n.name}>{n.name}</span><span className="block truncate text-sm leading-snug text-ink-2">{type}</span></span>
      {n.score !== null && <Score value={n.score} />}<Handle type="source" position={Position.Right} isConnectable={false} className="!opacity-0" />
    </div>
  );
}
const types = { item: Item };

/** Who stands left and who stands right: arrows into the middle come from the left, arrows out of it go to the right. */
function place(g: Graph, given?: Map<string, number>) {
  const rank = given ? new Map(given) : new Map([[g.focus, 0]]), todo = given ? [...given.keys()] : [g.focus];
  while (todo.length) {
    const id = todo.shift()!, r = rank.get(id)!;
    for (const e of g.edges) {
      if (e.from === id && !rank.has(e.to) && r >= 0) { rank.set(e.to, r + 1); todo.push(e.to); }
      if (e.to === id && !rank.has(e.from) && r <= 0) { rank.set(e.from, r - 1); todo.push(e.from); }
    }
  }
  // what is linked only sideways (another way into the same thing) stands one column further out
  for (let i = 0; i < 6; i++) for (const e of g.edges) { if (rank.has(e.from) && !rank.has(e.to)) rank.set(e.to, rank.get(e.from)! + 1); if (rank.has(e.to) && !rank.has(e.from)) rank.set(e.from, rank.get(e.to)! - 1); }
  const cols = new Map<number, GraphNode[]>();
  for (const n of g.nodes) { const r = rank.get(n.id) ?? 0; cols.set(r, [...(cols.get(r) ?? []), n]); }
  const at = new Map<string, { x: number; y: number }>();
  const put = (list: GraphNode[], x: number, way: number) => {
    const wide = Math.ceil(list.length / TALL), per = Math.ceil(list.length / wide);
    list.sort((a, b) => a.native_type.localeCompare(b.native_type) || a.name.localeCompare(b.name)).forEach((n, i) => { const c = Math.floor(i / per); at.set(n.id, { x: x + way * c * (W + 28), y: ((i % per) - (per - 1) / 2 + (c % 2 ? 0.5 : 0)) * (H + GAP_Y) }); });
    return x + way * ((wide - 1) * (W + 28) + W + GAP_X);
  };
  put(cols.get(0) ?? [], 0, 1);
  let right = W + GAP_X, left = -(W + GAP_X);
  for (let r = 1; cols.has(r) || cols.has(r + 1); r++) right = put(cols.get(r) ?? [], right, 1);
  for (let r = -1; cols.has(r) || cols.has(r - 1); r--) left = put(cols.get(r) ?? [], left, -1);
  return at;
}
/** Shows the whole map with a margin around it: at first, for another object, and whenever the frame changes its size. */
function Fit({ at }: { at: Map<string, { x: number; y: number }> }) {
  const { setViewport } = useReactFlow(), here = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const frame = here.current?.closest<HTMLElement>(".react-flow"), all = [...at.values()]; if (!frame || !all.length) return;
    const x = Math.min(...all.map((p) => p.x)), y = Math.min(...all.map((p) => p.y)), w = Math.max(...all.map((p) => p.x)) + W - x, h = Math.max(...all.map((p) => p.y)) + H - y;
    const o = new ResizeObserver(() => {
      const fw = frame.clientWidth, fh = frame.clientHeight, zoom = Math.max(0.15, Math.min(1.05, (fw - 72) / w, (fh - 56) / h));
      void setViewport({ x: fw / 2 - (x + w / 2) * zoom, y: fh / 2 - (y + h / 2) * zoom, zoom });
    });
    o.observe(frame); return () => o.disconnect();
  }, [at, setViewport]);
  return <span ref={here} hidden />;
}
export function Canvas({ g, picked, onPick, rank }: { /** In which column each one stands, when that is not simply how far it is from the middle. */ rank?: Map<string, number>; g: Graph; picked: string; onPick: (id: string) => void }) {
  const n = useNames(), at = useMemo(() => place(g, rank), [g, rank]), [size, setSize] = useState<Record<string, { width: number; height: number }>>({}), [moved, setMoved] = useState<Record<string, { x: number; y: number }>>({});
  const near = useMemo(() => new Set(picked ? g.edges.flatMap((e) => (e.from === picked || e.to === picked ? [e.from, e.to] : [])) : []), [g, picked]);
  const nodes: Node<Data>[] = g.nodes.map((x) => ({ id: x.id, type: "item", position: moved[x.id] ?? at.get(x.id) ?? { x: 0, y: 0 }, measured: size[x.id], ariaLabel: `${x.name}, ${n.type(x.native_type)}`, data: { n: x, type: n.type(x.native_type), focus: x.id === g.focus, on: x.id === picked, dim: Boolean(picked) && x.id !== picked && !near.has(x.id) } }));
  const edges: Edge[] = g.edges.map((e, i) => {
    const lit = e.from === picked || e.to === picked, writes = e.attributes?.writes === true, hot = e.attributes?.hot === true, color = lit ? "var(--brand)" : hot ? "var(--bad)" : "var(--line-strong)";
    return { id: `${e.from}-${e.to}-${e.relation}-${i}`, source: e.from, target: e.to, type: "default", label: lit ? RELATION[e.relation]?.[0] ?? e.relation : undefined, markerEnd: { type: MarkerType.ArrowClosed, color }, style: { stroke: color, strokeWidth: writes || hot ? 2 : 1.25, opacity: picked && !lit ? 0.35 : 1 }, labelStyle: { fill: "var(--ink-2)", fontSize: 12 }, labelBgStyle: { fill: "var(--canvas)" }, labelBgPadding: [5, 2] as [number, number] };
  });
  return (
    <ReactFlow nodes={nodes} edges={edges} nodeTypes={types} minZoom={0.15} maxZoom={1.6} nodesConnectable={false} deleteKeyCode={null} onNodeClick={(_, x) => onPick(x.id)} onPaneClick={() => onPick("")}
      onNodesChange={(set) => { for (const x of set) { if (x.type === "position" && x.position) { const { id, position } = x; setMoved((m) => ({ ...m, [id]: position })); } else if (x.type === "select" && x.selected) onPick(x.id); else if (x.type === "dimensions" && x.dimensions) { const { id, dimensions } = x; setSize((s) => (s[id]?.width === dimensions.width && s[id]?.height === dimensions.height ? s : { ...s, [id]: dimensions })); } } }}>
      <Background gap={22} size={1.2} color="var(--line-strong)" /><Controls showInteractive={false} /><Fit at={at} />
    </ReactFlow>
  );
}
