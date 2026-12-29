/** How the last action of a person ended. A button asks for it once, in the moment it stops waiting. */
let last: "ok" | "no" | "" = "";
export const ended = (how: typeof last) => { last = how; };
export const outcome = () => { const x = last; last = ""; return x; };
