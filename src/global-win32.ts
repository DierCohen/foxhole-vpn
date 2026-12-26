// Windows global routing. Same plan as the Linux/macOS paths, with Windows tools:
// tun2socks creates a Wintun adapter, `netsh` gives it an address and steers
// traffic (0/1 + 128/1 beat the default route without replacing it), an NRPT
// rule sends every DNS lookup to the DoH forwarder on 127.0.0.1:53, and firewall
// rules block IPv6 and QUIC so apps fall back to IPv4 TCP (what the tunnel carries).
// Needs Administrator rights: the app's own when it runs elevated, else a helper Windows' admin
// prompt starts (uacPriv). Nothing here survives a reboot except the NRPT and firewall rules,
// which `restoreWindows()` removes, and the restore task, as Windows starts (winRestoreScript).
import { execFile, spawn, type ChildProcess } from "node:child_process";
import { promisify } from "node:util";
import { lookup } from "node:dns/promises";
import net, { type Socket } from "node:net";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import readline from "node:readline";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { networkInterfaces } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startDnsForwarder, type DnsForwarder } from "./dns.js";
import { PRIVATE_CIDRS, DOH_HOST, stopProcess, directPriv, OtherVpnError, runningVpnApps, SPLIT_ROUTES, addressOf, guardianAddress, type GlobalSessionOptions, type Priv, type Rerouter } from "./global.js";
import { pinGuardian } from "./guardian.js";
import { WIN_KS_ALWAYS, WIN_KS_RULES } from "./killswitch.js";
import { logStream } from "./log.js";
import { ipv4Of } from "./netinfo.js";

const exec = promisify(execFile);

const TUN = "foxhole0";
const TUN_ADDR = "198.18.0.1";
const TUN_MASK = "255.254.0.0"; // /15, as on Linux
const TAG = "foxhole-vpn"; // names our firewall rules and NRPT rule, for cleanup

/** argv running a PowerShell script (single quotes only: no argv escaping surprises). */
export const ps = (script: string): string[] => [
  "powershell.exe", "-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command", script,
];

/**
 * Before a script whose answer is read: its output in UTF-8, as it's read here. Else it's in the console's own code
 * page, where a name of other letters (an adapter's, "Беспроводная сеть") comes as "????". Not in ps(): the network
 * helper (helper.ts) knows its commands by their every letter.
 */
export const UTF8_OUT = "try { [Console]::OutputEncoding = [Text.UTF8Encoding]::new($false) } catch {}; ";

async function psOut(script: string): Promise<string> {
  const [cmd, ...args] = ps(UTF8_OUT + script);
  return (await exec(cmd, args, { windowsHide: true })).stdout.trim();
}

/** psOut of what stays so while this process runs: asked once (each PowerShell start takes a second, or five emulated on Arm), and again after a failure. */
function psOnce(script: string): () => Promise<string> {
  let asked: Promise<string> | null = null;
  return () =>
    (asked ??= psOut(script).catch((err) => {
      asked = null;
      throw err;
    }));
}

// What turning whole-system mode on asks Windows, it asks a tool of Windows' own (25 to 100 ms), and a PowerShell only
// where that can't say: each takes 0.6 to 3 s on an idle VM, several times that on a busy one, and the ten or so there
// were in a row made it take a minute.

const winAdmin = psOnce(
  "([Security.Principal.WindowsPrincipal][Security.Principal.WindowsIdentity]::GetCurrent()).IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)",
);
let admin: Promise<boolean> | null = null;
/** True if this process runs elevated (as Administrator): fltmc refuses anyone else. Asked once. */
export const isWindowsAdmin = (): Promise<boolean> =>
  (admin ??= exec("fltmc", [], { windowsHide: true }).then(
    () => true,
    (err: { code?: unknown }) => typeof err.code !== "number" && winAdmin().then((out) => out === "True", () => false), // no fltmc
  ));

export interface WinRoute {
  ifIndex: number;
  alias: string;
  desc: string;
  gw: string | null; // null when the route is on-link
  split: number; // existing 0.0.0.0/1 + 128.0.0.0/1 routes (another VPN)
}

// The uplink Windows would use for the internet, plus any split routes already present.
export const UPLINK_PS = [
  "$r = Find-NetRoute -RemoteIPAddress 1.1.1.1 -ErrorAction Stop | Where-Object { $_.NextHop } | Select-Object -First 1",
  "$a = Get-NetAdapter -InterfaceIndex $r.ifIndex -ErrorAction SilentlyContinue",
  "$s = @(Get-NetRoute -AddressFamily IPv4 -ErrorAction SilentlyContinue | Where-Object { $_.DestinationPrefix -in '0.0.0.0/1','128.0.0.0/1' }).Count",
  "[pscustomobject]@{ ifIndex = $r.ifIndex; alias = $r.InterfaceAlias; gw = $r.NextHop; desc = [string]$a.InterfaceDescription; split = $s } | ConvertTo-Json -Compress",
].join("; ");

