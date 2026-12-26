// The kill switch (the home screen's, settings.killSwitch), as Windscribe's firewall works: while it's on, nothing leaves
// this computer outside the tunnel but what Foxhole needs there (the VPN server, Guardian, direct DNS's resolvers, direct
// sites) and, unless that's turned off, the local network; and nothing comes in but from those. It isn't a session's:
// it's on before one starts and after it's gone, however it went, so a connect that fails, tun2socks dying or Foxhole
// killed leaves the internet blocked instead of going direct. What undoes a killed session (the helper's guard, macOS's
// relay, the Windows helper, a new session's cleanup) leaves it; only Foxhole takes it off (Firewall, below: by its mode),
// `foxhole restore`, or a restart, unless it's Always on.
//
// The firewall's, not routes: a default route can't beat a metric-0 one (Linux) or share the one there is (macOS), and
// taking a block away never needs a route put back. iptables on Linux, a pf anchor on macOS, Windows Firewall's block
// rules (which beat any allow rule, Store apps' and Windows' own too). On Linux and macOS the root script makes the rules
// itself from addresses it checks (helper.ts); on Windows the helper's allow-list matches each command whole.
import { isIPv4 } from "node:net";
import { PRIVATE_CIDRS, type Priv } from "./global.js";

// The local network, let out but for DNS: the private ranges, link-local, multicast and DHCP's broadcast. A function:
// global.ts imports this file, so PRIVATE_CIDRS isn't there yet as it loads.
const lan4 = (): string[] => [...PRIVATE_CIDRS, "169.254.0.0/16", "224.0.0.0/4", "255.255.255.255/32"];
const LAN6 = ["fc00::/7", "ff00::/8"]; // and fe80::/10, let through always: IPv6 finds its neighbours by it
const LL6 = "fe80::/10";

/**
 * Linux's, as shell functions for root (the network helper's script, or `sh -c`): `ks_on lan|nolan ADDRESS…` puts it on
 * or swaps its addresses, in one iptables-restore (never a moment without it); `ks_off` takes it away. The rest only prints.
 */
