// The kill switch (the home screen's Kill switch card, settings.killSwitch): while whole-system mode is on, nothing
// leaves this computer outside the tunnel but what the session needs to keep it up (the addresses it pins: the VPN
// server, Guardian, direct DNS's resolvers) and the local network. Unlike the session's routes it isn't tied to the
// tunnel, so when tun2socks dies or Foxhole is killed the internet stays blocked instead of going direct: what undoes a
// killed session (the helper's guard, macOS's relay, the Windows helper, a new session's cleanup) leaves it, and only
// Foxhole takes it off (a disconnect, the switch, Proxy only, its next start), `foxhole restore`, or a restart.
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
const LAN6 = ["fe80::/10", "fc00::/7", "ff00::/8"];

/**
 * Linux's, as shell functions for root (the network helper's script, or `sh -c`): `ks_on ADDRESS…` puts it on or swaps
 * its addresses, in one iptables-restore (never a moment without it); `ks_off` takes it away. The rest only prints.
 */
export const linuxKillSwitchSh = (): string => `
# The kill switch (killswitch.ts): the chain FOXHOLE-KS, first in OUTPUT, lets out the loopback, the tunnel, the
# addresses given and the local network (not its DNS: lookups go through the tunnel); the rest is refused.
ks_rules() {
  echo '*filter'; echo ':FOXHOLE-KS - [0:0]'; echo '-F FOXHOLE-KS'
  echo '-A FOXHOLE-KS -o lo -j RETURN'; echo '-A FOXHOLE-KS -o foxhole0 -j RETURN'
  for ip; do echo "-A FOXHOLE-KS -d $ip -j RETURN"; done
  echo '-A FOXHOLE-KS -p udp --dport 53 -j REJECT'; echo '-A FOXHOLE-KS -p tcp --dport 53 -j REJECT --reject-with tcp-reset'
  for net in ${lan4().join(" ")}; do echo "-A FOXHOLE-KS -d $net -j RETURN"; done
  echo '-A FOXHOLE-KS -j REJECT'; echo COMMIT
}
ks_rules6() {
  echo '*filter'; echo ':FOXHOLE-KS - [0:0]'; echo '-F FOXHOLE-KS'
  echo '-A FOXHOLE-KS -o lo -j RETURN'
  echo '-A FOXHOLE-KS -p udp --dport 53 -j REJECT'; echo '-A FOXHOLE-KS -p tcp --dport 53 -j REJECT --reject-with tcp-reset'
  for net in ${LAN6.join(" ")}; do echo "-A FOXHOLE-KS -d $net -j RETURN"; done
  echo '-A FOXHOLE-KS -j REJECT'; echo COMMIT
}
ks_on() {
  ks_rules "$@" | iptables-restore -n || return 1
  iptables -C OUTPUT -j FOXHOLE-KS 2>/dev/null || iptables -I OUTPUT -j FOXHOLE-KS || return 1
  [ -e /proc/net/if_inet6 ] || return 0 # no IPv6 here: nothing to leak by it
  ks_rules6 | ip6tables-restore -n || return 1
  ip6tables -C OUTPUT -j FOXHOLE-KS 2>/dev/null || ip6tables -I OUTPUT -j FOXHOLE-KS
}
ks_off() {
  for t in iptables ip6tables; do
    while $t -D OUTPUT -j FOXHOLE-KS 2>/dev/null; do :; done
    $t -F FOXHOLE-KS 2>/dev/null; $t -X FOXHOLE-KS 2>/dev/null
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
# The kill switch (killswitch.ts): out on the loopback, the tunnel, to the addresses given and to the local network (not
# its DNS: lookups go through the tunnel); the rest refused. Each packet on its own (flags any no state), as iptables
# does: pf's default (flags S/SA keep state) refuses a reply going out (the loopback's SYN-ACK: no proxy for tun2socks)
# and every connection open before pf came on (the proxy's to the VPN server).
ks_rules() {
  p='flags any no state'
  echo "pass out quick on lo0 all $p"; echo "pass out quick on utun123 all $p"
  for ip; do echo "pass out quick inet from any to $ip $p"; done
  echo 'block return out quick proto { tcp udp } from any to any port 53'
  for net in ${lan4().join(" ")}; do echo "pass out quick inet from any to $net $p"; done
  for net in ${LAN6.join(" ")}; do echo "pass out quick inet6 from any to $net $p"; done
  echo 'block return out quick all'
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

/** `sh -c`'s script for a root shell that isn't the network helper's (Linux, macOS): on, letting out `ips`; null: off. */
export function killSwitchScript(ips: string[] | null, platform: string = process.platform): string {
  return `${platform === "darwin" ? macKillSwitchSh() : linuxKillSwitchSh()}\n${ips ? ["ks_on", ...ips].join(" ") : "ks_off"}\n`;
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

/** Windows Firewall's rules: the fixed ones (IPv6, DNS), and the IPv4 block's two names, the new one in before the old goes. */
export const WIN_KS = "foxhole-killswitch";
export const WIN_KS_RULES = [WIN_KS, "foxhole-ks-a", "foxhole-ks-b"];
/** Every local address but the tunnel's own (198.18.0.1): what goes into the tunnel is let through. */
export const WIN_NOT_TUN = "0.0.0.0-198.18.0.0,198.18.0.2-255.255.255.255";

// netsh cuts a command at about 8,190 characters: refused where the cut falls inside an address, else the ranges past it
// silently dropped, so let out. A range is 32 characters at most: 200 of them a rule stay well under.
const WIN_RANGES = 200;

/**
 * Windows Firewall's commands putting the kill switch on: the IPv4 block of everything outside the local network and
 * `ips`, as rules named `gen` (WIN_RANGES ranges each), then the other name goes. The first time (`first`): what an
 * earlier one left goes first, and in go the IPv6 block and, where lookups go through the tunnel (`dns53`), DNS's. A
 * delete may find nothing. Pure.
 */
export function winKillSwitchPlan(ips: string[], gen: "a" | "b", first: { dns53: boolean } | null): string[][] {
  const add = (name: string, ...rest: string[]) => ["netsh", "advfirewall", "firewall", "add", "rule", `name=${name}`, "dir=out", "action=block", ...rest];
  const del = (name: string) => ["netsh", "advfirewall", "firewall", "delete", "rule", `name=${name}`];
  const ranges = ipv4Outside(["127.0.0.0/8", ...lan4(), ...ips]);
  const rules = Array.from({ length: Math.ceil(ranges.length / WIN_RANGES) }, (_, i) =>
    add(`foxhole-ks-${gen}`, "protocol=any", `localip=${WIN_NOT_TUN}`, `remoteip=${ranges.slice(i * WIN_RANGES, (i + 1) * WIN_RANGES).join(",")}`),
  );
  if (!first) return [...rules, del(`foxhole-ks-${gen === "a" ? "b" : "a"}`)];
  return [
    del(WIN_KS),
    add(WIN_KS, "protocol=any", "remoteip=2000::/3"),
    ...(first.dns53 ? ["UDP", "TCP"].map((p) => add(WIN_KS, `protocol=${p}`, "remoteport=53", `localip=${WIN_NOT_TUN}`)) : []),
    del("foxhole-ks-a"),
    del("foxhole-ks-b"),
    ...rules,
  ];
}

/** A whole-system session's kill switch: on, then again each time the addresses it lets out change. */
export class KillSwitch {
  readonly #priv: Priv;
  #set: string | null = null; // the addresses let out now; null: not on yet
  #gen: "a" | "b" = "b"; // Windows: the IPv4 block rule that's in

  constructor(priv: Priv) {
    this.#priv = priv;
  }

  /** On, or its addresses changed: lets out `ips` besides the tunnel and the local network. `dns53`: Windows', the first time. Throws if the firewall won't have it. */
  async on(ips: string[], dns53 = true): Promise<void> {
    const set = [...new Set(ips.filter((ip) => isIPv4(ip)))].sort();
    if (set.join(" ") === this.#set) return;
    if (process.platform === "win32") {
      const gen = this.#gen === "a" ? "b" : "a";
      for (const argv of winKillSwitchPlan(set, gen, this.#set === null ? { dns53 } : null)) await this.#priv.run(argv, argv[3] === "delete");
      this.#gen = gen;
    } else if (this.#priv.killSwitch) await this.#priv.killSwitch(set);
    else await this.#priv.run(["sh", "-c", killSwitchScript(set)]);
    this.#set = set.join(" ");
  }
}

/** Takes the kill switch off: a session's, or what a killed Foxhole left. Throws where root's refused (Linux, macOS). */
export async function killSwitchOff(priv: Priv): Promise<void> {
  if (process.platform === "win32") for (const name of WIN_KS_RULES) await priv.run(["netsh", "advfirewall", "firewall", "delete", "rule", `name=${name}`], true);
  else if (priv.killSwitch) await priv.killSwitch(null);
  else await priv.run(["sh", "-c", killSwitchScript(null)]);
}