/** Parses UPLINK_PS's JSON. Pure. */
export function parseWinUplink(json: string): WinRoute | null {
  try {
    const o = JSON.parse(json) as { ifIndex?: number; alias?: string; gw?: string; desc?: string; split?: number };
    if (typeof o.ifIndex !== "number" || !o.alias) return null;
    const gw = o.gw && o.gw !== "0.0.0.0" ? o.gw : null;
    return { ifIndex: o.ifIndex, alias: o.alias, desc: o.desc ?? "", gw, split: o.split ?? 0 };
  } catch {
    return null;
  }
}

const IPV4 = String.raw`(\d{1,3}(?:\.\d{1,3}){3})`;

/**
 * UPLINK_PS's answer from `route print -4`, whatever Windows' language: its routes are numbers, and its list of adapters
 * has each one's index, MAC and description. `ifaces` (networkInterfaces()) has the name, by the address the route leaves
 * from. Null where that doesn't say which adapter it is, as one with no MAC (a VPN's), for PowerShell to. Pure.
 */
export function parseRoutePrint(out: string, ifaces: ReturnType<typeof networkInterfaces>): WinRoute | null {
  const lines = out.split(/\r?\n/);
  const num = (ip: string) => ip.split(".").reduce((n, o) => n * 256 + Number(o), 0);
  // destination, mask, gateway ("On-link", in Windows' language), the address it leaves from, metric
  const row = new RegExp(`^\\s*${IPV4}\\s+${IPV4}\\s+(\\S.*?)\\s+${IPV4}\\s+(\\d+)\\s*$`);
  const routes = lines.flatMap((l) => {
    const m = row.exec(l);
    return m ? [{ dest: m[1], mask: m[2], gw: net.isIPv4(m[3]) ? m[3] : null, from: m[4], metric: Number(m[5]) }] : [];
  });
  const to = num("1.1.1.1");
  const [best] = routes
    .filter((r) => ((to & num(r.mask)) >>> 0) === num(r.dest))
    .sort((a, b) => num(b.mask) - num(a.mask) || a.metric - b.metric);
  const [alias, addrs] = (best && Object.entries(ifaces).find(([, a]) => a?.some((x) => x.address === best.from))) ?? [];
  const mac = addrs?.find((x) => x.address === best.from)?.mac.toLowerCase();
  // "  8...00 1c 42 8f 92 37 ......Parallels VirtIO Ethernet Adapter"
  const adapters = lines.flatMap((l) => {
    const m = /^\s*(\d+)\.{3}([0-9a-f]{2}(?: [0-9a-f]{2}){5}) \.+(.*)$/i.exec(l);
    return m && m[2].replaceAll(" ", ":").toLowerCase() === mac ? [{ ifIndex: Number(m[1]), desc: m[3].trim() }] : [];
  });
  if (!alias || adapters.length !== 1) return null;
  const split = routes.filter((r) => r.mask === "128.0.0.0" && (r.dest === "0.0.0.0" || r.dest === "128.0.0.0")).length;
  return { ...adapters[0], alias, gw: best.gw, split };
}

/** The uplink now; null when offline. */
async function winUplink(): Promise<WinRoute | null> {
  const out = await exec("route", ["print", "-4"], { windowsHide: true }).then((r) => r.stdout, () => "");
  return parseRoutePrint(out, networkInterfaces()) ?? parseWinUplink(await psOut(UPLINK_PS).catch(() => ""));
}

/**
 * For the network-change check, in one PowerShell run: the uplink past our own adapter
 * (its 0/1 routes would win Find-NetRoute), and the adapter the VPN server routes via.
 */
export const watchPs = (serverIp: string): string =>
  [
    "$i = { param($n) Get-NetIPInterface -InterfaceIndex $n -AddressFamily IPv4 -ErrorAction SilentlyContinue }",
    `$r = Get-NetRoute -DestinationPrefix '0.0.0.0/0' -AddressFamily IPv4 -PolicyStore ActiveStore -ErrorAction SilentlyContinue | Where-Object { $_.InterfaceAlias -ne '${TUN}' -and (& $i $_.ifIndex).ConnectionState -eq 'Connected' } | Sort-Object { $_.RouteMetric + (& $i $_.ifIndex).InterfaceMetric } | Select-Object -First 1`,
    `$v = (Find-NetRoute -RemoteIPAddress '${serverIp}' -ErrorAction SilentlyContinue | Where-Object { $_.NextHop } | Select-Object -First 1).InterfaceAlias`,
    "if ($r) { [pscustomobject]@{ ifIndex = $r.ifIndex; alias = $r.InterfaceAlias; gw = $r.NextHop; via = [string]$v } | ConvertTo-Json -Compress }",
  ].join("; ");

export interface WinWatch {
  up: WinRoute;
  via: string; // the adapter the VPN server routes through now
}

/** Parses watchPs's JSON; null when offline. Pure. */
export function parseWinWatch(json: string): WinWatch | null {
  const up = parseWinUplink(json);
  return up ? { up, via: (JSON.parse(json) as { via?: string }).via ?? "" } : null;
}

/** True when the pins no longer lead out through the uplink: it moved, or the server routes into our adapter. Pure. */
export function winNeedsRepin(pinnedTo: WinRoute, now: WinWatch): boolean {
  return now.up.ifIndex !== pinnedTo.ifIndex || now.up.gw !== pinnedTo.gw || now.via === TUN;
}

