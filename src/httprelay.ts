// Reaching Mozilla's Guardian control API (vpn.mozilla.org) when it's blocked on this network, as it is on
// Iranian IPs: relay just those requests through a Google Apps Script web app — MasterHttpRelayVPN's Code.gs
// (https://github.com/masterking32/MasterHttpRelayVPN). script.google.com is reachable where vpn.mozilla.org
// isn't; the script fetches Guardian from Google's servers and returns the response. guardian.ts uses this only
// when neither the VPN's own tunnel (connected, with a pass in hand) nor the direct connection gets an answer, or
// Guardian refuses this network's region (451), and only for its own control calls (the proxy pass, usage, entitlement),
// and (mozillaFetch) for Mozilla's account server and the server list when they don't connect — never the VPN's data,
// which flows straight through the tunnel to Fastly. The script sees the short-lived, VPN-scoped access token while
// relaying, and where the account server is blocked the sign-in's requests too, so point it at a deployment you own.
//
// Protocol (Code.gs): POST JSON { k: authKey, u: url, m: method, h: headers, b: base64(body), ct } to the /exec
// endpoint; reply JSON { s: status, h: headers, b: base64(body), gz? } — or { e: error }. Apps Script's
// HtmlService wraps that reply in a bootstrap page that calls goog.script.init("<JS-escaped JSON>", …) whose
// userHtml field is our envelope; parseEnvelope() unwraps it.
import { gunzipSync } from "node:zlib";
import { relaysOf, type Relay, type Settings } from "./settings.js";
import { count, isSpent, markSpent } from "./usage.js";

/**
 * A configured relay: the Apps Script /exec endpoint and its shared secret; `spares`, the user's others, in their
 * order, which its calls go on to once its day is used up (withSpares).
 */
export interface RelayConfig {
  url: string;
  key: string;
  spares?: RelayConfig[];
}

/** A relay in the day's counts (usage.ts): by its Deployment ID, which shows in Settings, not its key. Pure. */
export const relayWay = (r: Pick<RelayConfig, "url">): string => `gs:${/\/macros\/s\/([^/]+)/.exec(r.url)?.[1] ?? r.url}`;

/** Google's fetches a day for a consumer account's scripts: each request a relay makes for Foxhole is one. */
export const RELAY_DAY = 20_000;

/**
 * Whether `msg`, a relay call's failure, is Google's quota used up: for the day ("Service invoked too many times for
 * one day", or the day's bandwidth), or for now ("…in a short time"). Pure.
 */
export const quotaSpent = (msg: string): "day" | "now" | null =>
  /invoked too many times for one day|bandwidth quota exceeded|quota.*(day|daily)/i.test(msg) ? "day" : /invoked too many times|quota/i.test(msg) ? "now" : null;

// Google doesn't say when an account's day starts again (24 hours from... its own count): one used up is tried again an
// hour on, and one too busy for now, a minute on
const SPENT_FOR = { day: 60 * 60_000, now: 60_000 };

/** The relays a call through `relay` goes to, in turn: it, then its spares, those used up left out (unless all are). */
export function relaysFor(relay: RelayConfig): RelayConfig[] {
  const { spares = [], ...first } = relay;
  const all = [first, ...spares];
  const left = all.filter((r) => !isSpent(relayWay(r)));
  return left.length ? left : all.slice(0, 1);
}

/**
 * `call` with `relay`, or where its quota's used up, with the next of its spares, and so on (relaysFor): one that
 * answers so is left out a while (SPENT_FOR), and the last's answer is the call's. Each answer of a script's, of `n`
 * fetches, is counted against its day (usage.ts); a call that doesn't reach Google isn't.
 */
