import { reply } from "@/example";

/** In the example nothing leaves the browser: the answers come from the recorded company in public/example. */
export const send = (address: string, init: RequestInit): Promise<Response> => reply(init.method ?? "GET", address, init.body ? JSON.parse(init.body as string) : undefined, init.signal ?? undefined);
