// Usage reports: what the developer learns of how Foxhole's used, from those who tapped Share when it asked (and
// whoever turned Settings → Share usage reports on). Before that nothing is counted, kept or sent.
//
// - What's in them: LISTED and EVENTS below, and nothing else. Every field is one of a list: no site, app, name,
//   account, address, location, or anything typed can be in one. docs/privacy.html says the same to the user; what's
//   added here is added there, and in reports/worker.js, which drops what it doesn't know.
// - The way: through the VPN (or Fox Knocks Hub) alone, never directly, to the developer's Cloudflare Worker
//   (reports/worker.js), which hands them to Google Analytics. Not past a rule of the user's own in Shield that blocks
//   either (its lists, e.g. ads and trackers, don't hold them back: they're for the device's apps).
// - When: every PING_MS while connected, that Foxhole is in use; with one of these a day, the day's counts.
// - Who: a random ID, made with the Share and deleted as it's turned off. In reports.json with the answer and the
//   counts, not in settings.json, which goes to other devices (share.ts) and which two Foxholes (the window's, the
//   terminal's) each write whole, so that an old answer could come back.
// - Off altogether in a build without the Worker's address (reportsurl.ts), and where Foxhole runs from its source.
import { randomInt } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import os from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { FxaError } from "./auth.js";
import { blocked, blockerOf } from "./blocker.js";
import { RELAY_CODE } from "./connection.js";
import { GuardianBlocked, GuardianError, tunnelFetch } from "./guardian.js";
import { log } from "./log.js";
import { userHome } from "./profile.js";
import { VpnCheckError } from "./proxy.js";
import { REPORTS_URL } from "./reportsurl.js";
import { HUB_CODE } from "./serverlist.js";
import { bridgesOf, relaysOf, type Settings } from "./settings.js";
import { appOf, countryOf, parseRule } from "./split.js";
import { VERSION } from "./update.js";

// ── What can be in a report ──────────────────────────────────────────────────────────────────────────────────

export const PLATFORMS = ["desktop", "terminal", "android", "tv"] as const;
export const SYSTEMS = ["windows", "mac", "linux", "android"] as const;
/** The features counted: opened, used, or turned on or off. */
export const FEATURES = [
  // screens
  "locations", "split", "shield", "data", "logs", "news", "settings",
  // how it connects
  "whole_system", "kill_switch", "relay", "check_servers", "sort_locations",
  // split tunneling
  "country_sites_direct", "push_direct", "site_rule", "app_rule", "site_check",
  // Shield: these two of its lists alone, not whether the others (adult sites, gambling) are on
  "block_ads", "block_malware", "youtube_ads", "block_rule",
  // sharing, and other devices
  "share_network", "smart_dns", "share_foxhole", "import_settings", "phone_app", "send_sign_in", "proxy_port", "proxy_login",
  // the rest of Settings
  "start_at_login", "language", "reduce_motion", "usage_monitor", "network_rule", "add_account", "switch_account", "update_button",
] as const;
/** Each event's fields: one of a list, or (times) a number up to the one given. */
export const EVENTS = {
  active: {}, // in use now
  feature: { feature: FEATURES, action: ["opened", "used", "on", "off"], times: 10_000 },
  connect: {
    result: ["ok", "failed"],
    way: ["vpn", "hub", "bridge", "relay"],
    reason: ["none", "no_internet", "server_blocked", "server_trouble", "mozilla_blocked", "region", "signed_out", "not_turned_on", "no_data_left", "port_in_use", "relay", "timeout", "other"],
    speed: ["none", "under_3s", "3_to_10s", "over_10s"],
    times: 10_000,
  },
  trouble: { kind: ["no_internet", "server_blocked", "whole_system_failed", "whole_system_stopped", "crash"], times: 10_000 },
  update: { result: ["installed", "failed"], times: 10_000 },
  connected_for: { length: ["under_1h", "1_to_4h", "over_4h"], times: 10_000 },
  setup: { setup: ["bridge", "relay"], step: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "done", "failed"], times: 10_000 },
} as const;