/** Adapter name/description of a VPN (we must not treat it as the real uplink). Pure. */
export function isWinVpnAdapter(alias: string, desc: string): boolean {
  return /wintun|wireguard|tap-windows|openvpn|tunnel|vpn|nordlynx|proton|fortinet|cisco anyconnect|globalprotect|pangp|juniper|zerotier|tailscale/i
    .test(`${alias} ${desc}`);
}

/** Another full-tunnel VPN: the uplink is a VPN adapter, or 0/1 split routes exist. Pure. */
export const winConflictingVpn = (r: WinRoute): boolean => r.split > 0 || isWinVpnAdapter(r.alias, r.desc);

/** netsh argv adding (or deleting) `prefix` via the uplink. Pure. */
export function pinRoute(op: "add" | "delete", prefix: string, up: { ifIndex: number; gw: string | null }): string[] {
  const p = prefix.includes("/") ? prefix : `${prefix}/32`;
  return [
    "netsh", "interface", "ipv4", op, "route", `prefix=${p}`, `interface=${up.ifIndex}`,
    ...(up.gw ? [`nexthop=${up.gw}`] : []), "store=active",
  ];
}

// Windows Firewall's profiles as Get-NetFirewallProfile reads them
const FIREWALL_KEY = String.raw`HKLM\SYSTEM\CurrentControlSet\Services\SharedAccess\Parameters\FirewallPolicy`;
/** Whether one of them is off, in `reg query`'s answer about their EnableFirewall. Pure. */
export const firewallOff = (reg: string): boolean => /\bEnableFirewall\s+REG_DWORD\s+0x0\s*$/m.test(reg);

export const NRPT_ADD = `Add-DnsClientNrptRule -Namespace '.' -NameServers '127.0.0.1' -Comment '${TAG}'; Clear-DnsClientCache`;
export const DNS_FLUSH = "Clear-DnsClientCache";

/** netsh/PowerShell argv that remove everything a crashed session may have left behind. Pure. */
export function planStaleCleanup(): string[][] {
  return [
    ps(`Get-DnsClientNrptRule | Where-Object { $_.Comment -eq '${TAG}' } | Remove-DnsClientNrptRule -Force; Clear-DnsClientCache`),
    ["netsh", "advfirewall", "firewall", "delete", "rule", `name=${TAG}`],
  ];
}

/** The hidden command that runs the guard (cli.ts). */
export const GUARD_CMD = "session-guard";

/**
 * Foxhole again, with no window, at the rights it runs with, as Linux's guard (global.ts): should Foxhole go without
 * stopping its session (killed, or its terminal's window closed, for which Windows gives it a few seconds), it takes the
 * DNS rule and the firewall rules away, as the admin prompt's helper does. A DNS rule left has every lookup sent to a
 * Foxhole that's gone: no internet. Its stdin ends as Foxhole does. Node, as a PowerShell with no console runs nothing.
 */
