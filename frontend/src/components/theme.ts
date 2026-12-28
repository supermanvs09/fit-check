"use client";
import { useEffect, useState } from "react";

/** Light, dark or the same as the device. The choice stays in this browser. */
export function useTheme(): [string, (t: string) => void] {
  const [theme, set] = useState("system");
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the saved choice exists only in the browser
  useEffect(() => set(localStorage.getItem("theme") ?? "system"), []);
  return [theme, (t) => {
    set(t);
    localStorage.setItem("theme", t);
    document.documentElement.dataset.theme = t === "dark" || (t === "system" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
  }];
}
