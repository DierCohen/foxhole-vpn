// node test/serverlist.test.mjs: the doors (serverlist.ts withDoors): Firefox VPN's addresses that no name of Mozilla's
// list has, as more servers of the location each goes to, and the locations they make; a hot config's in their place;
// and a door dialled at its address under its location's name (proxy.ts knockServer), never looked up.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in server's own certificate

import assert from "node:assert/strict";
import tls from "node:tls";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
const home = mkdtempSync(path.join(os.tmpdir(), "foxhole-home-"));
process.env.HOME = process.env.USERPROFILE = home; // nothing in ~/.config
const { DOORS, NEAREST_CODE, addressesIn, pickServer, withDoors } = await import("../dist/serverlist.js");
const { knockServer } = await import("../dist/proxy.js");

setTimeout(() => {
  console.error("FAIL - test timed out");
  process.exit(1);
}, 30000).unref();

// ── the addresses a door's entries name
assert.deepEqual(addressesIn(["23.235.42.6"]), ["23.235.42.6"]);
assert.deepEqual(addressesIn(["23.235.42.42-45", "23.235.42.6"]), ["23.235.42.42", "23.235.42.43", "23.235.42.44", "23.235.42.45", "23.235.42.6"], "a range of a block's last numbers");
assert.equal(addressesIn(["23.235.42.42-254"]).length, 213);
assert.deepEqual(addressesIn(["23.235.42.250-999"]).at(-1), "23.235.42.255", "no further than a block goes");
assert.deepEqual(addressesIn(["us.m1.fastly-masque.net", "2a04:4e41:8001::6", "23.235.42", "23.235.42.300", "23.235.42.9-3", ""]), [], "what isn't an IPv4 address or a range of them: dropped");
assert.deepEqual(addressesIn(["23.235.42.6", "23.235.42.5-7"]), ["23.235.42.6", "23.235.42.5", "23.235.42.7"], "each once");

// ── the list with its doors
const server = (hostname, more = {}) => ({ hostname, port: 2499, quarantined: false, ...more });
const country = (code, name, servers, locked = true) => ({ code, name, locked, available: servers.some((s) => !s.quarantined), servers });
const LIST = [country("DE", "Germany", [server("muc139.m1.fastly-masque.net")], false), country("US", "United States", [server("us.m1.fastly-masque.net")], false), country("TH", "Thailand", [server("bkk228.m1.fastly-masque.net", { port: 443 })])];
const asIs = (l) => l; // the doors in the order written
const doors = { US: ["23.235.42.6"], HK: ["23.235.42.41"], [NEAREST_CODE]: ["23.235.42.42-44"] };
const out = withDoors(LIST, doors, server("any.m1.fastly-masque.net"), asIs);
assert.deepEqual(out.map((c) => c.code), ["DE", "US", "TH", "HK", NEAREST_CODE], "the list's, then the locations the doors make");
assert.deepEqual(out[0], LIST[0], "a location with no door: as it was");
assert.deepEqual(out[1].servers, [server("us.m1.fastly-masque.net"), server("us.m1.fastly-masque.net", { at: "23.235.42.6" })], "a door: one more server of its location, after its own, under its name");
assert.deepEqual(LIST[1].servers, [server("us.m1.fastly-masque.net")], "the list given isn't changed");
assert.deepEqual(out[3], { code: "HK", name: "Hong Kong", locked: true, available: true, servers: [server("p.m1.fastly-masque.net", { at: "23.235.42.41" })] }, "a location the list doesn't have: its doors, under the catch-all's name; paid, as the list's others");
assert.deepEqual(out[4], { code: NEAREST_CODE, name: "Firefox's pick", locked: false, available: true, servers: [server("any.m1.fastly-masque.net"), ...[42, 43, 44].map((n) => server("any.m1.fastly-masque.net", { at: `23.235.42.${n}` }))] }, "Firefox's pick: the list's catch-all, then its doors under its name; free, as that is");
assert.deepEqual(withDoors(LIST, doors, null, asIs).at(-1).servers[0], server("p.m1.fastly-masque.net"), "no catch-all in the list: the one Foxhole knows");
// its own server's port, a quarantined one's name not taken, a location with no server of its own made available
const th = withDoors([country("TH", "Thailand", [server("old.m1.fastly-masque.net", { quarantined: true }), server("bkk228.m1.fastly-masque.net", { port: 443 })]), country("JP", "Japan", [server("rjtf770.m1.fastly-masque.net", { quarantined: true })])], { TH: ["23.235.42.35"], JP: ["23.235.42.27"] }, null, asIs);
assert.deepEqual(th[0].servers.at(-1), { hostname: "bkk228.m1.fastly-masque.net", port: 443, quarantined: false, at: "23.235.42.35" }, "under its usable server's name and port");
assert.equal(th[1].available, true, "its own server quarantined: a door makes it one to use");
assert.equal(pickServer(th[1])?.at, "23.235.42.27", "and the pick is the door");
assert.deepEqual(withDoors(LIST, { US: ["nowhere"], XX: [] }, null, asIs), LIST, "doors that name no address: none");
assert.deepEqual(withDoors(LIST, { ZZ: ["10.0.0.1"] }, null, asIs).at(-1), { code: "ZZ", name: "ZZ", locked: true, available: true, servers: [server("p.m1.fastly-masque.net", { at: "10.0.0.1" })] }, "a location only a hot config knows: named by its code");
// the doors are Fastly's: a list with no server of Fastly's (Mozilla's moved the VPN) has none
const elsewhere = [country("DE", "Germany", [server("de.example")], false), country("US", "United States", [server("us.example")], false)];
assert.equal(withDoors(elsewhere, doors, null, asIs), elsewhere, "a list that isn't Fastly's: as it is");
assert.equal(withDoors([], doors, null, asIs).length, 0, "no list: none");
assert.equal(withDoors(elsewhere, doors, server("p.m1.fastly-masque.net"), asIs).at(-1).code, NEAREST_CODE, "its catch-all Fastly's: they are");
// many doors: in another order each time, the same ones
const many = { [NEAREST_CODE]: ["23.235.42.42-254"] };
const any = server("p.m1.fastly-masque.net");
const a = withDoors([], many, any).at(-1).servers.slice(1).map((s) => s.at);
const b = withDoors([], many, any).at(-1).servers.slice(1).map((s) => s.at);
assert.equal(a.length, 213);
assert.notDeepEqual(a, b, "by chance");
assert.deepEqual([...a].sort(), [...b].sort());
// Foxhole's own: the US's and Hong Kong's, and the nearest place's
const own = withDoors(LIST, undefined, null, asIs);
assert.deepEqual(own.find((c) => c.code === "US").servers.map((s) => s.at), [undefined, "23.235.42.6"]);
assert.deepEqual(own.find((c) => c.code === "HK").servers.map((s) => s.at), ["23.235.42.41"]);
assert.equal(own.find((c) => c.code === NEAREST_CODE).servers.length, 214);
assert.deepEqual(Object.keys(DOORS).sort(), ["HK", NEAREST_CODE, "US"].sort());

