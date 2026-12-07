// The hub: HTTPS proxies the developer lists in hub.json, in the repo, for networks where none of Firefox VPN's gateways
// answer. The "Fox Knocks Hub" location (serverlist.ts HUB_CODE) has them as its last servers, after Firefox's own and
// the user's bridge's: they're looked at only once none of those answers (servercheck.ts), and picked only then
// (serverlist.ts pickServer). Each is a proxy as Firefox VPN's servers are, TLS to it and a CONNECT for each connection,
// but signed in with its own login (HTTP Basic) in place of Mozilla's pass, so Mozilla has no part in it; it carries TCP,
// not UDP (proxy.ts). Free proxies come and go, so the list is published again now and then: signed with hot.json's key
// (sign-hub.mjs) as the hub's (SIGNED_AS), and got as hot.json is (hot.ts signedFile: from the mirrors at each start and
// every 6 hours, the newest kept in ~/.config/foxhole-vpn/hub.json; an older one than that is refused, so a censor
// replaying an old list can't bring back proxies taken off it).
//
// And sealed: hub.json is the signed list encrypted (AES-256-GCM) with the hub's key, which isn't in the repo but only in
// the apps the developer builds (hubkey.ts), so GitHub, its mirrors and the copy kept here show no proxy and no login.
// The signature inside still says who made the list: the key that opens it can't make one. What the seal can't do is
// keep the list from whoever takes an app apart for its key; and a proxy in use shows in its users' traffic.
import { createCipheriv, createDecipheriv, createHash, randomBytes, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { isIP } from "node:net";
import { KEY, mirrorsOf, signedData, signedFile } from "./hot.js";
import { HUB_KEY } from "./hubkey.js";
import { log } from "./log.js";

/** What's signed for hub.json is this, then its data: a file signed for another (hot.json, the news' feed) isn't taken for it. */
export const SIGNED_AS = "foxhole-hub\n";
/** What hub.json is sealed as (AES-GCM's additional data): its format, and that it's the hub's. */
const SEALED_AS = Buffer.from("foxhole-hub.json 1");

/** A hub proxy: one address of one of hub.json's entries. */
export interface HubProxy {
  host: string; // its name, or an address
  port: number;
  username: string; // its login (HTTP Basic); empty, none
  password: string;
  /** Where it is, as its entry says ("France, Paris"; else its region, "fr-prs"), for the log. */
  place?: string;
  /** Its country (ISO 3166's two letters), as its entry's region starts ("fr-prs", "nl"): where it comes out, where Cloudflare's trace doesn't say. */
  country?: string;
}

/** hub.json's data, as Foxhole takes it. */
export interface Hub {
  issued: string; // ISO time: a newer list replaces an older one, never the reverse
  expires?: string; // ISO time from which it's ignored
  proxies: HubProxy[];
}

// What a hub.json can hold: the signed list inside it, padding and all; its proxies (each address of an entry is one);
// and the file as it's fetched (that list sealed, in base64, and its few fields)
const MAX_SIGNED = 262_144;
const MAX_PROXIES = 400;
const MAX_BYTES = 360_000;
// The signed list is padded to a power of two bytes, this at least, before it's sealed: the size of hub.json doesn't
// say how many proxies it has
const PAD_MIN = 16_384;
const HOST = /^(?=.{1,253}$)[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?)*$/;
const USER = /^[\x21-\x39\x3b-\x7e]{0,256}$/; // printable, no space and no colon: Basic's user:password has the first colon between
const PASSWORD = /^[\x21-\x7e]{0,256}$/;
const PLACE = /^[^\x00-\x1f\x7f]{1,80}$/;
const REGION = /^([a-z]{2})(?:[-_ ]|$)/i; // a region's country, at its start: "nl", "fr-prs"

/** The country a provider's region is in ("fr-prs": FR), as ISO 3166 writes it (the UK's is GB); else undefined. Pure. */
export function countryOfRegion(region: unknown): string | undefined {
  const code = typeof region === "string" ? REGION.exec(region.trim())?.[1].toUpperCase() : undefined;
  return code === "UK" ? "GB" : code;
}

/**
 * An entry's proxies, one for each of its addresses. The entry is as its provider lists it ({ username, password,
 * region, regionName, regionDescription, type, protocol, port, rpz_port, addresses, config }), as the developer pastes
 * it: what's read is the login, the protocol ("https": TLS to the proxy; another, a login and CONNECT in the clear, or
 * one not known, isn't taken), the port, the addresses and where it is. None for an entry that isn't one. Pure.
 */
export function proxiesOf(entry: unknown): HubProxy[] {
  const e = (entry && typeof entry === "object" ? entry : {}) as Record<string, unknown>;
  if (typeof e.protocol !== "string" || e.protocol.toLowerCase() !== "https") return [];
  if (!Number.isInteger(e.port) || (e.port as number) < 1 || (e.port as number) > 65535) return [];
  const username = e.username ?? "", password = e.password ?? "";
  if (typeof username !== "string" || typeof password !== "string" || !USER.test(username) || !PASSWORD.test(password)) return [];
  const where = [e.regionDescription, e.regionName, e.region].find((p): p is string => typeof p === "string" && PLACE.test(p.trim()));
  const country = countryOfRegion(e.region);
  const addresses = Array.isArray(e.addresses) ? e.addresses : [];
  return [...new Set(addresses.filter((a): a is string => typeof a === "string" && (HOST.test(a) || isIP(a) !== 0)))].map((host) => ({
    host,
    port: e.port as number,
    username,
    password,
    ...(where && { place: where.trim() }),
    ...(country && { country }),
  }));
}

/** A key as hub.json's is given (base64 of 32 bytes), else null. Pure. */
export function keyOf(text: string | null | undefined): Buffer | null {
  const key = text ? Buffer.from(text.trim(), "base64") : null;
  return key?.length === 32 ? key : null;
}

/** Which key sealed a hub.json (its "k"): a hash of the key, which tells nothing of it. Pure. */
const idOf = (key: Buffer): string => createHash("sha256").update("foxhole-hub key\n").update(key).digest("hex").slice(0, 16);

/**
 * `signed`, a signed hub.json's text, sealed with `key`: padded with spaces (JSON's own) to PAD_MIN bytes or a power of
 * two above it, then encrypted with AES-256-GCM under a fresh IV, as the hub.json { v, k, iv, sealed } (sign-hub.mjs).
 */
export function sealHub(signed: string, key: Buffer): string {
  const plain = Buffer.from(signed, "utf8");
  let size = PAD_MIN;
  while (size < plain.length) size *= 2;
  if (size > MAX_SIGNED) throw new Error(`the signed list is ${plain.length} bytes: hub.json holds at most ${MAX_SIGNED}`);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(SEALED_AS);
  const sealed = Buffer.concat([cipher.update(Buffer.concat([plain, Buffer.alloc(size - plain.length, " ")])), cipher.final(), cipher.getAuthTag()]);
  return `${JSON.stringify({ v: 1, k: idOf(key), iv: iv.toString("base64"), sealed: sealed.toString("base64") }, null, 2)}\n`;
}

/** What a sealed hub.json holds (the signed list's text, padding and all), if `key` sealed it and nothing's changed it since; else null. Pure. */
export function openHub(text: string | null, key: Buffer | null): string | null {
  if (!text || !key) return null;
  try {
    const f = JSON.parse(text) as Record<string, unknown>;
    if (f.v !== 1 || f.k !== idOf(key) || typeof f.iv !== "string" || typeof f.sealed !== "string") return null;
    const iv = Buffer.from(f.iv, "base64");
    const sealed = Buffer.from(f.sealed, "base64");
    if (iv.length !== 12 || sealed.length < 16 || sealed.length > MAX_SIGNED + 16) return null;
    const decipher = createDecipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
    decipher.setAAD(SEALED_AS);
    decipher.setAuthTag(sealed.subarray(-16));
    return Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]).toString("utf8");
  } catch {
    return null; // not JSON, not sealed with this key, or changed since
  }
}

