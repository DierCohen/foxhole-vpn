// Pure-function checks for the global-routing planner. No root, no network.
import assert from "node:assert";
import child from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseDefaultRoute, isVpnDev, planSetup, planTeardown, planStaleCleanup, staleCleanupScript, staleLeft, planDirect, planDirectTeardown, conflictingVpn, vpnAppsIn, OtherVpnError, needsRepin, pinCmd, dialHost, addressOf, lookUpPins, together, sudoPriv, validateSudo, PRIVATE_CIDRS } from "../dist/global.js";
import { Connection } from "../dist/connection.js";

// Real-world `ip route` with a DHCP default plus extra routes.
const r1 = parseDefaultRoute(
  "default via 192.168.0.1 dev wlo1 proto dhcp src 192.168.0.103 metric 600\n" +
    "10.0.0.0/8 dev eth0 scope link",
);
assert.deepEqual(r1, { gw: "192.168.0.1", dev: "wlo1" }, "default via gw");

// Point-to-point default with no gateway.
assert.deepEqual(parseDefaultRoute("default dev ppp0\n"), { gw: null, dev: "ppp0" }, "default no gw");

// No default route at all.
assert.equal(parseDefaultRoute("10.0.0.0/8 dev eth0\n"), null, "no default");

assert.ok(isVpnDev("tun0") && isVpnDev("wg0") && isVpnDev("proton0"), "vpn devs flagged");
assert.ok(!isVpnDev("wlo1") && !isVpnDev("eth0"), "real devs not flagged");

// Setup pins every bypass IP (VPN server + DNS resolvers) via the real uplink,
// then routes the internet through the tun.
const stages = planSetup(["151.101.1.1", "8.8.8.8"], { gw: "192.168.0.1", dev: "wlo1" });
const setup = stages.flat();
assert.deepEqual(
  setup.find((c) => c[3] === "151.101.1.1"),
  ["ip", "route", "replace", "151.101.1.1", "via", "192.168.0.1", "dev", "wlo1"],
  "server IP pinned via real gateway (replace: a leftover pin can't fail it)",
);
assert.deepEqual(
  setup.find((c) => c[3] === "8.8.8.8"),
  ["ip", "route", "replace", "8.8.8.8", "via", "192.168.0.1", "dev", "wlo1"],
  "DNS resolver pinned via real gateway",
);
// By its two halves, never a default route: an uplink's with no metric (ifupdown's, networkd's) beats any other, and all
// went around the tunnel with whole-system mode on (2026-12-24).
assert.ok(!setup.some((c) => c.includes("default") && c.includes("foxhole0")), "no default route of ours to lose to the uplink's");

// A stage's commands run side by side: the pins are in the one before the tun's routes', never in their own (Foxhole's
// connection to the server would go into the tun, and round and round).
assert.deepEqual(stages.map((s) => s.map((c) => c.slice(1).join(" "))), [
  ["addr add 198.18.0.1/15 dev foxhole0", "link set dev foxhole0 up", "route replace 151.101.1.1 via 192.168.0.1 dev wlo1", "route replace 8.8.8.8 via 192.168.0.1 dev wlo1"],
  ["route prepend 0.0.0.0/1 dev foxhole0", "route prepend 128.0.0.0/1 dev foxhole0", "-6 route replace blackhole default metric 1"],
], "ready first, then what sends traffic into the tun");

// Gateway-less uplink pins bypass IPs by device only.
const setupNoGw = planSetup(["151.101.1.1"], { gw: null, dev: "ppp0" }).flat();
assert.deepEqual(
  setupNoGw.find((c) => c[3] === "151.101.1.1"),
  ["ip", "route", "replace", "151.101.1.1", "dev", "ppp0"],
  "server IP pinned by device",
);

// IPv6 is blackholed so apps can't leak around the v4-only tunnel.
assert.ok(
  setup.some((c) => c.join(" ") === "ip -6 route replace blackhole default metric 1"),
  "IPv6 blackholed on setup",
);