export type Platform = (typeof PLATFORMS)[number];
export type Feature = (typeof FEATURES)[number];
export type Action = (typeof EVENTS.feature.action)[number];
export type Way = (typeof EVENTS.connect.way)[number];
export type Reason = (typeof EVENTS.connect.reason)[number];
type Trouble = (typeof EVENTS.trouble.kind)[number];
/** Something that's counted: an event, and its fields but `times`. */
export type Counted =
  | { name: "feature"; feature: Feature; action: Action }
  | { name: "connect"; result: "ok" | "failed"; way: Way; reason: Reason; speed: (typeof EVENTS.connect.speed)[number] }
  | { name: "trouble"; kind: Trouble }
  | { name: "update"; result: "installed" | "failed" }
  | { name: "connected_for"; length: (typeof EVENTS.connected_for.length)[number] }
  | { name: "setup"; setup: "bridge" | "relay"; step: (typeof EVENTS.setup.step)[number] };

/** Whether `e` is an event with all its fields, each one of its list's, and nothing else. Pure. */
function known(e: Record<string, unknown>): boolean {
  const fields = typeof e.name === "string" && Object.hasOwn(EVENTS, e.name) ? (EVENTS[e.name as keyof typeof EVENTS] as Record<string, readonly string[] | number>) : null;
  if (!fields) return false;
  const lists = Object.entries(fields).filter(([, v]) => typeof v !== "number") as [string, readonly string[]][];
  return Object.keys(e).length === lists.length + 1 && lists.every(([f, list]) => list.includes(e[f] as string));
}

const SCREENS: readonly string[] = ["locations", "split", "shield", "data", "logs", "news", "settings"];
const used = (feature: Feature): Counted => ({ name: "feature", feature, action: "used" });
/** A switch's: on or off; null for anything else (an action that only asked). */
const flipped = (feature: Feature, on: unknown): Counted | null => (typeof on === "boolean" ? { name: "feature", feature, action: on ? "on" : "off" } : null);
const setup = (what: "bridge" | "relay", done: unknown): Counted => ({ name: "setup", setup: what, step: done === true ? "done" : "failed" });

/**
 * What's counted of a screen's action (gui/main.js's and mobile/node/main.mjs's ACTIONS): its name, its arguments and
 * what came of it. Of the arguments, a switch's on or off alone is kept, or which kind of thing they are (a rule for a
 * site or an app); never what they say. An action that isn't here isn't counted.
 */
