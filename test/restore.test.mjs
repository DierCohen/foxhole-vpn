// foxhole restore: what it removes on macOS, and who holds the proxy's port on each system
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { planMacRestore, planMacDnsBack, macGuardPlan, parseServices, parseDnsBefore, dnsBefore, keepDnsBefore, forgetDnsBack } from "../dist/global-darwin.js";
import { parseWinListen, parseSsPids, isFoxhole, portHolders, freePort } from "../dist/restore.js";

// macOS, a global session killed: its rows (as seen on 2026-11-03), a LAN's own, and another VPN's ::/1
const inet = `Routing tables

Internet:
Destination        Gateway            Flags               Netif Expire
0/1                198.18.0.1         UGScg             utun123
default            192.168.0.1        UGScg                 en0
10                 192.168.0.1        UGSc                  en0
10.211.55/24       link#30            UC              bridge100      !
100.64/10          192.168.0.1        UGSc                  en0
128.0/1            198.18.0.1         UGSc              utun123
172.16/12          192.168.0.1        UGSc                  en0
192.168.0          link#11            UCS                   en0      !
192.168.0/16       192.168.0.1        UGSc                  en0
192.168.0.146      a6:3d:ed:ef:6a:57  UHLWI                 en0      !
`;
const inet6 = `Internet6:
Destination                             Gateway                                 Flags               Netif Expire
::/1                                    ::1                                     UGRSc                 lo0
8000::/1                                fe80::1%utun4                           UGSc                utun4
`;
const plan = planMacRestore(inet, inet6, { gw: "192.168.0.1", dev: "en0" }, { "Wi-Fi": "127.0.0.1\n", Ethernet: "There aren't any DNS Servers set on Ethernet.\n", USB: "1.1.1.1\n" });
assert.deepEqual(plan, [
  ["pkill", "-f", "utun12[3]"],
  ["pkill", "-f", "foxhole-dn[s]"],
  ["route", "-n", "delete", "-net", "0.0.0.0/1"],
  ["route", "-n", "delete", "-net", "10.0.0.0/8", "192.168.0.1"],
  ["route", "-n", "delete", "-net", "100.64.0.0/10", "192.168.0.1"],
  ["route", "-n", "delete", "-net", "128.0.0.0/1"],
  ["route", "-n", "delete", "-net", "172.16.0.0/12", "192.168.0.1"],
  ["route", "-n", "delete", "-net", "192.168.0.0/16", "192.168.0.1"],
  ["route", "-n", "delete", "-inet6", "-net", "::/1"], // not 8000::/1: another VPN's, on its own utun
  ["networksetup", "-setdnsservers", "Wi-Fi", "Empty"], // only the service still pointed at the dead relay
  ["killall", "-HUP", "mDNSResponder"],
]);
// nothing left behind: only the processes and the DNS cache
assert.equal(planMacRestore("default 192.168.0.1 UGScg en0\n", "", { gw: "192.168.0.1", dev: "en0" }, { "Wi-Fi": "1.1.1.1" }).length, 3);
// the DNS a session kept from before it (dns-before.json): back to that, not the network's own
assert.deepEqual(
  planMacRestore("", "", null, { "Wi-Fi": "127.0.0.1\n", USB: "127.0.0.1\n" }, { "Wi-Fi": ["192.168.1.1", "fe80::1"] }).filter((a) => a[0] === "networksetup"),
  [["networksetup", "-setdnsservers", "Wi-Fi", "192.168.1.1", "fe80::1"], ["networksetup", "-setdnsservers", "USB", "Empty"]],
);

// a session that never stopped, put back as Foxhole starts (dnsback.ts): only the services still on the relay
assert.deepEqual(planMacDnsBack({ "Wi-Fi": "127.0.0.1\n", Ethernet: "There aren't any DNS Servers set on Ethernet.\n", USB: "1.1.1.1\n" }, { "Wi-Fi": ["9.9.9.9"], Ethernet: ["8.8.8.8"] }), [
  ["networksetup", "-setdnsservers", "Wi-Fi", "9.9.9.9"],
  ["killall", "-HUP", "mDNSResponder"],
]);
assert.deepEqual(planMacDnsBack({ "Wi-Fi": "1.1.1.1\n" }, { "Wi-Fi": ["9.9.9.9"] }), [], "none on the relay: nothing to run");

// what the relay undoes if Foxhole goes without stopping (relay.ts): the DNS first, then the routes as stop() takes them away
const pins = [["route", "-n", "delete", "-host", "1.2.3.4"], ["route", "-n", "delete", "-net", "10.0.0.0/8"]];
const undo = [["route", "-n", "delete", "-net", "0.0.0.0/1"], ["route", "-n", "delete", "-net", "128.0.0.0/1"]];
assert.deepEqual(macGuardPlan({ service: "Wi-Fi", servers: ["Empty"] }, [...pins, ...undo]), [
  ["networksetup", "-setdnsservers", "Wi-Fi", "Empty"],
  ["route", "-n", "delete", "-net", "128.0.0.0/1"],
  ["route", "-n", "delete", "-net", "0.0.0.0/1"],
  ["route", "-n", "delete", "-net", "10.0.0.0/8"],
  ["route", "-n", "delete", "-host", "1.2.3.4"],
  ["pkill", "-f", "utun12[3]"],
  ["killall", "-HUP", "mDNSResponder"],
]);
assert.deepEqual(undo[0], ["route", "-n", "delete", "-net", "0.0.0.0/1"], "the session's own list is left as it was");
assert.deepEqual(macGuardPlan(null, []).map((a) => a[0]), ["pkill", "killall"], "no DNS set yet: the rest only");

