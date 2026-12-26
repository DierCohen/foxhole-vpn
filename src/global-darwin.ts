// macOS global routing. Same plan as the Linux path in global.ts, with BSD tools:
// tun2socks creates the utun, `route` steers traffic (0/1 + 128/1 beat the
// default without replacing it), and networksetup points DNS at a root-run copy
// of the DoH forwarder on 127.0.0.1:53 (the system resolver can't use a port).
import { type ChildProcess, execFile, type spawn } from "node:child_process";
import { promisify } from "node:util";
import { connect } from "node:net";
import { mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { PRIVATE_CIDRS, DOH_HOST, isVpnDev, stopProcess, OtherVpnError, runningVpnApps, SPLIT_ROUTES, lookUpPins, together, type GlobalSessionOptions, type Rerouter } from "./global.js";
import { NO_SPLIT, currentSplit } from "./split.js";
import { blockerDir, currentBlocker } from "./blocker.js";
import { userHome } from "./profile.js";

const exec = promisify(execFile);

export const UTUN = "utun123";
export const TUN_ADDR = "198.18.0.1";
const DNS_MARK = "foxhole-dns"; // tags the root DNS relay's command line for pkill
/** What a session points a network service's DNS at: its relay, on this Mac. macOS keeps it across a restart. */
export const RELAY_DNS = "127.0.0.1";

export interface MacRoute {
  gw: string | null;
  dev: string;
}

/** Parses `route -n get default`. Pure. */
export function parseRouteGet(out: string): MacRoute | null {
  const dev = out.match(/^\s*interface:\s*(\S+)/m)?.[1];
  if (!dev) return null;
  return { gw: out.match(/^\s*gateway:\s*(\S+)/m)?.[1] ?? null, dev };
}

/** A destination as `netstat -rn` writes it ("10", "172.16/12", "192.168.0/16") in full ("10.0.0.0/8"). Pure. */
function fullNet(dest: string): string {
  const [ip, len] = dest.split("/");
  const o = ip.split(".");
  while (o.length < 4) o.push("0");
  const a = Number(o[0]);
  return `${o.join(".")}/${len ?? (a < 128 ? 8 : a < 192 ? 16 : 24)}`; // no length: the class's
}

/**
 * What a killed global session may have left (`foxhole restore`), from `netstat -rn -f inet` and `-f inet6`, the
 * uplink `up` and each network service's DNS (`networksetup -getdnsservers`): tun2socks and the DNS relay (the utun's
 * routes go with them), the IPv6 reject routes, the private ranges pinned to the uplink, and DNS still pointed at the
 * dead relay (back to what it was before, as `before` keeps it, else the router's). Only routes exactly as foxhole adds
 * them, never another VPN's ::/1. The host pins (the VPN server, Guardian, direct sites) stay: routes to the real uplink,
 * harmless. Pure.
 */
export function planMacRestore(inet: string, inet6: string, up: MacRoute | null, dns: Record<string, string>, before: Record<string, string[]> = {}): string[][] {
  const plan = [
    ["pkill", "-f", `${UTUN.slice(0, -1)}[${UTUN.slice(-1)}]`], // the [3] keeps pkill off its own command line
    ["pkill", "-f", `${DNS_MARK.slice(0, -1)}[${DNS_MARK.slice(-1)}]`],
  ];
  const rows = (table: string) => table.split("\n").map((l) => l.trim().split(/\s+/));
  for (const [dest, gw, , dev] of rows(inet)) {
    if ((dest === "0/1" || dest === "128.0/1") && dev === UTUN) plan.push(["route", "-n", "delete", "-net", fullNet(dest)]);
    else if (up?.gw && gw === up.gw && dest && /^[\d.]+(\/\d+)?$/.test(dest) && PRIVATE_CIDRS.includes(fullNet(dest))) {
      plan.push(["route", "-n", "delete", "-net", fullNet(dest), up.gw]);
    }
  }
  for (const [dest, gw] of rows(inet6)) {
    if ((dest === "::/1" || dest === "8000::/1") && gw === "::1") plan.push(["route", "-n", "delete", "-inet6", "-net", dest]);
  }
  for (const [service, servers] of Object.entries(dns)) {
    if (servers.trim() === RELAY_DNS) plan.push(["networksetup", "-setdnsservers", service, ...(before[service] ?? ["Empty"])]);
  }
  plan.push(["killall", "-HUP", "mDNSResponder"]);
  return plan;
}

/**
 * The network services a session left on its relay (`dns`: each one's `networksetup -getdnsservers` now), back to their
 * servers from before (`before`), else to the network's own, then the DNS cache; nothing when none is. Pure.
 */
export function planMacDnsBack(dns: Record<string, string>, before: Record<string, string[]>): string[][] {
  const left = Object.keys(dns).filter((service) => dns[service].trim() === RELAY_DNS);
  if (!left.length) return [];
  return [...left.map((service) => ["networksetup", "-setdnsservers", service, ...(before[service] ?? ["Empty"])]), ["killall", "-HUP", "mDNSResponder"]];
}

/**
 * What the DNS relay undoes if Foxhole goes without stopping whole-system mode (killed, crashed, or the Mac shutting down
 * before it could: relay.ts), as stop() would: the service's DNS back first (`dns`), the session's routes (`undo`, in
 * the order they went in), then tun2socks, its utun and what's on it going with it, and the DNS cache. Each is a command
 * the network helper takes (helper.ts), as the relay runs them through it. Pure.
 */
export function macGuardPlan(dns: { service: string; servers: string[] } | null, undo: string[][]): string[][] {
  return [
    ...(dns ? [["networksetup", "-setdnsservers", dns.service, ...dns.servers]] : []),
    ...[...undo].reverse(),
    ["pkill", "-f", `${UTUN.slice(0, -1)}[${UTUN.slice(-1)}]`],
    ["killall", "-HUP", "mDNSResponder"],
  ];
}

/** `networksetup -listallnetworkservices`'s services (a disabled one's * taken off). Pure. */
export function parseServices(out: string): string[] {
  return out.split("\n").slice(1).map((l) => l.replace(/^\*/, "").trim()).filter(Boolean);
}

/** Each network service's DNS servers now, as `networksetup -getdnsservers` says them ("" where it didn't). No root needed. */
export async function macDnsServers(): Promise<Record<string, string>> {
  const read = (args: string[]) => exec("networksetup", args).then((r) => r.stdout, () => "");
  const services = parseServices(await read(["-listallnetworkservices"]));
  return Object.fromEntries(await Promise.all(services.map(async (s): Promise<[string, string]> => [s, await read(["-getdnsservers", s])])));
}

// Each network service's DNS servers from before a session pointed them at its relay ("Empty": the network's own), kept
// in a file till they're back: what a session that never stopped (the Mac went off with it on, Foxhole and its relay
// killed) is put back to, at Foxhole's next start (dnsback.ts) or by `foxhole restore`, rather than the network's own.
const beforeFile = () => join(userHome(), ".config", "foxhole-vpn", "dns-before.json");

/** dns-before.json's services, each with servers the network helper takes (helper.ts); anything else is dropped. Pure. */
export function parseDnsBefore(text: string): Record<string, string[]> {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    return {};
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return {};
  const servers = (v: unknown): v is string[] => Array.isArray(v) && v.length > 0 && v.every((s) => typeof s === "string" && /^(Empty|[0-9a-fA-F:.]+)$/.test(s));
  return Object.fromEntries(Object.entries(o).filter(([service, v]) => service.trim() && !service.startsWith("-") && servers(v)));
}

/** The services' DNS servers from before their session, as dns-before.json keeps them. */
export function dnsBefore(): Record<string, string[]> {
  try {
    return parseDnsBefore(readFileSync(beforeFile(), "utf8"));
  } catch {
    return {}; // none kept
  }
}

/** Keeps `service`'s DNS servers from before (null: they're back, forgotten). Best-effort: without them it's the network's own. */
export function keepDnsBefore(service: string, servers: string[] | null): void {
  const all = dnsBefore();
  if (servers) all[service] = servers;
  else if (service in all) delete all[service];
  else return;
  const file = beforeFile();
  try {
    if (!Object.keys(all).length) return void rmSync(file, { force: true });
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(`${file}.new`, JSON.stringify(all));
    renameSync(`${file}.new`, file); // in place of one root wrote (sudo foxhole global): the folder's the user's
  } catch {
    /* a home that can't be written */
  }
}

/** Forgets the services `dns` (each one's `networksetup -getdnsservers` now) shows off a relay: they're back. */
export function forgetDnsBack(dns: Record<string, string>): void {
  for (const service of Object.keys(dnsBefore())) {
    const now = dns[service]?.trim();
    if (now && now !== RELAY_DNS) keepDnsBefore(service, null);
  }
}

/** Network service name ("Wi-Fi") for a device ("en0"), from `networksetup -listnetworkserviceorder`. Pure. */
export function serviceForDevice(out: string, dev: string): string | null {
  for (const m of out.matchAll(/^\(\d+\)\s+(.+)\n\(Hardware Port: .*, Device: ([^)]+)\)/gm)) {
    if (m[2] === dev) return m[1].trim();
  }
  return null;
}

