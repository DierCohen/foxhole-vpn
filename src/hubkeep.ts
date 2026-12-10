// Fox Knocks Hub's proxies (hub.ts), as one's picked and while it's in use. They're free ones, so one may take its TLS
// handshake and carry nothing, stop hours in, or come out at an address that Google takes for Iran's. So:
// - a connect's pick is looked through first, and one that carries nothing gives way to another (HubTries);
// - and so does one that Google refuses (proxy.ts googleTakes), unless there's no better;
// - the one in use failing (proxy.ts onServerTrouble) is asked for a page a few times, and only where none comes is
//   it left, for another that carries one, of its own country first (HubKeeper). That's said each time, as where it
//   comes out changes. One handshake lost isn't reason enough: it had them moved about, hours in, with no word of it.
import { checkVpn, googleTakes, netState, VpnCheckError } from "./proxy.js";
import { tierOf, type Country, type Server } from "./serverlist.js";
import type { Connection } from "./connection.js";
import { log } from "./log.js";

/** What's said of them, by a notification: `t`, the language's tag (gui/renderer/fa.js foxholeWords; the terminal's, English); `place`: where it comes out now. */
export function hubNote(what: "moved" | "lost" | "back", place: string | null = null, t: (s: TemplateStringsArray, ...v: unknown[]) => string = String.raw): { title: string; body: string } {
  if (what === "lost") return { title: t`Fox Knocks Hub lost its connection`, body: t`None of its proxies works right now: Foxhole keeps looking for one that does.` };
  if (what === "back") return { title: t`Fox Knocks Hub works again`, body: t`Its proxy carries the internet again.` };
  return { title: t`Fox Knocks Hub moved to another proxy`, body: place ? t`The last one stopped working. Your new location: ${place}.` : t`The last one stopped working.` };
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
const at = (s: Server): string => `${s.hostname}:${s.port}`;
/** A hub proxy, by the way it's reached: blocked as it is, it may answer through the bridge. */
const id = (s: Server): string => `${s.via ? "bridge " : ""}${at(s)}`;
/** A hub proxy, for the log. */
const named = (s: Server): string => `${at(s)}${s.hub?.place ? ` (${s.hub.place})` : ""}`;

// What's been found of them, till when: those that carried nothing (by id), and those Google refuses (by their address,
// whichever way they're reached). Picked last meanwhile
const DEAD_MS = 10 * 60_000;
const REFUSED_MS = 6 * 3600_000;
const dead = new Map<string, number>();
const refused = new Map<string, number>();
const isDead = (s: Server): boolean => (dead.get(id(s)) ?? 0) > Date.now();
const isRefused = (s: Server): boolean => (refused.get(at(s)) ?? 0) > Date.now();

/** Forgets what's been found of them (a test's). */
export function forgetHub(): void {
  dead.clear();
  refused.clear();
}

/** A hub proxy carries, but Google refuses its address: another is tried (HubTries.again). */
export class GoogleRefuses extends Error {}

/** How many of them a connect tries before it gives up, and how many Google refuses before one of those does. */
const TRIES = 8;
const REFUSALS = 3;
/** How long a connect waits for Google's answer, once the page through it has come. */
const GOOGLE_MS = 4000;

/**
 * One connect's tries among the hub's proxies (the window's and the phone's controller.js, tui.ts, cli.ts): `check`, the
 * look through the one picked, in checkVpn's place; and where it fails, `again`, whether there's another to try: `next`,
 * or where that's null, the connect's usual pick. `from`: the one in use, which carries nothing any more (HubKeeper): the
 * first is another of its country's, if there's one.
 */
export class HubTries {
  next: Server | null = null;
  readonly #heard: (s: Server) => boolean | undefined;
  readonly #from: Server | null;
  #tier: number | null = null; // the first one's: the others are reached as it is (serverlist.ts tierOf)
  readonly #tried = new Set<string>();
  readonly #died: string[] = []; // those found dead by this one
  #last: Server | null = null; // the one looked through last
  #spare: Server | null = null; // the first that carries but Google refuses: the last resort
  #spent = false; // taken
  #usual = false; // a move's last resort: the usual pick, of the location's other servers
  #refusals = 0;

  /** `heard`: whether a server answers here (servercheck.ts answers). `country`: the location `from` is of. */
  constructor(heard: (s: Server) => boolean | undefined, from: Server | null = null, country: Country | null = null) {
    this.#heard = heard;
    this.#from = from?.hub ? from : null;
    if (!this.#from || !country) return;
    this.#tier = tierOf(this.#from);
    this.#tried.add(id(this.#from));
    this.#die(this.#from);
    this.next = this.#pick(country);
  }

  /** Whether `s` answers here, for the usual pick (pickServer): not one found dead. */
  readonly answers = (s: Server): boolean | undefined => (s.hub && isDead(s) ? false : this.#heard(s));

  #die(s: Server): void {
    dead.set(id(s), Date.now() + DEAD_MS);
    this.#died.push(id(s));
  }

  /** The next to try: not one that's silent here; nor one found dead lately, or that Google refuses, if there's another; of the country it's moving from, then known to answer. */
  #pick(country: Country): Server | null {
    const near = this.#from?.hub?.country;
    const rank = (s: Server) => (isDead(s) ? 8 : 0) + (isRefused(s) ? 4 : 0) + (near && s.hub?.country !== near ? 2 : 0) + (this.#heard(s) ? 0 : 1);
    const left = country.servers.filter((s) => s.hub && !s.quarantined && tierOf(s) === this.#tier && !this.#tried.has(id(s)) && this.#heard(s) !== false);
    const best = Math.min(...left.map(rank));
    const from = left.filter((s) => rank(s) === best);
    return from[Math.floor(Math.random() * from.length)] ?? null;
  }

  /** checkVpn through `s`; a hub proxy's, whether Google takes its address too, asked meanwhile. */
  async check(conn: Pick<Connection, "currentPass">, s: Server): Promise<void> {
    this.#last = s;
    if (!s.hub) return checkVpn(conn, s);
    this.#tier ??= tierOf(s);
    this.#tried.add(id(s));
    const ask = s !== this.#spare && this.#refusals < REFUSALS;
    const google = !ask ? null : isRefused(s) ? Promise.resolve(false) : googleTakes(s);
    try {
      await checkVpn(conn, s);
    } catch (err) {
      if (err instanceof VpnCheckError) this.#die(s);
      throw err;
    }
    if ((await Promise.race([google, pause(GOOGLE_MS).then(() => null)])) !== false) return;
    refused.set(at(s), Date.now() + REFUSED_MS);
    this.#refusals++;
    this.#spare ??= s;
    log(`hub: Google refuses the address ${named(s)} comes out at: looking for another`);
    throw new GoogleRefuses("Google refuses the hub's proxy");
  }

  /** The connect failed with `err`: whether it's a hub proxy's doing, and there's another of `country`'s to try. */
  again(err: unknown, country: Country): boolean {
    const s = this.#last;
    this.#last = this.next = null;
    if (!s?.hub || !(err instanceof VpnCheckError || err instanceof GoogleRefuses)) return false;
    if (this.#tried.size < TRIES && this.#refusals < REFUSALS) this.next = this.#pick(country);
    if (this.#spare && !this.#spent && (!this.next || isDead(this.next))) (this.#spent = true), (this.next = this.#spare);
    if (this.next) return true;
    if (this.#from && !this.#usual && country.servers.some((x) => !x.quarantined && tierOf(x) !== this.#tier)) return (this.#usual = true);
    for (const name of this.#died) dead.delete(name); // all of them: the network's doing, or the bridge's, more likely than theirs
    return false;
  }
}

/** Whether `server`, a hub proxy in use, still carries a page: asked for `tries` times, till one comes or `gone` says it's in use no more. */
export async function stillCarries(conn: Pick<Connection, "currentPass">, server: Server, gone: () => boolean = () => false, tries = 3, wait = 1500, ms = 7000): Promise<boolean> {
  for (let i = 0; i < tries && !gone(); i++) {
    if (i) await pause(wait);
    if (await checkVpn(conn, server, ms).then(() => true, () => false)) return true;
  }
  return false;
}

// None found to carry anything: looked for again after these, each longer than the last, as each look through the
// user's bridge is some of its Worker's day
const AGAIN_MS = [30_000, 60_000, 2 * 60_000, 5 * 60_000, 10 * 60_000];

export interface HubKeeping {
  conn: () => Connection;
  /** Whether it's connected, with nothing else under way (a connect, the network gone). */
  idle: () => boolean;
  /** Connects to another than `from`: whether it did, or was stopped. */
  move: (from: Server) => Promise<"moved" | "failed" | "stopped">;
  /** Said: it's on another now; none was found, or the one in use carries again after that; the network's what's gone (netState's words). */
  moved: () => void;
  lost: () => void;
  back: () => void;
  offline: (said: string) => void;
  /** The looks' waits (stillCarries, AGAIN_MS; tests: less). */
  waits?: { tries?: number; between?: number; page?: number; again?: number[] };
}

/** The hub proxy in use, looked after: left for another once it carries nothing. */
export class HubKeeper {
  readonly #o: HubKeeping;
  #running = false;
  #lost = 0; // how many times in a row none was found
  #until = 0;
  #timer: NodeJS.Timeout | undefined;

  constructor(o: HubKeeping) {
    this.#o = o;
  }

  /** Connected, or disconnected, some other way: what was lost is past. */
  reset(): void {
    clearTimeout(this.#timer);
    this.#lost = this.#until = 0;
  }

  /** Connections through the hub proxy in use fail (proxy.ts onServerTrouble): true where it's one, and this one's to look at. */
  trouble(): boolean {
    const server = this.#o.conn().server;
    if (!server?.hub) return false;
    if (!this.#running && this.#o.idle() && Date.now() >= this.#until) {
      this.#running = true;
      void this.#look(server)
        .catch((err: Error) => log(`hub: ${err.message}`))
        .finally(() => (this.#running = false));
    }
    return true;
  }

  async #look(server: Server): Promise<void> {
    const { conn, idle, waits = {} } = this.#o;
    const gone = () => conn().server !== server || !idle();
    const carries = await stillCarries(conn(), server, gone, waits.tries, waits.between, waits.page);
    if (gone()) return;
    if (carries) {
      const was = this.#lost;
      this.reset();
      return void (was && this.#o.back());
    }
    let said = await netState();
    if (gone()) return;
    if (said) return this.#o.offline(said);
    log(`hub: the proxy in use, ${named(server)}, carries nothing now: to another`);
    const how = await this.#o.move(server);
    if (how === "moved") return this.reset(), this.#o.moved();
    if (how === "stopped") return;
    said = await netState();
    if (gone()) return;
    if (said) return this.#o.offline(said);
    log("hub: none of the proxies tried carries anything now");
    const again = waits.again ?? AGAIN_MS;
    const wait = again[Math.min(this.#lost, again.length - 1)];
    this.#until = Date.now() + wait;
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.trouble(), wait + 10);
    this.#timer.unref?.();
    if (!this.#lost++) this.#o.lost();
  }
}
