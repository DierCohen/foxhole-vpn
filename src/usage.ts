// How much of each of the user's own ways' day this device has used: a bridge's Worker (Cloudflare's free plan gives an
// account 100,000 requests a day, from midnight UTC) and a Google relay's script (about 20,000 fetches a day for its
// account). Only this device's own requests are counted: another device on the same Worker or script isn't seen here.
// The bytes through each are counted too: several ways share the day's work by both (balance.ts). A way found spent
// (Cloudflare's 1027, Google's "invoked too many times") is left out till it's back, and its work goes to the user's
// others (bridge.ts nextBridge, httprelay.ts withSpares). Kept in usage.json, so a restart keeps it all.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { userHome } from "./profile.js";

/** A way in the counts: "cf:" and its Worker's host (bridge.ts bridgeWay), or "gs:" and its script's Deployment ID (httprelay.ts relayWay). */
export type WayKey = string;

/** What's said of a way as it's counted: `near`, it's past NEAR of its day (once a day); `spent`, it's found spent. */
export interface UsageEvent {
  key: WayKey;
  kind: "count" | "near" | "spent";
}

/** A way's requests a day: Cloudflare's free plan's for a Worker's account, Google's for a consumer account's script. */
export const dayOf = (key: WayKey): number => (key.startsWith("gs:") ? 20_000 : 100_000);
/** The part of a way's day past which it's said to be running out. */
export const NEAR = 0.8;

interface Kept {
  day: string; // the UTC day the counts are of
  n: Record<WayKey, number>;
  data: Record<WayKey, number>; // bytes, both ways
  spent: Record<WayKey, number>; // till when (ms) a way's left out
}

const file = () => join(userHome(), ".config", "foxhole-vpn", "usage.json");

/** The UTC day `now` is in, as Cloudflare's count goes by: "2026-12-01". Pure. */
export const utcDay = (now = Date.now()): string => new Date(now).toISOString().slice(0, 10);

/** The midnight UTC after `now`, when a Worker's account has its 100,000 again (03:30 in Tehran). Pure. */
export function nextUtcMidnight(now = Date.now()): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1);
}

const numbers = (v: unknown): Record<string, number> =>
  Object.fromEntries(Object.entries(v && typeof v === "object" ? v : {}).filter(([k, n]) => k.length <= 300 && Number.isFinite(n) && (n as number) >= 0)) as Record<string, number>;

let kept: Kept | null = null;
let dirty = false;
let timer: NodeJS.Timeout | null = null;
const listeners: ((e: UsageEvent) => void)[] = [];

/** The counts as they are now: today's (a new day's start from none), the spent marks that are past dropped. */
function now(): Kept {
  const day = utcDay();
  if (!kept) {
    try {
      const o = JSON.parse(readFileSync(file(), "utf8")) as Partial<Kept>;
      kept = { day: typeof o.day === "string" ? o.day : day, n: numbers(o.n), data: numbers(o.data), spent: numbers(o.spent) };
    } catch {
      kept = { day, n: {}, data: {}, spent: {} };
    }
  }
  if (kept.day !== day) (kept = { day, n: {}, data: {}, spent: kept.spent }), (dirty = true);
  const t = Date.now();
  for (const [k, until] of Object.entries(kept.spent)) if (until <= t) delete kept.spent[k], (dirty = true);
  return kept;
}

/** Writes the counts now, if they've changed; quietly, as a count that isn't kept is no harm. */
export function saveUsage(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  if (!dirty || !kept) return;
  dirty = false;
  try {
    mkdirSync(dirname(file()), { recursive: true, mode: 0o700 });
    writeFileSync(file(), JSON.stringify(kept) + "\n", { mode: 0o600 });
  } catch {
    /* a read-only home: counted for this run alone */
  }
}

/** Kept a few seconds after a change (`ms`), so a burst of requests is one write; and as the process ends. */
function later(ms = 5_000): void {
  dirty = true;
  if (timer) return;
  timer = setTimeout(saveUsage, ms);
  timer.unref();
}
process.once("exit", saveUsage);

const tell = (e: UsageEvent): void => listeners.forEach((fn) => fn(e));

/** Calls `fn` as a way's counted, runs low (once a day) or is found spent. */
export function onUsage(fn: (e: UsageEvent) => void): void {
  listeners.push(fn);
}

/** `n` more requests through `key` today; said when that takes it past NEAR of its day. */
export function count(key: WayKey, n = 1): void {
  const k = now();
  const was = k.n[key] ?? 0;
  k.n[key] = was + n;
  later();
  const near = Math.ceil(dayOf(key) * NEAR);
  tell({ key, kind: was < near && was + n >= near ? "near" : "count" });
}

/** `bytes` more through `key` today, either way: kept within half a minute, as a download goes on adding to it. */
export function countData(key: WayKey, bytes: number): void {
  if (!(bytes > 0)) return;
  const k = now();
  k.data[key] = (k.data[key] ?? 0) + bytes;
  later(30_000);
  tell({ key, kind: "count" });
}

/** The requests through `key` today, from this device. */
export const used = (key: WayKey): number => now().n[key] ?? 0;

/** The bytes through `key` today, from this device. */
export const usedData = (key: WayKey): number => now().data[key] ?? 0;

/** Till when `key` is left out, found spent; null if it isn't. */
export const spentUntil = (key: WayKey): number | null => now().spent[key] ?? null;

/** Whether `key` is left out now, found spent. */
export const isSpent = (key: WayKey): boolean => spentUntil(key) !== null;

/** `key` found spent: left out till `until` (ms), said once each time it's found so. */
export function markSpent(key: WayKey, until: number): void {
  const k = now();
  const was = k.spent[key];
  k.spent[key] = until;
  later();
  if (!was) tell({ key, kind: "spent" });
}

/** Today's counts and the spent marks, by way. */
export function usage(): { day: string; n: Record<WayKey, number>; spent: Record<WayKey, number> } {
  const k = now();
  return { day: k.day, n: { ...k.n }, spent: { ...k.spent } };
}

/** For tests: forgets what's in memory, so the next look reads the file again. */
export function forgetUsage(): void {
  if (timer) clearTimeout(timer);
  timer = null;
  kept = null;
  dirty = false;
}
