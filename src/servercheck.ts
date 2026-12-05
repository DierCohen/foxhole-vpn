// Which of Firefox VPN's servers answer on this network, looked at in the background, so the Locations say which are
// blocked here before one's picked. Where a network drops most of Fastly's addresses, a pick of a blocked one meant 12 s
// of waiting to be told so (proxy.ts checkVpn): in Iran one evening (2026-11-25) 27 of the 34 servers didn't answer, the
// same ones each time, while Firefox's own VPN worked, on one of the 7 that did. A look is a server's TLS handshake
// (proxy.ts knockServer): no pass, so Mozilla counts nothing, and a few KB each. The hub's proxies (hub.ts), "Fox Knocks
// Hub"'s last servers, are looked at the same way, but only once none of Firefox VPN's for it answers.
import { tierOf, type Country, type Server } from "./serverlist.js";
import { knockServer, reach } from "./proxy.js";
import { log } from "./log.js";

/**
 * A location as heard here (ServerCheck.of): "ok" (its quickest server's ms, when a look timed it; `bridge`, only its
 * server through the user's bridge answers; `hub`, only a hub proxy; both, only a hub proxy through the bridge),
 * "blocked" (none of its servers answered), "checking" (being looked at, not heard yet).
 */
export type Here = { s: "ok"; ms?: number; bridge?: true; hub?: true } | { s: "blocked" } | { s: "checking" };

/**
 * What the Locations' head says (ServerCheck.summary): a look under way, `done` of its `total` locations it has its word
 * on so far (the rows, not their servers: "Fox Knocks Hub" is one, however many of its doors are knocked on); once one's
 * ended (`looked`), how many of the `of` locations answer (`ok`), and when it ended (`at`, ms since 1970: "3 min ago").
 */
export interface HereSummary {
  checking: boolean;
  done: number;
  total: number;
  looked: boolean;
  ok: number;
  of: number;
  at: number | null;
}

/**
 * The "Fastest here" location (the Locations' row under the relay's): whichever answers here quickest, picked as it
 * connects (ServerCheck.quickest), and picked again if that one's blocked here later (controller.js #serverTrouble).
 */
export const FASTEST_CODE = "FASTEST";

/** What a look at the server in use found, its connections failing (ServerCheck.trouble). */
export type Trouble = { kind: "fine" } | { kind: "server" } | { kind: "blocked"; to: Country | null };

/**
 * How the Locations are listed (Settings sort): "speed", the default, the quickest here first: those that answer by
 * their ms, then those not known yet, then the blocked, then any with no servers; "free", Firefox's own way, its free
 * locations first, then the paid, each by name; "name", all by name.
 */
export type LocSort = "free" | "name" | "speed";

// Persian's letters in its alphabet's order (Arabic's forms beside Persian's own: ك as ک, ي and ى as ی), for names
// compared without Intl: in Unicode's numbers پ چ ژ ک گ ی come after every Arabic letter, and ه before و
const FA_ORDER = "ءآأاإبپتثجچحخدذرزژسشصضطظعغفقكکگلمنوؤهةيیىئ";
const FA_SAME: Record<string, string> = { "ك": "ک", "ي": "ی", "ى": "ی", "أ": "ا", "إ": "ا", "ؤ": "و", "ة": "ه", "ئ": "ی" };
/** A name's key for comparing without Intl: Persian's letters by their place in its alphabet, the rest as they are, case aside. Pure. */
const plainKey = (s: string) =>
  [...s.toLowerCase()].map((ch) => {
    const i = FA_ORDER.indexOf(FA_SAME[ch] ?? ch);
    return i < 0 ? ch : String.fromCharCode(0x0600 + i); // all of them before Arabic's letters' own numbers
  }).join("");

/**
 * How names compare in `lang`'s alphabet: Intl's collator; where Node has no Intl (Android's: nodejs-mobile is built
 * without ICU), by plainKey, which has Persian's order and is near enough for Russian's and English's.
 */
function collator(lang: string): { compare: (a: string, b: string) => number } {
  if (typeof Intl === "undefined" || typeof Intl.Collator !== "function") {
    return { compare: (a, b) => ((a = plainKey(a)), (b = plainKey(b)), a < b ? -1 : a > b ? 1 : 0) };
  }
  try {
    return new Intl.Collator(lang);
  } catch {
    return new Intl.Collator(); // a language this Node has no rules for: Unicode's own order, near enough for any
  }
}