let key: KeyObject = KEY; // what signs the list: the developer's (hot.ts)
let sealKey: Buffer | null = keyOf(HUB_KEY); // what seals it: this build's, or none (hubkey.ts)

/**
 * hub.json's list, if `aes` opens it (openHub) and its "sig" signs its data (SIGNED_AS, then JSON.stringify of it) with
 * `key`, its proxies as they should be; else null. Pure.
 */
export function parseHub(text: string | null, key = KEY, aes: Buffer | null = sealKey): Hub | null {
  const data = signedData(openHub(text, aes), key, SIGNED_AS) as Record<string, unknown> | null;
  if (!data) return null;
  const time = (t: unknown): t is string => typeof t === "string" && Number.isFinite(Date.parse(t));
  if (!time(data.issued) || (data.expires !== undefined && !time(data.expires)) || !Array.isArray(data.proxies)) return null;
  const seen = new Set<string>();
  const proxies = data.proxies.flatMap(proxiesOf).filter((p) => !seen.has(`${p.host}:${p.port}`) && !!seen.add(`${p.host}:${p.port}`));
  return { issued: data.issued, ...(time(data.expires) && { expires: data.expires }), proxies: proxies.slice(0, MAX_PROXIES) };
}

/** Where hub.json is got from. */
export const HUB_MIRRORS = mirrorsOf("hub.json");

