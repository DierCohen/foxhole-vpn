// User settings, edited in the TUI's Settings popup and kept between runs.
// Command-line flags (--host, --port) still win for the run they're given on.
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { userHome } from "./profile.js";
import type { ProxyLogin } from "./proxy.js";
import { NO_SPLIT, appOf, parseApp, parseSite, type Split, type Via } from "./split.js";
import { parseBlocker, type Blocker } from "./blocker.js";
import { parseMotion, type Motion } from "./motion.js";
import { parseTheme, type Theme } from "./theme.js";
import { parseBridge } from "./bridge.js";

export interface Settings {
  share: boolean; // proxy reachable from other devices on this network (0.0.0.0), not just this computer
  port: number; // proxy port (SOCKS5 and HTTP)
  username: string; // proxy login asked from other devices; both empty: none
  password: string;
  split: Split; // split tunneling: which sites and apps use the VPN, which go direct
  // Optional Apps Script relay for reaching Guardian where vpn.mozilla.org is blocked (see httprelay.ts), set up in
  // Settings → Relay or given via FOXHOLE_RELAY_ID/KEY. The authKey is a shared secret.
  relay?: { deploymentId: string; authKey: string };
  // More relays, after the first (relay), each on another Google account, as each account has its own day of fetches:
  // they share the calls, and one whose day is used up hands its part on to the others (httprelay.ts withSpares)
  moreRelays?: { deploymentId: string; authKey: string }[];
  // Relay's switch (Settings → Relay's Manage): off, the relay saved is kept and not used, nor in Locations. Unset: on
  // for a relay saved before there was a switch, off for none (httprelay.ts relayEnabled)
  relayOn?: boolean;
  // A bridge's link (bridge.ts): a Cloudflare Worker of the user's own that carries the VPN's connection to the servers
  // this network drops. A secret, as the relay's key is: who has it can use the Worker.
  bridge?: string;
  // More bridges, after the first (bridge), each on another Cloudflare account, as an account's Workers share its
  // 100,000 requests a day: they share the connections, and one found spent for the day hands its part on to the
  // others (bridge.ts nextBridge)
  moreBridges?: string[];
  proxyOnly?: boolean; // connecting doesn't go on to whole-system mode, the default: the mode last picked (TUI, desktop app)
  killSwitch?: KillSwitchSettings; // when the kill switch (firewall.ts) is on, and what it lets out (desktop app); none: by hand
  smartDns?: boolean; // this computer is the DNS server of the home's TV, console, iPhone: blocked sites through the VPN (smartdns.ts)
  networks?: Record<string, NetRule>; // what joining a network does, by its name as netinfo.ts network() gives it
  lang?: "en" | "fa" | "ru"; // the desktop and phone apps' language (Settings → Language): their window, tray and notification
  hiddenSites?: string[]; // sites left out of the Data list (TUI and app), till its "show hidden" switch is on
  countSites?: false; // Data's "Usage monitor" turned off for good (traffic.ts setCounting); on, no key
  blocker?: Blocker; // Shield (blocker.ts): the block lists on, YouTube's ads, the user's own rules; none: its defaults
  sort?: "free" | "name"; // how the Locations are listed (servercheck.ts sortLocations): Firefox's, free ones first, or by name; none: the quickest here first
  motion?: Motion; // Settings → Reduce Motion (motion.ts): the device as the apps first found it, the user's choice, the notice
  theme?: Theme; // the desktop and phone apps' theme (Settings → Theme, theme.ts); none picked: dark
  terminalTheme?: Theme; // the terminal UI's own (its Settings); none picked: as the terminal is
}

/**
 * The kill switch's, as Windscribe's Firewall Mode: "manual", its switch alone turns it on and off; "auto", on with each
 * whole-system connection, till it's disconnected; "always", on all the time, from the computer's start. `when` "after":
 * "auto" waits for the connection, instead of being on before it. `lan` false: the local network's blocked too.
 */
export interface KillSwitchSettings {
  mode: "manual" | "auto" | "always";
  when?: "after";
  lan?: false;
}

/** The kill switch's settings a file holds; `true`, an older Foxhole's switch: on with each whole-system connection. None for the defaults, to keep the file clean. Pure. */
export function parseKillSwitch(v: unknown): KillSwitchSettings | undefined {
  if (v === true) return { mode: "auto" };
  const o = (v && typeof v === "object" ? v : {}) as { mode?: unknown; when?: unknown; lan?: unknown };
  const mode = o.mode === "auto" || o.mode === "always" ? o.mode : "manual";
  if (mode === "manual" && o.lan !== false) return undefined;
  return { mode, ...(mode === "auto" && o.when === "after" && { when: "after" as const }), ...(o.lan === false && { lan: false as const }) };
}

/** A network's rule: connect on joining it; or pause there (disconnect, and connect again as before on leaving it). */
export type NetRule = "connect" | "pause";

/** A network that can have a rule: one Foxhole can tell apart (not offline, nor a Wi-Fi whose name it can't see). Pure. */
export const ruleable = (n: string | null | undefined): n is string => !!n && !/^(Wi-Fi|Wi-Fi · name hidden|Online)$/.test(n);