const ACTIONS: Record<string, (args: readonly unknown[], result: unknown) => Counted | null> = {
  opened: ([screen]) => (SCREENS.includes(screen as string) ? { name: "feature", feature: screen as Feature, action: "opened" } : null),
  // how it connects
  wholeSystem: () => used("whole_system"), // the Controller's own, once it's on
  setKillSwitch: ([on]) => flipped("kill_switch", on),
  setKillSwitchMode: ([patch]) => {
    const mode = (patch as { mode?: unknown } | null)?.mode; // Settings': "manual", or on by itself
    return typeof mode === "string" ? flipped("kill_switch", mode !== "manual") : null;
  },
  setRelayOn: ([on]) => flipped("relay", on),
  checkServersAgain: () => used("check_servers"),
  setSort: () => used("sort_locations"),
  // split tunneling
  setSmart: ([country]) => flipped("country_sites_direct", typeof country === "string"), // not whose
  setPush: ([on]) => flipped("push_direct", on),
  addRule: ([text], result) => {
    const match = result === false || typeof text !== "string" ? null : parseRule(text);
    return match ? used(appOf(match) === null ? "site_rule" : "app_rule") : null;
  },
  checkSite: () => used("site_check"),
  // Shield
  setBlockList: ([list, on]) => (list === "ads" ? flipped("block_ads", on) : list === "malware" ? flipped("block_malware", on) : null),
  setYoutubeAds: ([on]) => flipped("youtube_ads", on),
  addBlockRule: (_, result) => (result === false ? null : used("block_rule")),
  // sharing, and other devices
  setShare: ([on]) => flipped("share_network", on),
  setSmartDns: ([on]) => flipped("smart_dns", on),
  shareOpen: () => used("share_foxhole"),
  importSettings: () => used("import_settings"),
  phoneOpen: () => used("phone_app"),
  tvSend: () => used("send_sign_in"),
  setPort: () => used("proxy_port"),
  setLogin: () => used("proxy_login"),
  // a bridge's and a relay's setup: the step reached, then whether it worked
  setupStep: ([what, step]) => (what === "bridge" || what === "relay" ? { name: "setup", setup: what, step: String(step) as "1" } : null),
  bridgeFinish: (_, result) => setup("bridge", result),
  setBridge: ([text], result) => (typeof text === "string" && text.trim() ? setup("bridge", result) : null),
  setRelay: ([id], result) => (typeof id === "string" && id.trim() ? setup("relay", result) : null),
  setRelays: ([text], result) => (typeof text === "string" && text.trim() ? setup("relay", result) : null),
  // the rest of Settings
  autostart: ([on]) => flipped("start_at_login", on),
  setLang: () => used("language"), // not which
  setReduceMotion: ([on]) => flipped("reduce_motion", on),
  setCounting: ([how]) => flipped("usage_monitor", how === "on"),
  setNetRule: () => used("network_rule"),
  addAccount: () => used("add_account"),
  useAccount: () => used("switch_account"),
  update: () => used("update_button"),
};

/** What's counted of the action `name`, done with `args` (ACTIONS); null for nothing. Pure. */
export function countedOf(name: string, args: readonly unknown[] = [], result?: unknown): Counted | null {
  const e = Object.hasOwn(ACTIONS, name) ? ACTIONS[name](args, result) : null;
  return e && known(e) ? e : null;
}

/** What's counted of a change of settings, as the windows' actions that make it are: the terminal's, whose keys aren't such actions. Pure. */
export function countedChange(was: Settings, now: Settings): Counted[] {
  const out: (Counted | null)[] = [];
  const changed = (name: string, get: (s: Settings) => unknown, args = (s: Settings): unknown[] => [get(s)]) => {
    if (get(was) !== get(now)) out.push(countedOf(name, args(now)));
  };
  changed("setShare", (s) => s.share);
  changed("setPort", (s) => s.port);
  changed("setLogin", (s) => JSON.stringify([s.username, s.password]));
  changed("setSmartDns", (s) => s.smartDns === true);
  changed("setRelayOn", (s) => s.relayOn ?? true);
  changed("setSort", (s) => s.sort ?? "speed");
  changed("setCounting", (s) => (s.countSites === false ? "off" : "on"));
  changed("setSmart", (s) => countryOf(s.split));
  for (const list of ["ads", "malware"] as const) changed("setBlockList", (s) => blockerOf(s.blocker).lists.includes(list), (s) => [list, blockerOf(s.blocker).lists.includes(list)]);
  changed("setYoutubeAds", (s) => !!blockerOf(s.blocker).youtube);
  const rules = new Set(was.split.rules.map((r) => r.match));
  for (const r of now.split.rules) if (!rules.has(r.match)) out.push(countedOf("addRule", [r.match]));
  if ((blockerOf(now.blocker).rules?.length ?? 0) > (blockerOf(was.blocker).rules?.length ?? 0)) out.push(countedOf("addBlockRule"));
  if (bridgesOf(now).some((l) => !bridgesOf(was).includes(l))) out.push(setup("bridge", true));
  if (relaysOf(now).some((r) => !relaysOf(was).some((w) => w.deploymentId === r.deploymentId))) out.push(setup("relay", true));
  return out.filter((e): e is Counted => !!e);
}