function winGuard(): ChildProcess {
  const cli = fileURLToPath(new URL("./cli.js", import.meta.url));
  const p = spawn(process.execPath, [cli, GUARD_CMD], { detached: true, stdio: ["pipe", "ignore", "ignore"], windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
  p.on("error", () => {}); // none, then: the restore task's there as Windows starts
  p.stdin!.on("error", () => {});
  p.unref();
  return p;
}

/** The guard, run by cli.ts: waits till Foxhole's gone, however it went (a session that stopped has ended this first). */
export async function serveGuard(): Promise<void> {
  await new Promise((resolve) => process.stdin.on("error", resolve).on("close", resolve).resume());
  for (const argv of planStaleCleanup()) await directPriv().run(argv, true);
}

/** Tries `probe` till it goes well: for `ms`, or till there's no use in waiting (`gone`: why). */
async function waitFor(what: string, probe: () => unknown, ms: number, gone: () => string | null = () => null): Promise<void> {
  const end = Date.now() + ms;
  for (;;) {
    try {
      await probe();
      return;
    } catch (err) {
      const why = gone() ?? (Date.now() > end ? `timed out: ${(err as Error).message}` : null);
      if (why) throw new Error(`waiting for ${what}: ${why}`);
    }
    await new Promise((r) => setTimeout(r, 100));
  }
}

/**
 * Whether foxhole's NRPT rule may be in, as the registry says, which any user may read; true where it can't say. Only
 * what's looked for is printed: all of it took 16 s to come on a busy VM.
 */
const nrptMaybe = (): Promise<boolean> =>
  exec("reg", ["query", String.raw`HKLM\SYSTEM\CurrentControlSet\Services\Dnscache\Parameters`, "/s", "/d", "/f", TAG], { windowsHide: true }).then(
    () => true,
    (err: { code?: unknown; stderr?: string }) => err.code !== 1 || !!err.stderr, // 1, with nothing said: not found
  );

/** Removes what an earlier, killed session left behind (DNS rule, firewall rules, adapter routes). */
export async function restoreWindows(priv: Priv): Promise<void> {
  const [nrpt, firewall] = planStaleCleanup();
  if (await nrptMaybe()) await priv.run(nrpt, true);
  await priv.run(firewall, true);
  // A tun2socks left running keeps the adapter and its 0/1 routes alive.
  await priv.run(["taskkill", "/F", "/IM", "tun2socks.exe"], true);
}

// Counts foxhole's NRPT rules. Reading them may be refused to a user who isn't an administrator: then the registry
// they're kept in, which any user may read. Single quotes only, as ps() wants.
const NRPT_COUNT = String.raw`$n = 0; try { $n = @(Get-DnsClientNrptRule -ErrorAction Stop | Where-Object { $_.Comment -eq '${TAG}' }).Count } catch {}; ` +
  String.raw`if (-not $n) { $n = @(Get-ChildItem 'HKLM:\SYSTEM\CurrentControlSet\Services\Dnscache\Parameters\DnsPolicyConfig' -ErrorAction SilentlyContinue | Get-ItemProperty | Where-Object { $_.Comment -eq '${TAG}' }).Count }; $n`;

/** How many of foxhole's NRPT rules are in: each sends every lookup to a session's forwarder. No Administrator needed. */
export async function nrptRuleLeft(): Promise<number> {
  return Number(await psOut(NRPT_COUNT)) || 0;
}

/** Where the network helper (helper.ts) and the restore task's script live: only administrators may write there. */
export const WIN_DIR = join(process.env.ProgramFiles ?? "C:\\Program Files", "Foxhole Helper");
export const RESTORE_TASK = "foxhole-restore";
export const WIN_RESTORE = join(WIN_DIR, "restore.ps1");

/**
 * The restore task's script: run as SYSTEM as Windows starts, and as anyone signs in (Fast Startup's "shut down" isn't a
 * start to the task scheduler). A whole-system session's NRPT rule sends every lookup to its forwarder, on 127.0.0.1:53
 * in Foxhole itself, and Windows keeps the rule: a computer that went off with the session on, or a Foxhole killed with
 * no one left to undo it, has no DNS until it goes (seen: "You're offline" from Foxhole too). This takes the rule and
 * the session's firewall rules away, unless a session's on (its adapter, there from its start to its end, or its
 * forwarder answering). They're read before that look, so a session coming on meanwhile keeps its own. The kill
 * switch's too (killswitch.ts), unless it's Always on, or the app's running (begun at sign-in, it may have it on already, with
 * no session yet: it's the app's to take off): a restart ends one Foxhole never took off, as on Linux and macOS.
 */
export const winRestoreScript = () => `# Foxhole's restore: as Windows starts and as anyone signs in, removes what a whole-system session that never stopped left. Nothing else.
$ErrorActionPreference = 'SilentlyContinue'
$rules = @(Get-DnsClientNrptRule | Where-Object { $_.Comment -eq '${TAG}' })
$fw = @(Get-NetFirewallRule -DisplayName '${TAG}')
if (-not (@(Get-NetFirewallRule -DisplayName '${WIN_KS_ALWAYS}').Count + @(Get-Process -Name 'Foxhole').Count)) { $fw += @(Get-NetFirewallRule -DisplayName ${WIN_KS_RULES.map((n) => `'${n}'`).join(", ")}) }
if (-not ($rules.Count + $fw.Count)) { exit 0 }
if (@(Get-NetAdapter -Name '${TUN}' | Where-Object { $_.Status -ne 'Not Present' }).Count) { exit 0 }
$c = New-Object Net.Sockets.TcpClient
try { if ($c.ConnectAsync('127.0.0.1', 53).Wait(1000)) { exit 0 } } catch {}
$c.Dispose()
$rules | Remove-DnsClientNrptRule -Force
$fw | Remove-NetFirewallRule
Clear-DnsClientCache
`;

/** The elevated PowerShell lines that put the restore task in: single quotes only, as ps() wants. */
export const winRestoreInstall = (): string[] => {
  const quote = (s: string) => `'${s.replaceAll("'", "''")}'`;
  const file = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -File "${WIN_RESTORE}"`;
  return [
    `$ErrorActionPreference = 'Stop'`,
    `New-Item -ItemType Directory -Force ${quote(WIN_DIR)} | Out-Null`,
    `[IO.File]::WriteAllBytes(${quote(WIN_RESTORE)}, [Convert]::FromBase64String('${Buffer.from(winRestoreScript()).toString("base64")}'))`,
    `$ra = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument ${quote(file)}`,
    `$rt = @((New-ScheduledTaskTrigger -AtStartup), (New-ScheduledTaskTrigger -AtLogOn))`,
    `$rp = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest`,
    `$rs = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5) -Priority 4`, // as the helper's (helper.ts): not below normal
    `Register-ScheduledTask -TaskName '${RESTORE_TASK}' -Action $ra -Trigger $rt -Principal $rp -Settings $rs -Force | Out-Null`,
  ];
};

/** Whether the restore task's script is in, as this Foxhole has it. */
export function restoreInstalled(): boolean {
  try {
    return readFileSync(WIN_RESTORE, "utf8") === winRestoreScript();
  } catch {
    return false;
  }
}

// ── Not elevated: Windows' admin prompt (UAC) starts foxhole again as Administrator, as a helper that
// runs the networking commands the app sends it over a named pipe, one JSON line each way per message.

/** The hidden command that runs the helper (cli.ts). */
export const HELPER_CMD = "elevated-helper";

/**
 * Asks in Windows' admin prompt for the helper, and resolves once it's connected; rejects if the prompt
 * is declined. The helper exits with close() (the session's stop()), or as the app goes.
 */
export async function uacPriv(): Promise<Priv> {
  // only the helper is told the pipe's name
  return viaPipe(`\\\\.\\pipe\\foxhole-vpn-${randomBytes(16).toString("hex")}`, async (pipe) => {
    // An elevated process doesn't inherit the environment, so an elevated PowerShell sets the variable that
    // has the desktop app's Electron run as plain Node (as on macOS), then starts the helper.
    const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
    const cli = fileURLToPath(new URL("./cli.js", import.meta.url));
    const helper = `$env:ELECTRON_RUN_AS_NODE=1; & ${q(process.execPath)} ${q(cli)} ${HELPER_CMD} ${q(pipe)}`;
    const args = `-NoProfile -NonInteractive -ExecutionPolicy Bypass -Command ${helper}`;
    // Process.Start, not Start-Process: its error keeps the Win32 code, so exit 2 says the prompt was declined (ERROR_CANCELLED)
    const [cmd, ...rest] = ps(
      `$p = New-Object Diagnostics.ProcessStartInfo powershell.exe, ${q(args)}; $p.Verb = 'runas'; $p.UseShellExecute = $true; $p.WindowStyle = 'Hidden'; ` +
        `try { [void][Diagnostics.Process]::Start($p) } catch { $e = $_.Exception.GetBaseException(); if ($e.NativeErrorCode -eq 1223) { exit 2 }; $e.Message; exit 1 }`,
    );
    await exec(cmd, rest, { windowsHide: true }).catch((err: { code?: number; stdout?: string; message: string }) => {
      throw new Error(err.code === 2 ? "not allowed in Windows' admin prompt" : `Windows' admin prompt: ${err.stdout?.trim() || err.message}`);
    });
  });
}

