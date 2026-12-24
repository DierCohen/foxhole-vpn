// A bridge: a Cloudflare Worker of the user's own (assets/bridge/worker.js) that carries a TCP connection to one of
// Firefox VPN's servers and back, as it is, or to one of Mozilla's or GitHub's hosts (BRIDGE_HOSTS: the jobs a relay did,
// guardian.ts mozillaFetch, smart.ts fetchAnswer, ways.ts). For a network that drops the servers' own addresses, each its own set
// (serverlist.ts: an Iranian one dropped all but Thailand's of the list's 34), and none of Cloudflare's: the connection
// goes to the Worker as a WebSocket (RFC 6455) under its *.workers.dev name, which that network took, and the Worker
// opens the server's. What's carried is the VPN's own TLS, made with the server's name and checked against its
// certificate here as always: the Worker sees which server and how many bytes, never what's in them, nor the pass.
//
// Its link is https://<the worker's name>/<its key>: the key is the path, the Worker's only lock (it answers 404 to any
// other), so the link is a secret, as a relay's key is. A connection is asked for as <link>/<server>:<port>.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import { Duplex } from "node:stream";
import tls from "node:tls";
import { fileURLToPath } from "node:url";
import { inTurn, spareOf } from "./balance.js";
import { count, countData, isSpent, markSpent, nextUtcMidnight, type WayKey } from "./usage.js";
import { leaves } from "./roam.js";

/** `link` as a bridge's is kept: https://name[:port]/key, nothing after; null if it isn't one. Pure. */
export function parseBridge(link: unknown): string | null {
  if (typeof link !== "string" || link.length > 300) return null;
  try {
    const u = new URL(link.trim());
    const key = u.pathname.replace(/^\/+|\/+$/g, "");
    if (u.protocol !== "https:" || !u.hostname || u.username || u.password || !/^[A-Za-z0-9_-]{8,128}$/.test(key)) return null;
    return `https://${u.host}/${key}`;
  } catch {
    return null;
  }
}

/** A bridge's name, as it's dialled and as global mode pins its address; "" if `link` isn't one. Pure. */
export const bridgeHost = (link: string): string => {
  try {
    return new URL(link).hostname;
  } catch {
    return "";
  }
};

/** A bridge in the day's counts (usage.ts): by its Worker's address (its name, and a port that isn't 443), which shows in Settings, not its key. Pure. */
export function bridgeWay(link: string): string {
  try {
    return `cf:${new URL(link).host}`;
  } catch {
    return `cf:${link}`;
  }
}

/**
 * Which of `links`, the user's bridges, `which` names (foxhole bridge update, off): its number in their order, from 1;
 * its Worker's address; or its link. Null for none of them. Pure.
 */
export function bridgeNamed(links: readonly string[], which: string): string | null {
  const name = which.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
  if (/^\d+$/.test(name)) return links[Number(name) - 1] ?? null;
  return links.find((l) => bridgeHost(l) === name || bridgeWay(l) === `cf:${name}`) ?? null;
}

/** Cloudflare's free plan: a Worker's account gets this many requests a day, from midnight UTC, for all its Workers. */
export const BRIDGE_DAY = 100_000;

/**
 * The Cloudflare account a bridge's Worker is on, as its workers.dev address names it (<worker>.<account>.workers.dev;
 * a link, an address or a name); null for another address, the user's own domain, which doesn't say. Pure.
 */