/** A network service's DNS servers now, as `networksetup -getdnsservers` says them. No root needed. */
const dnsServers = (service: string): Promise<string> => exec("networksetup", ["-getdnsservers", service]).then((r) => r.stdout);

/** `networksetup -getdnsservers` output → the args that restore it. Pure. */
export function dnsRestoreArgs(out: string): string[] {
  const ips = out.split("\n").map((s) => s.trim()).filter((s) => /^[0-9a-f.:]+$/i.test(s));
  return ips.length ? ips : ["Empty"];
}

/**
 * The primary IPv4 default in `netstat -rn -f inet`, skipping `skipDev` (our utun).
 * `route get default` can't be trusted once our 0/1 routes exist. Pure.
 */
export function parseNetstatDefault(netstat: string, skipDev: string): MacRoute | null {
  let scoped: MacRoute | null = null;
  for (const line of netstat.split("\n")) {
    const [dest, gw, flags, ...rest] = line.trim().split(/\s+/);
    const dev = rest.find((t) => /^[a-z]+\d+$/i.test(t)); // Netif; older macOS adds Refs/Use columns first
    if (dest !== "default" || !dev || dev === skipDev) continue;
    const route = { gw: /^\d{1,3}(\.\d{1,3}){3}$/.test(gw) ? gw : null, dev }; // "link#4": on-link
    if (!flags.includes("I")) return route; // I: scoped to a non-primary interface
    scoped ??= route;
  }
  return scoped;
}