/** Listens on `pipe`, has `start` start a helper, and gives what talks to the first one that connects. */
async function viaPipe(pipe: string, start: (pipe: string) => Promise<unknown>, again = 0, gone = () => {}): Promise<Priv> {
  let take!: (sock: Socket) => void;
  const connected = new Promise<Socket>((resolve) => (take = resolve));
  const server = net.createServer((sock) => (server.close(), take(sock))); // the first one only
  await new Promise<void>((resolve, reject) => server.once("error", reject).listen(pipe, resolve));
  let repeat: NodeJS.Timeout | undefined;
  try {
    await start(pipe);
    if (again) repeat = setInterval(() => void start(pipe).catch(() => {}), again);
    // 90 s: PowerShell can take over 30 s to start on a busy computer (seen with a big copy, its files being scanned)
    const late = new Promise<never>((_, reject) => setTimeout(reject, 90_000, new Error("the admin helper didn't start")).unref());
    return pipePriv(await Promise.race([connected, late]), gone);
  } finally {
    clearInterval(repeat);
    server.close();
  }
}

// The task's helper in use: one runs at a time, and a session and the kill switch (firewall.ts) each need it for their while
let running: { priv: Promise<Priv>; users: number } | null = null;

/** The network helper's scheduled task (helper.ts), on its pipe: no prompt. The one already running, where one is; it exits once all that have it are done with it (close). */
export async function taskPriv(task: string): Promise<Priv> {
  const r = (running ??= { priv: startTask(task, () => running === r && (running = null)), users: 0 });
  r.users++;
  let done = false;
  const close = () => {
    if (done) return;
    done = true;
    if (--r.users) return;
    if (running === r) running = null;
    void r.priv.then((p) => p.close?.(), () => {});
  };
  try {
    return { ...(await r.priv), close };
  } catch (err) {
    if (running === r) running = null;
    throw err;
  }
}

async function startTask(task: string, gone: () => void): Promise<Priv> {
  for (let tries = 30; ; tries--) {
    try {
      // /run says SUCCESS but does nothing while Windows still counts the last run, so again until it connects (one runs at a time)
      return await viaPipe(`\\\\.\\pipe\\${task}`, () => exec("schtasks", ["/run", "/tn", task], { windowsHide: true }), 5000, gone);
    } catch (err) {
      // the last session's helper hasn't gone yet (its pipe's name stays taken until then): a stop and start, or a crash
      if ((err as NodeJS.ErrnoException).code !== "EADDRINUSE" || !tries) throw err;
      await new Promise((r) => setTimeout(r, 500));
    }
  }
}

const psSid = psOnce("[Security.Principal.WindowsIdentity]::GetCurrent().User.Value");
/** The SID in `whoami /user /fo csv /nh` ("computer\\name","S-1-…"); null if there's none. Pure. */
export const sidIn = (whoami: string): string | null => whoami.match(/"(S-1-[\d-]+)"\s*$/)?.[1] ?? null;
let sid: Promise<string> | null = null;
/** This user's SID: what names the helper's task and pipe. Asked once, and again after a failure (psSid). */
export const windowsSid = (): Promise<string> =>
  (sid ??= exec("whoami", ["/user", "/fo", "csv", "/nh"], { windowsHide: true }).then(
    (r) => sidIn(r.stdout) ?? Promise.reject(new Error("no SID")),
  ).catch(() => ((sid = null), psSid())));