/**
 * `list` in `by`'s order (LocSort), by `name` (the name shown, in `lang`'s alphabet), `here` as a look heard it
 * (ServerCheck.of). Ties go Firefox's way. Pure.
 */
export function sortLocations<C extends Country>(list: C[], by: LocSort, here: (c: C) => Here | null, name: (c: C) => string, lang = "en"): C[] {
  const col = collator(lang);
  const tier = (c: C) => (!c.locked && c.available ? 0 : c.locked ? 2 : 1); // free, none to use, paid (tui.ts order)
  const speed = (c: C) => {
    if (!c.available) return 4;
    const h = here(c);
    return h?.s === "ok" ? (h.ms ?? 1e6) / 1e7 : h?.s === "blocked" ? 3 : 2; // answered: under 1, the quicker the less
  };
  const named = new Map(list.map((c) => [c, name(c)]));
  return [...list].sort(
    (a, b) => (by === "speed" ? speed(a) - speed(b) : 0) || (by === "name" ? 0 : tier(a) - tier(b)) || col.compare(named.get(a)!, named.get(b)!),
  );
}

/** A look older than this is done again as the list is looked at (the window shown, the Locations opened, a key pressed). */
export const STALE_MS = 10 * 60_000;
// Looks at once: a blocked server is a silence, waited out (proxy.ts KNOCK_MS), so 34 servers take two or three of those
const EACH = 16;
// A location with more servers than this (its doors: serverlist.ts, the nearest place's two hundred) isn't looked at
// whole: its servers are knocked on, those that answered last time first, then those not asked yet, till this many
// answer or SAMPLE have been asked: the ones known to answer alone, where there are that many (a look is then three
// knocks), else MANY_EACH at once. A connect then picks among the ones that answer.
const ENOUGH = 3;
const MANY_EACH = 8;
const SAMPLE = 48;
// A location's server through the user's bridge (serverlist.ts withBridge) is looked at only once none of its own
// answers: each knock is a request of the Worker's day. So many at once; and when the first so many all fail, the
// bridge itself is what doesn't answer (its link's wrong, or its day's requests are spent), and the rest aren't asked.
const BRIDGE_EACH = 6;
// The hub's proxies (serverlist.ts withHub), only once none of the location's own, nor its bridge's, answers: so many
// at once, till ENOUGH answer
const HUB_EACH = 6;
// A server's time heard again within this of the one it's shown with (or a tenth of it, for the far ones) stays as
// shown: the Fastest sort doesn't swap two rows over a few ms between looks, and the list says what it's sorted by.
const STEADY_MS = 25;

type Heard = { ok: boolean; ms?: number };
/** A server as the book knows it: its name and port, a door's address, its bridge where it's reached through one, and whether it's a hub proxy (serverlist.ts). */
type Named = Pick<Server, "hostname" | "port" | "at" | "via" | "hub">;
/**
 * A server's key in the book: its name and port (one name could serve on two); a door's, its address and port; through
 * a bridge, another than as it is; a hub proxy's, its own.
 */
const id = (s: Named) => `${s.via ? "bridge " : s.hub ? "hub " : ""}${s.at ?? s.hostname}:${s.port}`;
/**
 * A location's servers that come after its own (serverlist.ts tierOf): through the bridge, the hub's proxies, and those
 * through the bridge; looked at in turn, once none before answers.
 */
type After = { code: string; own: Server[]; through: Server[]; hubs: Server[]; hubsVia: Server[] };
/** The time to show for a server heard in `ms`, as it was heard before (`was`): the old one, if this isn't far from it. Pure. */
const steady = (was: Heard | undefined, ms: number) =>
  was?.ok && was.ms !== undefined && Math.abs(ms - was.ms) < Math.max(STEADY_MS, was.ms / 10) ? was.ms : ms;

