"use client";
import { useEffect, useState } from "react";

/** Light or dark. Until somebody chooses, the device decides. The choice stays in this browser. */
export function useTheme(): [string, (t: string) => void] {
  const [theme, set] = useState("");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved choice exists only in the browser
  useEffect(() => set(document.documentElement.dataset.theme ?? "light"), []);
  return [theme, (t) => {
    set(t);
    localStorage.setItem("theme", t);
    document.documentElement.dataset.theme = t;
  }];
}