// The tun comes from tun2socks (gone with it, routes and all), never `ip tuntap add` (it would outlive a crash).
assert.ok(!setup.some((c) => c.includes("tuntap")), "setup doesn't create the tun");
assert.equal(planTeardown(["8.8.8.8"])[0].join(" "), "ip link del foxhole0", "teardown removes a leftover tun, its routes with it, before any pin");
// A killed session's leftovers, cleared before a new one and by `foxhole restore`; pkill can't match its own sudo.
const stale = planStaleCleanup().map((c) => c.join(" "));
assert.ok(stale.includes("pkill -f -- --device foxhole[0]") && !"sudo -S -p  pkill -f -- --device foxhole[0]".match(/--device foxhole[0]/), "pkill spares its sudo");
// Split tunneling's direct sites: dialed from the uplink's address, which skips main's routes as broad as the tun's
assert.deepEqual(planDirect("192.168.0.23", { gw: "192.168.0.1", dev: "wlo1" }).map((c) => c.join(" ")), [
  "ip route replace default via 192.168.0.1 dev wlo1 table 1080",
  "ip rule add from 192.168.0.23 lookup main suppress_prefixlength 1 priority 1080",
  "ip rule add from 192.168.0.23 lookup 1080 priority 1081",
]);
assert.equal(planDirect("10.0.0.5", { gw: null, dev: "ppp0" })[0].join(" "), "ip route replace default dev ppp0 table 1080", "no gateway");
for (const step of planDirectTeardown().map((c) => c.join(" "))) assert.ok(stale.includes(step), `a killed session's ${step} is cleaned too`);
// That cleanup, a dozen commands, is for a system with something of theirs on it: any one of these, as `ip` and /proc/net/dev show them.
{
  const orig = { gw: "192.168.0.1", dev: "wlo1" };
  const clean = {
    devs: "Inter-|   Receive\n face |bytes\n    lo: 1 2\n  wlo1: 3 4\ndocker0: 0 0\n",
    routes: "default via 192.168.0.1 dev wlo1 proto dhcp src 192.168.0.103 metric 600 \n172.17.0.0/16 dev docker0 proto kernel scope link src 172.17.0.1 linkdown \n192.168.0.0/24 dev wlo1 proto kernel scope link src 192.168.0.103 metric 600 \n",
    routes6: "fe80::/64 dev wlo1 proto kernel metric 1024 pref medium\n",
    rules: "0:\tfrom all lookup local\n32766:\tfrom all lookup main\n32767:\tfrom all lookup default\n",
  };
  const left = (more = {}) => {
    const s = Object.fromEntries(Object.entries(clean).map(([k, v]) => [k, v + (more[k] ?? "")]));
    return staleLeft(s.devs, s.routes, s.routes6, s.rules, orig);
  };
  assert.ok(!left(), "nothing of a killed session's: no cleanup");
  assert.ok(left({ devs: "foxhole0: 0 0\n" }), "its tun");
  assert.ok(left({ routes6: "blackhole default dev lo metric 1 pref medium\n" }), "its IPv6 blackhole");
  assert.ok(!left({ routes6: "default via fe80::1 dev wlo1 proto ra metric 100 pref medium\n" }), "the network's own IPv6");
  for (const rule of planDirect("192.168.0.103", orig).slice(1)) assert.ok(left({ rules: `${rule.at(-1)}:\t${rule.slice(3, -2).join(" ")}\n` }), `its ${rule.join(" ")}`);
  for (const cidr of PRIVATE_CIDRS) assert.ok(left({ routes: `${pinCmd(cidr, orig).slice(3).join(" ")} \n` }), `its pin of ${cidr}`);
  assert.ok(!left({ routes: "10.0.0.0/8 via 192.168.0.1 dev wlo1 proto static metric 50 \n" }), "the user's own route for a private range");
  assert.ok(!left({ routes: "10.0.0.0/8 via 192.168.0.254 dev wlo1 \n" }), "one by another gateway: the cleanup wouldn't take it either");
}

// What's run side by side is all waited for, once one's failed too (what undoes it mustn't meet one still under way)
{
  let done = false;
  const slow = new Promise((r) => setTimeout(() => r((done = true)), 30));
  await assert.rejects(together([Promise.reject(new Error("first")), slow, slow.then(() => Promise.reject(new Error("second")))]), /^Error: first$/);
  assert.ok(done, "the slow one too");
  assert.deepEqual(await together([Promise.resolve(1), Promise.resolve("b")]), [1, "b"]);
}