export const linuxKillSwitchSh = (): string => `
# The kill switch (killswitch.ts): the chain FOXHOLE-KS, first in OUTPUT, lets out the loopback, the tunnel, the
# addresses given and (lan) the local network, not its DNS: lookups go through the tunnel; the rest is refused.
# FOXHOLE-KS-IN, first in INPUT, lets in what comes from those, and drops the rest. By address, not by connection: one
# open before it came on is cut too. TCP is refused by a reset: an ICMP refusal takes it a second to heed. DHCP either way, and "too big" (without it a connection over a narrower link hangs).
ks_rules() {
  lan=$1; shift
  echo '*filter'; echo ':FOXHOLE-KS - [0:0]'; echo ':FOXHOLE-KS-IN - [0:0]'; echo '-F FOXHOLE-KS'; echo '-F FOXHOLE-KS-IN'
  echo '-A FOXHOLE-KS -o lo -j RETURN'; echo '-A FOXHOLE-KS -o foxhole0 -j RETURN'
  echo '-A FOXHOLE-KS-IN -i lo -j RETURN'; echo '-A FOXHOLE-KS-IN -i foxhole0 -j RETURN'
  for ip; do echo "-A FOXHOLE-KS -d $ip -j RETURN"; echo "-A FOXHOLE-KS-IN -s $ip -j RETURN"; done
  echo '-A FOXHOLE-KS -p udp --sport 68 --dport 67 -j RETURN'; echo '-A FOXHOLE-KS-IN -p udp --sport 67 --dport 68 -j RETURN'
  echo '-A FOXHOLE-KS-IN -p icmp --icmp-type destination-unreachable -j RETURN'
  echo '-A FOXHOLE-KS -p udp --dport 53 -j REJECT'; echo '-A FOXHOLE-KS -p tcp --dport 53 -j REJECT --reject-with tcp-reset'
  [ "$lan" = nolan ] || for net in ${lan4().join(" ")}; do echo "-A FOXHOLE-KS -d $net -j RETURN"; echo "-A FOXHOLE-KS-IN -s $net -j RETURN"; done
  echo '-A FOXHOLE-KS -p tcp -j REJECT --reject-with tcp-reset'; echo '-A FOXHOLE-KS -j REJECT'; echo '-A FOXHOLE-KS-IN -j DROP'; echo COMMIT
}
ks_rules6() {
  echo '*filter'; echo ':FOXHOLE-KS - [0:0]'; echo ':FOXHOLE-KS-IN - [0:0]'; echo '-F FOXHOLE-KS'; echo '-F FOXHOLE-KS-IN'
  echo '-A FOXHOLE-KS -o lo -j RETURN'; echo '-A FOXHOLE-KS-IN -i lo -j RETURN'
  for t in 133 134 135 136 137; do echo "-A FOXHOLE-KS -p icmpv6 --icmpv6-type $t -j RETURN"; echo "-A FOXHOLE-KS-IN -p icmpv6 --icmpv6-type $t -j RETURN"; done
  echo '-A FOXHOLE-KS -p udp --dport 53 -j REJECT'; echo '-A FOXHOLE-KS -p tcp --dport 53 -j REJECT --reject-with tcp-reset'
  echo '-A FOXHOLE-KS -d ${LL6} -j RETURN'; echo '-A FOXHOLE-KS-IN -s ${LL6} -j RETURN'
  [ "$1" = nolan ] || for net in ${LAN6.join(" ")}; do echo "-A FOXHOLE-KS -d $net -j RETURN"; echo "-A FOXHOLE-KS-IN -s $net -j RETURN"; done
  echo '-A FOXHOLE-KS -p tcp -j REJECT --reject-with tcp-reset'; echo '-A FOXHOLE-KS -j REJECT'; echo '-A FOXHOLE-KS-IN -j DROP'; echo COMMIT
}
ks_hook() {
  $1 -C OUTPUT -j FOXHOLE-KS >/dev/null 2>&1 || $1 -I OUTPUT -j FOXHOLE-KS || return 1
  $1 -C INPUT -j FOXHOLE-KS-IN >/dev/null 2>&1 || $1 -I INPUT -j FOXHOLE-KS-IN
}
ks_on() {
  ks_rules "$@" | iptables-restore -n && ks_hook iptables || return 1
  [ -e /proc/net/if_inet6 ] || return 0 # no IPv6 here: nothing to leak by it
  ks_rules6 "$1" | ip6tables-restore -n && ks_hook ip6tables
}
ks_off() {
  for t in iptables ip6tables; do
    while $t -D OUTPUT -j FOXHOLE-KS 2>/dev/null; do :; done
    while $t -D INPUT -j FOXHOLE-KS-IN 2>/dev/null; do :; done
    for c in FOXHOLE-KS FOXHOLE-KS-IN; do $t -F $c 2>/dev/null; $t -X $c 2>/dev/null; done
  done
  return 0
}
`;

// pf is turned on with a token of ours (pfctl -E), given back as the kill switch goes: another app's pf stays on
const MAC_KS_TOKEN = "/Library/PrivilegedHelperTools/foxhole/pf.token";

/**
 * macOS's, as shell functions for root: rules in pf's anchor com.apple/foxhole, which the pf.conf macOS ships reads
 * (anchor "com.apple/*"). Loading an anchor swaps its rules whole. Off flushes its rules only: never pf's states, which
 * every app's connections are in.
 */
