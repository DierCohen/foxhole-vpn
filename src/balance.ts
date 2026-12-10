// The user's several bridges share the day's work between them, and so do their several relays: each thing to carry goes
// to the account least used today, so none carries it all while the others wait. With three accounts or more the last is
// kept as a spare: used once the others are spent for the day, or don't answer.
//
// What's shared out is a bridge's connections (bridge.ts nextBridge), each staying on the bridge that opened it, and a
// relay's sites (httprelay.ts relaysFor), each staying on its relay. By requests alone it wouldn't be even, as a
// connection that carries 5 GB is one request too: so both are counted (usage.ts), by this device alone.
import { NEAR, dayOf, used, usedData, type WayKey } from "./usage.js";

/** Accounts from which the last is kept as a spare. */
const SPARE_FROM = 3;

/**
 * The account kept as a spare, of `accounts` (each thing's, in the user's order; several may be on one): the last, where
 * there are three or more; else null, as all of them are used. Pure.
 */
export function spareOf(accounts: readonly string[]): string | null {
  const all = [...new Set(accounts)];
  return all.length >= SPARE_FROM ? all[all.length - 1] : null;
}

/** One to share the work with: its account's ways in the counts; requests of it under way, not counted yet; whether it's found not to answer; whether it's the spare. */
export interface Share {
  keys: readonly WayKey[];
  soon?: number;
  resting?: boolean;
  spare?: boolean;
}

/**
 * `list` in the order to ask them: those that answer before those found not to, the spare after the others, one past
 * NEAR of its day after those that aren't, and then the least used today first, by its part of all their requests or of
 * all their data, whichever is the larger. Those alike stay in their order.
 */
export function inTurn<T>(list: readonly T[], shareOf: (x: T) => Share): T[] {
  if (list.length < 2) return [...list];
  const sum = (of: readonly number[]) => of.reduce((a, b) => a + b, 0);
  const rows = list.map((x) => {
    const s = shareOf(x);
    const n = sum(s.keys.map(used)) + (s.soon ?? 0);
    return { x, n, data: sum(s.keys.map(usedData)), resting: !!s.resting, spare: !!s.spare, near: s.keys.length > 0 && n >= dayOf(s.keys[0]) * NEAR };
  });
  const allN = sum(rows.map((r) => r.n)) || 1;
  const allData = sum(rows.map((r) => r.data)) || 1;
  const part = (r: (typeof rows)[number]) => Math.max(r.n / allN, r.data / allData);
  return rows.sort((a, b) => Number(a.resting) - Number(b.resting) || Number(a.spare) - Number(b.spare) || Number(a.near) - Number(b.near) || part(a) - part(b)).map((r) => r.x);
}
