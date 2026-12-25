// Pure-function checks for the macOS global-routing parsers. No root, no network.
import assert from "node:assert";
import { parseRouteGet, serviceForDevice, dnsRestoreArgs, macConflictingVpn, parseNetstatDefault, macNeedsRepin, lentRoutes, waitFor, DarwinRouting } from "../dist/global-darwin.js";
import { pamTouchId } from "../dist/global.js";

const routeGet = `   route to: default
destination: default
       mask: default
    gateway: 192.168.0.1
  interface: en0
      flags: <UP,GATEWAY,DONE,STATIC,PRCLONING,GLOBAL>`;
assert.deepEqual(parseRouteGet(routeGet), { gw: "192.168.0.1", dev: "en0" }, "route get with gateway");
assert.deepEqual(parseRouteGet("  interface: ppp0\n"), { gw: null, dev: "ppp0" }, "route get without gateway");
assert.equal(parseRouteGet("route: writing to routing socket: not in table"), null, "no default");

const services = `An asterisk (*) denotes that a network service is disabled.
(1) 10/100M LAN
(Hardware Port: 10/100M LAN, Device: en6)

(3) Wi-Fi
(Hardware Port: Wi-Fi, Device: en0)
`;
assert.equal(serviceForDevice(services, "en0"), "Wi-Fi", "device → service");
assert.equal(serviceForDevice(services, "en6"), "10/100M LAN", "service name with spaces");
assert.equal(serviceForDevice(services, "en9"), null, "unknown device");

assert.deepEqual(dnsRestoreArgs("There aren't any DNS Servers set on Wi-Fi.\n"), ["Empty"], "no DNS → Empty");
assert.deepEqual(dnsRestoreArgs("1.1.1.1\n8.8.8.8\n"), ["1.1.1.1", "8.8.8.8"], "manual DNS kept");

const en0 = { gw: "192.168.0.1", dev: "en0" };
assert.ok(!macConflictingVpn("default  192.168.0.1  UGScg  en0\n", en0), "plain uplink ok");
assert.ok(macConflictingVpn("0/1  10.8.0.1  UGSc  utun4\n128.0/1  10.8.0.1  UGSc  utun4\n", en0), "split routes");
assert.ok(macConflictingVpn("", { gw: null, dev: "utun3" }), "default on utun");
assert.equal(macConflictingVpn("0/1  10.8.0.1  UGSc  utun4\n128.0/1  10.8.0.1  UGSc  utun4\n", en0), "utun4", "its device");
assert.equal(macConflictingVpn("0/1  10.8.0.1  UGSc  3  0  utun4\n", en0), "utun4", "past Refs and Use (older macOS)");
assert.equal(macConflictingVpn("0/1  link#12  UCS  utun2\n", en0), "utun2", "on-link");
assert.equal(macConflictingVpn("", { gw: null, dev: "utun3" }), "utun3");
assert.equal(macConflictingVpn("", { gw: null, dev: "ipsec0" }), "ipsec0", "IKEv2 (Windscribe's): the kill switch would block its packets");

// After a Wi-Fi change: the primary default from netstat, past our utun's 0/1 routes.
const netstat = [
  "Routing tables", "", "Internet:",
  "Destination        Gateway            Flags               Netif Expire",
  "0/1                198.18.0.1         UGSc              utun123",
  "default            10.0.0.1           UGScIg                en1",
  "default            192.168.1.1        UGScg                 en0",
  "128.0/1            198.18.0.1         UGSc              utun123",
].join("\n");
assert.deepEqual(parseNetstatDefault(netstat, "utun123"), { gw: "192.168.1.1", dev: "en0" }, "primary default, not the scoped one");
assert.deepEqual(
  parseNetstatDefault("default  192.168.1.1  UGSc  12  0  en0\n", "utun123"),
  { gw: "192.168.1.1", dev: "en0" },
  "older netstat with Refs/Use columns",
);
assert.deepEqual(parseNetstatDefault("default  link#4  UCS  en5\n", "utun123"), { gw: null, dev: "en5" }, "on-link default");
assert.equal(parseNetstatDefault("0/1  198.18.0.1  UGSc  utun123\n", "utun123"), null, "offline: only our routes");

const home = { gw: "192.168.1.1", dev: "en0" };
const viaEn0 = "   route to: 151.101.1.1\n    gateway: 192.168.1.1\n  interface: en0\n";
const viaTun = "   route to: 151.101.1.1\n    gateway: 198.18.0.1\n  interface: utun123\n";
assert.equal(macNeedsRepin(home, home, viaEn0), false, "nothing changed");
assert.equal(macNeedsRepin(home, { gw: "10.0.0.1", dev: "en0" }, viaEn0), true, "new gateway");
assert.equal(macNeedsRepin(home, home, viaTun), true, "pin gone: server routes into the utun");

