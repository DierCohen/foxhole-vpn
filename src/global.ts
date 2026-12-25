import { execFile } from "node:child_process";
import { spawn } from "node:child_process";
import http from "node:http";
import https from "node:https";
import tls from "node:tls";
import type { Duplex } from "node:stream";
import type { IncomingMessage } from "node:http";
import { promisify } from "node:util";
import { gunzip } from "node:zlib";
import { lookup } from "node:dns/promises";
import {
  readFileSync, writeFileSync, rmSync,
  mkdtempSync, mkdirSync, copyFileSync, chmodSync, readdirSync, existsSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { join, dirname, basename } from "node:path";
import { tmpdir } from "node:os";
import type { Connection } from "./connection.js";
import { startProxy, checkVpn, setDirectFrom, holdDirect, directReady, setPinDirect, setLendDirect, setAllowDirect, setRoutesIn, PROBE, type ProxyLogin, type ProxyHandle } from "./proxy.js";
import { startDnsForwarder, DOH_HOST, type DnsForwarder } from "./dns.js";
import { GUARDIAN_HOST, pinGuardian, pinnedGuardian } from "./guardian.js";
import { KillSwitch, killSwitchOff } from "./killswitch.js";
import { publicExit, publicIp, quickestIp, ipv4Of } from "./netinfo.js";
import { dim, green, red, yellow, bold, verbose, hubOut } from "./ui.js";
import { DarwinRouting, macOtherVpn } from "./global-darwin.js";
import { WindowsRouting, isWindowsAdmin, uacPriv } from "./global-win32.js";
import { logStream } from "./log.js";
import { userHome } from "./profile.js";
import { onBlockerChange } from "./blocker.js";
import { isIP } from "node:net";
import { dialled } from "./serverlist.js";
import { addressTo, networkChanged } from "./roam.js";

/**
 * The IPv4 address `server`'s connection is made to, which global mode pins around the tun: a door's own, its
 * bridge's (bridge.ts: that's what's dialled), else its name's, looked up; where there's no DNS (a kill switch left on
 * blocks it: killswitch.ts), the one it was pinned at last.
 */
export async function addressOf(server: { hostname: string; at?: string; via?: string; ip?: string }): Promise<string> {
  const at = dialled(server);
  return isIP(at) ? at : lookup(at, { family: 4 }).then((r) => r.address, (err) => server.ip ?? Promise.reject(err));
}

/** Guardian's IPv4, for a session to pin: looked up, else, where there's no DNS (as addressOf), the one pinned last. */
export const guardianAddress = (): Promise<string> =>
  lookup(GUARDIAN_HOST, { family: 4 }).then((r) => r.address, (err) => pinnedGuardian() ?? Promise.reject(err));

/**
 * What a session pins around the tun, looked up: the VPN server's address and Guardian's, each once.
 * The exact IPv4 the proxy will dial (`server.ip`, from here on), so its upstream can't loop back
 * through the tun (Fastly is anycast; a second lookup could pick another IP). A door's is its own (serverlist.ts).
 * Through a bridge (bridge.ts), the bridge's: that's what the proxy dials.
 * Guardian too, while DNS still works: renewing the pass must not need the tunnel.
 * `over`: the session's stopped, so a lookup still out isn't waited for.
 */
export async function lookUpPins(server: { hostname: string; at?: string; via?: string; ip?: string }, over: AbortSignal): Promise<string[]> {
  over.throwIfAborted();
  const stopped = once(over, "abort").then(() => Promise.reject(over.reason));
  const [serverIp, guardianIp] = await Promise.race([Promise.all([addressOf(server), guardianAddress()]), stopped]);
  server.ip = serverIp;
  pinGuardian(guardianIp);
  return [...new Set([serverIp, guardianIp])];
}

const exec = promisify(execFile);

const TUN = "foxhole0";
// the kill switch's direct sites' addresses at most: Windows' block takes another rule (another command) per 200 (killswitch.ts)
const DIRECT_MAX = 768;
const TUN_ADDR = "198.18.0.1"; // RFC 2544 benchmark range, unlikely to clash
const RESOLV = "/etc/resolv.conf";

// Private / special ranges must skip the tunnel: the VPN refuses them
// ("Destination IP Prohibited") and tunnelling them would break LAN access.
export const PRIVATE_CIDRS = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"];

// Telegram's IPv4 ranges (core.telegram.org/resources/cidr.txt), for a Smart DNS device's router (gateway.ts). The network
// helper's allow-list is made from them: a change here needs its VERSION raised.
export const TELEGRAM_CIDRS = ["91.108.56.0/22", "91.108.4.0/22", "91.108.8.0/22", "91.108.16.0/22", "91.108.12.0/22", "149.154.160.0/20", "91.105.192.0/23", "91.108.20.0/22", "185.76.151.0/24"];

// DNS is resolved through the tunnel via DoH (the VPN forbids port 53). On Linux the
// forwarder listens on a free port it picks; systemd-resolved is pointed at it.
export { DOH_HOST }; // lives in dns.ts, where the proxy can reach it
const WATCH_MS = 3000; // how often global mode checks for a network change (Wi-Fi switch)
const AWAY_MS = 1000; // the same with no network, till it's back (not on Windows, where a check takes a PowerShell)

export interface DefaultRoute {
  gw: string | null;
  dev: string;
}

/** Parses `ip route` output for the IPv4 default route, ignoring any on `skipDev`. Pure. */
export function parseDefaultRoute(ipRoute: string, skipDev?: string): DefaultRoute | null {
  for (const line of ipRoute.split("\n")) {
    const m = line.match(/^default(?:\s+via\s+(\S+))?\s+dev\s+(\S+)/);
    if (m && m[2] !== skipDev) return { gw: m[1] ?? null, dev: m[2] };
  }
  return null;
}

/**
 * `ip route` argv sending `dest` out the real uplink, around the tun. "replace" for our own pins
 * (a crashed session's leftover mustn't fail the add); "add" where an existing route is the user's. Pure.
 */
export function pinCmd(dest: string, orig: DefaultRoute, verb: "add" | "replace" = "add"): string[] {
  return orig.gw
    ? ["ip", "route", verb, dest, "via", orig.gw, "dev", orig.dev]
    : ["ip", "route", verb, dest, "dev", orig.dev];
}

/**
 * True when a network change (Wi-Fi switch, reconnect) broke global mode's pins: the
 * uplink moved, the VPN server now routes into the tun (`serverRoute`: `ip route get`),
 * or something reset our tun's DNS (`linkDns`: `resolvectl dns foxhole0`, null when
 * DNS isn't tunnelled; `dohPort`: where the DoH forwarder listens). Pure.
 */
export function needsRepin(pinnedTo: DefaultRoute, uplink: DefaultRoute, serverRoute: string, linkDns: string | null, dohPort: number): boolean {
  if (uplink.dev !== pinnedTo.dev || uplink.gw !== pinnedTo.gw) return true;
  if (new RegExp(`\\bdev ${TUN}\\b`).test(serverRoute)) return true;
  return linkDns !== null && !new RegExp(`\\b${TUN_ADDR.replaceAll(".", "\\.")}:${dohPort}\\b`).test(linkDns);
}

/** An address to dial the local proxy on: a listen-on-all address (sharing on the network) isn't one on Windows. */
export const dialHost = (host: string): string => (["0.0.0.0", "::", ""].includes(host) ? "127.0.0.1" : host);

/** True for virtual/VPN interfaces we must not treat as the real uplink. Pure. */
export function isVpnDev(dev: string): boolean {
  return /^(tun|tap|wg|ppp|utun|gpd|nordlynx|proton|ipsec)/i.test(dev); // ipsec: macOS's IKEv2 (Windscribe's, say)
}

/**
 * Builds the `ip` commands to route everything through the tun, in two stages: a stage's
 * commands go side by side, the second's once the first's are done. Pure.
 * `bypassIps` (the VPN server, Guardian and the DNS resolvers) are pinned to the real
 * uplink so they don't loop through — or get refused by — the tunnel: before anything goes into it.
 */
export function planSetup(bypassIps: string[], orig: DefaultRoute): [ready: string[][], routes: string[][]] {
  // The tun itself comes from tun2socks (see start), so it and its routes vanish with it.
  return [
    [
      ["ip", "addr", "add", `${TUN_ADDR}/15`, "dev", TUN],
      ["ip", "link", "set", "dev", TUN, "up"],
      ...bypassIps.map((ip) => pinCmd(ip, orig, "replace")),
    ],
    [
      // The internet's two halves, narrower than any default route, so they win over the uplink's: one with no metric
      // (ifupdown's; networkd's, with a fixed address) beats any other default route. "prepend": over another VPN's
      // halves too (--force), which are left as they are.
      ["ip", "route", "prepend", "0.0.0.0/1", "dev", TUN],
      ["ip", "route", "prepend", "128.0.0.0/1", "dev", TUN],
      // The upstream is IPv4-only; blackhole IPv6 so apps can't leak around it
      // over native IPv6 (they fall back to IPv4, which goes through the tun).
      ["ip", "-6", "route", "replace", "blackhole", "default", "metric", "1"],
    ],
  ];
}

/** Reverse of planSetup, best-effort: the tun first, if it's still there, its routes with it. Pure. */
export function planTeardown(bypassIps: string[]): string[][] {
  return [
    ["ip", "link", "del", TUN],
    ["ip", "-6", "route", "del", "blackhole", "default", "metric", "1"],
    ...bypassIps.map((ip) => ["ip", "route", "del", ip]),
  ];
}

const DIRECT_TABLE = "1080";
const DIRECT_PREF = 1080;

/**
 * Split tunneling's direct sites in global mode: foxhole dials them from the uplink's address, and
 * these send that address's traffic out the uplink, past the tun's routes: main's as broad as those
 * (/1 and /0) don't count for it, its narrower ones, the LAN's and the pins, do. Pure.
 */
export function planDirect(addr: string, orig: DefaultRoute): string[][] {
  return [
    ["ip", "route", "replace", "default", ...(orig.gw ? ["via", orig.gw] : []), "dev", orig.dev, "table", DIRECT_TABLE],
    ["ip", "rule", "add", "from", addr, "lookup", "main", "suppress_prefixlength", "1", "priority", `${DIRECT_PREF}`],
    ["ip", "rule", "add", "from", addr, "lookup", DIRECT_TABLE, "priority", `${DIRECT_PREF + 1}`],
  ];
}

/** Removes planDirect's rules and table. Pure. */
export const planDirectTeardown = (): string[][] => [
  ["ip", "rule", "del", "priority", `${DIRECT_PREF}`],
  ["ip", "rule", "del", "priority", `${DIRECT_PREF + 1}`],
  ["ip", "route", "flush", "table", DIRECT_TABLE],
];

// QUIC (UDP to 80 and 443) is turned back at the tun, so browsers fall back to TCP at once. The rest of UDP goes in, for
// the VPN to carry what it takes (udp.ts: calls).
export const QUIC_REJECT = ["OUTPUT", "-o", TUN, "-p", "udp", "-m", "multiport", "--dports", "80,443", "-j", "REJECT"];
// up to 1.1.0 every UDP packet was: a killed session of then still leaves this one
const UDP_REJECT_OLD = ["OUTPUT", "-o", TUN, "-p", "udp", "-j", "REJECT"];

/**
 * What a killed global session can leave (its tun2socks still holding the tun, so a dead default
 * route keeps the computer offline; the IPv6 blackhole; the UDP reject; with the uplink `orig`,
 * the private-range pins exactly as pinCmd adds them, never a user's own route for those ranges),
 * each step best-effort. Run before a new session and by `foxhole restore`. The [0] keeps pkill
 * off its own sudo. Pure.
 */
export function planStaleCleanup(orig?: DefaultRoute | null): string[][] {
  return [
    ["pkill", "-f", "--", `--device ${TUN.slice(0, -1)}[${TUN.slice(-1)}]`], // "--": the pattern isn't an option
    ["ip", "link", "del", TUN],
    ["ip", "-6", "route", "del", "blackhole", "default", "metric", "1"],
    ["iptables", "-D", ...QUIC_REJECT],
    ["iptables", "-D", ...UDP_REJECT_OLD],
    ...planDirectTeardown(),
    ...(orig ? PRIVATE_CIDRS.map((cidr) => ["ip", "route", "del", ...pinCmd(cidr, orig).slice(3), "proto", "boot", "metric", "0"]) : []),
  ];
}

/**
 * Whether a killed session left anything for planStaleCleanup, going by what any user can read: the network devices
 * (netDevs), `ip route`, `ip -6 route` and `ip rule`. Not its iptables rules: only root can list those. Pure.
 */
export function staleLeft(devs: string, routes: string, routes6: string, rules: string, orig: DefaultRoute): boolean {
  // `ip route` names the proto and metric of any route but one added as pinCmd's are
  const plain = routes.split("\n").filter((l) => !/ (proto|metric) /.test(l));
  return (
    devs.includes(`${TUN}:`) ||
    /^blackhole default .*\bmetric 1\b/m.test(routes6) ||
    new RegExp(`^(${DIRECT_PREF}|${DIRECT_PREF + 1}):`, "m").test(rules) ||
    PRIVATE_CIDRS.some((cidr) => plain.some((l) => `${l} `.startsWith(`${pinCmd(cidr, orig).slice(3).join(" ")} `)))
  );
}

/** The network devices there are, each with a ":" after its name, as /proc/net/dev has them: `ip link` too, where that can't be read. */
const netDevs = (): Promise<string> => readFile("/proc/net/dev", "utf8").catch(() => exec("ip", ["link"]).then((r) => r.stdout));

/** planStaleCleanup as one shell script, so that one root shell (or one sudo) runs it all. */
export function staleCleanupScript(orig?: DefaultRoute | null): string {
  return planStaleCleanup(orig).map((argv) => `${argv.map((a) => `'${a}'`).join(" ")} 2>/dev/null`).join("; ") + "; true";
}

/**
 * Detects another full-tunnel VPN: its device, or null. Besides a VPN device on the default, many
 * VPNs install 0.0.0.0/1 + 128.0.0.0/1 (more specific than 0.0.0.0/0), which win regardless of
 * metric, as foxhole does (its own, a killed session's, aren't another VPN's). Pure.
 */
export function conflictingVpn(ipRoute: string, orig: DefaultRoute): string | null {
  if (isVpnDev(orig.dev)) return orig.dev;
  const split = ipRoute.split("\n").find((l) => /^(0|128)\.0\.0\.0\/1\s/.test(l) && !l.includes(` dev ${TUN} `));
  return split ? (/\bdev\s+(\S+)/.exec(split)?.[1] ?? SPLIT_ROUTES) : null;
}

// Which VPN is on, where its device (tun0) says little: by its device's name, else by a process that runs only while its
// tunnel's up. An app's always-on parts (its window, a service: Windscribe's, Clash Verge's) say nothing, so aren't here.
const VPN_DEVS: [RegExp, string][] = [
  [/mullvad/i, "Mullvad VPN"],
  [/^windscribe/i, "Windscribe"], // Windows names adapters for their apps
  [/^nordlynx/i, "NordVPN"],
  [/^(proton|pvpn)/i, "Proton VPN"],
  [/^(meta|mihomo|clash)/i, "Clash"],
  [/^cscotun/i, "Cisco AnyConnect"],
  [/^gpd/i, "GlobalProtect"],
  [/^tailscale/i, "Tailscale"],
  [/^wg/i, "WireGuard"],
];
const VPN_TUNNELS: [RegExp, string][] = [
  [/windscribe(openv|wire|wstun|ikev)/i, "Windscribe"], // its OpenVPN, WireGuard, Stealth (ps cuts names to 15 letters)
  [/(^|[\\/])openconnect(\.exe)?$/i, "OpenConnect"],
  [/(^|[\\/])openvpn(\.exe)?$/i, "OpenVPN"],
];
export const SPLIT_ROUTES = "0/1 split routes"; // another VPN's, on a device not known

/** Which VPN apps these are, by `dev`'s name, else the tunnels among these processes' names, each once. Pure. */
export function vpnAppsIn(dev: string | null, processes: string[]): string[] {
  const byDev = dev && VPN_DEVS.find(([re]) => re.test(dev))?.[1];
  if (byDev) return [byDev];
  return [...new Set(processes.map((p) => VPN_TUNNELS.find(([re]) => re.test(p.trim()))?.[1]).filter((n): n is string => !!n))];
}

/** The VPN apps on `dev` now, for OtherVpnError: [] when none's known, or the processes can't be listed. */
export async function runningVpnApps(dev: string | null): Promise<string[]> {
  try {
    if (IS_WIN) return vpnAppsIn(dev, (await exec("tasklist", ["/fo", "csv", "/nh"], { windowsHide: true })).stdout.split(/\r?\n/).map((l) => l.split('","')[0].replace(/^"/, "")));
    return vpnAppsIn(dev, (await exec("ps", ["-A", "-o", "comm="])).stdout.split("\n"));
  } catch {
    return [];
  }
}

/**
 * Another VPN takes all the traffic (`dev`: its device, where it's known; `apps`: the VPN apps running): whole-system
 * mode's routes would lose to its, and its kill switch, where it has one, would stop what goes around it. The proxy
 * works alongside it, its connections going through that VPN.
 */
export class OtherVpnError extends Error {
  constructor(
    readonly dev: string | null,
    readonly apps: string[] = [],
  ) {
    const on = dev && dev !== SPLIT_ROUTES ? `on ${dev}` : null;
    const what = [apps.join(" or "), on].filter(Boolean).join(", ") || SPLIT_ROUTES;
    super(`Another VPN is on (${what}) and takes all the traffic: turn it off for whole-system mode; the proxy works alongside it`);
  }
}

/**
 * Another VPN taking all the traffic now, said before whole-system mode asks for a password (GlobalSession's start
 * looks again, and refuses it): Linux and macOS, whose routes are read without root; null elsewhere, or when none is.
 */
export async function otherVpn(): Promise<OtherVpnError | null> {
  try {
    let dev: string | null = null;
    if (process.platform === "linux") {
      const { stdout } = await exec("ip", ["route"]);
      const orig = parseDefaultRoute(stdout, TUN);
      dev = orig && conflictingVpn(stdout, orig);
    } else if (process.platform === "darwin") dev = await macOtherVpn();
    return dev ? new OtherVpnError(dev, await runningVpnApps(dev)) : null;
  } catch {
    return null; // start() looks again
  }
}

async function run(argv: string[], quiet = false): Promise<void> {
  try {
    await exec(argv[0], argv.slice(1), { windowsHide: true }); // no console window flashing up from the desktop app
  } catch (err) {
    // The tool's own words: netsh prints its errors on stdout
    const { stderr, stdout, message } = err as { stderr?: string; stdout?: string; message: string };
    if (!quiet) throw new Error(`${argv.join(" ")} → ${(stderr || stdout || message).trim()}`);
  }
}

/** Waits for all of `steps`, the rest too once one's failed (what undoes them mustn't meet one still under way), then throws the first failure, if any. */
export async function together<T extends unknown[]>(steps: [...{ [K in keyof T]: Promise<T[K]> }]): Promise<T> {
  await Promise.allSettled(steps);
  return Promise.all(steps) as Promise<T>;
}

const GO_ARCH: Record<string, string> = { x64: "amd64", arm64: "arm64" };
const IS_WIN = process.platform === "win32";
const EXE = IS_WIN ? ".exe" : "";

/** How ensureTun2socks downloads: through foxhole's own proxy (the VPN: GitHub can be slow or blocked where the user is), with progress. */
export interface DownloadVia {
  proxy?: { host: string; port: number };
  say?: (msg: string) => void; // progress for the TUI's status line; without it the CLI prints one line
}

/** Opens a connection to host:port that isn't the local proxy's: Firefox VPN's own, while it's off (proxy.ts vpnTunnel). */
export type Tunnel = (host: string, port: number) => Promise<Duplex>;

/** GETs `url` over https through `proxy`'s HTTP CONNECT, or a tunnel it opens, when given; resolves with the response, redirects not followed. */
export function httpsGet(url: string, proxy?: DownloadVia["proxy"] | Tunnel, headers: Record<string, string> = {}, signal?: AbortSignal): Promise<IncomingMessage> {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const request = (socket?: Duplex) => {
      // No `agent` option: with one (even `false`), Node ignores createConnection and dials directly. Without
      // an agent it can't tell https's port either, so say it, or the Host header gets ":80" (a redirect loop).
      const opts = { defaultPort: 443, headers, ...(signal && { signal }), ...(socket && { createConnection: () => tls.connect({ socket, servername: u.hostname }) }) };
      const req = https.get(u, opts, resolve);
      // idle 30 s (60 if a write came last: Node lets that lapse pass): a stalled download fails. req.setTimeout:
      // the `timeout` option isn't set on a socket createConnection gives
      req.setTimeout(30_000, () => req.destroy(new Error("timed out"))).on("error", reject);
    };
    if (!proxy) return request();
    if (typeof proxy === "function") return void proxy(u.hostname, Number(u.port || 443)).then(request, reject);
    const tunnel = http.request({ host: proxy.host, port: proxy.port, method: "CONNECT", path: `${u.hostname}:${u.port || 443}`, timeout: 30_000, ...(signal && { signal }) });
    tunnel.on("connect", (res, socket) => {
      if (res.statusCode === 200) return request(socket);
      socket.destroy();
      reject(new Error(`proxy answered ${res.statusCode}`));
    });
    tunnel.on("timeout", () => tunnel.destroy(new Error("timed out"))).on("error", reject).end();
  });
}

/**
 * GETs `url` into memory (through `proxy`'s CONNECT when given), following redirects; gzipped on the way where the
 * server will (lists: a third of the data). `limit.max`: an answer of more bytes than that, as sent or unpacked, is
 * refused as it comes (a small file's server can't fill the memory); `limit.signal` ends it (the caller's deadline:
 * the 30 s here are between two pieces, and a server sending a byte now and then never runs into them). An answer
 * that isn't the file fails with its HTTP `status` on the error.
 */
export async function download(url: string, proxy?: DownloadVia["proxy"] | Tunnel, onData: (got: number, total: number) => void = () => {}, hops = 5, limit: { max?: number; signal?: AbortSignal } = {}): Promise<Buffer> {
  const res = await httpsGet(url, proxy, { "accept-encoding": "gzip" }, limit.signal);
  const { statusCode = 0, headers } = res;
  if (statusCode >= 300 && statusCode < 400 && headers.location && hops > 0) {
    res.resume();
    return download(new URL(headers.location, url).href, proxy, onData, hops - 1, limit);
  }
  if (statusCode !== 200) {
    res.resume();
    throw Object.assign(new Error(`HTTP ${statusCode}`), { status: statusCode });
  }
  const max = limit.max ?? Infinity;
  const total = Number(headers["content-length"]) || 0;
  const chunks: Buffer[] = [];
  let got = 0;
  return new Promise((resolve, reject) => {
    const tooBig = () => new Error(`more than ${max} bytes`);
    if (total > max) return void (res.destroy(), reject(tooBig()));
    res.on("data", (c: Buffer) => {
      if ((got += c.length) > max) return void (res.destroy(), reject(tooBig()));
      chunks.push(c);
      onData(got, total);
    });
    res.on("end", () => {
      const body = Buffer.concat(chunks);
      if (headers["content-encoding"] !== "gzip") return resolve(body);
      gunzip(body, Number.isFinite(max) ? { maxOutputLength: max } : {}, (err, out) => (err ? reject(err) : resolve(out)));
    });
    res.on("error", reject);
  });
}

/** Downloads `url` and unpacks the zip into a fresh temp folder; returns that folder. */
async function fetchZip(url: string, via: DownloadVia, sha256?: string): Promise<string> {
  const name = basename(new URL(url).pathname);
  if (!via.say) console.log(dim(`downloading ${name}…`));
  let shown = "";
  const mb = (n: number) => (n / 1e6).toFixed(1);
  const progress = (got: number, total: number) => {
    const msg = total ? `downloading ${name} (once)… ${mb(got)} of ${mb(total)} MB` : `downloading ${name} (once)… ${mb(got)} MB`;
    if (msg !== shown) via.say?.((shown = msg));
  };
  let body: Buffer | undefined;
  let failure: unknown;
  for (const proxy of via.proxy ? [via.proxy, undefined] : [undefined]) {
    try {
      body = await download(url, proxy, progress); // through the VPN first, then directly
      break;
    } catch (err) {
      failure = err;
    }
  }
  if (!body) throw new Error(`download failed: ${(failure as Error).message}`);
  if (sha256 && createHash("sha256").update(body).digest("hex") !== sha256) {
    throw new Error(`${name}: checksum mismatch`);
  }
  const tmp = mkdtempSync(join(tmpdir(), "foxhole-vpn-t2s-"));
  const zip = join(tmp, name);
  writeFileSync(zip, body);
  // Windows 10+ ships bsdtar, which unpacks zips; it has no unzip.
  // Windows' own: Git's tar, first in Git Bash's PATH, is GNU's, which doesn't
  if (IS_WIN) await exec(join(process.env.SystemRoot ?? "C:\\Windows", "System32", "tar.exe"), ["-xf", zip, "-C", tmp]);
  // no unzip on Ubuntu Server and minimal installs; Python is always there
  else await exec("unzip", ["-oq", zip, "-d", tmp]).catch(() => exec("python3", ["-m", "zipfile", "-e", zip, tmp]));
  return tmp;
}

/** Downloads the prebuilt tun2socks from GitHub releases to `dest`. */
async function downloadTun2socks(dest: string, via: DownloadVia): Promise<void> {
  const arch = GO_ARCH[process.arch];
  if (!["linux", "darwin", "win32"].includes(process.platform) || !arch) {
    throw new Error(`no prebuilt tun2socks for ${process.platform}/${process.arch}`);
  }
  const os = IS_WIN ? "windows" : process.platform;
  const tmp = await fetchZip(`https://github.com/xjasonlyu/tun2socks/releases/latest/download/tun2socks-${os}-${arch}.zip`, via);
  try {
    const bin = readdirSync(tmp).find((f) => /^tun2socks/.test(f) && !/\.(zip|md|txt)$/i.test(f));
    if (!bin) throw new Error("tun2socks binary not found in archive");
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(tmp, bin), dest); // copy, not rename: /tmp may be a different fs
    chmodSync(dest, 0o755);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// tun2socks on Windows needs the Wintun driver DLL beside it; pinned to the
// release's published SHA-256 (https://www.wintun.net).
const WINTUN_URL = "https://www.wintun.net/builds/wintun-0.14.1.zip";
const WINTUN_SHA256 = "07c256185d6ee3652e09fa55c0b673e2624b565e02c4b9091c79ca7d2f24ef51";

/** Puts wintun.dll next to the tun2socks binary at `exe`, if it isn't there yet. */
async function ensureWintun(exe: string, via: DownloadVia): Promise<void> {
  const dll = join(dirname(exe), "wintun.dll");
  if (existsSync(dll)) return;
  const arch = GO_ARCH[process.arch];
  const tmp = await fetchZip(WINTUN_URL, via, WINTUN_SHA256);
  try {
    copyFileSync(join(tmp, "wintun", "bin", arch, "wintun.dll"), dll);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

/**
 * Finds tun2socks, or obtains it. Prefers the prebuilt GitHub binary (works
 * where Go's module proxy is blocked); falls back to `go install` via a mirror
 * that bypasses the often-blocked proxy.golang.org.
 */
export async function ensureTun2socks(via: DownloadVia = {}): Promise<string> {
  const home = userHome();
  const cache = join(home, ".cache", "foxhole-vpn", `tun2socks${EXE}`);
  if (IS_WIN) {
    // Only our own copy: it must sit next to wintun.dll, which we can put there.
    try {
      await exec(cache, ["--version"]);
    } catch {
      await downloadTun2socks(cache, via);
    }
    await ensureWintun(cache, via);
    return cache;
  }
  // one on PATH by its full path: the network helper's install copies it from there, run from no folder in particular
  const onPath = (process.env.PATH ?? "").split(":").map((dir) => dir && join(dir, "tun2socks")).find((p) => p && existsSync(p));
  for (const probe of [onPath || "tun2socks", join(home, "go/bin/tun2socks"), cache]) {
    try {
      await exec(probe, ["--version"]);
      return probe;
    } catch {
      /* keep looking */
    }
  }
  try {
    await downloadTun2socks(cache, via);
    return cache;
  } catch (err) {
    (via.say ?? ((m: string) => console.log(dim(m))))(`prebuilt download failed (${(err as Error).message}); trying go…`);
  }
  try {
    const proxy = via.proxy && `http://${via.proxy.host}:${via.proxy.port}`; // go honors these: through the VPN too
    await exec("go", ["install", "github.com/xjasonlyu/tun2socks/v2@latest"], {
      env: { ...process.env, GOPROXY: "https://goproxy.cn,direct", GOSUMDB: "off", ...(proxy && { HTTPS_PROXY: proxy, HTTP_PROXY: proxy }) },
    });
    return join(home, "go/bin/tun2socks");
  } catch (err) {
    throw new Error(`Could not obtain tun2socks. Download it from https://github.com/xjasonlyu/tun2socks/releases and put it on your PATH or at ${cache} (${(err as Error).message})`);
  }
}

/**
 * The DNS resolvers in use, to be pinned to the real uplink. The VPN refuses
 * port-53 traffic ("Destination IP Prohibited") and can't carry UDP, so DNS
 * must bypass the tunnel. Reads systemd-resolved's upstreams (which ignore
 * /etc/resolv.conf) and any real nameserver in resolv.conf.
 */
// Skip resolvers reached via their own interface, not the real uplink: loopback
// (127/8) and Tailscale's CGNAT range (100.64/10, e.g. MagicDNS 100.100.100.100).
function pinnableResolver(ip: string): boolean {
  if (ip.startsWith("127.")) return false;
  const [a, b] = ip.split(".").map(Number);
  if (a === 100 && b >= 64 && b <= 127) return false;
  return true;
}

/** The uplink's own DNS server, as the network manager set it: where split tunneling looks up direct sites. */
async function uplinkResolver(dev: string): Promise<string | null> {
  const out = await exec("resolvectl", ["dns", dev]).then((r) => r.stdout, () => "");
  return out.match(/\b\d{1,3}(?:\.\d{1,3}){3}\b/)?.[0] ?? null;
}

async function dnsUpstreams(): Promise<string[]> {
  const ips = new Set<string>();
  try {
    const { stdout } = await exec("resolvectl", ["dns"]);
    for (const m of stdout.matchAll(/\b(\d{1,3}(?:\.\d{1,3}){3})\b/g)) ips.add(m[1]);
  } catch {
    /* resolvectl absent */
  }
  try {
    for (const line of readFileSync(RESOLV, "utf8").split("\n")) {
      const m = line.match(/^\s*nameserver\s+(\d{1,3}(?:\.\d{1,3}){3})/);
      if (m) ips.add(m[1]);
    }
  } catch {
    /* no resolv.conf */
  }
  return [...ips].filter(pinnableResolver);
}

// ── Privilege: run the networking commands either directly (already root) or
// via `sudo -S` (password fed on stdin, collected in the app). ────────────────

export interface Priv {
  run(argv: string[], quiet?: boolean): Promise<void>;
  /** With `lifeline`, the child's stdin stays open: it reads EOF once foxhole is gone, however it went. */
  spawn(argv: string[], lifeline?: boolean): ReturnType<typeof spawn>;
  /** The session is done with it: Windows' elevated helper (uacPriv) exits. */
  close?(): void;
  /** The root shell that undoes a killed session, where a shell can't be asked for (helper.ts). */
  guard?(orig: DefaultRoute): ReturnType<typeof spawn>;
  /** macOS's DNS relay without root (helper.ts): how to start it, and what its route commands go through. */
  relay?: { spawn(argv: string[]): ReturnType<typeof spawn>; via: string[] };
  /** The kill switch through the network helper (killswitch.ts, helper.ts): on, letting out `ips`; null: off. */
  killSwitch?(ips: string[] | null): Promise<void>;
}

/**
 * Already running as root (or as Administrator on Windows). tun2socks stderr is
 * shown (CLI use), or with `toLog` sent to the in-app log (the TUI's screen).
 */
export function directPriv(toLog = false): Priv {
  return {
    run,
    spawn: (argv, lifeline = false) => {
      const stdin = lifeline ? "pipe" : "ignore";
      if (!toLog) return spawn(argv[0], argv.slice(1), { stdio: [stdin, "ignore", verbose ? "inherit" : "ignore"] });
      const p = spawn(argv[0], argv.slice(1), { stdio: [stdin, "ignore", "pipe"], windowsHide: true });
      logStream(basename(argv[0]), p.stderr!);
      return p;
    },
  };
}

/** True if this process may change routing: root, or an elevated process on Windows. */
export async function isPrivileged(): Promise<boolean> {
  return IS_WIN ? isWindowsAdmin() : process.getuid?.() === 0;
}

/** No password to ask for: root or Administrator already, or on Windows, a helper started through its admin prompt (UAC). */
export async function adminPriv(toLog = false): Promise<Priv> {
  return IS_WIN && !(await isWindowsAdmin()) ? uacPriv() : directPriv(toLog);
}

// Linux: sudo in a session of its own, with no terminal. sudo-rs (Ubuntu 26.04's sudo) otherwise opens
// ours and relays what's typed there to the command, so the TUI's keys would go to tun2socks instead.
// The password still comes on stdin (-S). Not macOS: its Touch ID prompt is left as it is.
const SUDO_SESSION = { detached: process.platform === "linux" };

/** `sudo -S <args>`, to be given its password on stdin. */
function sudo(args: string[], stderr: "pipe" | "ignore" = "pipe"): ReturnType<typeof spawn> {
  const p = spawn("sudo", ["-S", "-p", "", ...args], { stdio: ["pipe", "ignore", stderr], ...SUDO_SESSION });
  // One that's done before that's written (the computer's busy, and it needed none) makes writing it fail, which would
  // end Foxhole if nothing heard it. How it went is its exit's to say.
  p.stdin!.on("error", () => {});
  return p;
}

/** Runs `sudo -S <args>` with `input` on stdin; true if it succeeds. */
function sudoOk(args: string[], input: string): Promise<boolean> {
  return new Promise((resolve) => {
    const p = sudo(args, "ignore");
    p.on("error", () => resolve(false));
    p.on("exit", (code) => resolve(code === 0));
    p.stdin!.end(input);
  });
}

/** Checks a sudo password without running anything. */
export const validateSudo = (password: string): Promise<boolean> => sudoOk(["-k", "-v"], password + "\n");

/** True when a PAM config has an active pam_tid line: sudo takes a fingerprint (Touch ID). Pure. */
export const pamTouchId = (pam: string): boolean => /^\s*auth\s+\S+\s+pam_tid\.so\b/m.test(pam);

/** macOS set up to authorize sudo by Touch ID, where a typed password would go unused. */
export function sudoUsesTouchId(): boolean {
  if (process.platform !== "darwin") return false;
  return ["/etc/pam.d/sudo_local", "/etc/pam.d/sudo"].some((f) => {
    try {
      return pamTouchId(readFileSync(f, "utf8"));
    } catch {
      return false; // missing or unreadable: ask for the password, as without Touch ID
    }
  });
}

/**
 * Authorizes sudo by Touch ID (macOS shows its fingerprint prompt) and, unlike validateSudo,
 * keeps it cached for the commands that follow. No password goes in, so a cancelled prompt
 * (or no sensor: lid closed) fails instead of waiting for one.
 */
export const touchIdSudo = (): Promise<boolean> => sudoOk(["-v"], "");

/** Elevates each command with `sudo -S`, feeding the password on stdin ("" after Touch ID: sudo uses what it cached). */
/** `prefix`: sudo's own options and the command each one goes through (helper.ts). */
export function sudoPriv(password: string, prefix: string[] = []): Priv {
  // Nothing at all without a password: an empty line would count as a wrong attempt.
  const feed = (p: ReturnType<typeof spawn>) => p.stdin!.end(password && password + "\n");
  return {
    run: (argv, quiet = false) =>
      new Promise<void>((resolve, reject) => {
        const p = sudo([...prefix, ...argv]);
        let err = "";
        p.stderr!.on("data", (d) => (err += d));
        p.on("error", reject);
        p.on("exit", (code) => (code === 0 || quiet) && resolve());
        // not at its exit: what it said may still be on its way
        p.on("close", (code) => reject(new Error(`${argv.join(" ")} → ${err.trim() || `exit ${code}`}`)));
        feed(p);
      }),
    spawn: (argv, lifeline = false) => {
      // stderr goes to the in-app log (the TUI's Logs popup), not the terminal: it would
      // corrupt the screen. Always read, so a chatty child never blocks on a full pipe.
      const p = sudo([...prefix, ...argv]);
      logStream(argv.includes("--input-type=module") ? "dns relay" : basename(argv[0]), p.stderr!);
      if (lifeline) p.stdin!.write(password && password + "\n");
      else feed(p);
      return p;
    },
  };
}

// ── Shared global session: the privileged half, usable by the CLI and the TUI.
// The caller runs the SOCKS proxy (as the user) and selects conn.server first.

/** How a platform follows the real uplink across network changes (Wi-Fi switch, reconnect). */
export interface Rerouter<U> {
  /** The real uplink (not our tunnel), or null while offline. */
  uplink(): Promise<U | null>;
  /** True when the bypass routes (or DNS) no longer lead out through `uplink`. */
  broken(uplink: U): Promise<boolean>;
  /**
   * Moves the bypass routes (and DNS where it's per-network) to `uplink`. The tunnel stays up, so nothing leaks. `moved`
   * is called as soon as the VPN's server is reached by it, before what can wait.
   */
  repin(uplink: U, moved: () => Promise<void>): Promise<void>;
  /** "en0 (192.168.1.1)", for messages. */
  label(uplink: U): string;
}

export interface GlobalSessionOptions {
  priv: Priv;
  server: { hostname: string; at?: string; via?: string; ip?: string };
  proxyHost: string;
  proxyPort: number;
  tun2socksPath: string;
  force: boolean;
  /** The kill switch (killswitch.ts): nothing leaves around the tunnel but the pins, even once the session's gone. */
  killSwitch?: boolean;
}

export class GlobalSession {
  readonly #o: GlobalSessionOptions;
  #ks: KillSwitch | null = null; // the kill switch, while it's wanted (or couldn't be taken off)
  #ksError: string | null = null; // why it couldn't go on, follow the pins, or come off
  #ksQueue: Promise<void> = Promise.resolve(); // its changes, one at a time
  #directIps = new Set<string>(); // split tunneling's direct addresses it lets out, the least recently dialed first
  #bypassIps: string[] = [];
  #addedPrivate: string[] = [];
  #udpBlocked = false;
  #dns: DnsForwarder | null = null;
  #t2s: ReturnType<typeof spawn> | null = null;
  #guard: ReturnType<typeof spawn> | null = null;
  #localDns: { server: string; from: string } | null = null; // where direct sites are looked up
  #exitCb: ((why: number | string | null) => void) | null = null;
  #netCb: ((event: "lost" | "restored", detail: string) => void) | null = null;
  #stopped = false;
  #starting: Promise<void> | null = null; // start(), till it's done or failed
  #stopping: Promise<void> | null = null; // stop(), likewise
  readonly #over = new AbortController(); // stopped: a start() still under way goes no further
  #orig: DefaultRoute | null = null; // the uplink the pins currently go through
  #moving = false; // to another network (#repin), or it failed midway: #broken has it done again
  #pinnedIps: string[] = []; // VPN server + Guardian, kept across re-pins
  #directRules = false; // planDirect's are in
  #watchTimer: NodeJS.Timeout | null = null;
  #tick: Promise<void> | null = null;
  readonly #mac: DarwinRouting | WindowsRouting | null;

  constructor(o: GlobalSessionOptions) {
    // tun2socks and the DNS forwarder dial the proxy, even when it listens on all addresses
    this.#o = { ...o, proxyHost: dialHost(o.proxyHost) };
    this.#mac = process.platform === "darwin" ? new DarwinRouting(this.#o) : IS_WIN ? new WindowsRouting(this.#o) : null;
    if (o.killSwitch) this.#ks = new KillSwitch(this.#o.priv);
  }

  /** Whether the kill switch is this session's (on, or couldn't come off). */
  get killSwitch(): boolean {
    return !!this.#ks;
  }

  /** Why the kill switch couldn't go on, follow the session's pins, or come off (it may still be blocking); null: fine. */
  get killSwitchError(): string | null {
    return this.#ksError;
  }

  /** The kill switch on or off while the session's on. */
  async setKillSwitch(on: boolean): Promise<void> {
    if (on === !!this.#ks) return;
    this.#o.killSwitch = on; // macOS's DNS relay reads it (DarwinRouting: its split)
    if (on) this.#ks = new KillSwitch(this.#o.priv);
    else await this.#ksOff();
    await this.#direct();
    this.splitChanged();
    await this.#ksSync();
  }

  /**
   * Has the kill switch let out what the session reaches around the tunnel as it is now: its pins, and split tunneling's
   * direct sites as they're dialed, like Windscribe's firewall does (and the address proxy.ts probes direct with, never
   * routed). Its trouble is kept (killSwitchError), not thrown.
   */
  #ksSync(): Promise<void> {
    return (this.#ksQueue = this.#ksQueue.then(async () => {
      if (!this.#ks || this.#stopped) return;
      const pins = this.#mac ? this.#mac.allowed() : this.#bypassIps;
      try {
        // Windows refuses DNS outright, unless it's direct (its resolvers among the pins); elsewhere the pins come first
        await this.#ks.on([...pins, ...this.#directIps, PROBE.host], !(this.#mac instanceof WindowsRouting && this.#mac.directDns));
        this.#ksError = null;
      } catch (err) {
        this.#ksError = (err as Error).message;
      }
    }));
  }

  /**
   * A direct site's address let out, before the proxy dials it. ponytail: an address a rule no longer sends direct
   * stays let out till the session ends; past DIRECT_MAX the least recently dialed goes (each new one rewrites Windows'
   * block, a command per 200), and a connection still open to it may be cut.
   */
  #allowDirect(ip: string): Promise<void> {
    const had = this.#directIps.delete(ip);
    this.#directIps.add(ip); // last: the most recently dialed
    if (had) return this.#ksQueue; // let out, or about to be
    if (this.#directIps.size > DIRECT_MAX) this.#directIps.delete(this.#directIps.values().next().value!);
    return this.#ksSync();
  }

  /** Takes the kill switch off, after its changes under way; one that won't come off stays, and says why. */
  #ksOff(): Promise<void> {
    return (this.#ksQueue = this.#ksQueue.then(async () => {
      try {
        await killSwitchOff(this.#o.priv);
        this.#ks = null;
        this.#ksError = null;
      } catch (err) {
        this.#ksError = `couldn't take it off: ${(err as Error).message}`;
      }
    }));
  }

  /** Called if tun2socks dies unexpectedly, with its exit code, or the signal that killed it. */
  onExit(cb: (why: number | string | null) => void): void {
    this.#exitCb = cb;
  }

  /** Called when a network change breaks the routing ("lost", repeated if the reason changes) and once it's fixed ("restored"). */
  onNetworkChange(cb: (event: "lost" | "restored", detail: string) => void): void {
    this.#netCb = cb;
  }

  /** Sets up routing + tun2socks. Returns the pinned server IP and DNS mode. */
  start(): Promise<{ serverIp: string; dns: string }> {
    const started = this.#start();
    this.#starting = started.then(() => {}, () => {});
    return started;
  }

  async #start(): Promise<{ serverIp: string; dns: string }> {
    holdDirect(); // until #direct(): the tun's routes come first
    if (this.#mac) {
      const res = await this.#mac.start((code, signal) => this.#exitCb?.(code ?? signal), this.#over.signal);
      // relay mode's direct connections (what the relay can't carry) get routed around the tun first, by address
      const mac = this.#mac;
      if (mac instanceof DarwinRouting) {
        setPinDirect((ip) => mac.pin(ip));
        setLendDirect((ip) => mac.lend(ip)); // a relay check's way around the tunnel, for its while
      }
      await this.#direct();
      this.#arm(this.#mac as Rerouter<unknown>);
      await this.#ksSync(); // last: the session's up, and its pins known
      return res;
    }
    if (process.platform !== "linux") throw new Error("global mode needs Linux, macOS or Windows; use `proxy` instead");
    const { priv, server, force } = this.#o;
    const read = (...args: string[]) => exec("ip", args).then((r) => r.stdout); // reading needs no root
    const [routes, routes6, rules, devs] = await Promise.all([read("route"), read("-6", "route").catch(() => ""), read("rule").catch(() => ""), netDevs()]);
    const orig = parseDefaultRoute(routes, TUN); // past a killed session's
    if (!orig) throw new Error("No default route found; are you online?");
    const other = conflictingVpn(routes, orig);
    if (other && !force) throw new OtherVpnError(other, await runningVpnApps(other));
    if (!existsSync("/dev/net/tun")) {
      throw new Error(
        existsSync("/.dockerenv")
          ? "this container can't route your computer: start it with the global-mode command (README: In a sandbox)"
          : "no /dev/net/tun: load the tun module (sudo modprobe tun)",
      );
    }
    const over = this.#over.signal;
    over.throwIfAborted();
    this.#orig = orig;
    // If foxhole itself is killed (kill -9, the OOM killer), the kernel closes its end of this root
    // shell's stdin, and the shell undoes the session as `foxhole restore` would.
    this.#guard = priv.guard?.(orig) ?? priv.spawn(["sh", "-c", `cat >/dev/null; ${staleCleanupScript(orig)}`], true);
    // a killed earlier session must not stack under this one
    if (staleLeft(devs, routes, routes6, rules, orig)) for (const step of planStaleCleanup(orig)) await priv.run(step, true);

    // tun2socks creates the tun itself: however it ends (a crash, the terminal closed), the device
    // and its routes go with it, never a dead default route that keeps the computer offline.
    const t2s = (this.#t2s = priv.spawn([this.#o.tun2socksPath, "--device", TUN, "--proxy", `socks5://${this.#o.proxyHost}:${this.#o.proxyPort}`]));
    t2s.on("exit", (code, signal) => this.#exitCb?.(code ?? signal)); // a signal when killed: no code

    // What waits for nothing goes side by side: each command is a sudo of its own (20 to 50 ms), and the thirty or so
    // there were in a row took 3 s. Nothing goes into the tun before the pins are in, and IPv6 isn't blocked before the
    // names are looked up: the network's DNS may be reached over it.
    const go = (steps: string[][]) => (over.throwIfAborted(), together(steps.map((argv) => priv.run(argv))));
    const found = lookUpPins(server, over).then((ips) => void (this.#pinnedIps = this.#bypassIps = ips));
    const ready = (async () => {
      await together([found, this.#tunThere(t2s), this.#pinPrivate(orig)]);
      await go(planSetup(this.#pinnedIps, orig)[0]);
    })();
    const routed = (async () => {
      await ready;
      await go(planSetup(this.#pinnedIps, orig)[1]);
      await this.#direct();
    })();
    const [dns] = await together([this.#tunnelDns(orig, found, ready), routed, this.#rejectQuic()]);
    this.#arm({
      uplink: async () => parseDefaultRoute((await exec("ip", ["route"])).stdout, TUN),
      broken: (up) => this.#broken(up),
      repin: (up, moved) => this.#repin(up, moved),
      label: (up) => `${up.dev}${up.gw ? ` (${up.gw})` : ""}`,
    });
    await this.#ksSync(); // last: the session's up, and its pins known
    return { serverIp: server.ip!, dns };
  }

  /** Waits for tun2socks (`t2s`) to have created the tun. */
  async #tunThere(t2s: ReturnType<typeof spawn>): Promise<void> {
    for (const end = Date.now() + 5000; !(await netDevs()).includes(`${TUN}:`); ) {
      // t2s, not this.#t2s: its exit callback may already have stopped the session, which clears that
      if (Date.now() > end || (t2s.exitCode ?? t2s.signalCode) !== null) throw new Error(`tun2socks didn't create ${TUN}`);
      this.#over.signal.throwIfAborted();
      await new Promise((r) => setTimeout(r, 10));
    }
  }

  /**
   * DNS: resolve through the tunnel via DoH so lookups aren't done on (and
   * can't be blocked by) the local network. Point systemd-resolved at a local
   * forwarder that speaks DoH over the proxy, set on our own tun: the uplink's
   * DNS belongs to the network manager (reverting it there left no DNS at all
   * until a reconnect), and ours goes away with the tun. The forwarder listens on the
   * tun's own address (once that's `ready`): resolved before systemd 250 (Ubuntu 22.04) sends a link's lookups
   * out that link, so a loopback one there never answers; ours is delivered locally either
   * way. If there's no resolved, fall back to pinning the resolvers to the real uplink. Returns the DNS mode.
   */
  async #tunnelDns(orig: DefaultRoute, found: Promise<void>, ready: Promise<void>): Promise<string> {
    const { priv, server } = this.#o;
    try {
      if (server.via) await found; // a bridge's name has many addresses: its connections are to be on the pinned one
      this.#dns = await startDnsForwarder({
        socksHost: this.#o.proxyHost,
        socksPort: this.#o.proxyPort,
        dohHost: DOH_HOST,
        host: TUN_ADDR,
        port: 0, // a fixed port can be taken: 5353 is mDNS's (avahi)
        connections: 8, // as on macOS and Windows: one slow lookup mustn't hold up the rest
        local: () => (directReady() ? this.#localDns : null),
        after: ready,
      });
      await this.#pointDns();
      return `tunnelled (DoH via ${DOH_HOST})`;
    } catch (err) {
      await ready; // its failure is start()'s, not DNS's
      await priv.run(["resolvectl", "revert", TUN], true);
      await this.#dns?.close();
      this.#dns = null;
      const dnsIps = await dnsUpstreams();
      if (dnsIps.length === 0) dnsIps.push("1.1.1.1");
      this.#bypassIps = [...new Set([...this.#pinnedIps, ...dnsIps])]; // first: stop() removes what got added if a pin fails
      this.#over.signal.throwIfAborted();
      await together(dnsIps.map((ip) => priv.run(pinCmd(ip, orig, "replace"))));
      return `direct: ${dnsIps.join(", ")} (${(err as Error).message} — DNS may be visible locally)`;
    }
  }

  /**
   * Reject QUIC into the tunnel (QUIC_REJECT): over the VPN it would crawl, and the REJECT makes Chrome's fallback to
   * TCP immediate. Best-effort (needs iptables). DNS to the forwarder is delivered locally and LAN UDP goes out
   * other interfaces, so they're unaffected.
   */
  async #rejectQuic(): Promise<void> {
    const { priv } = this.#o;
    // a killed session's first, which only root could see is there. One by one: iptables refuses two at a time
    for (const rule of [QUIC_REJECT, UDP_REJECT_OLD]) await priv.run(["iptables", "-D", ...rule], true);
    try {
      await priv.run(["iptables", "-I", ...QUIC_REJECT]);
      this.#udpBlocked = true;
    } catch {
      /* no iptables — users can disable QUIC in the browser instead */
    }
  }

  /**
   * Keep private/LAN ranges off the tunnel. Best-effort: a range that already
   * has a route (e.g. Docker) fails to add — skip it, and only remove on
   * teardown the ones we actually added.
   */
  async #pinPrivate(orig: DefaultRoute): Promise<void> {
    await together(
      PRIVATE_CIDRS.map(async (cidr) => {
        try {
          await this.#o.priv.run(pinCmd(cidr, orig));
          this.#addedPrivate.push(cidr);
        } catch {
          /* route already present */
        }
      }),
    );
  }

  /** Checks for a network change every WATCH_MS (AWAY_MS while there's no network) and re-pins after one, until stop(). */
  #arm<U>(r: Rerouter<U>): void {
    let told = ""; // the last problem reported, so each is told once
    const tell = (msg: string) => void (msg !== told && this.#netCb?.("lost", (told = msg)));
    const fixed = (up: U) => {
      told = "";
      this.#netCb?.("restored", `via ${r.label(up)}`);
    };
    const moved = async () => networkChanged(await addressTo(this.#o.server.ip!)); // what was connected before starts again
    let away = false;
    const tick = async () => {
      try {
        const up = await r.uplink();
        away = !up;
        // No network yet: the tunnel's routes stay, so traffic fails instead of leaking.
        if (!up) return tell("network down — waiting for it to come back");
        if (!(await r.broken(up))) return void (told && (await moved(), fixed(up))); // a blip that left the pins intact
        if (!told.startsWith("rerouting failed")) tell(`network changed (${r.label(up)}) — rerouting…`);
        holdDirect(); // the routes move under it
        await r.repin(up, moved);
        await this.#direct();
        await this.#ksSync(); // direct DNS's resolvers may be new ones
        fixed(up);
      } catch (err) {
        tell(`rerouting failed: ${(err as Error).message} — retrying`);
      }
    };
    // Chained, not an interval: a slow re-pin must not overlap the next check.
    const loop = () => {
      if (this.#stopped) return;
      this.#tick = tick().finally(() => {
        this.#tick = null;
        if (!this.#stopped) this.#watchTimer = setTimeout(loop, away && !IS_WIN ? AWAY_MS : WATCH_MS);
      });
    };
    this.#watchTimer = setTimeout(loop, WATCH_MS);
  }

  async #broken(uplink: DefaultRoute): Promise<boolean> {
    if (this.#moving) return true;
    const serverRoute = (await exec("ip", ["route", "get", this.#pinnedIps[0]])).stdout;
    const linkDns = this.#dns ? await exec("resolvectl", ["dns", TUN]).then((r) => r.stdout, () => "") : null;
    return needsRepin(this.#orig!, uplink, serverRoute, linkDns, this.#dns?.port ?? 0);
  }

  /** Sends every lookup to the DoH forwarder: "~." on our tun makes systemd-resolved prefer it to the uplink's DNS. */
  async #pointDns(): Promise<void> {
    const set = (...args: string[]) => this.#o.priv.run(["resolvectl", ...args]);
    await together([set("dns", TUN, `${TUN_ADDR}:${this.#dns!.port}`), set("domain", TUN, "~.")]);
  }

  /**
   * Switching country with global on: pins the new server's IP to the uplink before the proxy
   * dials it, or that dial would loop back through the tun. Earlier pins stay until stop().
   */
  async addServer(server: { hostname: string; at?: string; via?: string; ip?: string }): Promise<void> {
    const ip = await addressOf(server); // the current server still carries this lookup; a door's is its own, a bridged one's its bridge's
    if (server.via) server.ip = ip; // the bridge's name has many addresses: the one pinned is the one dialled
    if (this.#mac) await this.#mac.pin(ip);
    else if (!this.#pinnedIps.includes(ip)) {
      await this.#o.priv.run(pinCmd(ip, this.#orig!, "replace"));
      this.#pinnedIps.push(ip);
      this.#bypassIps = [...new Set([...this.#bypassIps, ip])];
    }
    server.ip = ip;
    await this.#ksSync(); // the new server let out before the proxy dials it
  }

  /** Moves the pins to a new uplink. The tun and its routes stay up meanwhile, so nothing leaks. */
  async #repin(orig: DefaultRoute, moved: () => Promise<void>): Promise<void> {
    const { priv } = this.#o;
    this.#moving = true;
    // Stale pins may survive (same device, old gateway); clear them so the adds below can't collide.
    await together([...this.#bypassIps, ...this.#addedPrivate].map((ip) => priv.run(["ip", "route", "del", ip], true)));
    this.#addedPrivate = [];
    if (!this.#dns) {
      // Direct DNS: the new network brings its own resolvers.
      const dnsIps = await dnsUpstreams();
      if (dnsIps.length === 0) dnsIps.push("1.1.1.1");
      this.#bypassIps = [...new Set([...this.#pinnedIps, ...dnsIps])];
    }
    await together(this.#bypassIps.map((ip) => priv.run(pinCmd(ip, orig, "replace"))));
    this.#orig = orig;
    await moved();
    // the tun's DNS too: the network manager may have reset it
    await together([this.#pinPrivate(orig), ...(this.#dns ? [this.#pointDns()] : [])]);
    this.#moving = false;
  }

  /**
   * Split tunneling: direct sites leave from the uplink's address, which policy routing sends out the
   * uplink on Linux (macOS and Windows pick the interface by the address themselves), and are looked
   * up on its own DNS. The proxy first checks that they really get past the tun.
   */
  async #direct(): Promise<void> {
    // macOS refuses those connections whatever the routes ("no route to host"): there direct sites
    // go around the tunnel by address instead, routed by the DNS relay as it looks them up
    // (relay.ts), and one that still reaches the tun uses the VPN (left held since start()).
    setAllowDirect(this.#ks ? (ip) => this.#allowDirect(ip) : null); // the kill switch lets them out as they're dialed
    // the server's pin goes and comes with the rest: without it, connections there leave from the tun's own address.
    // Windows sends what leaves from the uplink's address out the uplink, whatever the routes
    if (!IS_WIN) setRoutesIn(async () => (await addressTo(this.#o.server.ip!)) !== TUN_ADDR);
    if (this.#mac instanceof DarwinRouting) return;
    const dev = this.#mac ? this.#mac.device() : this.#orig?.dev;
    const from = dev ? ipv4Of(dev) : null;
    if (IS_WIN && !from) return void (setDirectFrom(null), holdDirect()); // no address to leave from: they'd go into the tun, and back here
    if (!this.#mac && this.#orig) {
      const run = (steps: string[][]) => together(steps.map((step) => this.#o.priv.run(step, true)));
      if (this.#directRules) await run(planDirectTeardown());
      this.#directRules = !!from;
      const [server] = await together([uplinkResolver(this.#orig.dev), run(from ? planDirect(from, this.#orig) : [])]);
      this.#localDns = from && server ? { server, from } : null;
    }
    setDirectFrom(from);
  }

  /** Split tunneling's rules changed: on macOS the DNS relay's routes follow them (on Linux the proxy reads them live). */
  splitChanged(): void {
    if (this.#mac instanceof DarwinRouting) this.#mac.splitChanged();
  }

  /** Shield changed: macOS's DNS relay is told; Windows forgets the answers it has (on Linux the forwarder reads it live). */
  blockerChanged(): void {
    if (this.#mac instanceof DarwinRouting) this.#mac.blockerChanged();
    else if (IS_WIN) void exec("ipconfig", ["/flushdns"], { windowsHide: true }).catch(() => {});
  }

  /** The public exit IP (confirms the tunnel works), or null if unreachable: whole-system mode doesn't stay on then. `plain`: over HTTP (relay mode). */
  async verifyExitIp(plain = false): Promise<string | null> {
    // retries: right after start, tun2socks may not be reading the tun yet
    return plain ? publicIp(undefined, 3, true) : quickestIp(3);
  }

  /**
   * Restores routing and stops tun2socks. Best-effort, idempotent (asked again, it's done once the first is). The kill
   * switch comes off too, unless `keepKillSwitch` (tun2socks died: what isn't the VPN's server or a direct site stays
   * blocked till it's taken off: killSwitchOff); one that won't come off says why (killSwitchError).
   */
  stop({ keepKillSwitch = false } = {}): Promise<void> {
    return (this.#stopping ??= this.#stop(keepKillSwitch));
  }

  async #stop(keepKillSwitch: boolean): Promise<void> {
    this.#stopped = true;
    if (this.#watchTimer) clearTimeout(this.#watchTimer);
    await this.#tick; // a re-pin in flight would add routes after the teardown below
    this.#over.abort(new Error("stopped"));
    if (!IS_WIN) await this.#starting; // so would a start (Windows: its adapter can take a minute)
    holdDirect(); // until the routes are gone: a direct site dialed now would loop through the tun
    // first, while the session's privileges last (Windows' admin-prompt helper goes with its stop)
    const kept = !!this.#ks && keepKillSwitch;
    if (this.#ks && !kept) await this.#ksOff();
    // no relay check's route lent from now: one in flight is taken back with the rest
    setAllowDirect(null);
    setRoutesIn(null);
    if (this.#mac) return void (setLendDirect(null), await this.#mac.stop(), setDirectFrom(null), setPinDirect(null), kept && holdDirect());
    if (this.#udpBlocked)
      await this.#o.priv.run(["iptables", "-D", ...QUIC_REJECT], true);
    for (const cidr of this.#addedPrivate) await this.#o.priv.run(["ip", "route", "del", cidr], true);
    // Stopping tun2socks takes its tun, and the routes on it, away with it.
    await stopProcess(this.#t2s, () => this.#o.priv.run(planStaleCleanup()[0], true)); // sudo child may outlive the signal
    this.#t2s = null;
    for (const step of [...planTeardown(this.#bypassIps), ...planDirectTeardown()]) await this.#o.priv.run(step, true);
    await stopProcess(this.#guard, async () => void this.#guard?.stdin?.end()); // its cleanup would hit the next session
    this.#guard = null;
    await this.#dns?.close(); // last: until the tun (and the DNS setting on it) is gone, lookups still come here
    setDirectFrom(null);
    if (kept) holdDirect();
  }
}

/**
 * Stops a child on purpose: detaches its exit listeners first (so the "died
 * unexpectedly" callback doesn't fire), signals it, runs `extra` (e.g. pkill),
 * and waits up to 3s for it to exit.
 */
export async function stopProcess(p: ReturnType<typeof spawn> | null, extra: () => Promise<void>): Promise<void> {
  if (!p || p.exitCode !== null || p.signalCode !== null) return void (await extra());
  p.removeAllListeners("exit");
  const exited = new Promise((r) => p.once("exit", r));
  p.kill("SIGTERM");
  await extra();
  await Promise.race([exited, new Promise((r) => setTimeout(r, 3000))]);
}

export interface GlobalOptions {
  host: string;
  port: number;
  force: boolean;
  login?: (address: string | undefined) => ProxyLogin | null; // what a proxy client must sign in with
  hub?: boolean; // through "Fox Knocks Hub": where it comes out is said once it's up (it has no country of its own)
  started?: (session: GlobalSession, proxy: ProxyHandle) => void; // it's up
}

/** --verbose: what a helper's children write shown here too, as root's are (through sudo it only goes to the log). */
function shown(priv: Priv): Priv {
  return {
    ...priv,
    spawn: (argv, lifeline) => {
      const p = priv.spawn(argv, lifeline);
      p.stderr?.on("data", (d: Buffer) => process.stderr.write(d));
      return p;
    },
  };
}

/**
 * CLI global mode: routes everything through the VPN and runs until Ctrl+C. As root (`sudo foxhole global`, the
 * sandbox) it runs the networking itself; else through the network helper, as the app and the TUI do (helper.ts):
 * sudo asks for the password here the first time, to put it in. Windows: an Administrator terminal.
 */
export async function runGlobal(conn: Connection, opts: GlobalOptions): Promise<void> {
  const root = await isPrivileged();
  if (IS_WIN && !root) {
    console.error(red("Global mode needs Administrator rights.") + ` Open ${bold("Terminal (Admin)")} and run ${bold("foxhole global")} there.`);
    process.exit(1);
  }
  if (!conn.server) throw new Error("No server selected");
  // another VPN taking all the traffic: said before a password (start() looks again)
  const other = opts.force ? null : await otherVpn();
  if (other) throw new Error(`${other.message} (or pass --force)`);

  // Start the local proxy and prove auth works BEFORE touching the system (a hub proxy, hub.ts: its own login, no pass).
  const proxy = await startProxy(conn, opts.host, opts.port, opts.login);
  let priv: Priv;
  let tun2socksPath: string;
  try {
    if (!conn.server.hub) await conn.currentPass();
    const tun2socks = () => ensureTun2socks({ proxy: { host: dialHost(opts.host), port: proxy.port } }); // a download goes through the VPN
    if (root) {
      priv = directPriv();
      tun2socksPath = await tun2socks();
    } else {
      const { helperHere } = await import("./helper.js"); // not at the top: helper.ts leads back to this file
      const asking = () => console.log(dim("sudo asks for your password once: it sets up Foxhole's network helper, so global mode won't ask again."));
      const helper = await helperHere(tun2socks, asking);
      // env PATH: Ubuntu's sudo swaps PATH for its secure_path, which has no nvm-installed node or foxhole;
      // no -E: sudo-rs (Ubuntu 26.04's sudo) ignores it with a warning, and foxhole finds the home via SUDO_USER
      if (!helper) {
        await proxy.close();
        console.error(red("The network helper isn't set up, so global mode needs root.") + ` Run: ${bold('sudo env "PATH=$PATH" foxhole global')}, or press ${bold("g")} in ${bold("foxhole")}.`);
        process.exit(1);
      }
      priv = verbose ? shown(helper.priv) : helper.priv;
      tun2socksPath = helper.tun2socksPath;
    }
  } catch (err) {
    await proxy.close();
    throw err;
  }

  const session = new GlobalSession({
    priv,
    server: conn.server,
    proxyHost: opts.host,
    proxyPort: opts.port,
    tun2socksPath,
    force: opts.force,
  });
  let dead = false;
  session.onExit((code) => {
    dead = true;
    console.error(red(`tun2socks exited (${code}) — traffic is not being tunnelled.`));
  });
  session.onNetworkChange((event, detail) => console.log(event === "lost" ? yellow(`  ${detail}`) : green(`  rerouted ${detail}`)));
  onBlockerChange((written) => written && session.blockerChanged()); // a list got: macOS's DNS relay reads it

  const cleanup = async () => {
    await session.stop();
    await proxy.close();
  };
  const onSignal = () => void cleanup().then(() => process.exit(0));
  // SIGBREAK is Ctrl+Break, SIGHUP a closed console window (Windows gives ~10s to clean up).
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP", ...(IS_WIN ? ["SIGBREAK"] : [])]) process.on(sig, onSignal);

  try {
    const { serverIp, dns } = await session.start();
    console.log(green(`\n● routing all system traffic through the VPN (${serverIp})…`));
    if (!dead) {
      const ip = await session.verifyExitIp();
      if (!ip) {
        // as in the app, it doesn't stay on carrying nothing. Why: whether the VPN's server (pinned around the tun) carries
        const why = await checkVpn(conn, conn.server!).then(() => null, (err: Error) => err);
        const tun = `the VPN works, so it's DNS or tun2socks (${verbose ? "its output's above" : "run with --verbose for details"})`;
        throw new Error(`couldn't reach the internet through the tunnel, so the network's back as it was: ${why?.message ?? tun}`);
      }
      console.log(green(`  exit IP is now ${bold(ip)}`));
      // Fox Knocks Hub: where it comes out, from Cloudflare's trace (else its hub proxy's own country, hub.json's)
      const out = opts.hub && ((await publicExit(undefined, 1))?.country ?? conn.server?.hub?.country);
      if (out) console.log(green(`  ${hubOut(out)}`));
    }
    opts.started?.(session, proxy);
    console.log(dim(`  DNS ${dns} · IPv6 ${IS_WIN ? "blocked" : "blackholed"} · Ctrl+C restores.\n`));
    await new Promise(() => {}); // run until signalled
  } catch (err) {
    await cleanup();
    throw err instanceof OtherVpnError ? new Error(`${err.message} (or pass --force)`) : err; // the command line can go ahead anyway
  }
}