/** Why a connect failed, of the reasons counted. `relay`: it was Relay's; `limit`: it ran out of time. Pure. */
export function reasonOf(err: unknown, { relay = false, limit = false } = {}): Reason {
  const e = err as (Error & { code?: string; errno?: number }) | null;
  if (limit) return "timeout";
  if (e?.code === "EADDRINUSE") return "port_in_use";
  if (relay) return "relay";
  if (e instanceof GuardianBlocked) return e.region ? "region" : "mozilla_blocked";
  if (e instanceof VpnCheckError) return e.answered ? "server_trouble" : "server_blocked";
  if (e instanceof FxaError) return "signed_out";
  if (e instanceof GuardianError) return e.status === 401 ? "signed_out" : e.status === 403 ? "not_turned_on" : e.status === 429 ? "no_data_left" : "other";
  return "other";
}

/** How a connection goes, of the ways counted: `server`, its (null: Relay's). Pure. */
export const wayOf = (server: { hub?: unknown; via?: unknown } | null | undefined): Way => (!server ? "relay" : server.hub ? "hub" : server.via ? "bridge" : "vpn");

/** How a connect to `country` goes, of those: one that didn't get as far as a server. Pure. */
export const wayTo = (country: { code: string; servers?: readonly { via?: unknown }[] } | null | undefined): Way =>
  country?.code === RELAY_CODE ? "relay" : country?.code === HUB_CODE ? "hub" : country?.servers?.length && country.servers.every((s) => s.via) ? "bridge" : "vpn";

const speedOf = (ms: number) => (ms < 3_000 ? "under_3s" : ms <= 10_000 ? "3_to_10s" : "over_10s");
const lengthOf = (ms: number) => (ms < 3600_000 ? "under_1h" : ms <= 4 * 3600_000 ? "1_to_4h" : "over_4h");

/** The system's version, its first number alone: Windows 10 or 11, macOS 15; "" where it says little (Linux) or isn't known. Pure. */
export function systemVersion(platform: string = process.platform, release = os.release()): string {
  const [major, , build] = release.split(".").map(Number);
  if (platform === "win32") return build >= 22_000 ? "11" : major === 10 ? "10" : "";
  if (platform === "darwin") return major >= 25 ? String(major + 1) : major >= 20 ? String(major - 9) : ""; // Darwin 24 is macOS 15, 25 is 26
  return "";
}

// ── Where they go, and what's kept of them here ──────────────────────────────────────────────────────────────

/** Foxhole run from its source (the repository's, the terminal's or the window's), not from an app or npm: the developer's own tries, or tests'. */
const fromSource = () => ["../.git", "../../.git"].some((p) => existsSync(fileURLToPath(new URL(p, import.meta.url))));

/** Where reports go: $FOXHOLE_REPORTS (tests), else this build's; null with no reports at all. */
const address = (): string | null => process.env.FOXHOLE_REPORTS || (fromSource() ? null : REPORTS_URL);

/** reports.json: the answer (`share`; not there, not asked yet) and, while it's yes, the rest. */
interface Kept {
  share?: boolean;
  id?: string; // the random ID
  counts?: Record<string, number>; // what's counted and not sent yet: each Counted as JSON, and how often
  day?: string; // the last day (UTC) whose counts were sent
  versions?: Partial<Record<Platform, string>>; // the versions run here, for an update that went in
  runs?: Record<string, number>; // the Foxholes running here, by process: when each started; one that isn't there any more crashed
  crashed?: number; // Android's: up to when its own list of crashes has been counted
}

const file = () => join(userHome(), ".config", "foxhole-vpn", "reports.json");

function read(): Kept {
  try {
    const k: unknown = JSON.parse(readFileSync(file(), "utf8"));
    return k && typeof k === "object" && !Array.isArray(k) ? (k as Kept) : {};
  } catch {
    return {};
  }
}

