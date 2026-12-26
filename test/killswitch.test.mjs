// The kill switch's own parts (killswitch.ts), no root: Windows' ranges and commands, the rules the root shell prints,
// and what a session's KillSwitch sends. That the rules really block is checked in a Linux container: see the README.
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BOOT_UNIT, KillSwitch, WIN_KS, WIN_KS_ALWAYS, WIN_KS_DNS, WIN_NOT_TUN, ipv4Outside, killSwitchBootSh, killSwitchOff, killSwitchScript, linuxKillSwitchSh, macKillSwitchSh, winKillSwitchPlan } from "../dist/killswitch.js";

// ipv4Outside: the gaps between what's kept, merged where they overlap or touch
assert.deepEqual(ipv4Outside([]), ["0.0.0.0-255.255.255.255"]);
assert.deepEqual(ipv4Outside(["10.0.0.0/8"]), ["0.0.0.0-9.255.255.255", "11.0.0.0-255.255.255.255"]);
assert.deepEqual(ipv4Outside(["0.0.0.0/1", "128.0.0.0/1"]), []);
assert.deepEqual(ipv4Outside(["255.255.255.255/32", "1.2.3.4", "1.2.3.5", "10.1.2.3/8"]), ["0.0.0.0-1.2.3.3", "1.2.3.6-9.255.255.255", "11.0.0.0-255.255.255.254"]);
// every address is either kept or in exactly one range
const num = (ip) => ip.split(".").reduce((n, o) => n * 256 + Number(o), 0);
const keep = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "151.101.1.1", "8.8.8.8", "127.0.0.0/8"];
const ranges = ipv4Outside(keep).map((r) => r.split("-").map(num));
const kept = (n) => keep.some((c) => {
  const [a, len = "32"] = c.split("/");
  const size = 2 ** (32 - Number(len));
  return Math.floor(n / size) === Math.floor(num(a) / size);
});
for (const n of [0, 2 ** 32 - 1, num("151.101.1.0"), num("151.101.1.1"), num("151.101.1.2"), num("8.8.8.8"), num("9.255.255.255"), ...Array.from({ length: 5000 }, () => Math.floor(Math.random() * 2 ** 32))]) {
  const inRanges = ranges.filter(([s, e]) => n >= s && n <= e).length;
  assert.equal(inRanges + (kept(n) ? 1 : 0), 1, `address ${n}: kept or in one range`);
}

