// The kill switch's own parts (killswitch.ts), no root: Windows' ranges and commands, the rules the root shell prints,
// and what a session's KillSwitch sends. That the rules really block is checked in a Linux container: see the README.
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { KillSwitch, WIN_KS, WIN_NOT_TUN, ipv4Outside, killSwitchOff, killSwitchScript, linuxKillSwitchSh, macKillSwitchSh, winKillSwitchPlan } from "../dist/killswitch.js";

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

// Windows: the first time, what an earlier one left goes before the new block is in, with IPv6's and DNS's
const first = winKillSwitchPlan(["151.101.1.1"], "a", { dns53: true }).map((a) => a.join(" "));
const fw = "netsh advfirewall firewall";
assert.equal(first[0], `${fw} delete rule name=${WIN_KS}`);
assert.ok(first.includes(`${fw} add rule name=${WIN_KS} dir=out action=block protocol=any remoteip=2000::/3`), "IPv6 blocked");
for (const p of ["UDP", "TCP"]) assert.ok(first.includes(`${fw} add rule name=${WIN_KS} dir=out action=block protocol=${p} remoteport=53 localip=${WIN_NOT_TUN}`), `DNS (${p}) blocked, but in the tunnel`);
const block = first.findIndex((l) => l.startsWith(`${fw} add rule name=foxhole-ks-a `));
assert.ok(block === first.length - 1 && first.indexOf(`${fw} delete rule name=foxhole-ks-a`) < block && first.indexOf(`${fw} delete rule name=foxhole-ks-b`) < block, "an earlier session's blocks go first, then the new one");
const remote = first[block].split("remoteip=")[1].split(",").map((r) => r.split("-").map(num));
const blocked = (ip) => remote.some(([s, e]) => num(ip) >= s && num(ip) <= e);
assert.ok(!blocked("151.101.1.1") && blocked("151.101.1.0") && blocked("151.101.1.2"), "the pin is let out, and only it");
assert.ok(!blocked("192.168.1.1") && !blocked("10.0.0.1") && !blocked("127.0.0.1"), "the local network and loopback are let out");
assert.ok(blocked("1.1.1.1") && blocked("255.255.255.254"), "the rest is blocked");
assert.ok(first[block].includes(`localip=${WIN_NOT_TUN}`), "what goes into the tunnel isn't blocked");
assert.ok(!winKillSwitchPlan(["8.8.8.8"], "a", { dns53: false }).some((a) => a.includes("remoteport=53")), "direct DNS isn't blocked");
// later: the new name in, then the old one out, never a moment without one
assert.deepEqual(winKillSwitchPlan(["1.2.3.4"], "b", null).map((a) => a.slice(3, 6).join(" ")), ["add rule name=foxhole-ks-b", "delete rule name=foxhole-ks-a"]);
// many direct sites: netsh cuts a command at ~8,190 characters (refused, or the ranges past the cut let out: seen live),
// so the block's split into rules of one name, each well under that, and together still every range
const many = Array.from({ length: 768 }, (_, i) => `${45 + (i % 50)}.${(i * 7) % 256}.${(i * 13) % 256}.${(i % 250) + 1}`);
const split = winKillSwitchPlan(many, "a", null);
assert.ok(split.length > 2 && split.at(-1).join(" ") === "netsh advfirewall firewall delete rule name=foxhole-ks-b", "several rules, then the old name out");
for (const argv of split) assert.ok(argv.join(" ").length < 7000, `under netsh's limit: ${argv.join(" ").length}`);
assert.deepEqual(split.slice(0, -1).flatMap((a) => a.at(-1).slice("remoteip=".length).split(",")), ipv4Outside(["127.0.0.0/8", "10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10", "169.254.0.0/16", "224.0.0.0/4", "255.255.255.255/32", ...many]));

