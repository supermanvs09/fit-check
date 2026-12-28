/** The one place where a request leaves the browser. */
export const send = (address: string, init: RequestInit): Promise<Response> => fetch(address, init);
