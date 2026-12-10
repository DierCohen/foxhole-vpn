// node test/serverlist.test.mjs: the doors (serverlist.ts withDoors): Firefox VPN's addresses that no name of Mozilla's
// list has, as more servers of the location each goes to, and the locations they make; a hot config's in their place;
// and a door dialled at its address under its location's name (proxy.ts knockServer), never looked up. "Fox Knocks
// Hub"'s code, HUB (NEAREST before), and the hub's proxies (withHub) as its last servers, picked only after Firefox's.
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
const { DOORS, HUB_CODE, OLD_HUB_CODE, addressesIn, codeNow, hubAlone, hubNeeds, pickServer, tierOf, withBridge, withDoors, withHub } = await import("../dist/serverlist.js");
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
const doors = { US: ["23.235.42.6"], HK: ["23.235.42.41"], [HUB_CODE]: ["23.235.42.42-44"] };
const out = withDoors(LIST, doors, server("any.m1.fastly-masque.net"), asIs);
assert.deepEqual(out.map((c) => c.code), ["DE", "US", "TH", "HK", HUB_CODE], "the list's, then the locations the doors make");
assert.deepEqual(out[0], LIST[0], "a location with no door: as it was");
assert.deepEqual(out[1].servers, [server("us.m1.fastly-masque.net"), server("us.m1.fastly-masque.net", { at: "23.235.42.6" })], "a door: one more server of its location, after its own, under its name");
assert.deepEqual(LIST[1].servers, [server("us.m1.fastly-masque.net")], "the list given isn't changed");
assert.deepEqual(out[3], { code: "HK", name: "Hong Kong", locked: true, available: true, servers: [server("p.m1.fastly-masque.net", { at: "23.235.42.41" })] }, "a location the list doesn't have: its doors, under the catch-all's name; paid, as the list's others");
assert.deepEqual(out[4], { code: HUB_CODE, name: "Fox Knocks Hub", locked: false, available: true, servers: [server("any.m1.fastly-masque.net"), ...[42, 43, 44].map((n) => server("any.m1.fastly-masque.net", { at: `23.235.42.${n}` }))] }, "Fox Knocks Hub: the list's catch-all, then its doors under its name; free, as that is");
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
assert.equal(withDoors(elsewhere, doors, server("p.m1.fastly-masque.net"), asIs).at(-1).code, HUB_CODE, "its catch-all Fastly's: they are");
// many doors: in another order each time, the same ones
const many = { [HUB_CODE]: ["23.235.42.42-254"] };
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
assert.equal(own.find((c) => c.code === HUB_CODE).servers.length, 214);
assert.deepEqual(Object.keys(DOORS).sort(), ["HK", HUB_CODE, "US"].sort());

// ── "Fox Knocks Hub"'s code: HUB, and NEAREST, its code before, as HUB (a last location saved then, a hot config's doors)
assert.equal(HUB_CODE, "HUB");
assert.equal(OLD_HUB_CODE, "NEAREST");
for (const old of ["NEAREST", "nearest", "Nearest"]) assert.equal(codeNow(old), "HUB", old);
for (const as of ["HUB", "US", "FASTEST", "RELAY", ""]) assert.equal(codeNow(as), as, as);
{
  const near = withDoors(LIST, { NEAREST: ["23.235.42.42-43"] }, null, asIs);
  assert.deepEqual(near.at(-1).code, "HUB", "a hot config's doors under NEAREST (what apps before read): HUB's");
  assert.equal(near.at(-1).name, "Fox Knocks Hub");
  assert.equal(near.at(-1).locked, false);
  const both = withDoors(LIST, { NEAREST: ["23.235.42.42-43"], HUB: ["23.235.42.43-44"] }, null, asIs);
  assert.deepEqual(both.filter((c) => c.code === "HUB").length, 1, "under both: one location");
  assert.deepEqual(both.at(-1).servers.map((s) => s.at), [undefined, "23.235.42.42", "23.235.42.43", "23.235.42.44"], "each address once");
}

