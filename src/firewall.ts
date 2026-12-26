// The kill switch as Foxhole holds it (killswitch.ts has the rules): on or off for as long as it's wanted, whatever
// sessions come and go meanwhile, as Windscribe's firewall is. What it lets out follows what's going on:
//  - a whole-system session up: its pins, split tunneling's direct sites as they're dialled, and nothing else;
//  - none, and Foxhole at work (hold: connecting, signing in, getting the locations, or Proxy only): what Foxhole itself
//    looks up or dials (dns.ts letOut), and the system's DNS servers, which its lookups go through;
//  - none, and nothing under way (the VPN dropped, or it was turned on by hand): only what the last session had pinned, so
//    that going back to whole-system mode works. No lookups, no other app's anything.
// By address: another app that knows one of those can reach it too, as with the addresses Windscribe lets out.
import { execFile } from "node:child_process";
import dns from "node:dns";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { uptime } from "node:os";
import { dirname, join } from "node:path";
import { KillSwitch, WIN_KS, killSwitchOff } from "./killswitch.js";
import { dnsUpstreams, type Priv } from "./global.js";
import { pinnedGuardian } from "./guardian.js";
import { log } from "./log.js";
import { userHome } from "./profile.js";
import { PROBE, setDirectFrom } from "./proxy.js";

// the addresses let out for direct sites, or for Foxhole itself, at most: Windows' block takes another rule (another command) per 200
const MOST = 768;

/** `set` with `ip` as its newest, the oldest gone past MOST; whether it's new to it. */
function add(set: Set<string>, ip: string): boolean {
  const had = set.delete(ip);
  set.add(ip);
  if (set.size > MOST) set.delete(set.values().next().value!);
  return !had;
}

export interface FirewallOptions {
  /** What runs its commands without asking for anything (helper.ts firewallPriv), or null: it has to be asked for. */
  find(off?: boolean): Promise<Priv | null>;
  /** It went on or off, or its trouble changed. */
  changed?(): void;
}

export class Firewall {
  readonly #o: FirewallOptions;
  #priv: Priv | null = null;
  #ks: KillSwitch | null = null;
  #on = false;
  #error: string | null = null;
  #lan = true;
  #session = false; // a whole-system session's up
  #dns53 = true; // refuse DNS outright (Windows): not where a session's DNS is direct
  #pins: string[] = []; // the session's, or the last one's
  #direct = new Set<string>(); // split tunneling's, the least recently dialled first
  #own = new Set<string>(); // what Foxhole itself reaches while it's at work with no session
  #resolvers: string[] = []; // the system's, meanwhile
  #holds = 0;
  #queue: Promise<unknown> = Promise.resolve(); // its changes, one at a time
  #next: Promise<void> | null = null; // the change waiting its turn: what's asked for meanwhile goes with it

  constructor(o: FirewallOptions) {
    this.#o = o;
  }

  /** The rules are in. */
  get on(): boolean {
    return this.#on;
  }

  /** On with no tunnel to go through: the internet's blocked. */
  get blocking(): boolean {
    return this.#on && !this.#session;
  }

  /** On, with Foxhole's own lookups refused too: nothing to be asked of the network now. */
  get shut(): boolean {
    return this.blocking && !this.#holds;
  }

  /** Why it couldn't go on, change, or come off (it may still be blocking); null: fine. */
  get error(): string | null {
    return this.#error;
  }