/** `rules` with `net`'s rule set to `rule` (null: none), or undefined when none are left (the file stays clean). Pure. */
export function withNetRule(rules: Settings["networks"], net: string, rule: NetRule | null): Settings["networks"] {
  const { [net]: _, ...rest } = rules ?? {};
  const next = rule === "connect" || rule === "pause" ? { ...rest, [net]: rule } : rest;
  return Object.keys(next).length ? next : undefined;
}

/**
 * What joining network `n` does by `rules`, given the connection (`paused`: by a network's rule): pause there, resume
 * on leaving the network that paused it, connect, or nothing. Pure.
 */
export function onJoin(rules: Settings["networks"], n: string | null, s: { active: boolean; paused: boolean }): "connect" | "pause" | "resume" | null {
  if (!ruleable(n)) return null; // nothing to go by: it may be the same network
  const rule = rules?.[n];
  if (rule === "pause") return s.active ? "pause" : null;
  if (s.active) return null;
  return s.paused ? "resume" : rule === "connect" ? "connect" : null;
}

/** `list` with `site` hidden or shown again, or undefined when none are left (the file stays clean). Pure. */
export function withHidden(list: string[] | undefined, site: string, hide: boolean): string[] | undefined {
  const next = (list ?? []).filter((x) => x !== site);
  if (hide) next.push(site);
  return next.length ? next : undefined;
}

export const DEFAULTS: Settings = { share: false, port: 1080, username: "", password: "", split: NO_SPLIT };

const settingsFile = () => join(userHome(), ".config", "foxhole-vpn", "settings.json");

export const validPort = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 1 && (n as number) <= 65535;

const isVia = (v: unknown): v is Via => v === "vpn" || v === "direct";

/** The split rules a file holds, each checked like a typed one; anything else dropped. Pure. */
function parseSplit(v: unknown): Split {
  const o = (v && typeof v === "object" ? v : {}) as { default?: unknown; rules?: unknown; smart?: unknown; probe?: unknown; push?: unknown };
  const rules: Split["rules"] = [];
  for (const r of Array.isArray(o.rules) ? (o.rules as { match?: unknown; via?: unknown }[]) : []) {
    const match = typeof r?.match === "string" ? (appOf(r.match) !== null ? parseApp(r.match) : parseSite(r.match)) : null;
    if (match && isVia(r.via) && !rules.some((x) => x.match === match)) rules.push({ match, via: r.via });
  }
  // smart (true: Iran's sites, "ru": Russia's), probe and push only when on, to keep the file clean
  return {
    default: isVia(o.default) ? o.default : NO_SPLIT.default,
    rules,
    ...(o.smart === true && { smart: true }),
    ...(o.smart === "ru" && { smart: "ru" as const }),
    ...(o.probe === true && { probe: true }),
    ...(o.push === true && { push: true }),
  };
}

/** The relay a file holds, if both parts are non-empty strings; else undefined. Pure. */
function parseRelay(v: unknown): Settings["relay"] {
  const o = (v && typeof v === "object" ? v : {}) as { deploymentId?: unknown; authKey?: unknown };
  return typeof o.deploymentId === "string" && o.deploymentId && typeof o.authKey === "string" && o.authKey
    ? { deploymentId: o.deploymentId, authKey: o.authKey }
    : undefined;
}

/** A relay as Settings keeps it. */
export type Relay = NonNullable<Settings["relay"]>;

/** The user's bridges, in their order: the first, then the others. Pure. */
export const bridgesOf = (s: Pick<Settings, "bridge" | "moreBridges">): string[] => (s.bridge ? [s.bridge, ...(s.moreBridges ?? [])] : []);

/** The user's relays, in their order: the first, then the others. Pure. */
export const relaysOf = (s: Pick<Settings, "relay" | "moreRelays">): Relay[] => (s.relay ? [s.relay, ...(s.moreRelays ?? [])] : []);

/** The settings' fields for `list` as the user's bridges: the first, the others after it; none, neither. Pure. */
export const bridgesPatch = (list: readonly string[]): Pick<Settings, "bridge" | "moreBridges"> => ({ bridge: list[0], moreBridges: list.length > 1 ? list.slice(1) : undefined });

/** The settings' fields for `list` as the user's relays: the first, the others after it; none, neither. Pure. */
export const relaysPatch = (list: readonly Relay[]): Pick<Settings, "relay" | "moreRelays"> => ({ relay: list[0], moreRelays: list.length > 1 ? list.slice(1) : undefined });

/** The bridges a file holds, each a bridge's link and once, the first (`bridge`) first. Pure. */
function parseBridges(first: unknown, more: unknown): string[] {
  const all = [first, ...(Array.isArray(more) ? more : [])].map(parseBridge).filter((l): l is string => !!l);
  return [...new Set(all)];
}