// Windows: the first time, the new block's in before what an earlier one left goes, then IPv6's, what comes in and DNS's
const LAN = { lan: true, dns53: true };
const first = winKillSwitchPlan(["151.101.1.1"], "a", LAN, null).map((a) => a.join(" "));
const fw = "netsh advfirewall firewall";
assert.equal(first[0], `${fw} delete rule name=foxhole-ks-a`);
assert.ok(first.includes(`${fw} add rule name=${WIN_KS} dir=out action=block protocol=any remoteip=2000::/3`), "IPv6 blocked");
for (const p of ["UDP", "TCP"]) assert.ok(first.includes(`${fw} add rule name=${WIN_KS_DNS} dir=out action=block protocol=${p} remoteport=53 localip=${WIN_NOT_TUN}`), `DNS (${p}) blocked, but in the tunnel`);
const block = first.findIndex((l) => l.startsWith(`${fw} add rule name=foxhole-ks-a `));
assert.ok(block === 1 && first.indexOf(`${fw} delete rule name=foxhole-ks-b`) > block && first.indexOf(`${fw} delete rule name=${WIN_KS}`) > block, "the new block's in, then an earlier session's go");
const within = (rule) => {
  const remote = rule.split("remoteip=")[1].split(",").map((r) => r.split("-").map(num));
  return (ip) => remote.some(([s, e]) => num(ip) >= s && num(ip) <= e);
};
const blocked = within(first[block]);
assert.ok(!blocked("151.101.1.1") && blocked("151.101.1.0") && blocked("151.101.1.2"), "the pin is let out, and only it");
assert.ok(!blocked("192.168.1.1") && !blocked("10.0.0.1") && !blocked("127.0.0.1"), "the local network and loopback are let out");
assert.ok(blocked("1.1.1.1") && blocked("255.255.255.254"), "the rest is blocked");
assert.ok(first[block].includes(`localip=${WIN_NOT_TUN}`), "what goes into the tunnel isn't blocked");
assert.ok(!winKillSwitchPlan(["8.8.8.8"], "a", { lan: true, dns53: false }, null).some((a) => a.includes("remoteport=53")), "direct DNS isn't blocked");
// what comes in: from the local network alone, not even from an address let out (its answers aren't "coming in" to Windows)
const cameIn = within(first.find((l) => l.startsWith(`${fw} add rule name=${WIN_KS} dir=in action=block protocol=any localip=${WIN_NOT_TUN} `)));
assert.ok(cameIn("151.101.1.1") && cameIn("1.1.1.1") && !cameIn("192.168.1.5") && !cameIn("127.0.0.1"), "in: the local network alone");
// the local network blocked too: both ways and IPv6's, but for DHCP's broadcast
const alone = winKillSwitchPlan(["151.101.1.1"], "b", { lan: false, dns53: true }, LAN).map((a) => a.join(" "));
const out = within(alone.find((l) => l.startsWith(`${fw} add rule name=foxhole-ks-b `)));
assert.ok(out("192.168.1.1") && out("10.0.0.1") && out("224.0.0.251") && !out("151.101.1.1") && !out("127.0.0.1") && !out("255.255.255.255"), "no local network");
assert.ok(alone.includes(`${fw} add rule name=${WIN_KS} dir=out action=block protocol=any remoteip=2000::/3,fc00::/7`), "nor IPv6's");
assert.ok(within(alone.find((l) => l.includes(`name=${WIN_KS} dir=in `)))("192.168.1.5"), "nor in from it");
assert.ok(!alone.some((l) => l.includes(WIN_KS_DNS)), "DNS's as it was: left alone");
const direct = winKillSwitchPlan(["8.8.8.8"], "a", { lan: true, dns53: false }, LAN).map((a) => a.join(" "));
assert.ok(direct.includes(`${fw} delete rule name=${WIN_KS_DNS}`) && !direct.some((l) => l.includes(`rule name=${WIN_KS} `) || l.endsWith(`rule name=${WIN_KS}`)), "DNS alone let out: its rules go, the rest stay");
// later: the new name in, then the old one out, never a moment without one
assert.deepEqual(winKillSwitchPlan(["1.2.3.4"], "b", LAN, LAN).map((a) => a.slice(3, 6).join(" ")), ["add rule name=foxhole-ks-b", "delete rule name=foxhole-ks-a"]);
// many direct sites: netsh cuts a command at ~8,190 characters (refused, or the ranges past the cut let out: seen live),
// so the block's split into rules of one name, each well under that, and together still every range
const many = Array.from({ length: 768 }, (_, i) => `${45 + (i % 50)}.${(i * 7) % 256}.${(i * 13) % 256}.${(i % 250) + 1}`);
const split = winKillSwitchPlan(many, "a", LAN, LAN);
assert.ok(split.length > 2 && split.at(-1).join(" ") === "netsh advfirewall firewall delete rule name=foxhole-ks-b", "several rules, then the old name out");
for (const argv of split) assert.ok(argv.join(" ").length < 7000, `under netsh's limit: ${argv.join(" ").length}`);
assert.deepEqual(split.slice(0, -1).flatMap((a) => a.at(-1).slice("remoteip=".length).split(",")), ipv4Outside(["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16", "224.0.0.0/4", "255.255.255.255/32", ...many]));

