import { request as plain } from "node:http";
import { request as secure } from "node:https";
import { Readable } from "node:stream";
import type { ReadableStream as Web } from "node:stream/web";

const OWN = ["connection", "keep-alive", "transfer-encoding", "upgrade", "expect"];
/**
 * Passes one request on to the backend as it arrives and the answer back as it comes. The proxy in `proxy.ts` holds what it
 * passes on and gives up after 30 seconds, which is right for everything but log files that are added and reports that are built.
 */
export function pass(r: Request): Promise<Response> {
  const from = new URL(r.url), to = new URL(from.pathname + from.search, process.env.API_URL || "http://localhost:8080"), headers = Object.fromEntries([...r.headers].filter(([k]) => k !== "host" && !OWN.includes(k)));
  return new Promise((done) => {
    const out = (to.protocol === "https:" ? secure : plain)(to, { method: r.method, headers, signal: r.signal }, (a) => {
      const h = new Headers();
      for (const [k, v] of Object.entries(a.headers)) if (v !== undefined && !OWN.includes(k)) for (const x of [v].flat()) h.append(k, x);
      done(new Response(Readable.toWeb(a) as unknown as ReadableStream, { status: a.statusCode, headers: h }));
    });
    out.on("error", () => done(Response.json({ success: false, error: "OFFLINE", message: "The server cannot be reached. Please try again in a moment." }, { status: 502 })));
    if (!r.body) return void out.end();
    const body = Readable.fromWeb(r.body as unknown as Web);
    body.on("error", () => out.destroy());
    body.pipe(out);
  });
}