// ── a door is dialled at its address, under its location's name: a name that no DNS has still answers
const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-doors-"));
const key = path.join(dir, "k.pem"), cert = path.join(dir, "c.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const names = [];
const answers = tls.createServer({ key: readFileSync(key), cert: readFileSync(cert), SNICallback: (name, cb) => (names.push(name), cb(null, null)) }, (s) => s.on("error", () => {}));
const port = await new Promise((r) => answers.listen(0, "127.0.0.1", () => r(answers.address().port)));
const ms = await knockServer({ hostname: "no-such-name.invalid", at: "127.0.0.1", port, quarantined: false }, 3000);
assert.ok(Number.isInteger(ms) && ms >= 1, `a door answers at its address (${ms})`);
assert.deepEqual([...new Set(names)], ["no-such-name.invalid"], "its hello has its location's name");
assert.equal(await knockServer({ hostname: "no-such-name.invalid", port, quarantined: false }, 3000), null, "by that name alone it can't be reached");
answers.close();

// ── a hot config's doors (hot.ts Hot.doors) take the place of Foxhole's own, and only the developer's: a hot.json that
// another key signed changes nothing (what one says is test/hot.test.mjs's; withDoors takes what it's given, as above)
{
  const { privateKey } = generateKeyPairSync("ed25519");
  const data = { issued: "2026-11-28T10:00:00.000Z", doors: { US: ["10.9.9.9"] } };
  mkdirSync(path.join(home, ".config", "foxhole-vpn"), { recursive: true });
  writeFileSync(path.join(home, ".config", "foxhole-vpn", "hot.json"), JSON.stringify({ data, sig: sign(null, Buffer.from(JSON.stringify(data)), privateKey).toString("base64") }));
  assert.deepEqual(withDoors(LIST).find((c) => c.code === "US").servers.map((s) => s.at), [undefined, "23.235.42.6"], "one another key signed changes nothing");
}

console.log("serverlist: a door's addresses, the list with its doors, the locations they make, and a door dialled at its address all ok");