export const macKillSwitchSh = (): string => `
# The kill switch (killswitch.ts): out on the loopback, the tunnel, to the addresses given and (lan) to the local
# network, not its DNS: lookups go through the tunnel; the rest refused. In from those alone. Each packet on its own
# (flags any no state), as iptables does: pf's default (flags S/SA keep state) refuses a reply going out (the loopback's
# SYN-ACK: no proxy for tun2socks) and every connection open before pf came on (the proxy's to the VPN server). DHCP, and
# "too big" (without it a connection over a narrower link hangs), either way; AirDrop's own links lead to no internet.
ks_rules() {
  lan=$1; shift
  p='flags any no state'
  for i in lo0 utun123 awdl0 llw0; do echo "pass out quick on $i all $p"; echo "pass in quick on $i all $p"; done
  for ip; do echo "pass out quick inet from any to $ip $p"; echo "pass in quick inet from $ip to any $p"; done
  echo 'pass out quick inet proto udp from any port 68 to any port 67 no state'; echo 'pass in quick inet proto udp from any port 67 to any port 68 no state'
  echo 'pass in quick inet proto icmp all icmp-type unreach no state'
  echo 'pass out quick inet6 proto icmp6 all icmp6-type { 133 134 135 136 137 } no state'; echo 'pass in quick inet6 proto icmp6 all icmp6-type { 133 134 135 136 137 } no state'
  echo 'block return out quick proto { tcp udp } from any to any port 53'
  echo "pass out quick inet6 from any to ${LL6} $p"; echo "pass in quick inet6 from ${LL6} to any $p"
  if [ "$lan" != nolan ]; then
    for net in ${lan4().join(" ")}; do echo "pass out quick inet from any to $net $p"; echo "pass in quick inet from $net to any $p"; done
    for net in ${LAN6.join(" ")}; do echo "pass out quick inet6 from any to $net $p"; echo "pass in quick inet6 from $net to any $p"; done
  fi
  echo 'block return out quick all'; echo 'block drop in quick all'
}
ks_read() { pfctl -s rules 2>/dev/null | grep -q '^anchor "com.apple/\\*"'; }
ks_on() {
  # pf's own rules not loaded (none at all): macOS's; another app's without the anchor: refused, not replaced
  ks_read || { [ -z "$(pfctl -s rules 2>/dev/null)" ] && pfctl -f /etc/pf.conf 2>/dev/null && ks_read; } || return 1
  ks_rules "$@" | pfctl -a com.apple/foxhole -f - 2>/dev/null || return 1
  pfctl -s info 2>/dev/null | grep -q '^Status: Enabled' || rm -f ${MAC_KS_TOKEN}
  [ -s ${MAC_KS_TOKEN} ] || { mkdir -p ${MAC_KS_TOKEN.slice(0, MAC_KS_TOKEN.lastIndexOf("/"))}; pfctl -E 2>&1 | sed -n 's/^Token : //p' > ${MAC_KS_TOKEN}; }
  [ -s ${MAC_KS_TOKEN} ]
}
ks_off() {
  pfctl -a com.apple/foxhole -F rules 2>/dev/null
  [ -s ${MAC_KS_TOKEN} ] && pfctl -X "$(cat ${MAC_KS_TOKEN})" 2>/dev/null
  rm -f ${MAC_KS_TOKEN}
  return 0
}
`;

/** What `boot on` puts in for the computer's start: systemd's on Linux, launchd's on macOS. */
export const BOOT_UNIT: Record<string, string> = {
  linux: "/etc/systemd/system/foxhole-killswitch.service",
  darwin: "/Library/LaunchDaemons/io.github.diercohen.foxhole.killswitch.plist",
};

/**
 * Always on, as shell functions for root, in the network helper's script alone (`dir`: its folder), as that's what runs
 * at the computer's start: `ks_boot_on APP lan|nolan` has the start put it on (letting out no address: Foxhole does as it
 * starts); `ks_boot_off` undoes that; `ks_start` is the start's. APP is kept as a link that's only ever looked at: with the
 * Foxhole that asked for it gone (deleted, not uninstalled), no one could turn it off, so then the start doesn't put it
 * on, and takes itself out.
 */
