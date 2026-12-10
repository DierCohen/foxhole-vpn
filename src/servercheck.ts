// Which of Firefox VPN's servers answer on this network, looked at in the background, so the Locations say which are
// blocked here before one's picked. Where a network drops most of Fastly's addresses, a pick of a blocked one meant 12 s
// of waiting to be told so (proxy.ts checkVpn): in Iran one evening (2026-11-25) 27 of the 34 servers didn't answer, the
// same ones each time, while Firefox's own VPN worked, on one of the 7 that did. A look is a server's TLS handshake
// (proxy.ts knockServer): no pass, so Mozilla counts nothing, and a few KB each. The hub's proxies (hub.ts), "Fox Knocks
// Hub"'s last servers, are looked at the same way, but only once none of Firefox VPN's for it answers.
// A look goes in this order, each step only for what the ones before it didn't reach: the countries with this network's
// own internet, then through the user's bridge (bridge.ts); then "Fox Knocks Hub", the same two ways.
import { tierOf, HUB_CODE, type Country, type Server } from "./serverlist.js";
import { knockServer, reach } from "./proxy.js";
import { log } from "./log.js";

/**
 * A location as heard here (ServerCheck.of): "ok" (its quickest server's ms, when a look timed it; `bridge`, only its
 * server through the user's bridge answers; `hub`, only a hub proxy; both, only a hub proxy through the bridge),
 * "blocked" (none of its servers answered), "checking" (being looked at, not heard yet).
 */
export type Here = { s: "ok"; ms?: number; bridge?: true; hub?: true } | { s: "blocked" } | { s: "checking" };

/**
 * What the Locations' head says (ServerCheck.summary): a look under way, `done` of `total` heard so far, whether they
 * answered or not, of the step it's at (LookStep), counted from 0 at each; once one's ended (`looked`), how many of the `of` locations answer (`ok`), and
 * when it ended (`at`, ms since 1970: "3 min ago").
 */
export interface HereSummary {
  checking: boolean;
  done: number;
  total: number;
  /** The step the look under way is at, after its first (LookStep). */
  step?: LookStep;
  looked: boolean;
  ok: number;
  of: number;
  at: number | null;
}

/**
 * A look's steps after the first, which is the countries with this network's own internet, counted of all the locations
 * ("Fox Knocks Hub", the last, is still to come): "bridge", those it didn't reach being tried through the user's bridge (the head's `done` in Cloudflare's orange meanwhile);
 * "hub", "Fox Knocks Hub", the last, counted by its addresses, which are many; then its own "bridge".
 */
export type LookStep = "bridge" | "hub";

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
// Looks at once: a blocked server is a silence, waited out (proxy.ts KNOCK_MS)
const EACH = 32;
// And no two begun within this: begun all at once, they'd all be silent at once, the head's count still till then, and
// then at its end. So spread, each is heard by itself, and the count goes up one by one. Not after one that answers, as
// where nothing's blocked, nor before one that answered last time, nor while "Fastest here" waits for the quickest (quickest)
const PACE_MS = 100;
// A step's last count stays this long before the next's begins from 0, to be seen
const SEEN_MS = 400;
// A location with more servers than this (its doors: serverlist.ts, the nearest place's two hundred) isn't looked at
// whole: its servers are knocked on, those that answered last time first, then those not asked yet, till this many
// answer or SAMPLE have been asked: the ones known to answer alone, where there are that many (a look is then three
// knocks). A connect then picks among the ones that answer. So are the hub's proxies (serverlist.ts withHub): there
// are hundreds.
const ENOUGH = 3;
const SAMPLE = 48;
// A location's server through the user's bridge (serverlist.ts withBridge) is looked at only once none of its own
// answers: each knock is a request of the Worker's day. So many at once; and when the first so many all fail, the
// bridge itself is what doesn't answer (its link's wrong, or its day's requests are spent), and the rest aren't asked.
const BRIDGE_EACH = 6;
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
 * A location's servers, where it has some that come after its own (serverlist.ts tierOf): its own; the hub's proxies;
 * its own through the bridge; and the hub's proxies through it. Looked at in that order, each once none before answers.
 */
type After = { code: string; own: Server[]; hubs: Server[]; through: Server[]; hubsVia: Server[] };
/**
 * A look's part: the countries, or "Fox Knocks Hub" alone (`hub`), after them. Its locations' own servers: `ones`, those
 * of the locations with a few; `many`, a list for each with more than ENOUGH; and `after`, the locations with others.
 */