/** Whether `task` is there for this user to start. */
export const taskExists = (task: string): Promise<boolean> =>
  exec("schtasks", ["/query", "/tn", task], { windowsHide: true }).then(() => true, () => false);

type Exit = [code: number | null, signal: NodeJS.Signals | null];
type Kid = EventEmitter & { exitCode: number | null; signalCode: NodeJS.Signals | null; stderr: PassThrough; kill(): boolean };

/** The app's end of the helper's pipe, as a Priv. `ended`: called as the helper's gone. */
export function pipePriv(sock: Socket, ended = () => {}): Priv {
  const runs = new Map<number, (error?: string) => void>();
  const kids = new Map<number, Kid>();
  let ids = 0;
  let open = true;
  const exited = (id: number, [code, signal]: Exit) => {
    const kid = kids.get(id);
    if (!kid) return;
    kids.delete(id);
    kid.exitCode = code;
    kid.signalCode = signal;
    kid.emit("exit", code, signal);
  };
  // The helper is gone (killed?): whatever waits on it ends, and its children count as gone with it.
  const gone = () => {
    if (open) ended();
    open = false;
    for (const [id, done] of runs) runs.delete(id), done("the admin helper stopped");
    for (const id of kids.keys()) exited(id, [null, "SIGKILL"]);
  };
  const send = (m: object) => (open ? void sock.write(`${JSON.stringify(m)}\n`) : gone());
  sock.on("error", () => {}).on("close", gone);
  readline.createInterface({ input: sock }).on("line", (line) => {
    const m = JSON.parse(line) as { id: number; error?: string; stderr?: string; exit?: Exit };
    if (m.exit) return exited(m.id, m.exit);
    if (m.stderr) return void kids.get(m.id)?.stderr.write(m.stderr);
    runs.get(m.id)?.(m.error);
    runs.delete(m.id);
  });
  return {
    run: (argv, quiet = false) =>
      new Promise<void>((resolve, reject) => {
        const id = ++ids;
        runs.set(id, (error) => (error && !quiet ? reject(new Error(error)) : resolve()));
        send({ id, run: argv });
      }),
    spawn: (argv) => {
      const id = ++ids;
      const kid: Kid = Object.assign(new EventEmitter(), {
        exitCode: null, signalCode: null, stderr: new PassThrough(), kill: () => (send({ id, kill: true }), true),
      });
      logStream(basename(argv[0]), kid.stderr);
      kids.set(id, kid);
      send({ id, spawn: argv });
      // ponytail: a stand-in with only what WindowsRouting and stopProcess use ("exit", exitCode, signalCode, kill)
      return kid as unknown as ChildProcess;
    },
    close: () => void sock.end(),
  };
}

/**
 * The helper, run as Administrator by cli.ts: runs what the app sends over `pipe` until the app closes it.
 * If the app went without stopping global mode (killed, crashed), it undoes that as `foxhole restore` would.
 */
export async function serveElevated(pipe: string): Promise<void> {
  const sock = net.connect(pipe);
  const kids = new Map<number, ChildProcess>();
  const send = (m: object) => void (sock.writable && sock.write(`${JSON.stringify(m)}\n`));
  readline.createInterface({ input: sock }).on("line", (line) => {
    const { id, run, spawn: argv, kill } = JSON.parse(line) as { id: number; run?: string[]; spawn?: string[]; kill?: true };
    if (run) directPriv().run(run).then(() => send({ id }), (err: Error) => send({ id, error: err.message }));
    if (kill) kids.get(id)?.kill();
    if (!argv) return;
    const p = spawn(argv[0], argv.slice(1), { stdio: ["ignore", "ignore", "pipe"], windowsHide: true });
    kids.set(id, p);
    const done = (...exit: Exit) => kids.delete(id) && send({ id, exit });
    p.stderr!.on("data", (d: Buffer) => send({ id, stderr: d.toString() }));
    p.on("exit", done).on("error", (err) => (send({ id, stderr: `${err.message}\n` }), done(-1, null)));
  });
  await new Promise((resolve) => sock.on("error", () => {}).on("close", resolve));
  if (!kids.size) return;
  for (const p of kids.values()) p.kill(); // tun2socks: its adapter and the routes on it go with it
  for (const argv of planStaleCleanup()) await directPriv().run(argv, true);
}

export class WindowsRouting implements Rerouter<WinWatch> {
  readonly #o: GlobalSessionOptions;
  #undo: string[][] = []; // privileged commands reversing what start() did
  #pinUndo: string[][] = []; // the same for the routes tied to the uplink, redone on a network change
  #directDns = false; // DNS not tunnelled: the resolvers are pinned too
  #guard: ChildProcess | null = null; // winGuard
  #orig: WinRoute | null = null;
  #pinnedIps: string[] = []; // VPN server + Guardian, kept across re-pins
  #resolvers: string[] = []; // direct DNS's, pinned too
  #t2s: ChildProcess | null = null;
  #dns: DnsForwarder | null = null;