/** True when the pins no longer lead out through `uplink`: it moved, or the server routes into our utun (`route -n get <server>`). Pure. */
export function macNeedsRepin(pinnedTo: MacRoute, uplink: MacRoute, serverRouteGet: string): boolean {
  if (uplink.dev !== pinnedTo.dev || uplink.gw !== pinnedTo.gw) return true;
  return parseRouteGet(serverRouteGet)?.dev === UTUN;
}

/** Another full-tunnel VPN's device, or null: default on a utun, or 0/1 + 128.0/1 split routes in `netstat -rn -f inet`. Pure. */
export function macConflictingVpn(netstat: string, orig: MacRoute): string | null {
  if (isVpnDev(orig.dev)) return orig.dev;
  const split = /^(?:0|128\.0)\/1\s(.*)$/m.exec(netstat);
  // its Netif: the gateway's an address or link#N, the flags have no digit, Refs and Use no letter
  return split ? (split[1].trim().split(/\s+/).slice(1).find((t) => /^[a-z]+\d+$/i.test(t)) ?? SPLIT_ROUTES) : null;
}

/** Another full-tunnel VPN's device now (macConflictingVpn), or null: the routes are read without root. */
export async function macOtherVpn(): Promise<string | null> {
  const orig = parseRouteGet((await exec("route", ["-n", "get", "default"])).stdout);
  return orig && macConflictingVpn((await exec("netstat", ["-rn", "-f", "inet"])).stdout, orig);
}