// ── the hub's proxies (hub.ts): "Fox Knocks Hub"'s last servers, each with its login, in place of the ones it had
{
  const proxy = (host, more = {}) => ({ host, port: 49120, username: "u", password: "p", ...more });
  const base = withDoors(LIST, { HUB: ["23.235.42.42-43"] }, server("p.m1.fastly-masque.net"), asIs);
  const hubbed = withHub(base, [proxy("a.example", { place: "Netherlands, Haarlem", country: "NL" }), proxy("b.example", { port: 443, username: "", password: "" })]);
  const hub = hubbed.find((c) => c.code === "HUB");
  assert.deepEqual(hub.servers.slice(-2), [
    { hostname: "a.example", port: 49120, quarantined: false, hub: { username: "u", password: "p", place: "Netherlands, Haarlem", country: "NL" } },
    { hostname: "b.example", port: 443, quarantined: false, hub: { username: "", password: "" } },
  ], "after its own and its doors, each with its login");
  assert.equal(hub.servers.length, 5);
  assert.deepEqual(hubbed.filter((c) => c.code !== "HUB"), base.filter((c) => c.code !== "HUB"), "no other location changes");
  assert.equal(base.find((c) => c.code === "HUB").servers.length, 3, "the list given isn't changed");
  const again = withHub(hubbed, [proxy("c.example")]);
  assert.deepEqual(again.find((c) => c.code === "HUB").servers.map((s) => s.hostname).slice(-1), ["c.example"], "a newer list's in place of the one before");
  assert.equal(again.find((c) => c.code === "HUB").servers.length, 4);
  assert.deepEqual(withHub(again, []).find((c) => c.code === "HUB").servers, base.find((c) => c.code === "HUB").servers, "none now: without those it had");
  assert.equal(withHub(base, []), base, "none, and none before: the list as it is");
  const made = withHub(LIST, [proxy("a.example")]);
  assert.deepEqual(made[0], { code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [{ hostname: "a.example", port: 49120, quarantined: false, hub: { username: "u", password: "p" } }] }, "a list without it (a hot config's doors without it): it's first, of them alone");
  assert.deepEqual(withHub([], [proxy("a.example")]), [], "no list: none");
  // the pick: Firefox VPN's own, then a hub proxy, then through the bridge (tierOf)
  const B = "https://fox.me.workers.dev/abcdefgh";
  const own = server("p.m1.fastly-masque.net"), across = { ...server("p.m1.fastly-masque.net"), via: B };
  const h1 = { hostname: "a.example", port: 49120, quarantined: false, hub: { username: "u", password: "p" } };
  const c = { code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [own, across, h1] };
  assert.deepEqual([own, h1, across].map(tierOf), [0, 1, 2]);
  const by = (m) => (s) => m[tierOf(s)];
  for (let i = 0; i < 10; i++) {
    assert.equal(pickServer(c), own, "nothing heard: Firefox VPN's own");
    assert.equal(pickServer(c, by([true, true, true])), own, "all answer: its own");
    assert.equal(pickServer(c, by([false, true, true])), h1, "its own blocked: the hub's proxy");
    assert.equal(pickServer(c, by([false, false, true])), across, "neither: through the bridge");
    assert.equal(pickServer(c, by([false, undefined, undefined])), h1, "its own blocked, the rest not known: the hub's proxy first");
    assert.equal(pickServer(c, by([false, false, undefined])), across, "both blocked, the bridge not known yet: through it");
    assert.equal(pickServer(c, by([false, false, false])), own, "all blocked: by chance, as before, of Firefox VPN's own");
  }
  // a hub proxy through the bridge (3): after every other, for where it's blocked as Firefox VPN's servers are
  const h1via = { ...h1, via: B };
  assert.equal(tierOf(h1via), 3);
  const cv = { ...c, servers: [own, across, h1, h1via] };
  for (let i = 0; i < 10; i++) {
    assert.equal(pickServer(cv, by([false, true, false, true])), h1, "the hub's proxy as it is, before through the bridge");
    assert.equal(pickServer(cv, by([false, false, true, true])), across, "Firefox VPN's through the bridge, before the hub's through it");
    assert.equal(pickServer(cv, by([false, false, false, true])), h1via, "blocked too: through the bridge");
    assert.equal(pickServer(cv, by([false, false, false, undefined])), h1via, "blocked too, through the bridge not known yet: that");
  }
  // through the bridge (withBridge, withHub): Fastly's server, then each hub proxy, after the location's own servers
  const shown = (list) => list.find((x) => x.code === "HUB").servers.map((s) => `${s.via ? `via ${s.via.slice(-1)} ` : ""}${s.hub ? "hub " : ""}${s.at ?? s.hostname}`);
  const viaB = withHub(base, [proxy("a.example"), proxy("b.example", { port: 443 })], B);
  assert.deepEqual(shown(viaB), ["p.m1.fastly-masque.net", "23.235.42.42", "23.235.42.43", "hub a.example", "hub b.example", "via h p.m1.fastly-masque.net", "via h hub a.example", "via h hub b.example"]);
  assert.equal(viaB.find((x) => x.code === "HUB").servers.at(-2).hub.password, "p", "with its login");
  assert.deepEqual(shown(withHub(base, [proxy("a.example")], null)), ["p.m1.fastly-masque.net", "23.235.42.42", "23.235.42.43", "hub a.example"], "no bridge: none through one");
  assert.deepEqual(shown(withBridge(withHub(base, [proxy("a.example")], null), B)), ["p.m1.fastly-masque.net", "23.235.42.42", "23.235.42.43", "hub a.example", "via h p.m1.fastly-masque.net", "via h hub a.example"], "a bridge set after the hub came: its proxies through it too");
  assert.deepEqual(shown(withBridge(viaB, null)), ["p.m1.fastly-masque.net", "23.235.42.42", "23.235.42.43", "hub a.example", "hub b.example"], "the bridge removed: none through it");
  const B2 = "https://fox2.me.workers.dev/abcdefgk";
  assert.deepEqual(shown(withBridge(viaB, B2)), ["p.m1.fastly-masque.net", "23.235.42.42", "23.235.42.43", "hub a.example", "hub b.example", "via k p.m1.fastly-masque.net", "via k hub a.example", "via k hub b.example"], "another bridge: through that one");
  assert.equal(withBridge(viaB, B).find((x) => x.code === "HUB"), viaB.find((x) => x.code === "HUB"), "as it should be already: as it is");
  assert.deepEqual(shown(withHub(viaB, [proxy("c.example")], B)), ["p.m1.fastly-masque.net", "23.235.42.42", "23.235.42.43", "hub c.example", "via h p.m1.fastly-masque.net", "via h hub c.example"], "a newer hub list: its proxies, through the bridge too");
  // signed out (hubAlone): the hub's proxies alone, as Firefox VPN's need a pass, and only through the user's bridge;
  // the location there all the same, with no servers, till both are (hubNeeds)
  const empty = { code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [] };
  assert.deepEqual(hubAlone([proxy("a.example")], null), empty, "no bridge: no servers");
  assert.deepEqual(hubAlone([], B), empty, "no proxies: none");
  assert.deepEqual(hubAlone([proxy("a.example"), proxy("b.example")], B).servers, [{ ...h1, via: B }, { ...h1, hostname: "b.example", via: B }], "through the bridge alone");
  assert.equal(hubNeeds([proxy("a.example")], null), "bridge");
  assert.equal(hubNeeds([], null), "bridge", "the bridge first: the list can come through it");
  assert.equal(hubNeeds([], B), "list");
  assert.equal(hubNeeds([proxy("a.example")], B), null);
}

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

console.log("serverlist: a door's addresses, the list with its doors, the locations they make, HUB (NEAREST before), the hub's proxies and the pick among them, and a door dialled at its address all ok");