/** In a file of its own first, then in place of the last: never half of it, read by another Foxhole meanwhile. */
function write(k: Kept): void {
  mkdirSync(dirname(file()), { recursive: true, mode: 0o700 });
  const part = `${file()}.${process.pid}`;
  writeFileSync(part, JSON.stringify(k, null, 2) + "\n", { mode: 0o600 });
  renameSync(part, file());
}

const digits = (): string => String(randomInt(1, 2 ** 32));
const today = (): string => new Date().toISOString().slice(0, 10);
const running = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === "EPERM"; // there, another user's
  }
};

const FIRST_MS = 15_000; // connected this long: it's asked, or the first report goes
const PING_MS = 25 * 60_000; // Google's Realtime counts who was heard from in the last 30 minutes
const AGAIN_MS = 5 * 60_000; // one that didn't go through
const SEND_MS = 20_000;
const BATCH = 80; // events in a report, at most (reports/worker.js takes 100)
/** Google's, which a rule of the user's in Shield may block: then nothing's sent. */
const GOOGLE = ["google-analytics.com", "www.google-analytics.com"];

export interface ReportsState {
  ask: boolean; // the question's to be asked now
  on: boolean;
}

interface Options {
  /** Where Foxhole runs; a function, as a phone is found to be a TV only once it's up. */
  platform: Platform | (() => Platform);
  /** The system's version (its first number), where Node can't tell: Android's. */
  version?: () => string;
  /** The app's crashes since a time (ms), where the system lists them: Android's, which ends its apps as it likes. */
  crashes?: (since: number) => Promise<number>;
  /** The state changed. */
  changed?: () => void;
  /** Tests: where it goes, by what, and its waits. */
  to?: string | null;
  send?: (url: string, body: string, signal: AbortSignal) => Promise<number>;
  wait?: { first?: number; ping?: number; again?: number };
}

const post = async (url: string, body: string, signal: AbortSignal): Promise<number> =>
  (await tunnelFetch(url, { method: "POST", headers: { "content-type": "application/json", "user-agent": "Foxhole" }, body }, signal)).status;

/** This Foxhole's usage reports: one for its whole run (the window's, the phone's core's, the terminal's). */
export class Reports {
  #o: Options;
  #to: string | null;
  #answer: boolean | undefined; // as reports.json has it, as last looked at
  #since = 0; // connected since (ms; by any way), 0: not
  #vpnSince = 0; // connected through the VPN or the hub since: what a report can go through
  #session = digits(); // Google's "session": this connection
  #timer: NodeJS.Timeout | null = null;
  #sending: AbortController | null = null;
  #failed = false; // said in the log, once a connection