/** For waitFor, on what `proc` (its `name`) brings up: why there's no use in waiting any more, `proc` having stopped or the session being `over`. */
const goneWith = (proc: ChildProcess, name: string, over: AbortSignal) => (): string | null =>
  over.aborted ? "stopped" : proc.exitCode === null && proc.signalCode === null ? null : `${name} stopped (${proc.exitCode ?? proc.signalCode})`;

/** Tries `probe` till it goes well: for 5 s, or till there's no use in waiting (`gone`: why). */
export async function waitFor(what: string, probe: () => Promise<unknown>, gone: () => string | null = () => null): Promise<void> {
  const end = Date.now() + 5000;
  for (;;) {
    try {
      await probe();
      return;
    } catch {
      const why = gone();
      if (why || Date.now() > end) throw new Error(why ? `waiting for ${what}: ${why}` : `timed out waiting for ${what}`);
    }
    await new Promise((r) => setTimeout(r, 25));
  }
}

const tcpProbe = (port: number) =>
  new Promise<void>((resolve, reject) => {
    const s = connect(port, "127.0.0.1", () => (s.destroy(), resolve()));
    s.on("error", reject);
  });

/** `route` arguments sending a route out the uplink: by its gateway, else its device. Pure. */
const via = (up: MacRoute): string[] => (up.gw ? [up.gw] : ["-interface", up.dev]);

/**
 * Host routes that take addresses around the tunnel while relay checks use them (DarwinRouting.lend): a route here is
 * for every app, so each goes as the last check on it ends, unless `kept` says it was pinned for good meanwhile. `run`
 * runs a route command (quiet: a failure only logged).
 */
export function lentRoutes(run: (argv: string[], quiet?: boolean) => Promise<void>, kept: (ip: string) => boolean) {
  const held = new Map<string, { n: number; added: Promise<void> }>();
  const remove = async (ip: string) => void (kept(ip) || (await run(["route", "-n", "delete", "-host", ip], true)));
  return {
    /** Routes `ip` out `via` (the route command's arguments) till what it returns is called; throws if it can't. */
    async lend(ip: string, via: string[]): Promise<() => Promise<void>> {
      let l = held.get(ip);
      if (!l) {
        const mine = { n: 0, added: run(["route", "-n", "add", "-host", ip, ...via]) };
        held.set(ip, (l = mine));
        mine.added.catch(() => held.get(ip) === mine && held.delete(ip));
      }
      await l.added;
      l.n++;
      const lent = l;
      let done = false;
      return async () => {
        if (done) return;
        done = true;
        if (--lent.n > 0) return; // another check's still on it
        if (held.get(ip) === lent) held.delete(ip);
        else if (held.has(ip)) return; // cleared, then lent again: the new route's
        await remove(ip);
      };
    },
    /** True once `ip`'s lent route is in (false if its add failed), null if none: kept, when `kept` says so from now. */
    has(ip: string): Promise<boolean> | null {
      return held.get(ip)?.added.then(() => true, () => false) ?? null;
    },
    /** The uplink moved: the routes go its new way, put in again, not `route change`d (relay.ts move). */
    async move(via: string[]): Promise<void> {
      for (const ip of held.keys()) {
        if (kept(ip)) continue;
        await remove(ip);
        if (held.has(ip)) await run(["route", "-n", "add", "-host", ip, ...via], true);
        if (!held.has(ip)) await remove(ip); // its check ended meanwhile
      }
    },
    /** Removes them all (global mode's end): a check still on one goes on through the tunnel. */
    async clear(): Promise<void> {
      const ips = [...held.keys()];
      held.clear();
      for (const ip of ips) await remove(ip);
    },
  };
}