// The root shell's rules, as printed: the pins first, then DNS refused, then the local network, the rest refused last
const sh = (fns, call) => spawnSync("sh", ["-c", `${fns}\n${call}`], { encoding: "utf8" }).stdout.trim().split("\n");
const linux = sh(linuxKillSwitchSh(), "ks_rules lan 151.101.1.1 8.8.8.8");
const at = (lines, l) => (assert.ok(lines.includes(l), `printed: ${l}`), lines.indexOf(l));
assert.ok(at(linux, "-A FOXHOLE-KS -o foxhole0 -j RETURN") < at(linux, "-A FOXHOLE-KS -d 151.101.1.1 -j RETURN"));
assert.ok(at(linux, "-A FOXHOLE-KS -d 8.8.8.8 -j RETURN") < at(linux, "-A FOXHOLE-KS -p udp --dport 53 -j REJECT"));
assert.ok(at(linux, "-A FOXHOLE-KS -p tcp --dport 53 -j REJECT --reject-with tcp-reset") < at(linux, "-A FOXHOLE-KS -d 192.168.0.0/16 -j RETURN"));
assert.deepEqual(linux.slice(-3), ["-A FOXHOLE-KS -j REJECT", "-A FOXHOLE-KS-IN -j DROP", "COMMIT"]);
// what comes in: from the same places, the rest dropped; "too big" always, or a connection over a narrower link hangs
for (const from of ["-i lo", "-i foxhole0", "-s 151.101.1.1", "-s 192.168.0.0/16", "-p icmp --icmp-type destination-unreachable"]) at(linux, `-A FOXHOLE-KS-IN ${from} -j RETURN`);
const linuxAlone = sh(linuxKillSwitchSh(), "ks_rules nolan 151.101.1.1");
assert.ok(!linuxAlone.some((l) => l.includes("192.168.") || l.includes("10.0.0.0")), "the local network blocked too");
at(linuxAlone, "-A FOXHOLE-KS -d 151.101.1.1 -j RETURN");
at(linuxAlone, "-A FOXHOLE-KS -p udp --sport 68 --dport 67 -j RETURN"); // still an address from the router
const linux6 = sh(linuxKillSwitchSh(), "ks_rules6 lan"), alone6 = sh(linuxKillSwitchSh(), "ks_rules6 nolan");
at(linux6, "-A FOXHOLE-KS -d fc00::/7 -j RETURN");
assert.ok(!alone6.some((l) => l.includes("fc00::")) && alone6.includes("-A FOXHOLE-KS -p icmpv6 --icmpv6-type 135 -j RETURN"), "IPv6's neighbours are found all the same");
assert.ok(at(linux, "-F FOXHOLE-KS") < at(linux, "-A FOXHOLE-KS -o lo -j RETURN"), "swapped whole");
const mac = sh(macKillSwitchSh(), "ks_rules lan 151.101.1.1");
assert.ok(at(mac, "pass out quick on utun123 all flags any no state") < at(mac, "pass out quick inet from any to 151.101.1.1 flags any no state"));
assert.ok(at(mac, "pass out quick inet from any to 151.101.1.1 flags any no state") < at(mac, "block return out quick proto { tcp udp } from any to any port 53"));
assert.ok(at(mac, "block return out quick proto { tcp udp } from any to any port 53") < at(mac, "pass out quick inet from any to 192.168.0.0/16 flags any no state"));
// pf's default for a pass (flags S/SA keep state) refused the loopback's SYN-ACK going out: tun2socks never reached the proxy (seen live)
assert.ok(mac.filter((l) => l.startsWith("pass")).every((l) => l.endsWith(" no state") && (/proto (udp|icmp6?) /.test(l) || l.endsWith(" flags any no state"))), "every pass judges each packet");
assert.deepEqual(mac.slice(-2), ["block return out quick all", "block drop in quick all"]);
for (const from of ["on lo0 all", "on utun123 all", "inet from 151.101.1.1 to any", "inet from 192.168.0.0/16 to any"]) at(mac, `pass in quick ${from} flags any no state`);
const macAlone = sh(macKillSwitchSh(), "ks_rules nolan 151.101.1.1");
assert.ok(!macAlone.some((l) => l.includes("192.168.") || l.includes("fc00::")), "the local network blocked too");
assert.ok(!macKillSwitchSh().includes("-F all"), "off never flushes pf's states, every app's connections");
for (const platform of ["linux", "darwin"]) {
  for (const ips of [["1.2.3.4"], null]) assert.equal(spawnSync("sh", ["-n", "-c", killSwitchScript(ips, platform)]).status, 0, `${platform}'s script parses`);
}

// Always on: what the computer's start runs. In a folder of this test's own, the system's commands stood in for
for (const platform of process.platform === "win32" ? [] : ["linux", "darwin"]) {
  const dir = mkdtempSync(join(tmpdir(), "foxhole-ks-boot-"));
  const unit = join(dir, "unit"), app = join(dir, "Foxhole's app");
  writeFileSync(app, "");
  const fns = `systemctl() { echo "systemctl $*"; }\nks_on() { echo "ks_on $*"; }\n${killSwitchBootSh(dir, platform).replaceAll(BOOT_UNIT[platform], unit).replace(/^.*pf\.token.*$/m, "")}`;
  const call = (line, ...args) => spawnSync("sh", ["-c", `${fns}\n${line}`, "sh", ...args], { encoding: "utf8" });
  assert.equal(call("ks_start").stdout, "", `${platform}: not asked for, nothing at the start`);
  assert.equal(call('ks_boot_on "$1" nolan', app).status, 0);
  assert.ok(readFileSync(unit, "utf8").includes(`${dir}/net`), `${platform}: its unit runs the helper`);
  if (platform === "darwin" && process.platform === "darwin") assert.equal(spawnSync("plutil", ["-lint", unit]).status, 0, "launchd can read it");
  assert.equal(call("ks_start").stdout, "ks_on nolan\n", `${platform}: on at the start, as it was set`);
  call('ks_boot_on "$1" lan', app);
  assert.equal(call("ks_start").stdout, "ks_on lan\n", `${platform}: set anew`);
  rmSync(app);
  assert.ok(!call("ks_start").stdout.includes("ks_on"), `${platform}: Foxhole deleted: no one could turn it off, so it isn't on`);
  assert.ok(!existsSync(unit) && !existsSync(join(dir, "always")), `${platform}: and it's taken out`);
  rmSync(dir, { recursive: true });
}
// macOS: pf reads the rules (parsing only: no root)
if (process.platform === "darwin") {
  const dir = mkdtempSync(join(tmpdir(), "foxhole-ks-"));
  for (const rules of [mac, macAlone]) {
    writeFileSync(join(dir, "rules"), rules.join("\n") + "\n");
    const r = spawnSync("pfctl", ["-n", "-a", "com.apple/foxhole", "-f", join(dir, "rules")], { encoding: "utf8" });
    assert.equal(r.status, 0, `pf takes the rules: ${r.stderr}`);
  }
  rmSync(dir, { recursive: true });
}