/** The servers' looks and what they heard, on this network (forget: another's). */
export class ServerCheck {
  #heard = new Map<string, Heard>(); // by the server's id
  #looking = new Set<string>();
  #round: Promise<void> | null = null;
  #stop: AbortController | null = null; // the look under way's: again() and forget() close its knocks' connections
  #gen = 0; // forget(): what a look under way hears is the old network's
  #at = 0; // when the last look ended; 0: none on this network
  #done = 0; // the look's locations it has its word on (HereSummary)
  #total = 0; // and all of them
  #told = ""; // the last look's log line: one that heard the same isn't logged
  #asks = 0; // knocks so far, numbered
  #asked = new Map<string, number>(); // by the server's id, the number of its last knock: of a location's many, the longest unasked go first
  readonly #wake = new Set<() => void>(); // what waits for a look to hear a server answer (quickest)
  readonly #changed: () => void;
  readonly #knock: (s: Server, signal?: AbortSignal) => Promise<number | null | undefined>;
  readonly #online: () => Promise<boolean>;

  /**
   * `changed`: what of() and summary() say has changed. `knock`: the look at a server (knockServer); its `signal`, the
   * look stopped (again, forget): its connection closed at once. `online`: whether the network reaches the world, when
   * no server answered (a network that's down isn't every server blocked); it can't be told in global mode, where the
   * VPN in use says it does.
   */
  constructor(
    changed: () => void,
    knock: (s: Server, signal?: AbortSignal) => Promise<number | null | undefined> = (s, signal) => knockServer(s, undefined, signal),
    online: () => Promise<boolean> = async () => ((r) => r === "online" || r === null)(await reach()),
  ) {
    this.#changed = changed;
    this.#knock = knock;
    this.#online = online;
  }