  constructor(o: GlobalSessionOptions) {
    this.#o = o;
  }

  /** The uplink's interface, as networkInterfaces() names it: split tunneling's direct sites leave from its address. */
  device(): string | null {
    return this.#orig?.alias ?? null;
  }

  async start(onExit: (code: number | null, signal: NodeJS.Signals | null) => void): Promise<{ serverIp: string; dns: string }> {
    const { priv, server, force, proxyHost, proxyPort } = this.#o;
    const up = await winUplink();
    if (!up) throw new Error("No default route found; are you online?");
    if (winConflictingVpn(up) && !force) {
      const dev = isWinVpnAdapter(up.alias, up.desc) ? up.alias : SPLIT_ROUTES;
      throw new OtherVpnError(dev, await runningVpnApps(dev));
    }
    await restoreWindows(priv); // a crashed earlier run must not stack on top of this one
    // and what this one leaves if it never stops goes as Windows starts again. The network helper's task puts it in
    // with itself (helper.ts winInstall) and refuses this, quietly; Administrator already, or the admin prompt's helper, put it in here
    if (!restoreInstalled()) await priv.run(ps(winRestoreInstall().join("; ")), true);

    // a door's is its own, a bridged one's its bridge's (serverlist.ts). Guardian too, while DNS still works: renewing
    // the pass must not need the tunnel.
    const [serverIp, guardianIp] = await Promise.all([addressOf(server), guardianAddress()]);
    server.ip = serverIp;
    pinGuardian(guardianIp);
    this.#pinnedIps = [...new Set([serverIp, guardianIp])];
    await this.#o.firewall?.pin(this.#pinnedIps);
    this.#orig = up;

    const step = async (add: string[], del: string[]) => {
      await priv.run(add);
      this.#undo.push(del);
    };
    // before the pins, which go in as Windows creates its adapter: it takes seconds (4 to 32 on a busy 4 GB VM)
    const t2s = (this.#t2s = priv.spawn([this.#o.tun2socksPath, "--device", TUN, "--proxy", `socks5://${proxyHost}:${proxyPort}`]));
    t2s.on("exit", onExit);
    await this.#pin(up);
    // each is refused until it's there, so that says when it is. dadtransmits=0: else Windows first looks for another
    // computer with its address, and nothing goes through it for the seconds that takes
    const settings = ["netsh", "interface", "ipv4", "set", "interface", `interface=${TUN}`, "metric=1", "dadtransmits=0"];
    const address = ["netsh", "interface", "ipv4", "set", "address", `name=${TUN}`, "source=static", `address=${TUN_ADDR}`, `mask=${TUN_MASK}`];
    // t2s, not this.#t2s: its exit callback may already have stopped the session, which clears that
    const gone = () => (t2s.exitCode === null && t2s.signalCode === null ? null : `tun2socks stopped (${t2s.exitCode ?? t2s.signalCode})`);
    await waitFor(`the ${TUN} adapter to appear`, () => priv.run(settings).then(() => priv.run(address)), 60_000, gone);
    // it takes one before it's up, too, but no route
    await waitFor(`the ${TUN} adapter to come up`, () => ipv4Of(TUN) ?? Promise.reject(new Error("no address")), 10_000, gone);

    // Administrator already, so no helper (which would outlive Foxhole) to undo what follows
    if (!priv.close) this.#guard = winGuard();
    let dns: string;
    try {
      await this.#tunnelDns();
      dns = `tunnelled (DoH via ${DOH_HOST})`;
    } catch (err) {
      // Fall back to pinning the current resolvers to the real uplink (a DNS leak).
      this.#directDns = true;
      const ips = await this.#pinResolvers(up);
      dns = `direct: ${ips.join(", ") || "system"} (${(err as Error).message} — DNS may be visible locally)`;
    }

    for (const half of ["0.0.0.0/1", "128.0.0.0/1"]) {
      await step(
        ["netsh", "interface", "ipv4", "add", "route", `prefix=${half}`, `interface=${TUN}`, "metric=1", "store=active"],
        ["netsh", "interface", "ipv4", "delete", "route", `prefix=${half}`, `interface=${TUN}`, "store=active"],
      );
    }

    // The upstream is IPv4 TCP only. Block global IPv6 so apps fall back to IPv4
    // (through the tunnel), and QUIC (UDP 443) so browsers fall back to TCP at once.
    // The firewall answers immediately, so nothing hangs waiting for a timeout.
    const fw = (extra: string[]) => ["netsh", "advfirewall", "firewall", "add", "rule", `name=${TAG}`, "dir=out", "action=block", ...extra];
    const delFw = ["netsh", "advfirewall", "firewall", "delete", "rule", `name=${TAG}`];
    try {
      await step(fw(["protocol=any", "remoteip=2000::/3"]), delFw);
      await priv.run(fw(["protocol=UDP", "remoteport=443"]));
      const profiles = await exec("reg", ["query", FIREWALL_KEY, "/s", "/v", "EnableFirewall"], { windowsHide: true }).then((r) => r.stdout, () => "");
      if (firewallOff(profiles)) dns += " · Windows Firewall is off: IPv6 NOT blocked, may bypass the VPN";
    } catch {
      dns += " · IPv6 NOT blocked, may bypass the VPN";
    }
    return { serverIp, dns };
  }

  /** Routes `prefix` out the uplink, recording how to undo it in #pinUndo. */
  async #pinRoute(prefix: string, up: WinRoute): Promise<void> {
    const add = () => this.#o.priv.run(pinRoute("add", prefix, up));
    await add().catch(async (err) => {
      // As Linux's "replace": a killed session's pin of this address fails the add ("The object already exists").
      // Not a range: one already there may be the user's own.
      if (prefix.includes("/")) throw err;
      await this.#o.priv.run(pinRoute("delete", prefix, up), true);
      await add();
    });
    this.#pinUndo.push(pinRoute("delete", prefix, up));
  }