if (process.platform === "win32") {
  // Windows: netsh's rules, through whatever runs them
  const ran = [];
  const w = new KillSwitch({ run: async (argv) => void ran.push(argv) });
  await w.on(["8.8.8.8", "151.101.1.1", "8.8.8.8", "not-an-address", "::1"]);
  const first = ran.length;
  assert.deepEqual(ran, winKillSwitchPlan(["151.101.1.1", "8.8.8.8"], "a", LAN, null), "IPv4 only, each once");
  await w.on(["151.101.1.1", "8.8.8.8"]);
  assert.equal(ran.length, first, "not again for the same");
  await w.on(["9.9.9.9"]);
  assert.deepEqual(ran.slice(first), winKillSwitchPlan(["9.9.9.9"], "b", LAN, LAN), "new pins: the other name's rules in, then the first's out");
  ran.length = 0;
  await w.always("C:\\Foxhole.exe");
  assert.ok(ran.at(-1).includes(`name=${WIN_KS_ALWAYS}`) && ran.at(-1).includes("add"), "Always on: said to the restore task by a rule");
  await w.always(null);
  assert.ok(ran.at(-1).includes(`name=${WIN_KS_ALWAYS}`) && ran.at(-1).includes("delete"));
  console.log("ok - kill switch (Windows)");
  process.exit(0);
}

// KillSwitch: through the network helper where there's one, else a root shell's script; the same pins aren't sent again
const calls = [];
const helper = { run: async (argv) => void calls.push(argv), killSwitch: async (ips, lan) => void calls.push(["KS", ...(ips ? [lan ? "lan" : "nolan", ...ips] : ["off"])]), killSwitchBoot: async (app, lan) => void calls.push(["BOOT", app, lan]) };
const ks = new KillSwitch(helper);
await ks.on(["8.8.8.8", "151.101.1.1", "8.8.8.8", "not-an-address", "::1"]);
await ks.on(["151.101.1.1", "8.8.8.8"]);
assert.deepEqual(calls, [["KS", "lan", "151.101.1.1", "8.8.8.8"]], "IPv4 only, each once, and not again for the same");
await ks.on(["151.101.1.1", "8.8.8.8", "9.9.9.9"]);
assert.deepEqual(calls.at(-1), ["KS", "lan", "151.101.1.1", "8.8.8.8", "9.9.9.9"], "a new pin: all of them again");
await ks.on(["151.101.1.1", "8.8.8.8", "9.9.9.9"], { lan: false, dns53: true });
assert.deepEqual(calls.at(-1), ["KS", "nolan", "151.101.1.1", "8.8.8.8", "9.9.9.9"], "the local network off: again too");
await ks.always("/Applications/Foxhole.app/x", false);
assert.deepEqual(calls.at(-1), ["BOOT", "/Applications/Foxhole.app/x", false]);
await assert.rejects(new KillSwitch({ run: async () => {} }).always("/x"), /no network helper/, "no helper: nothing to run at the start");
await killSwitchOff(helper);
assert.deepEqual(calls.at(-1), ["KS", "off"]);
const shell = [];
await new KillSwitch({ run: async (argv) => void shell.push(argv) }).on(["1.2.3.4"]);
assert.equal(shell[0][0], "sh");
assert.ok(shell[0][2].endsWith("\nks_on lan 1.2.3.4\n"), "no helper: the same functions, in sh -c");
await assert.rejects(new KillSwitch({ run: async () => {}, killSwitch: async () => { throw new Error("refused"); } }).on(["1.2.3.4"]), /refused/, "a firewall that won't have it is said");

console.log("ok - kill switch");