assert.deepEqual(parseServices("An asterisk (*) denotes that a network service is disabled.\nWi-Fi\n*Thunderbolt Bridge\nUSB 10/100/1000 LAN\n\n"), ["Wi-Fi", "Thunderbolt Bridge", "USB 10/100/1000 LAN"]);

// dns-before.json: only what the network helper takes back (a service, then servers), whatever else is in the file
assert.deepEqual(parseDnsBefore(JSON.stringify({ "Wi-Fi": ["Empty"], USB: ["192.168.1.1", "fe80::1"], "-x": ["1.1.1.1"], Bad: ["1.1.1.1; id"], None: [], Odd: "1.1.1.1" })), { "Wi-Fi": ["Empty"], USB: ["192.168.1.1", "fe80::1"] });
assert.deepEqual(parseDnsBefore("not json"), {});
assert.deepEqual(parseDnsBefore("[1]"), {});
const home = mkdtempSync(join(tmpdir(), "foxhole-dnsbefore-"));
const real = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
process.env.HOME = process.env.USERPROFILE = home;
const file = join(home, ".config", "foxhole-vpn", "dns-before.json");
try {
  assert.deepEqual(dnsBefore(), {}, "none kept");
  keepDnsBefore("Wi-Fi", ["192.168.1.1"]);
  keepDnsBefore("USB", ["Empty"]);
  assert.deepEqual(JSON.parse(readFileSync(file, "utf8")), { "Wi-Fi": ["192.168.1.1"], USB: ["Empty"] });
  forgetDnsBack({ "Wi-Fi": "192.168.1.1\n", USB: "127.0.0.1\n" }); // Wi-Fi's back, USB's still on the relay
  assert.deepEqual(dnsBefore(), { USB: ["Empty"] });
  forgetDnsBack({ USB: "" }); // couldn't be read: kept
  assert.deepEqual(dnsBefore(), { USB: ["Empty"] });
  keepDnsBefore("USB", null);
  assert.ok(!existsSync(file), "all back: the file goes");
  writeFileSync(join(home, ".config", "foxhole-vpn", "dns-before.json"), "{");
  assert.deepEqual(dnsBefore(), {}, "a broken file counts as none");
} finally {
  for (const [k, v] of Object.entries(real)) v === undefined ? delete process.env[k] : (process.env[k] = v);
  rmSync(home, { recursive: true });
}

// Windows' netstat: the listener on 1080 (v4 and v6, one pid), not a connection from it nor port 10800
assert.deepEqual(parseWinListen(`
  TCP    0.0.0.0:1080           0.0.0.0:0              LISTENING       4242
  TCP    0.0.0.0:10800          0.0.0.0:0              LISTENING       7
  TCP    127.0.0.1:50000        127.0.0.1:1080         ESTABLISHED     99
  TCP    [::]:1080              [::]:0                 LISTENING       4242
`, 1080), [4242]);
// Linux ss: a named listener, and another user's (no pid shown)
assert.deepEqual(parseSsPids('LISTEN 0 511 0.0.0.0:1080 0.0.0.0:* users:(("node",pid=123,fd=21))\nLISTEN 0 511 [::]:1080 [::]:*\n'), [123, 0]);
assert.ok(isFoxhole("/Applications/Foxhole.app/Contents/MacOS/Foxhole"));
assert.ok(isFoxhole("node /home/u/.nvm/versions/node/v22/lib/node_modules/foxhole-vpn/dist/cli.js"));
assert.ok(!isFoxhole("/usr/bin/python3 -m http.server 1080"));

// live, on this system's own tables: a program that isn't Foxhole is left running; a Foxhole is stopped
const listener = (name) =>
  new Promise((resolve) => {
    const c = spawn(process.execPath, ["-e", "const s = require('net').createServer().listen(0, '0.0.0.0', () => console.log(s.address().port))", name]);
    c.stdout.once("data", (d) => resolve({ c, port: Number(String(d).trim()) }));
  });
const other = await listener("plain");
assert.deepEqual((await portHolders(other.port)).map((h) => h.pid), [other.c.pid], `${process.platform}: the listener on ${other.port}`);
assert.equal(await freePort(other.port, () => {}), false);
assert.equal(other.c.exitCode, null, "not Foxhole: left running");
other.c.kill();
const fox = await listener("foxhole-test");
const said = [];
assert.equal(await freePort(fox.port, (l) => said.push(l)), true, said.join("\n"));
const exited = fox.c.exitCode !== null || fox.c.signalCode !== null || (await Promise.race([new Promise((r) => fox.c.once("exit", () => r(true))), new Promise((r) => setTimeout(r, 3000, false))]));
assert.ok(exited, "a Foxhole: stopped"); // (its exit is told a moment after it's gone: Windows ends it at once)
console.log("ok - foxhole restore: macOS's leftovers, and who holds the proxy's port");