// A session that's stopped looks nothing up
{
  const server = { hostname: "x.invalid" };
  await assert.rejects(lookUpPins(server, AbortSignal.abort(new Error("stopped"))), /^Error: stopped$/);
  assert.equal(server.ip, undefined);
}
const script = staleCleanupScript({ gw: "192.168.0.1", dev: "wlo1" });
assert.ok(script.startsWith("'pkill' '-f' '--' '--device foxhole[0]' 2>/dev/null; ") && script.endsWith("; true"), script);
assert.ok(stale.includes("ip link del foxhole0") && stale.includes("ip -6 route del blackhole default metric 1"), "tun and IPv6 blackhole");
assert.ok(stale.includes("iptables -D OUTPUT -o foxhole0 -p udp -m multiport --dports 80,443 -j REJECT"), "QUIC reject rule");
assert.ok(stale.includes("iptables -D OUTPUT -o foxhole0 -p udp -j REJECT"), "and 1.1.0's all-UDP one");
const stalePins = planStaleCleanup({ gw: "192.168.0.1", dev: "wlo1" }).map((c) => c.join(" "));
assert.ok(stalePins.includes("ip route del 10.0.0.0/8 via 192.168.0.1 dev wlo1 proto boot metric 0"), "private pins, only as foxhole adds them");
assert.ok(!stale.some((c) => c.startsWith("ip route del 10.")), "no uplink known: private routes left alone");

// Teardown removes every pin, and the IPv6 blackhole.
const teardown = planTeardown(["151.101.1.1", "8.8.8.8"]);
assert.ok(teardown.some((c) => c.join(" ") === "ip route del 151.101.1.1"), "server pin removed");
assert.ok(teardown.some((c) => c.join(" ") === "ip route del 8.8.8.8"), "DNS pin removed");
assert.ok(teardown.some((c) => c.join(" ") === "ip -6 route del blackhole default metric 1"), "IPv6 restored");

// A VPN on the default device, or 0/1 split routes, is detected as conflicting: its device.
const wlo1 = { gw: "192.168.0.1", dev: "wlo1" };
assert.equal(conflictingVpn("default via 192.168.0.1 dev wlo1\n", wlo1), null, "plain uplink is fine");
assert.equal(conflictingVpn("default via 10.0.0.1 dev tun0\n", { gw: "10.0.0.1", dev: "tun0" }), "tun0", "vpn dev conflicts");
assert.equal(
  conflictingVpn("0.0.0.0/1 via 10.136.12.1 dev tun0\ndefault via 192.168.0.1 dev wlo1\n", wlo1),
  "tun0",
  "0/1 split route conflicts even when default looks normal",
);
// Foxhole's own aren't another VPN's: a killed session's, there till the next one clears them
const killed = "0.0.0.0/1 dev foxhole0 scope link \ndefault via 192.168.0.1 dev wlo1 \n128.0.0.0/1 dev foxhole0 scope link \n";
assert.equal(conflictingVpn(killed, wlo1), null, "our own halves");
assert.equal(conflictingVpn(`${killed}128.0.0.0/1 via 10.136.12.1 dev tun0 \n`, wlo1), "tun0", "another VPN's beside them");
// Windscribe connected (Stealth over OpenVPN), as `ip route` has it
const windscribe = [
  "0.0.0.0/1 via 10.146.52.1 dev tun0 ",
  "default via 192.168.0.1 dev wlo1 proto dhcp src 192.168.0.103 metric 20600 ",
  "10.146.52.0/22 dev tun0 proto kernel scope link src 10.146.52.6 ",
  "128.0.0.0/1 via 10.146.52.1 dev tun0 ",
  "152.233.50.147 via 192.168.0.1 dev wlo1 metric 200 ",
].join("\n");
assert.deepEqual(parseDefaultRoute(windscribe, "foxhole0"), wlo1);
assert.equal(conflictingVpn(windscribe, wlo1), "tun0");
// Which app: its device's name, else a process only its tunnel runs (ps cuts names to 15 letters); an app's always-on
// parts (Windscribe's window and helper, Clash Verge's service) say nothing
const ps = ["systemd", "helper", "Windscribe", "windscribewstun", "windscribeopenv", "clash-verge-ser", "zsh"];
assert.deepEqual(vpnAppsIn("tun0", ps), ["Windscribe"]);
assert.deepEqual(vpnAppsIn("tun0", ["helper", "Windscribe", "clash-verge-ser", "verge-mihomo"]), [], "Windscribe off, Clash a proxy: none named");
assert.deepEqual(vpnAppsIn("Mihomo", ps), ["Clash"], "Clash Verge's TUN mode, by its device");
assert.deepEqual(vpnAppsIn("wg0-mullvad", []), ["Mullvad VPN"]);
assert.deepEqual(vpnAppsIn("nordlynx", []), ["NordVPN"]);
assert.deepEqual(vpnAppsIn("wg0", []), ["WireGuard"]);
assert.deepEqual(vpnAppsIn("tun0", ["/usr/bin/openvpn", "openconnect"]), ["OpenVPN", "OpenConnect"]);
assert.deepEqual(vpnAppsIn("Windscribe IKEv2", []), ["Windscribe"], "Windows's adapter");
assert.deepEqual(vpnAppsIn("tun0", ["C:\\Program Files\\OpenVPN\\bin\\openvpn.exe"]), ["OpenVPN"]);
assert.deepEqual(vpnAppsIn("tun0", ["/Applications/Windscribe.app/Contents/Helpers/windscribeopenvpn"]), ["Windscribe"], "not OpenVPN too");
// what it says
const said = (dev, apps) => new OtherVpnError(dev, apps).message.replace(/ and takes all the traffic: .*/, "");
assert.equal(new OtherVpnError("tun0", ["Windscribe"]).message, "Another VPN is on (Windscribe, on tun0) and takes all the traffic: turn it off for whole-system mode; the proxy works alongside it");
assert.equal(said("tun0", []), "Another VPN is on (on tun0)");
assert.equal(said("0/1 split routes", ["OpenVPN"]), "Another VPN is on (OpenVPN)");
assert.equal(said("0/1 split routes", []), "Another VPN is on (0/1 split routes)");
assert.equal(said("tun0", ["OpenVPN", "OpenConnect"]), "Another VPN is on (OpenVPN or OpenConnect, on tun0)");

