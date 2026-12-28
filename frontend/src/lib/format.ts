
const fmt = (o: Intl.DateTimeFormatOptions) => (v?: string | null) => (v ? new Intl.DateTimeFormat("en-GB", o).format(new Date(v)) : "–");
export const date = fmt({ day: "numeric", month: "short", year: "numeric" });
export const dayMonth = fmt({ day: "numeric", month: "short" });
export const time = fmt({ hour: "2-digit", minute: "2-digit" });
export const dateTime = fmt({ day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const weekday = fmt({ weekday: "long", day: "numeric", month: "long" });

export function ago(v?: string | null): string {
  if (!v) return "never";
  const s = (Date.now() - new Date(v).getTime()) / 1000;
  const a = Math.abs(s);
  const [n, unit] = a < 60 ? [0, "minute"] : a < 3600 ? [Math.round(a / 60), "minute"] : a < 86400 ? [Math.round(a / 3600), "hour"] : a < 86400 * 14 ? [Math.round(a / 86400), "day"] : [-1, ""];
  if (n === 0) return "just now";
  if (n === -1) return date(v);
  const t = `${n} ${unit}${n === 1 ? "" : "s"}`;
  return s >= 0 ? `${t} ago` : `in ${t}`;
}

export const int = (n?: number | null) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-GB").format(n));
export const percent = (n?: number | null) => (n === null || n === undefined ? "–" : `${Number.isInteger(n) ? n : n.toFixed(1)}%`);
export const plural = (n: number, one: string, many = `${one}s`) => `${int(n)} ${n === 1 ? one : many}`;
export const human = (s?: string | null) => (s ? s.replace(/[_.]/g, " ").replace(/^./, (c) => c.toUpperCase()) : "");

let regions: Intl.DisplayNames | undefined;
export function country(code?: string | null): string {
  if (!code) return "";
  regions ??= new Intl.DisplayNames(["en"], { type: "region" });
  try {
    return regions.of(code) ?? code;
  } catch {
    return code;
  }
}
/** Large counts in lists: 12,400 becomes 12.4k. */
export const short = (n?: number | null) => (n === null || n === undefined ? "–" : new Intl.NumberFormat("en-GB", { notation: "compact", maximumFractionDigits: 1 }).format(n).toLowerCase());
/** A number of days in the words people use. */
export const days = (n?: number | null) => (n === null || n === undefined ? "–" : n < 1 ? "today" : n < 60 ? plural(Math.round(n), "day") : n < 730 ? plural(Math.round(n / 30.4), "month") : plural(Math.round(n / 365), "year"));
/** Whether something happened in the last so many days. */
export const within = (d: string | null | undefined, n: number) => Boolean(d) && Date.now() - new Date(d!).getTime() < n * 86_400_000;
export const isoDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** A count with its word, from the pair the server names a kind with. */
export const named = (n: number, pair?: [string, string]) => plural(n, (pair?.[0] ?? "identity").toLowerCase(), (pair?.[1] ?? "identities").toLowerCase());
/** The day that is so many days from today, as a date field takes it. */
export const inDays = (n: number) => isoDay(new Date(Date.now() + n * 864e5));
/** How far away a day is: "today", "in 17 days", "3 days ago". */
export function daysTo(v: string): string {
  const n = Math.round((new Date(v).setHours(0, 0, 0, 0) - new Date().setHours(0, 0, 0, 0)) / 864e5);
  return n === 0 ? "today" : n > 0 ? `in ${n} day${n === 1 ? "" : "s"}` : `${-n} day${n === -1 ? "" : "s"} ago`;
}