const hubFile = signedFile<Hub>({ name: "hub.json", urls: HUB_MIRRORS, parse: (text) => parseHub(text, key, sealKey), what: "hub", max: MAX_BYTES, optional: true });
/** The file hub.json is read from in place of the mirrors (FOXHOLE_HUB), to try a list before it's pushed; null: the mirrors. */
const local = (): string | null => process.env.FOXHOLE_HUB || null;
let localHub: Hub | null | undefined; // FOXHOLE_HUB's, read once

/** A test's own keys in place of the developer's (what signs the list; what seals it, where given), before anything's read: only a test calls it. */
export function trustForTest(k: KeyObject, aes?: Buffer | null): void {
  key = k;
  if (aes !== undefined) sealKey = aes;
}

let keyless = false; // said once: this build has no key for hub.json

/** The hub list in force: the newest that verified (FOXHOLE_HUB's, where that's set), till it expires; null: none, or no key to open one. */
export function hub(): Hub | null {
  if (!sealKey) {
    if (!keyless) (keyless = true), log("hub: this build has no key for hub.json (hub-key.mjs), so no hub");
    return null;
  }
  const from = local();
  let h: Hub | null;
  if (!from) h = hubFile.kept();
  else {
    if (localHub === undefined) {
      try {
        localHub = parseHub(readFileSync(from, "utf8"), key);
      } catch {
        localHub = null;
      }
    }
    h = localHub;
  }
  return h && !(h.expires && Date.parse(h.expires) <= Date.now()) ? h : null;
}

/** The hub's proxies, in hub.json's order; none without a list in force. */
export const hubProxies = (): HubProxy[] => hub()?.proxies ?? [];

/** Calls `cb` when a newer hub.json comes in: the "Fox Knocks Hub" location's servers change (serverlist.ts withHub). */
export const onHub = (cb: () => void): void => hubFile.on(cb);

let refreshing: Promise<void> | null = null;
/**
 * Keeps the newest hub.json, if it's newer than the one here (hot.ts signedFile's refresh: each start, then every 6
 * hours, or 10 minutes after one didn't come); one asked for while another's under way is that one. None in a build
 * that has no key to open it. In the background: it never throws.
 */
export const refreshHub = (): Promise<void> => (local() || !sealKey ? Promise.resolve() : (refreshing ??= hubFile.refresh().finally(() => (refreshing = null))));