  /** What its commands go through from now on. A session's own, say: one asked for, where none could be had without. */
  use(priv: Priv): void {
    this.#priv = priv;
    if (this.#ks) this.#ks.through(priv);
    else this.#ks = new KillSwitch(priv);
  }

  /** On, if it isn't. False: it isn't, for want of an administrator's say-so (nothing said) or as the firewall won't have it (error). */
  async turnOn(): Promise<boolean> {
    if (this.#on) return this.#queue.then(() => this.#on); // or going on
    if (!this.#priv) {
      const priv = await this.#o.find().catch((err: Error) => (log(`kill switch: ${err.message}`), null));
      if (!priv) return false;
      this.use(priv);
    }
    if (this.#holds) this.#resolvers = await systemResolvers();
    this.#on = true;
    this.#error = null;
    await this.#sync();
    if (this.#error) {
      this.#on = false;
      log(`kill switch: not on: ${this.#error}`);
      await this.#serial(() => killSwitchOff(this.#priv!)).catch(() => {}); // half of it may be in
      this.#ks = null;
      this.#drop();
    } else {
      keepLeft(true);
      log("kill switch: on");
    }
    this.#o.changed?.();
    return this.#on;
  }

  /** Off: what this Foxhole put on, or (`left`) what a killed one may have. One that won't come off stays, and says why. */
  async turnOff({ left = false } = {}): Promise<void> {
    if (!this.#on && !left) return;
    const off = (priv: Priv | null) => (priv ? this.#serial(() => killSwitchOff(priv)).then(gone) : Promise.reject(new Error("no network helper to take it off with: restart the computer, or run foxhole restore")));
    // Windows' deletes say nothing where they're refused, as one may find nothing: so it's looked at
    const gone = async () => {
      if (process.platform === "win32" && (await winRuleIn())) throw new Error("Windows Firewall still has its rules");
    };
    try {
      // a session's own way to run it may have gone with it: then another, as where there's none
      const had = this.#priv;
      if (!had || !(await off(had).then(() => true, () => false))) {
        this.#priv = await this.#o.find(true).catch(() => null);
        await off(this.#priv);
      }
      this.#on = false;
      this.#error = null;
      this.#ks = null;
      this.#direct.clear();
      this.#own.clear();
      keepLeft(false);
      if (!this.#session) setDirectFrom(null); // direct sites held since a session's end (global.ts stop) open again
      if (!left) log("kill switch: off");
      this.#drop();
    } catch (err) {
      this.#error = this.#on ? `couldn't take it off: ${(err as Error).message}` : null; // with none known of, nothing to say
      log(`kill switch: ${(err as Error).message}`);
    }
    this.#o.changed?.();
  }

  /** Done with what its commands went through (Windows: the helper's pipe). */
  #drop(): void {
    this.#priv?.close?.();
    this.#priv = null;
  }

  /** Whether the local network's let through (Windscribe's "Allow LAN traffic"). */
  async setLan(lan: boolean): Promise<void> {
    this.#lan = lan;
    await this.#sync();
  }

  /** Always on: at the computer's start too, for the Foxhole at `app`; null: no more. Says what went wrong, or null. */
  async always(app: string | null): Promise<string | null> {
    const had = this.#priv;
    const priv = had ?? (await this.#o.find(!app).catch(() => null));
    if (!priv) return "no network helper";
    try {
      await this.#serial(() => (this.#ks ?? new KillSwitch(priv)).always(app, this.#lan));
      return null;
    } catch (err) {
      log(`kill switch: at the computer's start: ${(err as Error).message}`);
      return (err as Error).message;
    } finally {
      if (!had) priv.close?.();
    }
  }

  /** A session coming up will reach these around the tunnel: let out before it dials them. */
  pin(ips: string[]): Promise<void> {
    this.#pins = [...new Set([...this.#pins, ...ips])];
    return this.#sync();
  }

  /** The session's up, or its `pins` have changed: they're what's let out from now on, in place of what Foxhole was at work on. */
  session(pins: string[], dns53 = true): Promise<void> {
    this.#session = true;
    this.#pins = [...pins];
    this.#dns53 = dns53;
    this.#own.clear();
    return this.#sync();
  }

  /** The session's gone. What it had pinned stays let out: it's what the next one needs. */
  sessionOver(): Promise<void> {
    this.#session = false;
    this.#dns53 = true;
    return this.#sync();
  }

  /** A direct site's address let out, before the proxy dials it, as Windscribe's firewall does; till it's off, or MOST newer ones are. */
  direct(ip: string): Promise<unknown> {
    return add(this.#direct, ip) ? this.#sync() : (this.#next ?? this.#queue); // let out, or about to be
  }

  /** Foxhole at work: what it reaches itself is let out till what this returns is called. */
  hold(): () => void {
    let held = true;
    if (!this.#holds++ && this.#on && !this.#session) void this.#open();
    return () => {
      if (!held) return;
      held = false;
      if (--this.#holds) return;
      this.#own.clear();
      this.#resolvers = [];
      void this.#sync();
    };
  }

  /** `fn`, with what Foxhole reaches itself let out meanwhile. */
  work<T>(fn: () => Promise<T>): Promise<T> {
    const done = this.hold();
    // begun at once, but where the resolvers have to be let out first
    return (this.#opening ? this.#opening.then(fn) : fn()).finally(done);
  }

  #opening: Promise<void> | null = null;
  #open(): Promise<void> {
    return (this.#opening = systemResolvers()
      .then((ips) => {
        if (this.#holds) this.#resolvers = ips;
        return this.#sync();
      })
      .finally(() => (this.#opening = null)));
  }

  /** dns.ts letOut's: `ips` let out before Foxhole dials them; null: nothing to do. */
  readonly letOut = (ips: string[]): Promise<void> | null => {
    if (!this.#on || this.#session || !this.#holds) return null;
    const fresh = ips.filter((ip) => add(this.#own, ip));
    const opening = this.#opening; // a lookup right as it's at work waits for the resolvers to be let out
    if (!fresh.length) return opening ?? this.#next;
    const done = this.#sync();
    return opening ? opening.then(() => done) : done;
  };

  #serial<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.#queue.then(fn);
    this.#queue = run.catch(() => {});
    return run;
  }

  /** Has the rules follow what's to be let out now. Its trouble is kept (error), not thrown. */
  #sync(): Promise<void> {
    return (this.#next ??= this.#serial(async () => {
      this.#next = null;
      if (!this.#on || !this.#ks) return;
      const was = this.#error;
      const open = !this.#session && this.#holds > 0;
      const guardian = pinnedGuardian();
      try {
        await this.#ks.on(
          // PROBE: where proxy.ts looks whether direct connections get past the tun, never routed
          [...this.#pins, ...(guardian ? [guardian] : []), ...this.#direct, PROBE.host, ...(open ? [...this.#own, ...this.#resolvers] : [])],
          { lan: this.#lan, dns53: this.#session ? this.#dns53 : !open },
        );
        this.#error = null;
      } catch (err) {
        this.#error = (err as Error).message;
      }
      if (this.#error !== was) this.#o.changed?.();
    }));
  }
}

/** The DNS servers this system asks, read anew: a network's own change with it. */
async function systemResolvers(): Promise<string[]> {
  if (process.platform === "linux") return dnsUpstreams().catch(() => []);
  return new dns.promises.Resolver().getServers().map((s) => s.replace(/:\d+$/, "")).filter((ip) => !ip.startsWith("127."));
}

// ── Left on by a Foxhole that didn't stop (killed, crashed): the next one goes on with it, as Windscribe's does. Kept
// with when the computer started, as the rules go with that.

const leftFile = () => join(userHome(), ".config", "foxhole-vpn", "killswitch.json");
const startedAt = () => Math.round(Date.now() / 1000 - uptime());

function keepLeft(on: boolean): void {
  try {
    if (!on) return rmSync(leftFile(), { force: true });
    mkdirSync(dirname(leftFile()), { recursive: true, mode: 0o700 });
    writeFileSync(leftFile(), JSON.stringify({ started: startedAt() }) + "\n", { mode: 0o600 });
  } catch (err) {
    log(`kill switch: ${(err as Error).message}`);
  }
}

/** Whether a Foxhole that didn't stop left the kill switch on, and it still is. */
export async function leftOn(): Promise<boolean> {
  try {
    const { started } = JSON.parse(readFileSync(leftFile(), "utf8")) as { started?: unknown };
    // the clock put right meanwhile moves it a little; a restart, by more
    if (typeof started !== "number" || Math.abs(started - startedAt()) > 60) return false;
  } catch {
    return false;
  }
  if (process.platform !== "win32") return true;
  return winRuleIn(); // its "shut down" isn't a restart by the clock (Fast Startup), but the restore task takes the rules away then
}

/** Whether an earlier start of the computer's rules are still in: Windows', which outlast one, and whose restore task leaves them to a Foxhole that's running. */
export const rulesLeft = async (): Promise<boolean> => process.platform === "win32" && winRuleIn();

/** Whether Windows Firewall has the kill switch's rule, which any user may look at. */
const winRuleIn = (): Promise<boolean> =>
  new Promise((resolve) => execFile("netsh", ["advfirewall", "firewall", "show", "rule", `name=${WIN_KS}`], { windowsHide: true }, (err) => resolve(!err)));
