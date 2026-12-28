import { api } from "./api";

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const text = (s: string) => new TextEncoder().encode(s);
/**
 * Encrypts a password to the server's public key before it leaves the browser, on top of TLS, so that no proxy or log on the way
 * can hold it in the clear. Browsers offer the needed functions only on secure pages; elsewhere the password travels as it is.
 */
export async function seal(password: string): Promise<string> {
  if (!globalThis.crypto?.subtle) return password;
  const { public_key } = await api.open<{ public_key: string }>("GET", "/auth/payload-key");
  const pub = Uint8Array.from(atob(public_key), (c) => c.charCodeAt(0)), curve = { name: "ECDH", namedCurve: "P-256" }, s = crypto.subtle;
  const theirs = await s.importKey("raw", pub, curve, false, []), mine = await s.generateKey(curve, true, ["deriveBits"]);
  const eph = new Uint8Array(await s.exportKey("raw", mine.publicKey)), shared = await s.deriveBits({ name: "ECDH", public: theirs }, mine.privateKey, 256);
  const salt = new Uint8Array(eph.length + pub.length); salt.set(eph); salt.set(pub, eph.length);
  const key = await s.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: text("nhi-seal-v1") }, await s.importKey("raw", shared, "HKDF", false, ["deriveKey"]), { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12)), ct = new Uint8Array(await s.encrypt({ name: "AES-GCM", iv: nonce, additionalData: text("nhi-seal-v1") }, key, text(password)));
  return ["v1", b64u(eph), b64u(nonce), b64u(ct)].join(".");
}