  constructor(o: Options) {
    this.#o = o;
    this.#to = o.to !== undefined ? o.to : address();
    if (this.#to) this.#answer = read().share;
  }

  /** What the screens show: whether to ask now, and Settings' switch; null: this Foxhole has no reports. */
  state(): ReportsState | null {
    if (!this.#to) return null;
    return { ask: this.#answer === undefined && this.#vpnSince > 0 && Date.now() - this.#vpnSince >= this.#first, on: this.#answer === true };
  }

  get #first() {
    return this.#o.wait?.first ?? FIRST_MS;
  }

  /** The question's answer, and Settings' switch. Off: the ID and the counts are gone, and what's being sent is stopped. False: it couldn't be kept. */
  answer(on: boolean): boolean {
    if (!this.#to) return false;
    try {
      if (!on) {
        this.#sending?.abort(new Error("turned off"));
        write({ share: false });
      } else if (read().share !== true) {
        write({ share: true, id: `${digits()}.${digits()}`, versions: { [this.#platform]: VERSION }, crashed: Date.now() });
        this.#mark();
      }
    } catch (err) {
      log(`usage reports: couldn't be turned ${on ? "on" : "off"}: ${(err as Error).message}`);
      return false;
    }
    if (this.#answer !== on) log(on ? "usage reports on" : "usage reports off; their ID deleted");
    this.#answer = on;
    this.#session = digits();
    if (on && this.#vpnSince) this.#next(2_000);
    this.#o.changed?.();
    return true;
  }

  get #platform(): Platform {
    return typeof this.#o.platform === "function" ? this.#o.platform() : this.#o.platform;
  }

  /** What's kept, while Share's the answer; null else, or with no reports here. Another Foxhole's answer is taken up. */
  #kept(): Kept | null {
    if (!this.#to) return null;
    const k = read();
    if (k.share !== this.#answer) (this.#answer = k.share), this.#o.changed?.();
    return k.share === true && k.id ? k : null;
  }

  /** `e` counted, if reports are on. */
  count(e: Counted | null): void {
    const k = e && known(e) ? this.#kept() : null;
    if (!k) return;
    const key = JSON.stringify(e);
    this.#keep({ ...k, counts: { ...k.counts, [key]: Math.min((k.counts?.[key] ?? 0) + 1, 10_000) } });
  }

  #keep(k: Kept): void {
    try {
      write(k);
    } catch (err) {
      log(`usage reports: ${(err as Error).message}`);
    }
  }

  /** A screen's action, done (ACTIONS). */
  did(name: string, args: readonly unknown[] = [], result?: unknown): void {
    this.count(countedOf(name, args, result));
    if (name === "update" && result === false) this.count({ name: "update", result: "failed" });
  }

  /** A connect that worked, `ms` after it was asked for. */
  connected(way: Way, ms: number): void {
    this.count({ name: "connect", result: "ok", way, reason: "none", speed: speedOf(ms) });
  }

  connectFailed(way: Way, reason: Reason): void {
    this.count({ name: "connect", result: "failed", way, reason, speed: "none" });
  }

  trouble(kind: Trouble): void {
    this.count({ name: "trouble", kind });
  }

  /** Whether it's connected, and through the VPN or the hub (not Relay), as of now: called with every change. */
  follow(on: boolean, vpn: boolean): void {
    if (!this.#to) return;
    if (on && !this.#since) this.#since = Date.now();
    else if (!on && this.#since) {
      const ms = Date.now() - this.#since;
      this.#since = 0;
      this.count({ name: "connected_for", length: lengthOf(ms) });
    }
    if (vpn && !this.#vpnSince) {
      this.#vpnSince = Date.now();
      this.#session = digits();
      this.#failed = false;
      this.#next(this.#first);
    } else if (!vpn && this.#vpnSince) {
      this.#vpnSince = 0;
      if (this.#timer) clearTimeout(this.#timer);
      this.#timer = null;
      this.#sending?.abort(new Error("disconnected"));
    }
  }

  /** Foxhole started: what crashed or was updated since it last ran. */
  async started(): Promise<void> {
    const k = this.#kept();
    if (!k) return;
    const was = k.versions?.[this.#platform];
    const since = k.crashed;
    let crashes = 0;
    const runs = { ...k.runs };
    const boot = Date.now() - os.uptime() * 1000;
    for (const [pid, at] of Object.entries(runs)) {
      if (Number(pid) !== process.pid && running(Number(pid))) continue;
      delete runs[pid];
      if (at > boot && !this.#o.crashes) crashes++; // not the computer, turned off
    }
    this.#keep({ ...k, runs, versions: { ...k.versions, [this.#platform]: VERSION }, crashed: Date.now() });
    if (was && was !== VERSION) this.count({ name: "update", result: "installed" });
    for (; crashes > 0; crashes--) this.trouble("crash");
    this.#mark();
    const listed = since ? await this.#o.crashes?.(since).catch(() => 0) : 0;
    for (let n = Math.min(Number(listed) || 0, 100); n > 0; n--) this.trouble("crash");
  }

  /** This run, kept till it ends (ended): still there at a later start, it crashed. */
  #mark(): void {
    if (this.#o.crashes) return; // Android's own list has them
    const k = this.#kept();
    if (k) this.#keep({ ...k, runs: { ...k.runs, [process.pid]: Date.now() } });
  }

  /** Foxhole's quitting. */
  ended(): void {
    this.follow(false, false);
    const k = this.#kept();
    if (!k?.runs?.[process.pid]) return;
    const { [process.pid]: _, ...runs } = k.runs;
    this.#keep({ ...k, runs });
  }

  #next(ms: number): void {
    if (this.#timer) clearTimeout(this.#timer);
    this.#timer = setTimeout(() => {
      this.#timer = null;
      if (this.#answer === undefined) this.#kept(), this.#o.changed?.(); // time to ask, if another Foxhole hasn't
      if (!this.#vpnSince) return;
      void this.report().then((ok) => {
        if (this.#vpnSince && !this.#timer) this.#next(ok ? (this.#o.wait?.ping ?? PING_MS) : (this.#o.wait?.again ?? AGAIN_MS));
      });
    }, ms);
    this.#timer.unref();
  }

  /** A report now, if they're on: that Foxhole's in use, and the day's counts if today's haven't gone yet. False: it didn't go through. */
  async report(): Promise<boolean> {
    const k = this.#kept();
    if (!k || !this.#to || this.#sending) return true;
    if ([...GOOGLE, new URL(this.#to).hostname].some((host) => blocked(host) === "rule")) return true; // the user's own rule
    const stop = (this.#sending = new AbortController());
    const limit = setTimeout(() => stop.abort(new Error("no answer")), SEND_MS);
    try {
      const counts = k.day === today() ? [] : Object.entries(k.counts ?? {}).flatMap(([key, times]) => {
        const e = countKept(key);
        return e && Number.isInteger(times) && times > 0 ? [{ key, times, event: { ...e, times: Math.min(times, 10_000) } }] : [];
      });
      for (let i = 0; i === 0 || i < counts.length; i += BATCH) {
        const batch = counts.slice(i, i + BATCH);
        const body = JSON.stringify({
          v: 1, id: k.id, session: this.#session, version: VERSION, platform: this.#platform,
          system: { win32: "windows", darwin: "mac", android: "android" }[process.platform as string] ?? "linux",
          systemVersion: this.#o.version ? (/^\d{1,3}(?!\d)/.exec(this.#o.version())?.[0] ?? "") : systemVersion(),
          events: [...(i === 0 ? [{ name: "active" }] : []), ...batch.map((c) => c.event)],
        });
        const status = await (this.#o.send ?? post)(this.#to, body, stop.signal);
        if (stop.signal.aborted) throw stop.signal.reason;
        // refused as a report: the same again would be too, so its counts go
        if (status !== 204 && status !== 400 && status !== 413) throw new Error(`HTTP ${status}`);
        this.#sent(k.id!, batch, i + BATCH >= counts.length && counts.length > 0);
      }
      log(`usage report sent${counts.length ? ", with the day's counts" : ""}`);
      this.#failed = false;
      return true;
    } catch (err) {
      if (!this.#failed) log(`usage report: not sent (${(err as Error).message}); it's tried again`);
      this.#failed = true;
      return false;
    } finally {
      clearTimeout(limit);
      this.#sending = null;
    }
  }

  /** Counts that were sent, taken off those kept (some may have been added meanwhile); `last`: they're the day's. */
  #sent(id: string, batch: { key: string; times: number }[], last: boolean): void {
    const k = this.#kept();
    if (!k || k.id !== id) return; // turned off since
    const counts = { ...k.counts };
    for (const { key, times } of batch) {
      if ((counts[key] ?? 0) > times) counts[key] -= times;
      else delete counts[key];
    }
    this.#keep({ ...k, counts, ...(last && { day: today() }) });
  }
}

/** An event counted, as reports.json has it; null for what isn't one (a later Foxhole's, put back to this one). */
function countKept(key: string): Record<string, unknown> | null {
  try {
    const e: unknown = JSON.parse(key);
    return e && typeof e === "object" && known(e as Record<string, unknown>) ? (e as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}