export async function withSpares<T>(relay: RelayConfig, n: number, call: (r: RelayConfig) => Promise<T>): Promise<T> {
  const list = relaysFor(relay);
  for (let i = 0; ; i++) {
    try {
      const out = await call(list[i]);
      count(relayWay(list[i]), n);
      return out;
    } catch (err) {
      const msg = (err as Error).message;
      const spent = quotaSpent(msg);
      if (!spent) {
        if (/^relay:/.test(msg)) count(relayWay(list[i]), n); // the script's own answer: it ran
        throw err;
      }
      markSpent(relayWay(list[i]), Date.now() + SPENT_FOR[spent]);
      if (i + 1 >= list.length) throw err;
    }
  }
}

/** The web-app endpoint for an Apps Script deployment id. */
export const relayUrl = (deploymentId: string): string => `https://script.google.com/macros/s/${deploymentId}/exec`;

/**
 * Whether Relay's switch is on (Settings → Bridge & Relay): as it was set; else on for a relay saved before there was a
 * switch, so nothing changes for those who had one, and off for none. Pure.
 */
export const relayEnabled = (s?: Pick<Settings, "relay" | "relayOn"> | null): boolean => s?.relayOn ?? !!s?.relay;

/**
 * Which way the Relay row goes: the one picked on it (settings.relayVia) while that one's set up; else the one that is,
 * Cloudflare (the bridge's Worker) where both are; with neither, the one picked, Cloudflare where none is. `google`: an
 * Apps Script relay saved; `bridge`: a bridge kept. Pure.
 */
export function relayVia(picked: Settings["relayVia"], google: boolean, bridge: boolean): "cloudflare" | "google" {
  if (picked === "google" && google) return "google";
  if (picked === "cloudflare" && bridge) return "cloudflare";
  if (bridge) return "cloudflare";
  if (google) return "google";
  return picked ?? "cloudflare";
}

/** A relay as Settings keeps it, to call. Pure. */
export const relayConfig = (r: Relay): RelayConfig => ({ url: relayUrl(r.deploymentId), key: r.authKey });

/**
 * The relay in use: the FOXHOLE_RELAY_ID / FOXHOLE_RELAY_KEY env vars' (both: whatever the switch), or the saved
 * settings' first while Relay's switch is on, the others its spares; null when not set up, or switched off.
 */
export function loadRelay(settings?: Pick<Settings, "relay" | "moreRelays" | "relayOn"> | null): RelayConfig | null {
  const envId = process.env.FOXHOLE_RELAY_ID?.trim();
  const envKey = process.env.FOXHOLE_RELAY_KEY?.trim();
  if (envId && envKey) return { url: relayUrl(envId), key: envKey };
  if (!relayEnabled(settings)) return null;
  const id = envId || settings?.relay?.deploymentId;
  const key = envKey || settings?.relay?.authKey;
  if (!id || !key) return null;
  const spares = settings ? relaysOf(settings).slice(1).map(relayConfig) : [];
  return { url: relayUrl(id), key, ...(spares.length && { spares }) };
}