type Part = { hub: boolean; ones: Server[]; many: Server[][]; after: After[] };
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
  readonly #knew = new Set<string>(); // the servers that have answered on this network: a look's first (again's too, which puts what was heard away)
  #at = 0; // when the last look ended; 0: none on this network
  #of = new Set<string>(); // the locations the last look, or the one under way, is of: their codes
  #done = 0; // how many the step the look's at has heard (HereSummary)
  #total = 0; // and of how many
  // the step the look's at (LookStep); and whether the countries' own servers are still being heard, which "Fastest
  // here" waits for before one through the bridge (quickest)
  #now: { step: LookStep | null; own: boolean } = { step: null, own: false };
  #told = ""; // the last look's log line: one that heard the same isn't logged
  #asks = 0; // knocks so far, numbered
  #asked = new Map<string, number>(); // by the server's id, the number of its last knock: of a location's many, the longest unasked go first
  readonly #wake = new Set<() => void>(); // what waits for a look to hear a server answer (quickest)
  readonly #changed: () => void;
  readonly #knock: (s: Server, signal?: AbortSignal) => Promise<number | null | undefined>;
  readonly #online: () => Promise<boolean>;
  readonly #pace: number;

  /**
   * `changed`: what of() and summary() say has changed. `knock`: the look at a server (knockServer); its `signal`, the
   * look stopped (again, forget): its connection closed at once. `online`: whether the network reaches the world, when
   * no server answered (a network that's down isn't every server blocked); it can't be told in global mode, where the
   * VPN in use says it does. `pace`: a look's knocks' spacing (PACE_MS); none, with a knock of a test's own.
   */
  constructor(
    changed: () => void,
    knock?: (s: Server, signal?: AbortSignal) => Promise<number | null | undefined>,
    online: () => Promise<boolean> = async () => ((r) => r === "online" || r === null)(await reach()),
    pace = knock ? 0 : PACE_MS,
  ) {
    this.#changed = changed;
    this.#knock = knock ?? ((s, signal) => knockServer(s, undefined, signal));
    this.#online = online;
    this.#pace = pace;
  }

  /**
   * Looks at `countries`' servers, each name once, if the last look is older than STALE_MS or wasn't of them all
   * (`force`: anyway); one look at a time, one of fewer locations (signed out: "Fox Knocks Hub" alone) followed by the
   * one of them all. The countries first, then "Fox Knocks Hub" (#run).
   */
  look(countries: Country[], force = false): Promise<void> {
    const usable = (c: Country) => c.servers.filter((s) => !s.quarantined);
    const known = countries.every((c) => !usable(c).length || this.#of.has(c.code)); // of the last look, or the one under way
    if (this.#round) return known ? this.#round : this.#round.then(() => this.look(countries, force));
    if (known && !force && this.#at && Date.now() - this.#at < STALE_MS) return Promise.resolve();
    const codes = new Map<string, string>();
    const parts: Part[] = [];
    for (const hub of [false, true]) {
      const part: Part = { hub, ones: [], many: [], after: [] };
      for (const c of countries.filter((c) => (c.code === HUB_CODE) === hub)) {
        const all = usable(c).filter((s) => !codes.has(id(s)) && !!codes.set(id(s), c.code)); // each name once
        const own = all.filter((s) => !tierOf(s));
        if (own.length > ENOUGH) part.many.push(own);
        else part.ones.push(...own);
        if (own.length < all.length) part.after.push({ code: c.code, own: usable(c).filter((s) => !tierOf(s)), hubs: all.filter((s) => s.hub && !s.via), through: all.filter((s) => s.via && !s.hub), hubsVia: all.filter((s) => s.hub && s.via) });
      }
      if (part.ones.length || part.many.length || part.after.length) parts.push(part);
    }
    if (!codes.size) return Promise.resolve();
    if (!known) this.#at = 0; // locations none has looked at: this one's the first of them
    this.#of = new Set(countries.map((c) => c.code));
    const stop = (this.#stop = new AbortController());
    const round: Promise<void> = this.#run(parts, codes, stop.signal).finally(() => {
      if (this.#round === round) (this.#round = null), (this.#stop = null);
      this.#changed();
    });
    this.#round = round;
    this.#changed(); // "checking…", its count from 0
    return round;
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
    // a hub proxy, not known to answer: after every one of the location's own; one through a bridge, after that (tierOf)
    const rank = (s: Server) => (this.#heard.get(id(s))?.ok ? tierOf(s) - 3 : tierOf(s) * 1e15 + (this.#asked.get(id(s)) ?? 0));
    return servers.map((s, i) => [rank(s), i, s] as const).sort((a, b) => a[0] - b[0] || a[1] - b[1]).map(([, , s]) => s);
  }

  /**
   * A look, a part at a time: the countries, then "Fox Knocks Hub". A part goes with this network's own internet first:
   * its locations' own servers, then, for those none of whose answered, the hub's proxies; then through the bridge, for
   * those still with none: their own servers, then the hub's proxies. Only "Fox Knocks Hub" has the hub's proxies.
   */
  async #run(parts: Part[], codes: Map<string, string>, signal: AbortSignal): Promise<void> {
    const gen = this.#gen;
    const stale = () => gen !== this.#gen || signal.aborted; // another network (forget), or stopped for a look from the start (again)
    let cantTell = false;
    const going = () => !cantTell && !stale();
    const open = new Set<string>(); // the servers that answered
    const silent: string[] = []; // those that didn't
    let told = 0; // how many of them have been said to be blocked
    let up = false; // the network's been looked at, and reaches the world
    const locations = new Set(codes.values()).size;
    this.#done = 0;
    this.#total = locations;
    this.#now = { step: null, own: true };
    const now = this.#now; // this look's: one stopped for another (again) leaves that one's alone
    // "checking", from the start to their turn: the few, the first of the many, and those to be tried through the bridge
    for (const p of parts) for (const s of [...p.ones, ...p.many.flatMap((g) => this.#few(g).slice(0, ENOUGH)), ...p.after.flatMap((a) => [...a.through, ...a.hubsVia])]) this.#looking.add(id(s));
    /** The head's count (HereSummary), from 0 at each step that has something to count. */
    const left = new Map<string, number>(); // the countries' own: by country, its servers not heard yet
    const begin = async (step: LookStep | null, total: number) => {
      if (total && this.#pace && this.#done && going()) await new Promise((r) => setTimeout(r, SEEN_MS));
      if (!total || !going()) return;
      (now.step = step), (this.#done = 0), (this.#total = total);
      this.#changed();
    };
    /** A server's heard: a country counts once, as one of its servers answers or the last of them doesn't; else, each server. */
    const count = (code: string, ok: boolean) => {
      const n = left.get(code);
      if (n === undefined) this.#done = Math.min(this.#done + 1, this.#total);
      else if (n && left.set(code, ok ? 0 : n - 1).get(code) === 0) this.#done++;
    };
    // what's heard, said: a server's no longer being looked at
    const said = (name: string, h: Heard | null) => {
      this.#looking.delete(name);
      if (h) this.#heard.set(name, h);
      else this.#heard.delete(name);
    };
    /** The silent ones said to be blocked, each as it's heard, once that can be told from a network that's down: one has answered, or it's up. */
    const blocked = () => {
      if (open.size || up) while (told < silent.length) said(silent[told++], { ok: false });
    };
    let asking: Promise<boolean> | null = null;
    /** Whether the network's up, looked at once for all who ask meanwhile, and again if it wasn't. */
    const online = (): Promise<boolean> =>
      (asking ??= this.#online().catch(() => false).then((ok) => {
        asking = null;
        if (ok && going()) (up = true), blocked(), this.#changed();
        return ok;
      }));
    /** A knock on `s`; true when it answered. */
    const one = async (s: Server): Promise<boolean> => {
      this.#asked.set(id(s), ++this.#asks);
      let ms = await this.#knock(s, signal).catch(() => null);
      // one that answered before, silent now: looked at once more before it's said to be blocked (a few packets lost)
      if (ms === null && !stale() && this.#heard.get(id(s))?.ok) ms = await this.#knock(s, signal).catch(() => null);
      if (stale()) return false;
      if (ms === undefined) return (cantTell = true), this.#looking.delete(id(s)), false;
      count(codes.get(id(s))!, ms !== null);
      if (ms === null) silent.push(id(s)); // still "checking" till it's said (blocked)
      else open.add(id(s)), this.#knew.add(id(s)), said(id(s), { ok: true, ms: steady(this.#heard.get(id(s)), ms) });
      blocked();
      if (told < silent.length) void online();
      this.#changed();
      if (ms !== null) for (const wake of this.#wake) wake();
      return ms !== null;
    };
    let free = 0; // when the next knock may begin (PACE_MS)
    /** A knock's turn to begin, as long as it `may`. */
    const turn = async (may: () => boolean) => {
      const at = Math.max(free, Date.now());
      free = at + this.#pace;
      for (let wait; may() && !this.#wake.size && (wait = at - Date.now()) > 0; ) await new Promise((r) => setTimeout(r, Math.min(wait, 50)));
    };
    /**
     * Knocks on `list`, `each` at once, till `enough` answer, `most` are asked, or the first `trial` have all been
     * silent; its `first` few, before the rest. The rest, not asked: as they were where one answers, else silent as
     * those asked.
     */
    const ask = async (list: Server[], each: number, { enough = Infinity, most = Infinity, trial = Infinity, first = 0 } = {}): Promise<{ ok: number; asked: number }> => {
      const queue = [...list];
      let ok = 0, asked = 0;
      if (!queue.length || !going()) return { ok, asked };
      for (const s of queue) this.#looking.add(id(s));
      this.#changed();
      await Promise.all(queue.splice(0, first).map(async (s) => (asked++, (await one(s)) && ok++)));
      const may = () => going() && ok < enough && asked < most && (ok > 0 || asked < trial) && queue.length > 0;
      let busy = 0;
      const start = (): Promise<unknown> => Promise.all(Array.from({ length: Math.min(each - busy, queue.length) }, work));
      const work = async () => {
        let more: Promise<unknown> | undefined;
        busy++;
        for (let answered = false; may(); ) {
          if (!answered && !this.#knew.has(id(queue[0]))) await turn(may);
          if (!may()) break;
          asked++;
          answered = await one(queue.shift()!);
          if (answered && !ok++) more = start(); // the trial's passed: so many at once again, for those it stopped
        }
        busy--;
        await more;
      };
      await start();
      if (!stale()) for (const s of queue) this.#looking.delete(id(s)), ok || this.#heard.get(id(s))?.ok || silent.push(id(s));
      return { ok, asked };
    };
    /** A location's many, or the hub's proxies (in #few's order): knocked on till ENOUGH answer, or SAMPLE are asked; the ones known to answer alone, first, where that's ENOUGH. */
    const few = (group: Server[]) =>
      ask(group, EACH, { enough: ENOUGH, most: SAMPLE, first: group.length >= ENOUGH && group.slice(0, ENOUGH).every((s) => this.#heard.get(id(s))?.ok) ? ENOUGH : 0 });
    let dead = false; // the bridge: the first so many through it all failed, and nothing more is asked of it
    /** Knocks on `list` through the bridge (ask); the first so many all failing, it's the bridge that doesn't answer. */
    const through = async (list: Server[], opts: { enough?: number; most?: number } = {}): Promise<void> => {
      if (!list.length || dead) return void (await ask(list, 0)); // silent too
      const { ok, asked } = await ask(list, BRIDGE_EACH, { trial: BRIDGE_EACH, ...opts });
      dead = !ok && asked >= BRIDGE_EACH;
    };
    /** What's next of a part's locations, those that none of `before` answered for. */
    const next = (part: Part, then: "hubs" | "through" | "hubsVia", ...before: ("own" | "hubs" | "through")[]) =>
      this.#few(part.after.filter((a) => !before.some((k) => a[k].some((s) => open.has(id(s))))).flatMap((a) => a[then]));
    const sample = (n: number) => Math.min(SAMPLE, n);
    const own = (p: Part) => p.ones.length + p.many.reduce((n, g) => n + sample(g.length), 0);
    let down = false;
    for (const part of parts) {
      // with this network's own internet
      if (part.hub) await begin("hub", own(part) + sample(part.after.reduce((n, a) => n + a.hubs.length, 0)));
      else {
        for (const g of [...part.many, ...part.ones.map((s) => [s])]) left.set(codes.get(id(g[0]))!, (left.get(codes.get(id(g[0]))!) ?? 0) + sample(g.length));
        if (left.size) await begin(null, locations);
      }
      await Promise.all([ask([...part.ones].sort((a, b) => +this.#knew.has(id(b)) - +this.#knew.has(id(a))), EACH), ...part.many.map((g) => few(this.#few(g)))]);
      left.clear();
      if (now.own && !stale()) {
        now.own = false;
        for (const wake of this.#wake) wake(); // "Fastest here" may have one through the bridge now
      }
      // nothing's answered, and the network's down: nothing more is asked
      if (going() && !open.size && !up && !(await online())) down = true;
      if (down) break;
      await few(next(part, "hubs", "own"));
      // through the bridge
      const across = next(part, "through", "own", "hubs");
      if (!dead) await begin("bridge", across.length + sample(next(part, "hubsVia", "own", "hubs").length));
      await through(across);
      await through(next(part, "hubsVia", "own", "hubs", "through"), { enough: ENOUGH, most: SAMPLE });
      if (!going()) break;
    }
    if (stale()) return;
    // can't tell now: as it was, and looked at again on the next ask
    if (cantTell) return this.#looking.clear();
    const lost = silent.length > 0 && !open.size && (down || !(await this.#online()));
    if (stale()) return;
    // the network's down: nothing's known of the servers, and they're looked at again on the next ask
    if (lost) {
      for (const name of silent) said(name, null);
      return this.#looking.clear();
    }
    up = true;
    blocked();
    this.#looking.clear();
    this.#done = this.#total = locations;
    this.#at = Date.now();
    this.#log(codes);
  }

  /**
   * Before a connect to `c`: where it has several servers and none is known to answer here (no look's heard one yet: a
   * start that connects at once), they're knocked on now, EACH at once in #few's order, till one answers, so that the
   * connect picks that one, where a pick by chance among the nearest place's two hundred would mostly be one this
   * network drops: SAMPLE of them (its server through the bridge after its own). "Fox Knocks Hub", in a look's order: its
   * own, then the hub's proxies, then those through the bridge, each only once none before answers. Those silent
   * meanwhile are said so once one's answered (the network's up). A location with one server is left to the connect's
   * own check; `signal` stops the wait.
   */
  async sure(c: Country, signal?: AbortSignal): Promise<void> {
    const usable = c.servers.filter((s) => !s.quarantined);
    if (usable.length < 2 || usable.some((s) => this.#heard.get(id(s))?.ok)) return;
    const gen = this.#gen;
    const silent: string[] = [];
    let found = false, cantTell = false;
    const hub = usable.some((s) => s.hub);
    for (const some of hub ? [usable.filter((s) => tierOf(s) === 0), usable.filter((s) => tierOf(s) === 1), usable.filter((s) => s.via)] : [usable]) {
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
    this.#now = { step: null, own: false };
    this.#stop?.abort(); // its knocks' connections closed: what they'd hear is the old network's
    this.#stop = null;
    this.#heard.clear();
    this.#knew.clear();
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
    if (tier < Infinity) return { s: "ok", ...(ms !== undefined && { ms }), ...(tier >= 2 && { bridge: true as const }), ...(tier % 2 === 1 && { hub: true as const }) };
    if (usable.length && heard === usable.length) return { s: "blocked" };
    return looking ? { s: "checking" } : null;
  }

  /** The Locations' head (HereSummary); null before any look, and while none is under way. */
  summary(countries: Country[]): HereSummary | null {
    if (!this.#round && !this.#at) return null;
    const ok = countries.filter((c) => this.of(c)?.s === "ok").length;
    const of = countries.filter((c) => c.servers.some((s) => !s.quarantined)).length;
    const step = this.#round && this.#now.step;
    return { checking: !!this.#round, done: this.#done, total: this.#total, ...(step && { step }), looked: !!this.#at, ok, of, at: this.#at || null };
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
   * now, it being the quickest of those looked at; null once the look's ended with none. One that answers only through
   * the bridge isn't the first while the locations' own servers are still being heard: one of those may answer, and
   * spends none of the Worker's day. `signal` stops the wait.
   */
  async quickest(countries: Country[], but: Country[] = [], signal?: AbortSignal): Promise<Country | null> {
    const first = () => {
      const through = this.#now.own ? countries.filter((c) => ((h) => h?.s === "ok" && h.bridge)(this.of(c))) : [];
      return this.best(countries, ...but, ...through);
    };
    const known = this.#at ? this.best(countries, ...but) : first(); // as a whole look heard it, or the first one so far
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
        const c = first();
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
   * looked at once more, and again if it's silent (a few packets lost: a location with many servers has its look ended
   * by others' answers, and this one's not asked), and then every server (a look, now). "fine": it answers, and the trouble's elsewhere;
   * "server": another of `country`'s does; "blocked": none of its do, `to` the quickest location that does, if one does.
   * Null when that can't be told now (global mode's tun going up or down, or the network's gone meanwhile).
   */
  async trouble(countries: Country[], country: Country, server: Server): Promise<Trouble | null> {
    let ms = await this.#knock(server).catch(() => null);
    if (ms === null) ms = await this.#knock(server).catch(() => null);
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
