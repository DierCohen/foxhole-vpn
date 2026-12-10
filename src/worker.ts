// The bridge's Worker (bridge.ts, assets/bridge/worker.js), brought up to date without a release. A Worker is on its
// user's own Cloudflare account, where Foxhole can't reach it: its new code is pasted there by hand, and its link stays.
// What Foxhole can do is have the new code to copy, and say it's needed. For the day Cloudflare changes something, or
// turns the code away, the developer signs the new code as worker.json in the repo (sign-worker.mjs), and each run gets
// it as it gets hot.json (hot.ts signedFile: from the mirrors, none older than the one kept, in
// ~/.config/foxhole-vpn/worker.json). With none, or one no newer, the code is what this Foxhole came with.
//
// hot.json is data alone, as its key leaked mustn't mean code in anyone's hands. This is code, so it has a key of its
// own, kept apart from that one, and with a passphrase (sign-worker.mjs --lock). Nothing of it runs here: it's shown
// and copied, for its user to paste.
//
// FOXHOLE_WORKER=<file>: a signed worker.json in place of the mirrors', to try one before it's pushed.
import { createPublicKey, type KeyObject } from "node:crypto";
import { readFileSync } from "node:fs";
import { BRIDGE_VERSION, KEY_LINE, bridgeWorker, builtInWorker, stopWorkers } from "./bridge.js";
import { mirrorsOf, signedData, signedFile } from "./hot.js";
import { textIn, type Lang, type Texts } from "./news.js";

/** worker.json's data. */
export interface WorkerFile {
  issued: string; // ISO time: a newer file replaces an older one, never the reverse
  version: number; // the code's own (its VERSION line)
  code: string; // the Worker's, its key's place empty (bridge.ts KEY_LINE)
  urgent?: number; // a Worker older than this version needs the update now: a dialog on each start, till it has it
  stop?: number; // one older than this isn't connected through at all
  why?: Texts; // why, in words for the dialog
}

/** What's signed for worker.json is this, then its data: a file signed for another isn't taken for it, whatever signed it. */
export const SIGNED_AS = "foxhole-worker\n";
/** The developer's key for it (its other half stays on the developer's computer: ~/.foxhole-release/worker-ed25519.pem). */
export const WORKER_KEY = "MCowBQYDK2VwAyEAOZ0KAoJdUTUakDS0c7LkVdtf4fFYmDJDBQg/NwJncPU=";
/** Where worker.json is got from. */
export const WORKER_MIRRORS = mirrorsOf("worker.json");
const MAX_BYTES = 262_144;
const MAX_CODE = 131_072;
const MAX_WHY = 400;

let key: KeyObject = createPublicKey({ key: Buffer.from(WORKER_KEY, "base64"), format: "der", type: "spki" });

/** A test's own key in place of the developer's, before anything's read: only a test calls it. */
export function trustForTest(k: KeyObject): void {
  key = k;
}

/** The version a Worker's code says it is (its VERSION line); null if it doesn't. Pure. */
export function versionOf(code: string): number | null {
  const lines = [...code.matchAll(/^const VERSION = (\d{1,6});$/gm)];
  return lines.length === 1 ? Number(lines[0][1]) : null;
}

/**
 * worker.json's data, if its "sig" signs it (SIGNED_AS, then JSON.stringify of it) with `k`, and it's all as it should
 * be; else null. The code must be one a user can be given: a single place for the key, its version the file's, and
 * `urgent` and `stop` no newer than that, or no Worker would be new enough. Pure.
 */
export function parseWorker(text: string | null, k: KeyObject = key): WorkerFile | null {
  const data = signedData(text, k, SIGNED_AS);
  return data && workerFile(data);
}

/** worker.json's data as Foxhole takes it, signed or not (sign-worker.mjs checks what it's about to sign); null if it isn't as it should be. Pure. */
export function workerFile(data: Record<string, unknown>): WorkerFile | null {
  const { issued, version, code, urgent, stop, why } = data;
  const upTo = (n: unknown): boolean => n === undefined || (Number.isInteger(n) && (n as number) > 0 && (n as number) <= (version as number));
  if (typeof issued !== "string" || !Number.isFinite(Date.parse(issued))) return null;
  if (typeof code !== "string" || code.length > MAX_CODE || code.split(KEY_LINE).length !== 2) return null;
  if (!Number.isInteger(version) || versionOf(code) !== version || !upTo(urgent) || !upTo(stop)) return null;
  const said: Texts = {};
  for (const l of ["en", "fa", "ru"] as Lang[]) {
    const s = (why as Record<string, unknown> | undefined)?.[l];
    if (typeof s === "string" && s.trim() && s.trim().length <= MAX_WHY) said[l] = s.trim();
  }
  return {
    issued,
    version: version as number,
    code,
    ...(urgent !== undefined && { urgent: urgent as number }),
    ...(stop !== undefined && { stop: stop as number }),
    ...(Object.keys(said).length && { why: said }),
  };
}

const remote = signedFile<WorkerFile>({ name: "worker.json", urls: WORKER_MIRRORS, parse: (text) => parseWorker(text), what: "the bridge's Worker", max: MAX_BYTES, optional: true });
let local: WorkerFile | null | undefined; // FOXHOLE_WORKER's, read once

/** worker.json, if there's one here; else null. */
function file(): WorkerFile | null {
  const from = process.env.FOXHOLE_WORKER;
  if (!from) return remote.kept();
  if (local === undefined) {
    try {
      local = parseWorker(readFileSync(from, "utf8"));
    } catch {
      local = null;
    }
  }
  return local;
}

/** The newest Worker's version: worker.json's, or this Foxhole's own. */
export const workerVersion = (): number => Math.max(file()?.version ?? 0, BRIDGE_VERSION);

/** The newest Worker's code, its key's place empty: worker.json's where it's newer than this Foxhole's own. */
export function workerCode(): string {
  const f = file();
  return f && f.version > BRIDGE_VERSION ? f.code : builtInWorker();
}

/** The newest Worker's code to paste, with `key` as its key (bridge.ts bridgeWorker). */
export const workerFor = (key: string): string => bridgeWorker(key, workerCode());

/**
 * What a Worker of `version` needs: "old", there's a newer one; "urgent", it must be updated now; "stop", and it isn't
 * connected through till it is. Null: nothing, or its version isn't known (null).
 */
export type Need = "old" | "urgent" | "stop";
export function needOf(version: number | null): Need | null {
  if (version === null) return null;
  const f = file();
  if (f?.stop && version < f.stop) return "stop";
  if (f?.urgent && version < f.urgent) return "urgent";
  return version < workerVersion() ? "old" : null;
}

/** Why an update's needed now, as the developer says it, in `lang` (else English); null where they don't say. */
export const workerWhy = (lang: Lang = "en"): string | null => textIn(file()?.why, lang)?.text ?? null;

/** Calls `cb` when a newer worker.json comes in. */
export const onWorker = (cb: () => void): void => remote.on(cb);

const apply = (): void => stopWorkers(file()?.stop ?? 0);
remote.on(apply); // first, before any other hears of it
let refreshing: Promise<void> | null = null;
/**
 * Keeps the newest worker.json (hot.ts signedFile's refresh: each start, then every 6 hours), and holds to what it
 * says from now on. One asked for while another's under way is that one. In the background: it never throws.
 */
export function refreshWorker(): Promise<void> {
  apply();
  return process.env.FOXHOLE_WORKER ? Promise.resolve() : (refreshing ??= remote.refresh().finally(() => (refreshing = null)));
}