// The root shell's rules, as printed: the pins first, then DNS refused, then the local network, the rest refused last
const sh = (fns, call) => spawnSync("sh", ["-c", `${fns}\n${call}`], { encoding: "utf8" }).stdout.trim().split("\n");
const linux = sh(linuxKillSwitchSh(), "ks_rules 151.101.1.1 8.8.8.8");
const at = (lines, l) => (assert.ok(lines.includes(l), `printed: ${l}`), lines.indexOf(l));
assert.ok(at(linux, "-A FOXHOLE-KS -o foxhole0 -j RETURN") < at(linux, "-A FOXHOLE-KS -d 151.101.1.1 -j RETURN"));
assert.ok(at(linux, "-A FOXHOLE-KS -d 8.8.8.8 -j RETURN") < at(linux, "-A FOXHOLE-KS -p udp --dport 53 -j REJECT"));
assert.ok(at(linux, "-A FOXHOLE-KS -p tcp --dport 53 -j REJECT --reject-with tcp-reset") < at(linux, "-A FOXHOLE-KS -d 192.168.0.0/16 -j RETURN"));
assert.deepEqual(linux.slice(-2), ["-A FOXHOLE-KS -j REJECT", "COMMIT"]);
assert.ok(at(linux, "-F FOXHOLE-KS") < at(linux, "-A FOXHOLE-KS -o lo -j RETURN"), "swapped whole");
const mac = sh(macKillSwitchSh(), "ks_rules 151.101.1.1");
assert.ok(at(mac, "pass out quick on utun123 all flags any no state") < at(mac, "pass out quick inet from any to 151.101.1.1 flags any no state"));
assert.ok(at(mac, "pass out quick inet from any to 151.101.1.1 flags any no state") < at(mac, "block return out quick proto { tcp udp } from any to any port 53"));
assert.ok(at(mac, "block return out quick proto { tcp udp } from any to any port 53") < at(mac, "pass out quick inet from any to 192.168.0.0/16 flags any no state"));
// pf's default for a pass (flags S/SA keep state) refused the loopback's SYN-ACK going out: tun2socks never reached the proxy (seen live)
assert.ok(mac.filter((l) => l.startsWith("pass")).every((l) => l.endsWith(" flags any no state")), "every pass judges each packet");
assert.equal(mac.at(-1), "block return out quick all");
assert.ok(!macKillSwitchSh().includes("-F all"), "off never flushes pf's states, every app's connections");
for (const platform of ["linux", "darwin"]) {
  for (const ips of [["1.2.3.4"], null]) assert.equal(spawnSync("sh", ["-n", "-c", killSwitchScript(ips, platform)]).status, 0, `${platform}'s script parses`);
}
// macOS: pf reads the rules (parsing only: no root)
if (process.platform === "darwin") {
  const dir = mkdtempSync(join(tmpdir(), "foxhole-ks-"));
  writeFileSync(join(dir, "rules"), mac.join("\n") + "\n");
  assert.equal(spawnSync("pfctl", ["-n", "-a", "com.apple/foxhole", "-f", join(dir, "rules")]).status, 0, "pf takes the rules");
  rmSync(dir, { recursive: true });
}

if (process.platform === "win32") {
  // Windows: netsh's rules, through whatever runs them
  const ran = [];
  const w = new KillSwitch({ run: async (argv) => void ran.push(argv) });
  await w.on(["8.8.8.8", "151.101.1.1", "8.8.8.8", "not-an-address", "::1"]);
  const first = ran.length;
  assert.deepEqual(ran, winKillSwitchPlan(["151.101.1.1", "8.8.8.8"], "a", { dns53: true }), "IPv4 only, each once");
  await w.on(["151.101.1.1", "8.8.8.8"]);
  assert.equal(ran.length, first, "not again for the same");
  await w.on(["9.9.9.9"]);
  assert.deepEqual(ran.slice(first), winKillSwitchPlan(["9.9.9.9"], "b", null), "new pins: the other name's rules in, then the first's out");
  console.log("ok - kill switch (Windows)");
  process.exit(0);
}

// KillSwitch: through the network helper where there's one, else a root shell's script; the same pins aren't sent again
const calls = [];
const helper = { run: async (argv) => void calls.push(argv), killSwitch: async (ips) => void calls.push(["KS", ...(ips ?? ["off"])]) };
const ks = new KillSwitch(helper);
await ks.on(["8.8.8.8", "151.101.1.1", "8.8.8.8", "not-an-address", "::1"]);
await ks.on(["151.101.1.1", "8.8.8.8"]);
assert.deepEqual(calls, [["KS", "151.101.1.1", "8.8.8.8"]], "IPv4 only, each once, and not again for the same");
await ks.on(["151.101.1.1", "8.8.8.8", "9.9.9.9"]);
assert.deepEqual(calls.at(-1), ["KS", "151.101.1.1", "8.8.8.8", "9.9.9.9"], "a new pin: all of them again");
await killSwitchOff(helper);
assert.deepEqual(calls.at(-1), ["KS", "off"]);
const shell = [];
await new KillSwitch({ run: async (argv) => void shell.push(argv) }).on(["1.2.3.4"]);
assert.equal(shell[0][0], "sh");
assert.ok(shell[0][2].endsWith("\nks_on 1.2.3.4\n"), "no helper: the same functions, in sh -c");
await assert.rejects(new KillSwitch({ run: async () => {}, killSwitch: async () => { throw new Error("refused"); } }).on(["1.2.3.4"]), /refused/, "a firewall that won't have it is said");

console.log("ok - kill switch");