// The real uplink, past a killed session's default route up to 2.2.2 (metric 1, listed first).
assert.deepEqual(
  parseDefaultRoute("default dev foxhole0 metric 1\ndefault via 10.0.0.1 dev wlo1 proto dhcp metric 600\n", "foxhole0"),
  { gw: "10.0.0.1", dev: "wlo1" },
  "tun default skipped",
);
assert.equal(parseDefaultRoute("default dev foxhole0 metric 1\n", "foxhole0"), null, "only the tun: network down");

// Re-pin when the uplink moved, the server routes into the tun, or DNS was reset.
const okRoute = "151.101.1.1 via 192.168.0.1 dev wlo1 src 192.168.0.103 uid 1000\n    cache";
const tunRoute = "151.101.1.1 dev foxhole0 src 198.18.0.1 uid 1000\n    cache";
const ourDns = "Link 7 (foxhole0): 198.18.0.1:41234"; // set on our tun, never on the uplink; on the tun's own address
assert.equal(needsRepin(wlo1, wlo1, okRoute, ourDns, 41234), false, "nothing changed");
assert.equal(needsRepin(wlo1, wlo1, okRoute, null, 0), false, "nothing changed, direct DNS");
assert.equal(needsRepin(wlo1, { gw: "10.0.0.1", dev: "wlo1" }, okRoute, ourDns, 41234), true, "new gateway, same device");
assert.equal(needsRepin(wlo1, { gw: "192.168.0.1", dev: "eth0" }, okRoute, ourDns, 41234), true, "new device");
assert.equal(needsRepin(wlo1, wlo1, tunRoute, ourDns, 41234), true, "pin deleted: server goes into the tun");
assert.equal(needsRepin(wlo1, wlo1, okRoute, "Link 7 (foxhole0):", 41234), true, "our tun's DNS was reset");
assert.equal(needsRepin(wlo1, wlo1, okRoute, ourDns, 4123), true, "another port isn't ours, even as a prefix");
assert.equal(needsRepin(wlo1, wlo1, okRoute, "Link 7 (foxhole0): 127.0.0.1:41234", 41234), true, "loopback isn't ours: resolved < 250 can't reach it there");
assert.equal(dialHost("0.0.0.0"), "127.0.0.1", "listen-on-all is dialed on loopback");
assert.equal(dialHost("127.0.0.1"), "127.0.0.1");
assert.deepEqual(pinCmd("10.0.0.0/8", wlo1), ["ip", "route", "add", "10.0.0.0/8", "via", "192.168.0.1", "dev", "wlo1"]);