export function bridgeAccount(link: string): string | null {
  const host = (/^\s*(?:https?:\/\/)?([^/\s?#]+)/i.exec(link)?.[1] ?? "").replace(/:\d+$/, "").toLowerCase();
  return /^[^.]+\.([^.]+)\.workers\.dev$/.exec(host)?.[1] ?? null;
}

/**
 * Of `links`, the Cloudflare accounts more than one is on, each with the places in `links` of those on it: an account's
 * Workers share its 100,000 requests a day, so a second there adds nothing. Pure.
 */
export function sameAccounts(links: readonly string[]): { account: string; at: number[] }[] {
  const on = new Map<string, number[]>();
  links.forEach((l, i) => {
    const a = bridgeAccount(l);
    if (a) on.set(a, [...(on.get(a) ?? []), i]);
  });
  return [...on].filter(([, at]) => at.length > 1).map(([account, at]) => ({ account, at }));
}

// The user's bridges, in their order (useBridges): they share the day's connections (nextBridge), and one found spent
// for the day hands its part on to the others
let pool: string[] = [];

/** The user's bridges, in their order, from now on. */
export function useBridges(links: readonly string[]): void {
  pool = [...links];
}

/** The user's bridges, as useBridges set them. */
export const bridgePool = (): readonly string[] => pool;

/** Whether a connection may be asked of `link`: not one found spent today, nor one whose Worker is too old to use. */
const usable = (link: string): boolean => !isSpent(bridgeWay(link)) && !bridgeStopped(link);

/**
 * The bridge that stands for `link`: itself, unless it's found spent today (Cloudflare's 1027) and another of the user's
 * isn't, nor is its Worker too old to use (bridgeStopped); then the first of those, in their order. One that's spent,
 * with none other left, is still `link`: its answer says why. It's what a location's server goes by, so it stays the
 * same while the connections are shared (nextBridge).
 */
export function bridgeFor(link: string): string {
  return usable(link) ? link : (pool.find(usable) ?? link);
}

/** The account a bridge is on, or its Worker's address where that doesn't say (the user's own domain): an account of its own. */
const accountOf = (link: string): string => bridgeAccount(link) ?? bridgeWay(link);

/** Of `links`, the user's bridges in their order, those kept as spares: the last account's, where there are three or more (balance.ts). Pure. */
export function spareBridges(links: readonly string[]): string[] {
  const spare = spareOf(links.map(accountOf));
  return links.filter((l) => accountOf(l) === spare);
}

// Connections asked of each bridge and not answered yet: not counted till they are, so a burst of them is shared too
const asking = new Map<WayKey, number>();
const askedOf = (link: string, n: 1 | -1): void => void asking.set(bridgeWay(link), (asking.get(bridgeWay(link)) ?? 0) + n);

// Bridges that didn't answer, each left for last till then (ms): a minute, then twice as long each time it's found so
// again, or a network that drops one Worker's name would fail every second connection
const resting = new Map<WayKey, { until: number; ms: number }>();
const REST_MS = 60_000;
const REST_MAX_MS = 30 * 60_000;
const rests = (link: string): boolean => (resting.get(bridgeWay(link))?.until ?? 0) > Date.now();

/** `link` didn't answer: the user's others go before it for a while. */
function rest(link: string): void {
  if (rests(link)) return; // others asked of it at once: the same time
  const ms = Math.min(REST_MAX_MS, (resting.get(bridgeWay(link))?.ms ?? REST_MS / 2) * 2);
  resting.set(bridgeWay(link), { until: Date.now() + ms, ms });
}

/** `link` answered. One asked while it was left for last means every one was: it was this network, so none of them is. */
function answers(link: string): void {
  if (rests(link)) resting.clear();
  else resting.delete(bridgeWay(link));
}

/**
 * The bridge to ask next for a connection `link` stands for, those `tried` already left out; null with none left.
 * `link` one of the user's, theirs share the connections: those that are usable, the least used first, the spare after
 * them (balance.ts). Another (FOXHOLE_BRIDGE's, one no longer kept) is asked itself (bridgeFor).
 */
function nextBridge(link: string, tried: ReadonlySet<string>): string | null {
  const left = pool.includes(link) ? pool.filter(usable) : [];
  const spares = spareBridges(pool);
  const list = inTurn(left.length ? left : [bridgeFor(link)], (l) => {
    const mine = pool.filter((x) => accountOf(x) === accountOf(l)).map(bridgeWay);
    const keys = mine.length ? mine : [bridgeWay(l)];
    return { keys, soon: keys.reduce((n, k) => n + (asking.get(k) ?? 0), 0), resting: rests(l), spare: spares.includes(l) };
  });
  return list.find((l) => !tried.has(l) && !bridgeStopped(l)) ?? null;
}

/** `link` asked something of: one more of its account's requests today (usage.ts). */
export const countBridge = (link: string): void => count(bridgeWay(link));

/** `link` found spent (Cloudflare's 1027): left out till midnight UTC, when its account has its requests again. */
export const bridgeSpent = (link: string): void => markSpent(bridgeWay(link), nextUtcMidnight());

/**
 * Cloudflare's answer to a request once the Worker's day is spent, its error 1027, given `body`'s start: told from a
 * site's own 429 that a Worker's /fetch passes on by its words. Pure.
 */
export const cloudflareSpent = (status: number | undefined, body: string): boolean => status === 429 && /error code:?\s*1027|\b1027\b[\s\S]*cloudflare|cloudflare[\s\S]*\b1027\b/i.test(body);

/** A key for a new bridge: 32 letters and digits by chance. */
export const newBridgeKey = (): string => randomBytes(24).toString("base64url");

/** A bridge's key, its link's last part: the Worker's code made anew for it keeps the link (an update); "" if `link` isn't one. Pure. */
export const bridgeKey = (link: string): string => parseBridge(link)?.split("/").pop() ?? "";

/** The version of the Worker this Foxhole's code is (worker.js VERSION): one older doesn't carry all it asks for. */
export const BRIDGE_VERSION = 2;

/**
 * The hosts Foxhole's own jobs go to through the bridge, on 443: Mozilla's and GitHub's. The Worker carries any site on
 * 80 and 443 (worker.js carries), but can't open one on Cloudflare, as npm's registry and jsDelivr are (its 502): such
 * a site's pages it fetches itself, asked at <link>/fetch (worker.js fetchFor): Relay through Cloudflare's way to those
 * (relaymode.ts viaWorker), where it carries the rest as connections (workerServe).
 */
export const BRIDGE_HOSTS: ReadonlySet<string> = new Set([
  "vpn.mozilla.org",
  "api.accounts.firefox.com",
  "firefox.settings.services.mozilla.com",
  "raw.githubusercontent.com",
  "github.com",
  "objects.githubusercontent.com",
  "release-assets.githubusercontent.com",
]);

/** Whether Foxhole takes its own job to `host`:`port` through the bridge (BRIDGE_HOSTS): one that isn't Firefox VPN's. Pure. */
export const bridgeCarries = (host: string, port: number): boolean => port === 443 && BRIDGE_HOSTS.has(host.toLowerCase());

/** Where the key goes in the Worker's code. */
export const KEY_LINE = 'const KEY = "YOUR_KEY";';

/** The Worker's code this Foxhole came with (assets/bridge/worker.js, copied next to this file by the build). A newer one may be in: worker.ts. */
export const builtInWorker = (): string => readFileSync(fileURLToPath(new URL("./assets/bridge/worker.js", import.meta.url)), "utf8");

/**
 * The Worker's code to paste, with `key` as its key: `code`'s, or what this Foxhole came with (worker.ts workerFor: the
 * newest there is). Its link is then the Worker's address with /`key` after it.
 */
export function bridgeWorker(key: string, code = builtInWorker()): string {
  if (!code.includes(KEY_LINE)) throw new Error("the Worker's code has no place for its key");
  return code.replace(KEY_LINE, () => `const KEY = ${JSON.stringify(key)};`);
}

/** What a bridge says of itself, asked as a page (the Worker's check): "foxhole bridge", then its version. */
const HELLO = /^foxhole bridge (\d+)/;

/**
 * Why a connection to the bridge failed, in words to show. A certificate "not valid yet" is this computer's clock
 * behind, not the certificate: a Worker's first one is made as its address is, so it's an hour old when the link is
 * first tried, and a clock some hours slow (no time server answering, on a network that drops them) has it start in
 * the future. One that's run out may be the clock ahead. `now`: the time by this computer. Pure.
 */
export function unreachable(code: string | undefined, said: string, now = new Date()): string {
  const clock = now.toISOString().slice(0, 16).replace("T", " ");
  if (code === "CERT_NOT_YET_VALID") return `this computer's clock is behind (it says ${clock} UTC): the Worker's certificate, new as it is, isn't valid yet by it. Set the clock right, and try again`;
  if (code === "CERT_HAS_EXPIRED") return `the Worker's certificate has run out by this computer's clock (${clock} UTC): if the clock is wrong, set it right, and try again`;
  return `it can't be reached (${code ?? said})`;
}

/**
 * Why a bridge doesn't carry: its Worker doesn't take the key ("key"); its Worker's code fails at Cloudflare, and is to
 * be pasted there again ("code"); something answers in its place, as Cloudflare does for a Worker that was removed or
 * blocked there ("worker"); its day is spent ("spent"); or nothing answers here, which may be this network's doing
 * ("silent").
 */
export type BridgeFault = "key" | "code" | "worker" | "spent" | "silent";
/** What a bridge says when asked: it answers, as a Worker of `version`; or why not, in words to show. */
export type BridgeAnswer = { ok: true; version: number } | { ok: false; why: string; fault: BridgeFault };

// The version each bridge answered with, the last time it was asked (askBridge)
const versions = new Map<WayKey, number>();
let stopUnder = 0;

/** Bridges whose Workers are older than version `version` aren't connected through any more (worker.ts: a signed worker.json says so); 0: all are. */
export function stopWorkers(version: number): void {
  stopUnder = version;
}

/** Whether `link`'s Worker is too old to connect through (stopWorkers). One whose version isn't known isn't. */
export const bridgeStopped = (link: string): boolean => (versions.get(bridgeWay(link)) ?? Infinity) < stopUnder;
/** The version `link`'s Worker answered with, the last time it was asked; null if it hasn't. */
export const bridgeVersion = (link: string): number | null => versions.get(bridgeWay(link)) ?? null;
/** What to say of a connection through one that's stopped. */
export const STOPPED = "the bridge's Worker is too old to use: update its code at Cloudflare (Settings → Bridge)";

/**
 * Why what answered `status` and `body`, not a bridge's answer, isn't one, in words to show. A Worker answers 404
 * "Not found" to another key than its own; any other answer isn't a Worker's: on workers.dev it's Cloudflare's, its
 * error's number in it where it gives one (1101: the Worker's code fails). Pure.
 */
export function notABridge(link: string, status: number | undefined, body: string): { fault: "key" | "code" | "worker"; why: string } {
  if (status === 404 && body.trim() === "Not found") return { fault: "key", why: "the Worker doesn't take this key: the link's last part must be the KEY in its code" };
  if (status === undefined || status < 400 || bridgeAccount(link) === null) return { fault: "worker", why: `it isn't a Foxhole bridge (it answered ${status})` };
  if (status === 404) return { fault: "worker", why: "Cloudflare has no Worker at its address: it may have been removed, or blocked there" };
  const code = /error(?:\s+code)?:?\s*(1\d{3})\b/i.exec(body)?.[1];
  if (code === "1101" || code === "1102") return { fault: "code", why: `its Worker fails at Cloudflare (error ${code}): paste its code there again` };
  return { fault: "worker", why: `Cloudflare answers in its Worker's place (${code ? `error ${code}` : status}): it may be blocked there` };
}

/**
 * Whether `link` is a bridge that answers here, within `ms`: asked as a page, which the Worker answers with its name
 * and version and nothing more. Its version (kept: bridgeStopped), or why not, in words to show: no answer (this
 * network may drop it too), not its key, its day's requests spent (Cloudflare's 1027), or something else (notABridge).
 */
export function askBridge(link: string, ms = 10_000): Promise<BridgeAnswer> {
  return new Promise((resolve) => {
    const done = (a: BridgeAnswer) => (clearTimeout(timer), req.destroy(), resolve(a));
    const no = (fault: BridgeFault, why: string) => done({ ok: false, why, fault });
    const req = https.get(link, { headers: { "User-Agent": "foxhole" } }, (res) => {
      if (res.statusCode !== 429) countBridge(link);
      let body = "";
      const ended = () => {
        const hello = HELLO.exec(body);
        if (res.statusCode === 200 && hello) return versions.set(bridgeWay(link), Number(hello[1])), resting.delete(bridgeWay(link)), done({ ok: true, version: Number(hello[1]) });
        if (spent(res.statusCode, body)) return bridgeSpent(link), no("spent", SPENT);
        const { fault, why } = notABridge(link, res.statusCode, body);
        no(fault, why);
      };
      res.setEncoding("utf8");
      // a page goes on: its start says whose it is (Cloudflare's error pages give the error's number in their title)
      res.on("data", (d: string) => void ((body += d).length > 4096 && ended()));
      res.on("end", ended);
    });
    const timer = setTimeout(() => no("silent", "it doesn't answer on this network"), ms);
    req.on("error", (err) => no("silent", unreachable((err as NodeJS.ErrnoException).code, err.message)));
  });
}

/** askBridge's answer as Settings had it: null, it answers (any version); else why not. */
export const checkBridge = (link: string, ms = 10_000): Promise<string | null> => askBridge(link, ms).then((a) => (a.ok ? null : a.why));

/** Cloudflare's answer once a Worker's 100,000 requests for the day are spent: its error 1027 (429). Pure. */
export const spent = (status: number | undefined, body: string): boolean => status === 429 || /\b1027\b/.test(body); // not 1102's "exceeded resource limits"
/** What to say then: they're back at midnight UTC, 03:30 in Tehran. */
export const SPENT = "the Worker's 100,000 requests for today are spent: it works again after midnight UTC (03:30 in Tehran)";

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"; // RFC 6455 §1.3: what a server's Sec-WebSocket-Accept is made with
/** What a WebSocket server answers to `key`. Pure. */
export const acceptOf = (key: string): string => createHash("sha1").update(key + GUID).digest("base64");

/** A WebSocket frame from a client: whole (FIN), masked as a client's must be. `op`: 2 binary, 8 close, 9 ping, 10 pong. */
export function frame(op: number, data: Buffer): Buffer {
  const n = data.length;
  const head = n < 126 ? 2 : n < 65536 ? 4 : 10;
  const out = Buffer.allocUnsafe(head + 4 + n);
  out[0] = 0x80 | op;
  if (n < 126) out[1] = 0x80 | n;
  else if (n < 65536) (out[1] = 0x80 | 126), out.writeUInt16BE(n, 2);
  else (out[1] = 0x80 | 127), out.writeBigUInt64BE(BigInt(n), 2);
  const mask = randomBytes(4);
  mask.copy(out, head);
  for (let i = 0, p = head + 4; i < n; i++, p++) out[p] = data[i] ^ mask[i & 3];
  return out;
}

/** Why a bridge didn't carry a connection: `status`, its HTTP answer where it gave one (404: not its key; 403: not a server it carries to; 502: it couldn't reach the server). */
export type BridgeError = Error & { code: "EBRIDGE"; status?: number };
const failed = (said: string, status?: number): BridgeError => Object.assign(new Error(said), { code: "EBRIDGE" as const, status });

const PING_MS = 40_000; // an idle connection (a warm one, proxy.ts) is kept: Cloudflare ends one that's silent for 100 s
const MAX_HEAD = 16_384;
// The bridge is told how much of the server's bytes has been taken, this often: it reads no more from the server while
// it's 2 MB ahead of that (worker.js WINDOW), or a download quicker than this line would pile up in the Worker.
const TAKEN_EVERY = 256 * 1024;
// Cloudflare ends a WebSocket whose client sends it a message of more than 64 KiB, with no word to say why, and the
// Worker's own connection with it (found 2026-12-09 on the user's Worker: 65,536 bytes passed, 65,537 didn't). A TLS
// connection through the bridge hands it 64 KB read from an app as one write of 65,624 (TLS's records with it), and an
// upload is all such writes, cut off within the first 0.4 MB: Telegram's videos through the hub never went. So a write
// is sent as messages of this at most, each whole: half Cloudflare's limit, to spare.
const MESSAGE_MAX = 32 * 1024;
// How long a bridge's TLS connection may take before another of the user's is asked (two round trips, 0.7 s each at
// Iran's slowest, and a packet lost and sent again)
const STALL_MS = 4_000;
// This computer's own trouble, not the bridge's: no other would do better
const OFFLINE = new Set(["ENETUNREACH", "ENETDOWN", "EHOSTUNREACH", "EADDRNOTAVAIL", "EAI_AGAIN"]);
// The bytes a connection carries are counted (usage.ts) this many at a time, and as it ends
const COUNT_EVERY = 256 * 1024;

export interface BridgeOptions {
  /** The bridge's address, where it's pinned (global mode); else its name is looked up. */
  ip?: string;
  /** The socket's own options: a look's way around global mode's tun. */
  local?: { localAddress?: string; family?: number };
}

/**
 * A connection to `host`:`port` through the bridge at `link`: a stream of the connection's own bytes, as a socket's
 * is. "connect" once the bridge has the server (its 101, which it gives only then); an error if it doesn't: no answer,
 * another status (BridgeError), or a WebSocket that isn't one. Ended by the far end as the server ends it; destroyed,
 * the bridge's connection goes with it. `link` one of several of the user's, it's asked of the one whose turn it is
 * (nextBridge), and of the next where that one's found spent as it's asked (Cloudflare's 429), or doesn't answer as a
 * bridge. It stays on the one that opens it.
 */
export function dialBridge(link: string, host: string, port: number, opts: BridgeOptions = {}): Duplex {
  return new BridgeSocket(link, `${host}:${port}`, opts);
}

/** dialBridge's connection once it's open, within `ms`; rejects as it fails. */
export function openBridge(link: string, host: string, port: number, ms: number, opts: BridgeOptions = {}): Promise<Duplex> {
  return new Promise((resolve, reject) => {
    const s = dialBridge(link, host, port, opts);
    const timer = setTimeout(() => s.destroy(new Error("timed out")), ms);
    s.once("connect", () => (clearTimeout(timer), s.removeListener("error", reject), resolve(s)));
    s.once("error", (err) => (clearTimeout(timer), reject(err)));
  });
}

class BridgeSocket extends Duplex {
  #out!: tls.TLSSocket;
  #given: string; // the bridge it was asked for
  #link = ""; // the one it's asked of: that, or another of the user's (nextBridge)
  #asking = false; // that one's asked, and hasn't answered yet
  #stall: NodeJS.Timeout | undefined;
  #carried = 0; // bytes through it, either way, not in the day's count yet
  #tried = new Set<string>(); // the bridges asked: each once
  #to: string;
  #opts: BridgeOptions;
  #open = false;
  #in: Buffer = Buffer.alloc(0); // what's come and isn't read yet: the answer's head, then a frame's
  #left = 0; // of the data frame being read, the bytes still to come
  #waiting: (() => void) | null = null; // a write made before it opened
  #closing = false; // our close frame's sent
  #ended = false; // the far end's closed: nothing more to read
  #got = 0; // the server's bytes taken so far
  #said = 0; // of them, what the bridge has been told of
  #ping: NodeJS.Timeout | undefined;
  #accept = "";

  constructor(link: string, to: string, opts: BridgeOptions) {
    super();
    this.#to = to;
    this.#opts = opts;
    this.#given = link;
    this.#dial(nextBridge(link, this.#tried) ?? link);
  }

  /**
   * The connection asked of the bridge at `link`. Pinned (global mode), it goes to the address given, with `link`'s name:
   * Cloudflare's addresses answer for any Worker, so another of the user's bridges is reached at the same one.
   */
  #dial(link: string): void {
    this.#link = link;
    this.#tried.add(link);
    this.#in = Buffer.alloc(0);
    if (bridgeStopped(link)) return void process.nextTick(() => this.destroy(failed(STOPPED))); // and none other left
    this.#asking = true;
    askedOf(link, 1);
    // one that takes no connection, or drops it with no word: not waited for while another of the user's may answer
    this.#stall = setTimeout(() => nextBridge(this.#given, this.#tried) && this.#failed(new Error("timed out")), STALL_MS);
    const url = new URL(link);
    const key = randomBytes(16).toString("base64");
    this.#accept = acceptOf(key);
    const name = url.hostname;
    const opts = this.#opts;
    const out = (this.#out = tls.connect({ host: opts.ip ?? name, port: Number(url.port) || 443, ...(net.isIP(name) ? {} : { servername: name }), ALPNProtocols: ["http/1.1"], ...opts.local }));
    out.once("secureConnect", () => {
      if (out !== this.#out) return;
      clearTimeout(this.#stall);
      out.write(`GET ${url.pathname.replace(/\/+$/, "")}/${encodeURIComponent(this.#to)} HTTP/1.1\r\nHost: ${url.host}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
    });
    // a bridge left for another (its day spent, or no answer) is heard no more
    out.on("data", (d: Buffer) => out === this.#out && this.#data(d));
    out.on("error", (err) => out === this.#out && this.#failed(err));
    out.on("close", () => {
      if (out !== this.#out || this.destroyed) return;
      if (!this.#open) this.#failed(failed("the bridge closed the connection"));
      else if (!this.#ended) (this.#ended = true), this.push(null); // cut off: as a server's end
    });
  }

  /** The bridge asked has answered, or it's given up on. */
  #answered(): void {
    clearTimeout(this.#stall);
    if (this.#asking) askedOf(this.#link, -1);
    this.#asking = false;
  }

  /** Asked of the user's next bridge instead; false if there's none that hasn't been. */
  #another(): boolean {
    const next = this.destroyed ? null : nextBridge(this.#given, this.#tried);
    if (!next) return false;
    const was = this.#out;
    this.#answered();
    this.#dial(next);
    was.destroy();
    return true;
  }

  /** The connection to the bridge failed: before it's open, another's asked, unless this computer is what's offline. */
  #failed(err: Error): void {
    if (!this.#open && !this.destroyed && !OFFLINE.has((err as NodeJS.ErrnoException).code ?? "")) {
      rest(this.#link);
      if (this.#another()) return;
    }
    this.destroy(err);
  }

  /** `n` more bytes through the bridge: in the day's count now and then. */
  #carry(n: number): void {
    if ((this.#carried += n) >= COUNT_EVERY) this.#countCarried();
  }

  #countCarried(): void {
    countData(bridgeWay(this.#link), this.#carried);
    this.#carried = 0;
  }

  /** The bridge's answer, then its frames: a data frame's bytes as they come, a ping answered, its close taken as the server's end. */
  #data(d: Buffer): void {
    this.#in = this.#in.length ? Buffer.concat([this.#in, d]) : d;
    if (!this.#open) {
      const end = this.#in.indexOf("\r\n\r\n");
      if (end < 0) return void (this.#in.length > MAX_HEAD && this.destroy(failed("the bridge's answer isn't one")));
      const head = this.#in.toString("latin1", 0, end).split("\r\n");
      this.#in = this.#in.subarray(end + 4);
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(head[0])?.[1]);
      const accept = head.map((h) => /^sec-websocket-accept:\s*(\S+)/i.exec(h)?.[1]).find(Boolean);
      // its day's spent (Cloudflare's 1027): left out till midnight UTC, and another of the user's is asked, if there's one
      if (status === 429) bridgeSpent(this.#link);
      else if (status) countBridge(this.#link);
      // a bridge's own answers: it's open, it can't reach the server, or it doesn't carry there (an older Worker, which
      // another may); any other isn't a bridge's (its key's wrong, the Worker fails): the others go before it for a while
      if (status === 101 || status === 502) answers(this.#link);
      else if (status !== 429 && status !== 403) rest(this.#link);
      if (status !== 101 && status !== 502 && this.#another()) return;
      this.#answered();
      if (status !== 101)
        return void this.destroy(
          failed(
            status === 404 ? "the bridge doesn't take this key"
            : status === 502 ? "the bridge can't reach the server"
            : status === 403 ? "the bridge doesn't carry to there (an older Worker: update it)"
            : status === 429 ? SPENT
            : `the bridge answered ${status || "something else"}`,
            status || undefined,
          ),
        );
      if (accept !== this.#accept) return void this.destroy(failed("the bridge's answer isn't a WebSocket's"));
      this.#open = true;
      leaves(this.#out, false);
      this.#ping = setInterval(() => !this.#closing && this.#out.writable && this.#out.write(frame(9, Buffer.alloc(0))), PING_MS);
      this.#ping.unref();
      this.emit("connect");
      this.#waiting?.();
      this.#waiting = null;
    }
    while (!this.destroyed && !this.#ended) {
      if (this.#left > 0) {
        if (!this.#in.length) return;
        const take = this.#in.subarray(0, this.#left);
        this.#left -= take.length;
        this.#in = this.#in.subarray(take.length);
        this.#got += take.length;
        this.#carry(take.length);
        if (!this.push(take)) this.#out.pause(); // the reader's behind: no more is taken off the line till it asks (_read)
        if (this.#got - this.#said >= TAKEN_EVERY && !this.#closing && this.#out.writable) {
          this.#said = this.#got;
          this.#out.write(frame(1, Buffer.from(String(this.#got)))); // a text message: the count, as the Worker reads it
        }
        continue;
      }
      if (this.#in.length < 2) return;
      const op = this.#in[0] & 0x0f;
      let len = this.#in[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        if (this.#in.length < 4) return;
        (len = this.#in.readUInt16BE(2)), (at = 4);
      } else if (len === 127) {
        if (this.#in.length < 10) return;
        (len = Number(this.#in.readBigUInt64BE(2))), (at = 10);
      }
      if (this.#in[1] & 0x80) return void this.destroy(failed("the bridge sent a masked frame")); // a server's never are
      if (op < 8) {
        // binary, text or a continuation: its bytes are the connection's, as they come
        this.#in = this.#in.subarray(at);
        this.#left = len;
        continue;
      }
      if (len > 125) return void this.destroy(failed("the bridge sent a control frame too long"));
      if (this.#in.length < at + len) return;
      const body = this.#in.subarray(at, at + len);
      this.#in = this.#in.subarray(at + len);
      if (op === 9) this.#out.writable && this.#out.write(frame(10, Buffer.from(body)));
      else if (op === 8) {
        this.#ended = true;
        this.push(null);
        this.#close();
      }
    }
  }

  /** Our close frame, once, and the bridge's connection ended after it. */
  #close(done?: () => void): void {
    if (this.#closing || !this.#out?.writable) return void done?.();
    this.#closing = true;
    this.#out.end(frame(8, Buffer.from([0x03, 0xe8])), done);
  }

  override _read(): void {
    this.#out?.resume();
  }

  override _write(chunk: Buffer, _enc: BufferEncoding, done: (err?: Error | null) => void): void {
    if (!this.#open) return void (this.#waiting = () => this._write(chunk, _enc, done));
    if (this.#closing || !this.#out.writable) return done(failed("the bridge's connection has ended"));
    this.#carry(chunk.length);
    // in messages of MESSAGE_MAX at most (above), in order; done once the last is written
    let at = 0;
    while (chunk.length - at > MESSAGE_MAX) this.#out.write(frame(2, chunk.subarray(at, (at += MESSAGE_MAX))));
    this.#out.write(frame(2, chunk.subarray(at)), done);
  }

  override _final(done: (err?: Error | null) => void): void {
    this.#close(() => done());
  }

  override _destroy(err: Error | null, done: (err: Error | null) => void): void {
    clearInterval(this.#ping);
    this.#answered();
    this.#countCarried();
    this.#out?.destroy(); // none, where it was never asked (bridgeStopped)
    done(err);
  }
}