export const killSwitchBootSh = (dir: string, platform: string): string => {
  const unit = BOOT_UNIT[platform];
  const file = platform === "darwin"
    ? `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict><key>Label</key><string>io.github.diercohen.foxhole.killswitch</string><key>ProgramArguments</key><array><string>${dir}/net</string><string>killswitch</string><string>start</string></array><key>RunAtLoad</key><true/></dict></plist>`
    : `[Unit]
Description=Foxhole's kill switch, always on
DefaultDependencies=no
After=local-fs.target
Before=network-pre.target
Wants=network-pre.target
[Service]
Type=oneshot
ExecStart=${dir}/net killswitch start
[Install]
WantedBy=multi-user.target`;
  return `
ks_boot_off() {
  ${platform === "darwin" ? "" : `[ ! -e ${unit} ] || systemctl disable foxhole-killswitch.service 2>/dev/null\n  `}rm -f ${unit} ${dir}/always ${dir}/app
}
ks_boot_on() {
  ${platform === "darwin" ? "" : "command -v systemctl >/dev/null || return 1\n  "}ln -sfn -- "$1" ${dir}/app && echo "$2" > ${dir}/always || return 1
  [ ! -e ${unit} ] || return 0
  cat > ${unit} <<'FOXHOLE_UNIT'
${file}
FOXHOLE_UNIT
  chmod 644 ${unit}${platform === "darwin" ? "" : " && systemctl enable foxhole-killswitch.service 2>/dev/null"}
}
ks_start() {
  [ -s ${dir}/always ] || return 0
  [ -e ${dir}/app ] || { ks_boot_off; return 0; }
  read -r lan < ${dir}/always
  ${platform === "darwin" ? `rm -f ${MAC_KS_TOKEN} # the last start's\n  ` : ""}ks_on "$lan"
}
`;
};

/** `sh -c`'s script for a root shell that isn't the network helper's (Linux, macOS): on, letting out `ips`; null: off. */
export function killSwitchScript(ips: string[] | null, platform: string = process.platform, lan = true): string {
  return `${platform === "darwin" ? macKillSwitchSh() : linuxKillSwitchSh()}\n${ips ? ["ks_on", lan ? "lan" : "nolan", ...ips].join(" ") : "ks_off"}\n`;
}

/** IPv4 ranges ("a-b") covering every address outside `keep` (CIDRs; an address alone is a /32). Pure. */
export function ipv4Outside(keep: string[]): string[] {
  const num = (ip: string) => ip.split(".").reduce((n, o) => n * 256 + Number(o), 0);
  const ip = (n: number) => [24, 16, 8, 0].map((s) => Math.floor(n / 2 ** s) % 256).join(".");
  const spans = keep
    .map((c) => {
      const [a, len = "32"] = c.split("/");
      const size = 2 ** (32 - Number(len));
      const start = Math.floor(num(a) / size) * size;
      return [start, start + size - 1];
    })
    .sort((x, y) => x[0] - y[0]);
  const out: string[] = [];
  let next = 0;
  for (const [s, e] of spans) {
    if (s > next) out.push(`${ip(next)}-${ip(s - 1)}`);
    next = Math.max(next, e + 1);
  }
  if (next < 2 ** 32) out.push(`${ip(next)}-255.255.255.255`);
  return out;
}

/**
 * Windows Firewall's rules: the fixed ones (IPv6 and what comes in; DNS), and the IPv4 block's two names, the new one in
 * before the old goes. WIN_KS_ALWAYS blocks nothing (an address no one has): it's there to tell the restore task, which
 * else takes the others away as Windows starts, that the kill switch is Always on.
 */
export const WIN_KS = "foxhole-killswitch";
export const WIN_KS_DNS = "foxhole-ks-dns";
export const WIN_KS_ALWAYS = "foxhole-ks-always";
export const WIN_KS_RULES = [WIN_KS, WIN_KS_DNS, "foxhole-ks-a", "foxhole-ks-b"];
/** Every local address but the tunnel's own (198.18.0.1): what goes into the tunnel is let through. */
export const WIN_NOT_TUN = "0.0.0.0-198.18.0.0,198.18.0.2-255.255.255.255";
const winAdd = (name: string, dir: "in" | "out", ...rest: string[]) => ["netsh", "advfirewall", "firewall", "add", "rule", `name=${name}`, `dir=${dir}`, "action=block", ...rest];
const winDel = (name: string) => ["netsh", "advfirewall", "firewall", "delete", "rule", `name=${name}`];
export const winAlways = (on: boolean): string[][] => [winDel(WIN_KS_ALWAYS), ...(on ? [winAdd(WIN_KS_ALWAYS, "out", "protocol=any", "remoteip=240.0.0.1")] : [])];

// netsh cuts a command at about 8,190 characters: refused where the cut falls inside an address, else the ranges past it
// silently dropped, so let out. A range is 32 characters at most: 200 of them a rule stay well under.
const WIN_RANGES = 200;

/** What the kill switch lets out besides Foxhole's addresses: the local network or not, and (Windows) DNS or not. */
export interface KsKind {
  lan: boolean;
  dns53: boolean; // Windows: DNS refused by a rule of its own, as a block there beats what lets an address out
}

/**
 * Windows Firewall's commands putting the kill switch on, or changing it from `was`: the IPv4 block of everything outside
 * `ips` and (`lan`) the local network, as rules named `gen` (WIN_RANGES ranges each), then the other name goes. What's
 * fixed (IPv6, what comes in; DNS's) only where it changes; the first time (`was` null), what an earlier one left goes
 * once the new block's in. Windows lets the answers to what went out in whatever blocks the way in. A delete may find
 * nothing. Pure.
 */
export function winKillSwitchPlan(ips: string[], gen: "a" | "b", now: KsKind, was: KsKind | null): string[][] {
  // DHCP asks everyone (255.255.255.255) where it can't ask the router
  const near = ["127.0.0.0/8", ...(now.lan ? lan4() : ["255.255.255.255/32"])];
  const old = gen === "a" ? "b" : "a";
  const block = (dir: "in" | "out", name: string, ranges: string[]) =>
    Array.from({ length: Math.ceil(ranges.length / WIN_RANGES) }, (_, i) =>
      winAdd(name, dir, "protocol=any", `localip=${WIN_NOT_TUN}`, `remoteip=${ranges.slice(i * WIN_RANGES, (i + 1) * WIN_RANGES).join(",")}`),
    );
  return [
    ...(was ? [] : [winDel(`foxhole-ks-${gen}`)]), // an earlier Foxhole's of this name
    ...block("out", `foxhole-ks-${gen}`, ipv4Outside([...near, ...ips])),
    winDel(`foxhole-ks-${old}`),
    ...(was?.lan === now.lan ? [] : [winDel(WIN_KS), winAdd(WIN_KS, "out", "protocol=any", `remoteip=2000::/3${now.lan ? "" : ",fc00::/7"}`), ...block("in", WIN_KS, ipv4Outside(near))]),
    ...(was?.dns53 === now.dns53 ? [] : [winDel(WIN_KS_DNS), ...(now.dns53 ? ["UDP", "TCP"].map((p) => winAdd(WIN_KS_DNS, "out", `protocol=${p}`, "remoteport=53", `localip=${WIN_NOT_TUN}`)) : [])]),
  ];
}

/** The rules themselves, through `priv`: on, then again each time what they let out changes; and off. */
export class KillSwitch {
  #priv: Priv;
  #set: string | null = null; // what's let out now; null: not on yet
  #kind: KsKind | null = null;
  #gen: "a" | "b" = "b"; // Windows: the IPv4 block rule that's in

  constructor(priv: Priv) {
    this.#priv = priv;
  }

  /** From now on through `priv`: what's on stays as it is. */
  through(priv: Priv): void {
    this.#priv = priv;
  }

  /** On, or changed: lets out `ips` besides the tunnel and (`lan`) the local network. Throws if the firewall won't have it. */
  async on(ips: string[], kind: KsKind = { lan: true, dns53: true }): Promise<void> {
    const list = [...new Set(ips.filter((ip) => isIPv4(ip)))].sort();
    const set = [kind.lan, process.platform === "win32" && kind.dns53, ...list].join(" ");
    if (set === this.#set) return;
    if (process.platform === "win32") {
      const gen = this.#gen === "a" ? "b" : "a";
      for (const argv of winKillSwitchPlan(list, gen, kind, this.#kind)) await this.#priv.run(argv, argv[3] === "delete");
      this.#gen = gen;
    } else if (this.#priv.killSwitch) await this.#priv.killSwitch(list, kind.lan);
    else await this.#priv.run(["sh", "-c", killSwitchScript(list, process.platform, kind.lan)]);
    this.#kind = { ...kind };
    this.#set = set;
  }

  /** On at the computer's start too, for the Foxhole at `app`; null: no more. Throws where it can't be. */
  async always(app: string | null, lan = true): Promise<void> {
    if (process.platform === "win32") for (const argv of winAlways(!!app)) await this.#priv.run(argv, argv[3] === "delete");
    else if (this.#priv.killSwitchBoot) await this.#priv.killSwitchBoot(app, lan);
    else if (app) throw new Error("no network helper to put it on as the computer starts");
  }
}

/** Takes the kill switch off: this Foxhole's, or what a killed one left. Throws where root's refused (Linux, macOS). */
export async function killSwitchOff(priv: Priv): Promise<void> {
  if (process.platform === "win32") for (const name of WIN_KS_RULES) await priv.run(winDel(name), true);
  else if (priv.killSwitch) await priv.killSwitch(null, true);
  else await priv.run(["sh", "-c", killSwitchScript(null)]);
}