  /**
   * Looks at `countries`' servers, each name once, if the last look is older than STALE_MS (`force`: anyway); one look
   * at a time. A location with many servers (more than ENOUGH) is looked at till ENOUGH of them answer (#few); its
   * server through a bridge, only once none of its own has (BRIDGE_EACH); its hub proxies, only once none of those has
   * either (HUB_EACH).
   */
  look(countries: Country[], force = false): Promise<void> {
    if (this.#round) return this.#round;
    if (!force && this.#at && Date.now() - this.#at < STALE_MS) return Promise.resolve();
    const codes = new Map<string, string>();
    const ones: Server[] = [];
    const many: Server[][] = [];
    const bridged: After[] = [];
    for (const c of countries) {
      const all = c.servers.filter((s) => !s.quarantined && !codes.has(id(s)) && !!codes.set(id(s), c.code)); // each name once
      const own = all.filter((s) => !tierOf(s));
      if (own.length > ENOUGH) many.push(own);
      else ones.push(...own);
      if (own.length < all.length) bridged.push({ code: c.code, own: c.servers.filter((s) => !s.quarantined && !tierOf(s)), through: all.filter((s) => s.via && !s.hub), hubs: all.filter((s) => s.hub && !s.via), hubsVia: all.filter((s) => s.hub && s.via) });
    }
    if (!codes.size) return Promise.resolve();
    const stop = (this.#stop = new AbortController());
    const round: Promise<void> = this.#run(ones, many, codes, bridged, stop.signal).finally(() => {
      if (this.#round === round) (this.#round = null), (this.#stop = null);
      this.#changed();
    });
    return (this.#round = round);
  }

  /**
   * The Locations' refresh button: the look under way, if one is, stopped, its knocks' connections closed; all that was
   * heard of the servers put away (each location "checking…" again, none timed, the head's count from 0), and a look
   * at every one of them now, from the start, as the first one was. A connect's own knocks (sure) aren't stopped.
   */
  again(countries: Country[]): Promise<void> {
    this.#stop?.abort();
    this.#round = this.#stop = null;
    this.#heard.clear();
    this.#asked.clear(); // a location's many: knocked on in the list's order, as at first, not the last look's
    this.#looking.clear();
    this.#at = 0;
    this.#changed();
    return this.look(countries, true);
  }

  /** Till no look is under way: past one stopped for another (again), to that one's end. */
  async #idle(): Promise<void> {
    for (let r; (r = this.#round); ) await r;
  }

  /**
   * A location's many servers in the order they're knocked on: those that answered last time, then those never asked,
   * then the silent ones, the longest unasked first; within each, as the list has them (by chance: serverlist.ts).
   */
  #few(servers: Server[]): Server[] {
    // one through a bridge, not known to answer: after every one of the location's own; a hub proxy, after that (tierOf)
    const rank = (s: Server) => (this.#heard.get(id(s))?.ok ? tierOf(s) - 3 : tierOf(s) * 1e15 + (this.#asked.get(id(s)) ?? 0));
    return servers.map((s, i) => [rank(s), i, s] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , s]) => s);
  }

  async #run(ones: Server[], many: Server[][], codes: Map<string, string>, bridged: After[], signal: AbortSignal): Promise<void> {
    const gen = this.#gen;
    const stale = () => gen !== this.#gen || signal.aborted; // another network (forget), or stopped for a look from the start (again)
    const silent: string[] = []; // not said till a server's answered, or the network's looked at: it may be down
    let answered = false;
    let cantTell = false;
    const groups = many.map((g) => this.#few(g));
    // the head's count, by location: one's said once one of its servers answers; else once all of its few are heard
    // silent (left), its many's sample's over (few), or, with a bridge, its server through that's heard (or not asked)
    const over = new Set<string>();
    const settle = (code: string | undefined) => code !== undefined && !over.has(code) && (over.add(code), (this.#done = over.size));
    const left = new Map<string, number>(); // by location: its few not heard yet
    for (const s of ones) left.set(codes.get(id(s))!, (left.get(codes.get(id(s))!) ?? 0) + 1);
    const later = new Set(bridged.map((b) => b.code)); // their own's silence isn't the end of them: the bridge (or the hub) is asked after
    this.#done = 0;
    this.#total = new Set(codes.values()).size;
    for (const s of ones) this.#looking.add(id(s));
    for (const g of groups) for (const s of g.slice(0, ENOUGH)) this.#looking.add(id(s));
    this.#changed();
    // what's heard, said: a server's no longer being looked at
    const said = (name: string, h: Heard | null) => {
      this.#looking.delete(name);
      if (h) this.#heard.set(name, h);
      else this.#heard.delete(name);
    };
    /** A knock on `s`; true when it answered. */
    const one = async (s: Server): Promise<boolean> => {
      this.#asked.set(id(s), ++this.#asks);
      let ms = await this.#knock(s, signal).catch(() => null);
      // one that answered before, silent now: looked at once more before it's said to be blocked (a few packets lost)
      if (ms === null && !stale() && this.#heard.get(id(s))?.ok) ms = await this.#knock(s, signal).catch(() => null);
      if (stale()) return false;
      if (ms === undefined) return (cantTell = true), this.#looking.delete(id(s)), false;
      const code = codes.get(id(s));
      if (ms !== null || s.via) settle(code); // through the bridge: the last word on it, either way
      else if (code !== undefined && left.has(code)) {
        const n = left.get(code)! - 1;
        left.set(code, n);
        if (!n && !later.has(code)) settle(code);
      }
      if (ms === null) silent.push(id(s)); // still "checking" meanwhile
      else (answered = true), said(id(s), { ok: true, ms: steady(this.#heard.get(id(s)), ms) });
      if (answered) for (const name of silent.splice(0)) said(name, { ok: false });
      this.#changed();
      if (ms !== null) for (const wake of this.#wake) wake();
      return ms !== null;
    };
    const going = () => !cantTell && !stale();
    const queue = [...ones];
    /** A location's many (in #few's order): knocked on till ENOUGH answer, or SAMPLE are asked; none of those answering, the rest are taken as silent too. */
    const few = async (group: Server[]) => {
      const code = codes.get(id(group[0]));
      let ok = 0, asked = 0;
      const ask = async (s: Server) => {
        if (++asked > ENOUGH) this.#looking.add(id(s));
        if (await one(s)) ok++;
      };
      // ENOUGH known to answer: those alone first, and no more if they still do
      if (group.slice(0, ENOUGH).filter((s) => this.#heard.get(id(s))?.ok).length === ENOUGH) await Promise.all(group.splice(0, ENOUGH).map(ask));
      await Promise.all(
        Array.from({ length: Math.min(MANY_EACH, group.length) }, async () => {
          for (let s; going() && ok < ENOUGH && asked < SAMPLE && (s = group.shift()); ) await ask(s);
        }),
      );
      if (!going()) return;
      // the ones not asked: as they were, where one answers (a connect picks that one); where none does, silent as the sample
      if (!ok) for (const s of group) if (!this.#heard.get(id(s))?.ok) silent.push(id(s));
      if (code !== undefined && !later.has(code)) settle(code), this.#changed();
    };
    await Promise.all([
      ...Array.from({ length: Math.min(EACH, queue.length) }, async () => {
        for (let s; going() && (s = queue.shift()); ) await one(s);
      }),
      ...groups.map(few),
    ]);
    if (stale()) return;
    for (const s of [...queue, ...groups.flat()]) this.#looking.delete(id(s));
    // can't tell now: as it was, and looked at again on the next ask
    if (cantTell) return void silent.forEach((name) => this.#looking.delete(name));
    // the locations none of whose own servers answered: their server through the bridge, BRIDGE_EACH at once. The
    // first so many all failing, it's the bridge that doesn't answer: the rest aren't asked, and are silent as those
    const across = bridged.filter((b) => !b.own.some((s) => this.#heard.get(id(s))?.ok)).flatMap((b) => b.through);
    if (across.length && (answered || (await this.#online()))) {
      if (stale()) return;
      let ok = 0, asked = 0;
      for (const s of across) this.#looking.add(id(s));
      this.#changed();
      await Promise.all(
        Array.from({ length: Math.min(BRIDGE_EACH, across.length) }, async () => {
          for (let s; going() && (ok > 0 || asked < BRIDGE_EACH) && (s = across.shift()); ) {
            asked++;
            if (await one(s)) ok++;
          }
        }),
      );
      if (stale()) return;
      for (const s of across) this.#looking.delete(id(s)), this.#heard.get(id(s))?.ok || silent.push(id(s));
      if (cantTell) return void silent.forEach((name) => this.#looking.delete(name));
    }
    // the locations none of whose own servers, nor their bridge's, answered: their hub proxies, HUB_EACH at once, till
    // ENOUGH answer; the rest, not asked, as they were where one answers, else silent as those asked
    const hubs = bridged.filter((b) => ![...b.own, ...b.through].some((s) => this.#heard.get(id(s))?.ok)).flatMap((b) => b.hubs);
    if (hubs.length && (answered || (await this.#online()))) {
      if (stale()) return;
      let ok = 0;
      for (const s of hubs) this.#looking.add(id(s));
      this.#changed();
      await Promise.all(
        Array.from({ length: Math.min(HUB_EACH, hubs.length) }, async () => {
          for (let s; going() && ok < ENOUGH && (s = hubs.shift()); ) if (await one(s)) ok++;
        }),
      );
      if (stale()) return;
      for (const s of hubs) this.#looking.delete(id(s)), ok || this.#heard.get(id(s))?.ok || silent.push(id(s));
      if (cantTell) return void silent.forEach((name) => this.#looking.delete(name));
    }
    // the locations none of whose hub proxies answered either: those through the bridge, as the bridge's own (BRIDGE_EACH
    // at once; the first so many failing, the bridge is what doesn't answer), till ENOUGH answer
    const hubsVia = bridged.filter((b) => ![...b.own, ...b.through, ...b.hubs].some((s) => this.#heard.get(id(s))?.ok)).flatMap((b) => b.hubsVia);
    if (hubsVia.length && (answered || (await this.#online()))) {
      if (stale()) return;
      let ok = 0, asked = 0;
      for (const s of hubsVia) this.#looking.add(id(s));
      this.#changed();
      await Promise.all(
        Array.from({ length: Math.min(BRIDGE_EACH, hubsVia.length) }, async () => {
          for (let s; going() && ok < ENOUGH && (ok > 0 || asked < BRIDGE_EACH) && (s = hubsVia.shift()); ) {
            asked++;
            if (await one(s)) ok++;
          }
        }),
      );
      if (stale()) return;
      for (const s of hubsVia) this.#looking.delete(id(s)), ok || this.#heard.get(id(s))?.ok || silent.push(id(s));
      if (cantTell) return void silent.forEach((name) => this.#looking.delete(name));
    }
    // the bridged ones' word: their own answered, or the bridge or the hub did or didn't (the rest, not asked, silent as those)
    if (bridged.length) bridged.forEach((b) => settle(b.code)), this.#changed();
    if (silent.length) {
      const online = await this.#online();
      if (stale()) return;
      // the network's down: nothing's known of the servers, and they're looked at again on the next ask
      for (const name of silent) said(name, online ? { ok: false } : null);
      if (!online) return;
    }
    this.#at = Date.now();
    this.#log(codes);
  }

  /**
   * Before a connect to `c`: where it has several servers and none is known to answer here (no look's heard one yet: a
   * start that connects at once), they're knocked on now, EACH at once in #few's order, till one answers, so that the
   * connect picks that one, where a pick by chance among the nearest place's two hundred would mostly be one this
   * network drops: SAMPLE of them (its server through the bridge after its own), and its hub proxies only once none of
   * those answers. Those silent meanwhile are said so once one's answered (the network's up). A location with one
   * server is left to the connect's own check; `signal` stops the wait.
   */
  async sure(c: Country, signal?: AbortSignal): Promise<void> {
    const usable = c.servers.filter((s) => !s.quarantined);
    if (usable.length < 2 || usable.some((s) => this.#heard.get(id(s))?.ok)) return;
    const gen = this.#gen;
    const silent: string[] = [];
    let found = false, cantTell = false;
    // Firefox VPN's own and through the bridge, then the hub's proxies, then those through the bridge (tierOf)
    for (const some of [usable.filter((s) => tierOf(s) < 2), usable.filter((s) => tierOf(s) === 2), usable.filter((s) => tierOf(s) === 3)]) {
      const queue = this.#few(some).slice(0, SAMPLE);
      let hear = () => {};
      const first = new Promise<void>((resolve) => (hear = resolve)); // one's answered: the silent ones' knocks aren't waited out
      const all = Promise.all(
        Array.from({ length: Math.min(EACH, queue.length) }, async () => {
          for (let s; !found && !cantTell && !signal?.aborted && gen === this.#gen && (s = queue.shift()); ) {
            this.#asked.set(id(s), ++this.#asks);
            const ms = await this.#knock(s).catch(() => null);
            if (gen !== this.#gen) return;
            if (ms === undefined) cantTell = true;
            else if (ms === null) silent.push(id(s));
            else (found = true), this.#heard.set(id(s), { ok: true, ms }), hear(); // one after the first too: a pick prefers its own to the bridged one
          }
        }),
      );
      await Promise.race([all, first]);
      if (found || cantTell || signal?.aborted || gen !== this.#gen) break;
    }
    if (gen !== this.#gen || !found) return;
    for (const name of silent) if (!this.#heard.get(name)?.ok) this.#heard.set(name, { ok: false });
    this.#changed();
    for (const wake of this.#wake) wake();
  }

  /** A look that heard otherwise than the last one is logged: which locations answer, by code. */
  #log(codes: Map<string, string>): void {
    const of = new Set(codes.values());
    const ok = [...new Set([...this.#heard].filter(([name, h]) => h.ok && codes.has(name)).map(([name]) => codes.get(name)!))].sort();
    const line =
      ok.length === of.size ? `servers: all ${of.size} locations answer on this network`
      : !ok.length ? `servers: none of the ${of.size} locations answer on this network: it blocks them`
      : `servers: ${ok.length} of ${of.size} locations answer on this network (${ok.join(" ")}); it blocks the rest`;
    if (line !== this.#told) log((this.#told = line));
  }

  /** What a connect found of `server` (its check, proxy.ts checkVpn), or a look at the one in use (trouble): it answered (`ok`), or didn't. */
  heard(server: Named, ok: boolean): void {
    const was = this.#heard.get(id(server));
    this.#heard.set(id(server), ok ? { ok, ms: was?.ok ? was.ms : undefined } : { ok });
    this.#changed();
  }

  /** Whether `server` answers here; undefined: not known. */
  answers(server: Named): boolean | undefined {
    return this.#heard.get(id(server))?.ok;
  }

  /** Another network: what was heard was the last one's. */
  forget(): void {
    this.#gen++;
    this.#stop?.abort(); // its knocks' connections closed: what they'd hear is the old network's
    this.#stop = null;
    this.#heard.clear();
    this.#asked.clear();
    this.#looking.clear();
    this.#round = null;
    this.#at = 0;
    this.#told = "";
    this.#changed();
  }

  /** `c` as heard here: ok, blocked or checking; null when not known (not looked at yet, or it has no servers). */
  of(c: Country): Here | null {
    const usable = c.servers.filter((s) => !s.quarantined);
    let ms: number | undefined;
    let tier = Infinity; // the first tier (serverlist.ts tierOf) one of whose servers answers: its time's what's said
    let heard = 0;
    let looking = false;
    for (const s of usable) {
      const h = this.#heard.get(id(s));
      if (h) heard++;
      if (h?.ok && tierOf(s) < tier) (tier = tierOf(s)), (ms = undefined);
      if (h?.ok && tierOf(s) === tier && h.ms !== undefined) ms = Math.min(ms ?? Infinity, h.ms);
      if (this.#looking.has(id(s))) looking = true;
    }
    if (tier < Infinity) return { s: "ok", ...(ms !== undefined && { ms }), ...(tier % 2 === 1 && { bridge: true as const }), ...(tier >= 2 && { hub: true as const }) };
    if (usable.length && heard === usable.length) return { s: "blocked" };
    return looking ? { s: "checking" } : null;
  }

  /** The Locations' head (HereSummary); null before any look, and while none is under way. */
  summary(countries: Country[]): HereSummary | null {
    if (!this.#round && !this.#at) return null;
    const ok = countries.filter((c) => this.of(c)?.s === "ok").length;
    const of = countries.filter((c) => c.servers.some((s) => !s.quarantined)).length;
    return { checking: !!this.#round, done: this.#done, total: this.#total, looked: !!this.#at, ok, of, at: this.#at || null };
  }

  /**
   * The quickest location that answers here, other than those in `but`: what a connect to a blocked one suggests. One
   * only a hub proxy answers for (hub.ts), after every one Firefox VPN's servers answer for.
   */
  best(countries: Country[], ...but: (Country | null | undefined)[]): Country | null {
    const not = new Set(but.map((c) => c?.code));
    let best: Country | null = null;
    let bestMs = Infinity;
    for (const c of countries) {
      const h = this.of(c);
      if (not.has(c.code) || h?.s !== "ok") continue;
      const ms = (h.ms ?? 1e9) + (h.hub ? 1e12 : 0); // answered at a connect, not timed: after the timed ones
      if (ms < bestMs) (best = c), (bestMs = ms);
    }
    return best;
  }

  /**
   * "Fastest here"'s pick (FASTEST_CODE), other than those in `but` (tried, and blocked): the quickest that answers as
   * last heard, if any did (and looked at again, if that's old); else the first a look hears, the one under way or one
   * now, it being the quickest of those looked at; null once the look's ended with none. `signal` stops the wait.
   */
  async quickest(countries: Country[], but: Country[] = [], signal?: AbortSignal): Promise<Country | null> {
    const known = this.best(countries, ...but);
    if (known) return void this.look(countries), known;
    // none heard: looked at now (or the look under way waited for, and one from the start that took its place: again)
    const round = this.look(countries, true).then(() => this.#idle()).catch(() => {});
    return new Promise<Country | null>((resolve, reject) => {
      const done = (c: Country | null) => {
        this.#wake.delete(hear);
        signal?.removeEventListener("abort", stop);
        resolve(c);
      };
      const hear = () => {
        const c = this.best(countries, ...but);
        if (c) done(c);
      };
      const stop = () => {
        this.#wake.delete(hear);
        reject(signal!.reason);
      };
      if (signal?.aborted) return stop();
      this.#wake.add(hear);
      signal?.addEventListener("abort", stop, { once: true });
      void round.then(() => this.#wake.has(hear) && done(this.best(countries, ...but)));
    });
  }

  /**
   * The VPN's connections fail through `server`, `country`'s, while the network's fine (proxy.ts onServerTrouble): it's
   * looked at once more, and if it's silent, every server (a look, now). "fine": it answers, and the trouble's elsewhere;
   * "server": another of `country`'s does; "blocked": none of its do, `to` the quickest location that does, if one does.
   * Null when that can't be told now (global mode's tun going up or down, or the network's gone meanwhile).
   */
  async trouble(countries: Country[], country: Country, server: Server): Promise<Trouble | null> {
    const ms = await this.#knock(server).catch(() => null);
    if (ms === undefined) return null;
    if (ms !== null) return this.heard(server, true), { kind: "fine" };
    this.heard(server, false);
    await this.look(countries, true);
    await this.#idle(); // stopped for a look from the start (again): what that one hears
    if (this.answers(server)) return { kind: "fine" }; // the look heard it after all: a moment's loss
    const now = this.of(country);
    if (!now || now.s === "checking") return null; // the look found the network down, or couldn't tell: nothing's known
    if (now.s === "ok") return { kind: "server" };
    return { kind: "blocked", to: this.best(countries, country) };
  }
}
