"use client";
import { useEffect, useState } from "react";
import { useMe } from "@/lib/hooks";
import { Button, Dialog } from "./ui";

const KEY = "last-used", SAY = 60_000;
/** Starts the clock again. */
export const used = () => localStorage.setItem(KEY, String(Date.now()));
/** Signs out a browser that nobody uses. All tabs share the clock, so work in one keeps the others open. */
export function Idle({ out }: { out: () => void }) {
  const limit = (useMe().data?.workspace.idle_minutes ?? 0) * 60_000, [left, setLeft] = useState<number | null>(null);
  useEffect(() => {
    if (!limit) return;
    let wrote = 0, ended = false;
    const last = () => Number(localStorage.getItem(KEY)) || 0, touch = () => { const now = Date.now(); if (now - wrote > 5_000 && now - last() < limit - SAY) { wrote = now; localStorage.setItem(KEY, String(now)); } };
    const look = () => { const rest = limit - (Date.now() - last()); if (rest <= 0 && !ended) { ended = true; localStorage.removeItem(KEY); sessionStorage.setItem("ended", "idle"); out(); } setLeft(rest <= SAY ? Math.max(0, Math.ceil(rest / 1000)) : null); };
    if (!last()) used(); // signing in starts the clock, opening a tab does not
    look();
    const on = ["pointerdown", "pointermove", "keydown", "wheel", "touchstart"] as const, each = setInterval(look, 1_000);
    on.forEach((e) => addEventListener(e, touch, { passive: true }));
    return () => { clearInterval(each); on.forEach((e) => removeEventListener(e, touch)); };
  }, [limit]); // eslint-disable-line react-hooks/exhaustive-deps
  const stay = () => { used(); setLeft(null); };
  return <Dialog open={left !== null} onClose={stay} title="Are you still there?" about={`Nobody has used this page for a while. You are signed out in ${left ?? 0} seconds.`} footer={<><Button onClick={out}>Sign out</Button><Button look="primary" onClick={stay}>Stay signed in</Button></>} />;
}