  /** Pins the VPN server, Guardian and the private ranges to the uplink. */
  async #pin(up: WinRoute): Promise<void> {
    for (const ip of this.#pinnedIps) await this.#pinRoute(ip, up);
    for (const cidr of PRIVATE_CIDRS) {
      await this.#pinRoute(cidr, up).catch(() => {
        /* route already present */
      });
    }
  }

  /** Pins one more VPN server (a country switch), kept across re-pins. */
  async pin(ip: string): Promise<void> {
    if (this.#pinnedIps.includes(ip)) return;
    await this.#pinRoute(ip, this.#orig!);
    this.#pinnedIps.push(ip);
  }

  /** Pins the resolvers the system uses now (direct DNS); returns them. */
  async #pinResolvers(up: WinRoute): Promise<string[]> {
    const out = await psOut(
      "Get-DnsClientServerAddress -AddressFamily IPv4 | ForEach-Object { $_.ServerAddresses } | Sort-Object -Unique",
    ).catch(() => "");
    const ips = out.split(/\s+/).filter((ip) => /^\d{1,3}(\.\d{1,3}){3}$/.test(ip) && !ip.startsWith("127."));
    for (const ip of ips) await this.#pinRoute(ip, up).catch(() => {});
    this.#resolvers = ips;
    return ips;
  }

  /** What the session reaches around the tunnel, which the kill switch lets out (killswitch.ts): the pins. */
  allowed(): string[] {
    return [...this.#pinnedIps, ...this.#resolvers];
  }

  /** DNS isn't tunnelled: the kill switch mustn't refuse it (its resolvers are among the pins). */
  get directDns(): boolean {
    return this.#directDns;
  }

  async uplink(): Promise<WinWatch | null> {
    return parseWinWatch(await psOut(watchPs(this.#pinnedIps[0])).catch(() => ""));
  }

  async broken(now: WinWatch): Promise<boolean> {
    return winNeedsRepin(this.#orig!, now);
  }

  // DNS needs nothing here: the NRPT rule and the firewall rules aren't tied to an adapter.
  async repin({ up }: WinWatch, moved: () => Promise<void>): Promise<void> {
    const { priv } = this.#o;
    // Stale pins may survive (same adapter, old gateway); clear them so the adds below can't collide.
    for (const argv of this.#pinUndo.reverse()) await priv.run(argv, true);
    this.#pinUndo = [];
    await this.#pin(up);
    this.#orig = up;
    await moved();
    if (this.#directDns) await this.#pinResolvers(up);
    await priv.run(ps(DNS_FLUSH), true); // drop failures cached while offline
  }

  label({ up }: WinWatch): string {
    return `${up.alias}${up.gw ? ` (${up.gw})` : ""}`;
  }

  /** Runs the DoH forwarder on 127.0.0.1:53 and sends every lookup there with an NRPT rule. */
  async #tunnelDns(): Promise<void> {
    const { priv, proxyHost, proxyPort } = this.#o;
    this.#dns = await startDnsForwarder({ socksHost: proxyHost, socksPort: proxyPort, dohHost: DOH_HOST, host: "127.0.0.1", port: 53, connections: 8 });
    try {
      await priv.run(ps(NRPT_ADD));
      this.#undo.push(planStaleCleanup()[0]);
      // Prove the system resolver now answers through the tunnel; else fall back.
      await Promise.race([
        lookup(DOH_HOST, { family: 4 }),
        new Promise((_, rej) => setTimeout(() => rej(new Error("DNS check timed out")), 8000)),
      ]);
    } catch (err) {
      await priv.run(planStaleCleanup()[0], true);
      await this.#dns.close();
      this.#dns = null;
      throw err;
    }
  }

  /** Restores DNS, firewall and routing, stops tun2socks. Best-effort. */
  async stop(): Promise<void> {
    const { priv } = this.#o;
    for (const argv of [...this.#undo.reverse(), ...this.#pinUndo.reverse()]) await priv.run(argv, true);
    this.#undo = [];
    this.#pinUndo = [];
    this.#guard?.kill(); // it's all undone
    this.#guard = null;
    await this.#dns?.close();
    this.#dns = null;
    // Stopping tun2socks removes the adapter (and any route still on it).
    await stopProcess(this.#t2s, async () => {});
    this.#t2s = null;
    priv.close?.(); // uacPriv's helper exits: the next session asks again
  }
}