/** The relays a file holds, each whole and once (by its Deployment ID), the first (`relay`) first. Pure. */
function parseRelays(first: unknown, more: unknown): Relay[] {
  const all = [first, ...(Array.isArray(more) ? more : [])].map(parseRelay).filter((r): r is Relay => !!r);
  return all.filter((r, i) => all.findIndex((x) => x.deploymentId === r.deploymentId) === i);
}

/** Keeps only well-formed values, falling back to the defaults. Pure. */
export function parseSettings(json: string): Settings {
  let o: Partial<Record<keyof Settings, unknown>> = {};
  try {
    const v: unknown = JSON.parse(json);
    if (v && typeof v === "object") o = v;
  } catch {
    /* corrupt file: defaults */
  }
  return {
    share: typeof o.share === "boolean" ? o.share : DEFAULTS.share,
    port: validPort(o.port) ? o.port : DEFAULTS.port,
    username: typeof o.username === "string" ? o.username : DEFAULTS.username,
    password: typeof o.password === "string" ? o.password : DEFAULTS.password,
    split: parseSplit(o.split),
    // kept so a hand-added relay survives the next save; no key at all when unset, to keep the file clean
    ...withoutNone(relaysPatch(parseRelays(o.relay, o.moreRelays))),
    ...(typeof o.relayOn === "boolean" ? { relayOn: o.relayOn } : {}),
    ...withoutNone(bridgesPatch(parseBridges(o.bridge, o.moreBridges))),
    ...(o.proxyOnly === true ? { proxyOnly: true } : {}),
    ...(parseKillSwitch(o.killSwitch) && { killSwitch: parseKillSwitch(o.killSwitch) }),
    ...(o.smartDns === true ? { smartDns: true } : {}),
    ...(parseNetworks(o.networks) && { networks: parseNetworks(o.networks) }),
    ...(o.lang === "en" || o.lang === "fa" || o.lang === "ru" ? { lang: o.lang } : {}),
    ...(parseHidden(o.hiddenSites) && { hiddenSites: parseHidden(o.hiddenSites) }),
    ...(o.countSites === false && { countSites: false as const }),
    ...(parseBlocker(o.blocker) && { blocker: parseBlocker(o.blocker) }),
    ...(o.sort === "free" || o.sort === "name" ? { sort: o.sort } : {}),
    ...(parseMotion(o.motion) && { motion: parseMotion(o.motion) }),
    ...(parseTheme(o.theme) && { theme: parseTheme(o.theme) }),
    ...(parseTheme(o.terminalTheme) && { terminalTheme: parseTheme(o.terminalTheme) }),
  };
}

/** `o` without its fields that are undefined: none at all where it has none, to keep the file and the object clean. Pure. */
const withoutNone = <T extends object>(o: T): Partial<T> => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

/** The hidden sites a file holds, or undefined for none. Pure. */
function parseHidden(v: unknown): string[] | undefined {
  const ok = [...new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && !!x && x.length <= 253) : [])];
  return ok.length ? ok : undefined;
}

/** The network rules a file holds, or undefined for none. Pure. */
function parseNetworks(v: unknown): Settings["networks"] {
  const ok = Object.entries(v && typeof v === "object" ? v : {}).filter(([n, r]) => ruleable(n) && n.length <= 100 && (r === "connect" || r === "pause"));
  return ok.length ? Object.fromEntries(ok) : undefined;
}

/**
 * The login a proxy client at `address` must give, or null for none. Only other devices are
 * asked: apps on this computer, and foxhole's own tun2socks and DNS relay, connect freely. Pure.
 */
export function loginFor(s: Settings, address: string | undefined): ProxyLogin | null {
  if (!s.username && !s.password) return null;
  const local = !address || address.startsWith("127.") || address === "::1" || address.startsWith("::ffff:127.");
  return local ? null : { username: s.username, password: s.password };
}

export function loadSettings(): Settings {
  try {
    return parseSettings(readFileSync(settingsFile(), "utf8"));
  } catch {
    return { ...DEFAULTS };
  }
}

/** Throws if the file can't be written; the TUI shows why. Private (0600): it may hold the proxy password. */
export function saveSettings(s: Settings): void {
  mkdirSync(dirname(settingsFile()), { recursive: true, mode: 0o700 });
  writeFileSync(settingsFile(), JSON.stringify(s, null, 2) + "\n", { mode: 0o600 });
  chmodSync(settingsFile(), 0o600); // mode above only applies when the file is new
}

/**
 * Telegram's link that sets a SOCKS5 proxy: t.me's, for a phone's camera (Telegram takes it even where t.me itself is
 * blocked), or with `app` its own tg:// one, which Telegram on this device opens. Pure.
 */
export function telegramLink(host: string, port: number, login?: ProxyLogin | null, app = false): string {
  // %20, not URLSearchParams' "+", for a space: Telegram may not read a "+" as one
  const q = { server: host, port: String(port), ...(login && (login.username || login.password) && { user: login.username, pass: login.password }) };
  return `${app ? "tg://" : "https://t.me/"}socks?${Object.entries(q).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&")}`;
}

/** The address the proxy listens on. */
export const proxyHost = (s: Settings): string => (s.share ? "0.0.0.0" : "127.0.0.1");