export class DarwinRouting implements Rerouter<MacRoute> {
  readonly #o: GlobalSessionOptions;
  #undo: string[][] = []; // privileged commands reversing what start() did
  #pinUndo: string[][] = []; // the same for the routes tied to the uplink, redone on a network change
  #procs: ReturnType<typeof spawn>[] = [];
  #relay: ReturnType<typeof spawn> | null = null; // the DNS relay (root, unless the network helper's in), which also routes direct sites (relay.ts)
  #dnsService: string | null = null;
  #dnsRestore: string[] = [];
  #directDns = false; // DNS not tunnelled: the resolvers are pinned too
  #orig: MacRoute | null = null;
  #moving = false; // to another network (repin), or it failed midway: broken() has it done again
  #pinnedIps: string[] = []; // VPN server + Guardian, kept across re-pins
  #resolvers: string[] = []; // direct DNS's, pinned too
  #lent = lentRoutes((argv, quiet) => this.#o.priv.run(argv, quiet), (ip) => this.#pinnedIps.includes(ip)); // relay checks' (lend)

  constructor(o: GlobalSessionOptions) {
    this.#o = o;
  }

  async start(onExit: (code: number | null, signal: NodeJS.Signals | null) => void, over: AbortSignal): Promise<{ serverIp: string; dns: string }> {
    const { priv, server, force, proxyHost, proxyPort } = this.#o;
    const [{ stdout: routeGet }, { stdout: netstat }] = await Promise.all([exec("route", ["-n", "get", "default"]), exec("netstat", ["-rn", "-f", "inet"])]);
    const orig = parseRouteGet(routeGet);
    if (!orig) throw new Error("No default route found; are you online?");
    const other = macConflictingVpn(netstat, orig);
    if (other && !force) throw new OtherVpnError(other, await runningVpnApps(other));
    over.throwIfAborted();
    this.#orig = orig;

    // What waits for nothing goes side by side, as on Linux (global.ts): tun2socks and the DNS relay, the slowest to
    // start, come up while the names are looked up and the pins go in.
    const t2s = priv.spawn([this.#o.tun2socksPath, "--device", UTUN, "--proxy", `socks5://${proxyHost}:${proxyPort}`]);
    t2s.on("exit", onExit);
    this.#procs.push(t2s);
    const tun = (async () => {
      await waitFor(`${UTUN} to appear`, () => exec("ifconfig", [UTUN]), goneWith(t2s, "tun2socks", over));
      await priv.run(["ifconfig", UTUN, TUN_ADDR, TUN_ADDR, "up"]);
    })();
    const found = lookUpPins(server, over).then(async (ips) => {
      this.#pinnedIps = ips;
      await this.#o.firewall?.pin(ips);
    });
    let [, , dns] = await together([tun, found.then(() => this.#pin(orig)), this.#routeDns(orig, found, over)]);

    // last: nothing goes into the tunnel till the pins and the DNS are in
    over.throwIfAborted();
    const step = async (add: string[], del: string[]) => {
      await priv.run(add);
      this.#undo.push(del);
    };
    await together([
      ...["0.0.0.0/1", "128.0.0.0/1"].map((half) => step(["route", "-n", "add", "-net", half, TUN_ADDR], ["route", "-n", "delete", "-net", half])),
      // The upstream is IPv4-only; reject IPv6 so apps fall back to IPv4 (the tunnel).
      ...["::/1", "8000::/1"].map((half) =>
        step(
          ["route", "-n", "add", "-inet6", "-net", half, "::1", "-reject"],
          ["route", "-n", "delete", "-inet6", "-net", half],
        ).catch(() => void (dns += " · IPv6 NOT blocked, may bypass the VPN")),
      ),
      this.#flushDns(),
    ]);
    // ponytail: UDP isn't rejected (no pf rules), so QUIC waits for its TCP
    // fallback instead of failing fast; add a pf anchor if that's noticeable.
    this.#guard(); // all of it in: what the relay undoes if Foxhole goes without a stop
    return { serverIp: server.ip!, dns };
  }

  /** Drops the answers macOS has cached. */
  #flushDns(): Promise<void> {
    return this.#o.priv.run(["killall", "-HUP", "mDNSResponder"], true);
  }

  /** Routes `dest` out the real uplink, recording how to undo it in #pinUndo. */
  async #pinRoute(kind: "-host" | "-net", dest: string, up: MacRoute): Promise<void> {
    await this.#o.priv.run(["route", "-n", "add", kind, dest, ...via(up)]);
    this.#pinUndo.push(["route", "-n", "delete", kind, dest]);
  }

  /** Pins the VPN server, Guardian and the private ranges to the uplink. */
  async #pin(up: MacRoute): Promise<void> {
    await together([
      ...this.#pinnedIps.map((ip) => this.#pinRoute("-host", ip, up)),
      ...PRIVATE_CIDRS.map((cidr) =>
        this.#pinRoute("-net", cidr, up).catch(() => {
          /* route already present */
        }),
      ),
    ]);
  }