const tryJson = (s: string): Record<string, unknown> | null => {
  try {
    const v: unknown = JSON.parse(s);
    return v && typeof v === "object" ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
};

/**
 * Apps Script serves HtmlService output inside a page that calls goog.script.init("<JS-escaped JSON>", "", …);
 * the JSON's `userHtml` field holds our envelope. Returns that inner text, or null if the page isn't that shape.
 */
function unwrapAppsScript(text: string): string | null {
  const marker = 'goog.script.init("';
  const i = text.indexOf(marker);
  if (i < 0) return null;
  const start = i + marker.length;
  const end = text.indexOf('", "", undefined', start);
  if (end < 0) return null;
  // Undo the JS string escaping: \xNN hex, then \\ → \, then \/ → / (same order as the reference client).
  const inner = text
    .slice(start, end)
    .replace(/\\x([0-9a-fA-F]{2})/g, (_, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\\\/g, "\\")
    .replace(/\\\//g, "/");
  const outer = tryJson(inner);
  return typeof outer?.userHtml === "string" ? outer.userHtml : null;
}

interface Envelope {
  s?: number; // target status
  h?: Record<string, string | string[]>; // target headers
  b?: string; // base64 target body
  gz?: number; // 1: the base64 body is gzip-compressed (the relay's own compression)
  e?: string; // the relay refused: unauthorized, bad url, quota, …
}

/** The JSON envelope from Code.gs, out of its wrapper — parsed directly, or from the Apps Script page, or a last-ditch {…} match. */
export function parseEnvelope(text: string): Envelope {
  const obj = tryJson(text) ?? tryJson(unwrapAppsScript(text) ?? "") ?? tryJson(text.match(/\{[\s\S]*\}/)?.[0] ?? "");
  // Apps Script's own error page: the script threw, and the message is in a monospace box
  const thrown = text.match(/font-family:monospace[^>]*>([^<]+)/)?.[1];
  if (!obj && thrown) throw new Error(`relay: ${thrown.replace(/&(quot|#39|lt|gt|amp);/g, (_, e: string) => ({ quot: '"', "#39": "'", lt: "<", gt: ">", amp: "&" })[e]!).slice(0, 200)}`);
  if (!obj) throw new Error(`relay: response wasn't the expected JSON (${text.slice(0, 120).replace(/\s+/g, " ")}…)`);
  if (typeof obj.e === "string") throw new Error(`relay: ${obj.e}`);
  return obj as Envelope;
}

// Dropped when rebuilding the target's headers: they describe the relay hop, not the decoded body we return.
const HOP = new Set(["content-length", "content-encoding", "transfer-encoding", "connection", "keep-alive"]);

/** The relay's envelope as a Response the caller reads like a direct one: the decoded body, status and headers. */
export function envelopeResponse(env: Envelope): Response {
  let body = Buffer.from(env.b ?? "", "base64");
  if (env.gz) body = gunzipSync(body);
  const headers = new Headers();
  for (const [k, v] of Object.entries(env.h ?? {})) {
    if (HOP.has(k.toLowerCase())) continue;
    for (const val of Array.isArray(v) ? v : [v]) headers.append(k, String(val));
  }
  return new Response(body, { status: env.s ?? 200, headers });
}

/**
 * Relays one request through the Apps Script and returns the target's response. Throws only when the relay itself
 * fails (network, wrong key, quota); a target HTTP error (401, 429, …) comes back as a normal non-ok Response. With its
 * quota used up, the request goes through the relay's spares (withSpares).
 */
export function relayRequest(
  relay: RelayConfig,
  req: { method: string; url: string; headers?: Record<string, string>; body?: string; contentType?: string },
  signal?: AbortSignal,
): Promise<Response> {
  return withSpares(relay, 1, (r) => relayOne(r, req, signal));
}

/** relayRequest through `relay` alone. */
async function relayOne(
  relay: RelayConfig,
  req: { method: string; url: string; headers?: Record<string, string>; body?: string; contentType?: string },
  signal?: AbortSignal,
): Promise<Response> {
  const payload: Record<string, unknown> = { k: relay.key, u: req.url, m: req.method, h: req.headers ?? {} };
  if (req.body !== undefined) {
    payload.b = Buffer.from(req.body).toString("base64");
    payload.ct = req.contentType ?? "application/json";
  }
  // Apps Script can take a while; cap the wait, and still honour a caller's abort (AbortSignal.any isn't on Node 18).
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(new Error("relay timed out")), 55_000);
  const onAbort = () => ctrl.abort(signal?.reason);
  if (signal?.aborted) ctrl.abort(signal.reason);
  else signal?.addEventListener("abort", onAbort, { once: true });
  try {
    const res = await fetch(relay.url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
      signal: ctrl.signal,
    });
    if (!res.ok) throw new Error(`relay: Apps Script returned HTTP ${res.status}`);
    return envelopeResponse(parseEnvelope(await res.text()));
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}