// Switching country with global on: the proxy keeps the old server until the new one's IP
// is pinned (else its dial loops through the tunnel), and a failed pin keeps the old one.
const conn = new Connection({ getAccessToken: async () => "token" });
const country = (code, hostname) => ({ code, name: code, locked: false, available: true, servers: [{ hostname, port: 443, quarantined: false }] });
await conn.selectServer(country("DE", "de.example"));
await conn.selectServer(country("FR", "fr.example"), async (s) => {
  assert.equal(conn.server.hostname, "de.example", "old server in use while the new one is pinned");
  s.ip = "192.0.2.7";
});
assert.deepEqual([conn.server.hostname, conn.server.ip], ["fr.example", "192.0.2.7"], "then the pinned new server");
await assert.rejects(conn.selectServer(country("NL", "nl.example"), async () => { throw new Error("pin failed"); }));
assert.equal(conn.server.hostname, "fr.example", "a failed pin keeps the current server");

// The address pinned around the tun is the one the proxy dials: a door's own, a bridge's (bridge.ts), else the name's
assert.equal(await addressOf({ hostname: "us.m1.fastly-masque.net", at: "23.235.42.6" }), "23.235.42.6", "a door: its address, no lookup");
assert.equal(await addressOf({ hostname: "muc139.m1.fastly-masque.net", via: "https://127.0.0.1:8443/abcdefgh" }), "127.0.0.1", "through a bridge: the bridge's, not the server's");
assert.equal(await addressOf({ hostname: "p.m1.fastly-masque.net", at: "23.235.42.41", via: "https://127.0.0.1/abcdefgh" }), "127.0.0.1", "a door through a bridge: the bridge's too");
assert.equal(await addressOf({ hostname: "localhost" }), "127.0.0.1", "else its name's, looked up");

// A session starts a dozen sudos at a time (a stand-in on PATH here). Many ending at once, each still says why it failed: one's
// exit can be noticed along with another's, whose words are yet to be read. And one can be done before its password is
// written, on a busy computer (spawn() returns late here): writing it fails, and Foxhole goes on, with what it exited with.
if (process.platform !== "win32") {
  const dir = mkdtempSync(join(tmpdir(), "foxhole-sudo-"));
  const { PATH } = process.env;
  const { spawn } = child;
  const sudoIs = (script) => writeFileSync(join(dir, "sudo"), `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  process.env.PATH = `${dir}:${PATH}`;
  sudoIs("echo 'RTNETLINK answers: File exists' >&2; exit 2");
  const said = [];
  for (let i = 0; i < 20; i++) said.push(...(await Promise.all(Array.from({ length: 12 }, () => sudoPriv("").run(["ip", "link"]).catch((err) => err.message)))));
  assert.deepEqual([...new Set(said)], ["ip link → RTNETLINK answers: File exists"]);
  await sudoPriv("").run(["ip", "link"], true); // quiet: it may fail
  child.spawn = (...args) => {
    const p = spawn(...args);
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    return p;
  };
  syncBuiltinESMExports();
  try {
    sudoIs("exit 0");
    for (const password of ["", "secret"]) await sudoPriv(password).run(["ip", "link"]);
    await once(sudoPriv("secret").spawn(["tun2socks"], true), "exit");
    assert.equal(await validateSudo("secret"), true);
    sudoIs("exit 1");
    await assert.rejects(sudoPriv("secret").run(["ip", "link"]), /^Error: ip link → exit 1$/);
    assert.equal(await validateSudo("secret"), false);
  } finally {
    process.env.PATH = PATH;
    child.spawn = spawn;
    syncBuiltinESMExports();
    rmSync(dir, { recursive: true });
  }
}

console.log("ok - global routing planner builds correct ip command sequences");