  /** Pins one more VPN server (a country switch), kept across re-pins. A relay check's route for it (lend) stays, for good. */
  async pin(ip: string): Promise<void> {
    if (this.#pinnedIps.includes(ip)) return;
    const lent = this.#lent.has(ip);
    if (lent) {
      this.#pinnedIps.push(ip); // first: the check's end leaves its route then
      if (await lent) return void this.#pinUndo.push(["route", "-n", "delete", "-host", ip]);
      this.#pinnedIps.splice(this.#pinnedIps.indexOf(ip), 1);
    }
    await this.#pinRoute("-host", ip, this.#orig!);
    this.#pinnedIps.push(ip);
  }

  /**
   * Routes `ip` around the tunnel while a relay check reaches Google's front there (proxy.ts setLendDirect), till what
   * it returns is called. macOS has no route for one app alone: every app's connections there go around meanwhile, so
   * it's only for the check's while.
   */
  async lend(ip: string): Promise<() => Promise<void>> {
    if (this.#pinnedIps.includes(ip)) return async () => {}; // around it for good already
    if (!this.#orig) throw new Error("global mode isn't on");
    return this.#lent.lend(ip, via(this.#orig));
  }

  /** Pins the resolvers the system uses now (direct DNS); returns them. */
  async #pinResolvers(up: MacRoute): Promise<string[]> {
    const { stdout } = await exec("scutil", ["--dns"]);
    const ips = [...new Set([...stdout.matchAll(/nameserver\[\d+\]\s*:\s*(\d{1,3}(?:\.\d{1,3}){3})/g)].map((m) => m[1]))];
    for (const ip of ips) {
      if (ip.startsWith("127.")) continue;
      await this.#pinRoute("-host", ip, up).catch(() => {});
    }
    this.#resolvers = ips.filter((ip) => !ip.startsWith("127."));
    return ips;
  }

  /** What the session reaches around the tunnel, which the kill switch lets out (killswitch.ts): the pins. */
  allowed(): string[] {
    return [...this.#pinnedIps, ...this.#resolvers];
  }

  /**
   * Split tunneling's rules for the DNS relay to route by: none with the kill switch on. Then direct sites come through
   * the tunnel, and the proxy lets each address out (global.ts allowDirect) before it routes it around (pin).
   */
  #split() {
    return this.#o.firewall?.on ? NO_SPLIT : currentSplit();
  }

  async uplink(): Promise<MacRoute | null> {
    return parseNetstatDefault((await exec("netstat", ["-rn", "-f", "inet"])).stdout, UTUN);
  }

  async broken(up: MacRoute): Promise<boolean> {
    if (this.#moving) return true;
    const { stdout } = await exec("route", ["-n", "get", this.#pinnedIps[0]]);
    return macNeedsRepin(this.#orig!, up, stdout);
  }

  async repin(up: MacRoute, moved: () => Promise<void>): Promise<void> {
    const { priv } = this.#o;
    this.#moving = true;
    // Stale pins may survive (same device, old gateway); clear them so the adds below can't collide.
    const stale = this.#pinUndo;
    this.#pinUndo = [];
    await together(stale.map((argv) => priv.run(argv, true)));
    await this.#pin(up);
    this.#orig = up; // first: what starts again may pin a direct site's address
    this.#relay?.stdin?.write(`via ${JSON.stringify(via(up))}\n`);
    await moved();
    await this.#lent.move(via(up));
    if (this.#directDns) await this.#pinResolvers(up);
    // The DNS setting belongs to the network service ("Wi-Fi"), so it survives a Wi-Fi
    // switch; only a move to another service (Ethernet) has to carry it over.
    if (this.#dnsService) {
      const service = serviceForDevice((await exec("networksetup", ["-listnetworkserviceorder"])).stdout, up.dev);
      if (!service) throw new Error(`no network service for ${up.dev}`);
      if (service !== this.#dnsService) {
        await this.#dnsBack();
        await this.#pointDns(service, await dnsServers(service));
      }
    }
    this.#guard(); // the pins moved
    await this.#flushDns(); // answers cached while offline
    this.#moving = false;
  }

  label(up: MacRoute): string {
    return `${up.dev}${up.gw ? ` (${up.gw})` : ""}`;
  }

  /** Has DNS go through the tunnel, or where that fails, around it. Returns the DNS mode. */
  async #routeDns(orig: MacRoute, found: Promise<void>, over: AbortSignal): Promise<string> {
    try {
      await this.#tunnelDns(orig.dev, found, over);
      return `tunnelled (DoH via ${DOH_HOST})`;
    } catch (err) {
      await found; // its failure is start()'s, not DNS's
      over.throwIfAborted();
      // Fall back to pinning the current resolvers to the real uplink (a DNS leak).
      this.#directDns = true;
      const ips = await this.#pinResolvers(orig);
      return `direct: ${ips.join(", ")} (${(err as Error).message} — DNS may be visible locally)`;
    }
  }

  /**
   * Runs the DoH forwarder as root on :53 and points the uplink's service at it, once the names are looked up (`found`).
   * The relay also routes split tunneling's direct sites around the tunnel as it looks them up (relay.ts); its
   * stdin stays open for new rules and a moved uplink, and its end has it remove those routes.
   */
  async #tunnelDns(dev: string, found: Promise<void>, over: AbortSignal): Promise<void> {
    const { priv, server, proxyHost, proxyPort } = this.#o;
    const uplink = (async (): Promise<[service: string, now: string]> => {
      const service = serviceForDevice((await exec("networksetup", ["-listnetworkserviceorder"])).stdout, dev);
      if (!service) throw new Error(`no network service for ${dev}`);
      return [service, await dnsServers(service)];
    })();
    const relayUp = (async () => {
      if (server.via) await found; // a bridge's name has many addresses: its connections are to be on the pinned one
      const relayJs = JSON.stringify(new URL("./relay.js", import.meta.url).href);
      // Only root may listen on 127.0.0.1:53, anyone on all addresses: without root, there, and the forwarder answers this computer only (dns.ts)
      const dns = { socksHost: proxyHost, socksPort: proxyPort, dohHost: DOH_HOST, host: priv.relay ? "0.0.0.0" : "127.0.0.1", port: 53, connections: 8 };
      const opts = JSON.stringify({ dns, split: this.#split(), via: via(this.#orig!), prefix: priv.relay?.via ?? [] });
      // In the desktop app execPath is Electron's, run as plain Node (env: sudo clears the environment)
      const node = process.versions.electron ? ["env", "ELECTRON_RUN_AS_NODE=1", process.execPath] : [process.execPath];
      const argv = [...node, "--input-type=module", "-e", `import { relayMain } from ${relayJs}; await relayMain(${opts}); // ${DNS_MARK}`];
      const relay = (this.#relay = priv.relay?.spawn(argv) ?? priv.spawn(argv, true));
      relay.stdin?.on("error", () => {}); // a relay that's gone: what's written to it goes nowhere, not a crash
      this.#procs.push(relay);
      await waitFor("the DNS relay", () => tcpProbe(53), goneWith(relay, "it", over));
      this.blockerChanged(); // on stdin, not in its command line (ps shows that); once sudo has read its password
    })();
    const [[service, now]] = await together([uplink, relayUp, found]);
    over.throwIfAborted();
    await this.#pointDns(service, now);
  }

  /**
   * Points a network service's DNS at the relay, remembering what to restore, its servers `now` (dnsServers): in
   * dns-before.json too, as macOS keeps the setting across a restart, so a session that never stops (the Mac goes off
   * with it on) is put back to it later.
   */
  async #pointDns(service: string, now: string): Promise<void> {
    const servers = dnsRestoreArgs(now);
    // still on a relay that's gone (a session that never stopped, not put back yet): what was there before that one. A
    // 127.0.0.1 none was kept for is the user's own (a resolver of theirs), back to that
    this.#dnsRestore = servers.join(" ") === RELAY_DNS ? (dnsBefore()[service] ?? servers) : servers;
    keepDnsBefore(service, this.#dnsRestore); // first: a session killed from here on is put back to it
    await this.#o.priv.run(["networksetup", "-setdnsservers", service, RELAY_DNS]);
    this.#dnsService = service;
    this.#guard();
  }

  /** The service's DNS back as it was, forgotten from dns-before.json once it is. */
  async #dnsBack(): Promise<void> {
    const service = this.#dnsService;
    if (!service) return;
    this.#dnsService = null;
    await this.#o.priv.run(["networksetup", "-setdnsservers", service, ...this.#dnsRestore]).then(() => keepDnsBefore(service, null), () => {});
  }

  /** Tells the relay what undoes the session as it stands, if Foxhole goes without stopping it (macGuardPlan, relay.ts). */
  #guard(): void {
    const relay = this.#relay;
    if (!relay || relay.exitCode !== null || relay.signalCode !== null) return;
    const dns = this.#dnsService ? { service: this.#dnsService, servers: this.#dnsRestore } : null;
    relay.stdin?.write(`guard ${JSON.stringify(macGuardPlan(dns, [...this.#pinUndo, ...this.#undo]))}\n`);
  }

  /** Split tunneling's rules changed: the relay routes by the new ones. */
  splitChanged(): void {
    this.#relay?.stdin?.write(`rules ${JSON.stringify(this.#split())}\n`);
  }

  /** Shield's settings or lists changed: the relay answers by the new ones, reading the lists from the user's folder. */
  blockerChanged(): void {
    this.#relay?.stdin?.write(`blocker ${JSON.stringify({ ...currentBlocker(), dir: blockerDir() })}\n`);
  }

  /** Restores DNS and routing, stops tun2socks and the relay. Best-effort. */
  async stop(): Promise<void> {
    const { priv } = this.#o;
    // Traffic first: the DNS setting and the tun's routes, so everything leaves the tunnel at once
    await this.#dnsBack();
    for (const argv of this.#undo.reverse()) await priv.run(argv, true);
    this.#undo = [];
    // The relay removes its direct routes as its stdin ends: give it the time to. "stop" first: this end is the
    // session's own, so the relay's guard has nothing to undo (relay.ts)
    const relay = this.#relay;
    this.#relay = null;
    if (relay && relay.exitCode === null && relay.signalCode === null) {
      await new Promise((r) => (relay.once("exit", r), relay.stdin?.end("stop\n"), setTimeout(r, 10_000)));
    }
    for (const argv of this.#pinUndo.reverse()) await priv.run(argv, true);
    this.#pinUndo = [];
    await this.#lent.clear();
    // sudo children may outlive the signal. The [x] keeps pkill from matching its own sudo.
    const pkill = async () => {
      await priv.run(["pkill", "-f", `${UTUN.slice(0, -1)}[${UTUN.slice(-1)}]`], true);
      await priv.run(["pkill", "-f", `${DNS_MARK.slice(0, -1)}[${DNS_MARK.slice(-1)}]`], true);
    };
    await Promise.all(this.#procs.map((p) => stopProcess(p, pkill)));
    if (!this.#procs.length) await pkill();
    this.#procs = [];
    await priv.run(["killall", "-HUP", "mDNSResponder"], true);
  }
}