// sudo's PAM config: Touch ID only when the pam_tid line is active.
assert.equal(pamTouchId("# sudo: auth account password session\nauth       sufficient     pam_tid.so\nauth       include        sudo_local\n"), true, "Touch ID in /etc/pam.d/sudo");
assert.equal(pamTouchId("# uncomment following line to enable Touch ID for sudo\n#auth       sufficient     pam_tid.so\n"), false, "commented out (sudo_local.template)");
assert.equal(pamTouchId("auth       required       pam_opendirectory.so\n"), false, "password only");

// To another network (repin): the old routes out, then the new ones in, and at once what was connected before starts again
// (`moved`), a direct site's address pinned from there on going the new network's way; what can wait comes after
{
  const ran = [];
  const mac = new DarwinRouting({ priv: { run: async (argv) => void ran.push(argv.join(" ")) } });
  const nets = ["10.0.0.0/8", "172.16.0.0/12", "192.168.0.0/16", "100.64.0.0/10"], flush = "killall -HUP mDNSResponder";
  const move = async (up, moved) => (ran.splice(0), await mac.repin(up, moved), ran.splice(0));
  assert.deepEqual(
    await move(en0, async () => (ran.push("moved"), await mac.pin("203.0.113.9"))),
    [...nets.map((n) => `route -n add -net ${n} 192.168.0.1`), "moved", "route -n add -host 203.0.113.9 192.168.0.1", flush],
  );
  const second = await move({ gw: null, dev: "en6" }, async () => (ran.push("moved"), await mac.pin("203.0.113.10")));
  assert.deepEqual(second.slice(0, 5).sort(), [...nets.map((n) => `route -n delete -net ${n}`), "route -n delete -host 203.0.113.9"].sort());
  assert.deepEqual(second.slice(5, 10).sort(), [...nets.map((n) => `route -n add -net ${n} -interface en6`), "route -n add -host 203.0.113.9 -interface en6"].sort());
  assert.deepEqual(second.slice(10), ["moved", "route -n add -host 203.0.113.10 -interface en6", flush]);
  // one that fails midway isn't done: the next look moves all of it again, whatever the routes say by then
  await assert.rejects(mac.repin(en0, async () => { throw new Error("no"); }));
  assert.equal(await mac.broken(en0), true);
}

// A relay check's routes around the tunnel (lentRoutes): one for the checks on an address, gone as the last ends
{
  const ran = [];
  const pinned = new Set();
  const lr = lentRoutes(async (argv) => void ran.push(argv.join(" ")), (ip) => pinned.has(ip));
  const a = await lr.lend("142.250.1.1", ["192.168.1.1"]);
  const b = await lr.lend("142.250.1.1", ["192.168.1.1"]);
  assert.deepEqual(ran, ["route -n add -host 142.250.1.1 192.168.1.1"], "one route for two checks");
  await a();
  await a();
  assert.equal(ran.length, 1, "kept while the other runs (an end said twice counts once)");
  await b();
  assert.deepEqual(ran.slice(1), ["route -n delete -host 142.250.1.1"], "gone as the last ends");
  assert.equal(lr.has("142.250.1.1"), null);
  // pinned for good meanwhile (the relay turned on): it stays
  ran.length = 0;
  const c = await lr.lend("142.250.1.2", ["192.168.1.1"]);
  assert.equal(await lr.has("142.250.1.2"), true);
  pinned.add("142.250.1.2");
  await c();
  assert.deepEqual(ran, ["route -n add -host 142.250.1.2 192.168.1.1"], "a pinned one stays");
  // a route that can't be added: thrown (the check goes through the tunnel), nothing held
  const refused = lentRoutes(async (argv) => {
    if (argv[2] === "add") throw new Error("route: writing to routing socket: File exists");
  }, () => false);
  await assert.rejects(refused.lend("142.250.1.3", ["192.168.1.1"]), /File exists/);
  assert.equal(refused.has("142.250.1.3"), null, "nothing held after a failed add");
  // the uplink moves, and global mode ends with a check still on it
  ran.length = 0;
  const d = await lr.lend("142.250.1.4", ["192.168.1.1"]);
  await lr.move(["-interface", "en1"]);
  await lr.clear();
  await d();
  assert.deepEqual(
    ran,
    ["add -host 142.250.1.4 192.168.1.1", "delete -host 142.250.1.4", "add -host 142.250.1.4 -interface en1", "delete -host 142.250.1.4", "delete -host 142.250.1.4"].map((r) => `route -n ${r}`),
    "moved (never `route change`: macOS dropped it with its network, and would change the tunnel's own), then gone (again as its check ends: quiet, for an add that came in late)",
  );
}

// Waiting for what a process brings up (tun2socks's utun, the DNS relay): over at once when it's there, or when it can't come
{
  let tries = 0;
  await waitFor("utun123 to appear", async () => assert.ok(++tries === 3, "not yet"));
  assert.equal(tries, 3);
  const t = performance.now();
  await assert.rejects(waitFor("utun123 to appear", () => Promise.reject(new Error("no such interface")), () => "tun2socks stopped (1)"), /^Error: waiting for utun123 to appear: tun2socks stopped \(1\)$/);
  assert.ok(performance.now() - t < 1000, "not the whole 5 s");
}

console.log("ok - macOS routing parsers");
