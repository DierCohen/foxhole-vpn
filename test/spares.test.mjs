// node test/spares.test.mjs: the user's several bridges and relays, and their days. Each counted (usage.ts): this
// device's requests through each today, kept in usage.json; the word as one passes 80% of its day, once; one found
// spent left out till it's back. The bridges' Cloudflare accounts read from their workers.dev names (bridge.ts
// bridgeAccount), two on one account found; a connection asked of a bridge whose day is spent (Cloudflare's 429)
// asked of the next instead, the next one's after it asked of that one straight; a relay's call whose quota's used up
// made through its spares (httprelay.ts withSpares). The settings keep them (the first where an older Foxhole looks,
// the others after), and a shared link carries them all. The bridges are stand-ins that speak as worker.js does.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate

import assert from "node:assert/strict";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
const home = mkdtempSync(path.join(os.tmpdir(), "foxhole-home-"));
process.env.HOME = process.env.USERPROFILE = home; // nothing in ~/.config
delete process.env.FOXHOLE_BRIDGE;
delete process.env.FOXHOLE_RELAY_ID;
delete process.env.FOXHOLE_RELAY_KEY;
const usage = await import("../dist/usage.js");
const { acceptOf, bridgeAccount, bridgeFor, bridgeWay, cloudflareSpent, openBridge, sameAccounts, useBridges, SPENT } = await import("../dist/bridge.js");
const { loadRelay, quotaSpent, relayWay, relaysFor, withSpares } = await import("../dist/httprelay.js");
const { parseSettings, bridgesOf, relaysOf, bridgesPatch, relaysPatch } = await import("../dist/settings.js");
const { shareData, parseShared, sharedWhat, importPlan } = await import("../dist/share.js");
const { DEFAULTS } = await import("../dist/settings.js");

setTimeout(() => {
  console.error("FAIL - test timed out");
  process.exit(1);
}, 60000).unref();

// ── a day's counts
const events = [];
usage.onUsage((e) => events.push(e));
assert.equal(usage.used("cf:a.one.workers.dev"), 0, "none yet");
usage.count("cf:a.one.workers.dev");
usage.count("cf:a.one.workers.dev", 4);
assert.equal(usage.used("cf:a.one.workers.dev"), 5);
assert.deepEqual(events.splice(0), [{ key: "cf:a.one.workers.dev", kind: "count" }, { key: "cf:a.one.workers.dev", kind: "count" }]);
// past 80% of its day, said once: a Worker's 100,000, a script's 20,000
usage.count("gs:script-one", 15_999);
usage.count("gs:script-one", 2);
usage.count("gs:script-one", 2);
assert.deepEqual(events.splice(0).map((e) => e.kind), ["count", "near", "count"], "a script's 16,000th fetch is the 80% one");
usage.count("cf:b.two.workers.dev", 80_000);
assert.equal(events.splice(0)[0].kind, "near", "a Worker's 80,000th request");
assert.equal(usage.dayOf("cf:x"), 100_000);
assert.equal(usage.dayOf("gs:x"), 20_000);
// spent: left out till then, said once
const midnight = usage.nextUtcMidnight();
assert.ok(midnight > Date.now() && midnight - Date.now() <= 86_400_000 && new Date(midnight).toISOString().endsWith("T00:00:00.000Z"), "the next midnight UTC");
assert.equal(usage.nextUtcMidnight(Date.UTC(2026, 11, 31, 23, 59)), Date.UTC(2027, 0, 1), "into the next year");
usage.markSpent("cf:a.one.workers.dev", midnight);
usage.markSpent("cf:a.one.workers.dev", midnight);
assert.ok(usage.isSpent("cf:a.one.workers.dev"));
assert.equal(usage.spentUntil("cf:a.one.workers.dev"), midnight);
assert.deepEqual(events.splice(0), [{ key: "cf:a.one.workers.dev", kind: "spent" }], "said once");
usage.markSpent("gs:gone", Date.now() - 1);
assert.equal(usage.isSpent("gs:gone"), false, "a mark that's past is no more");
// kept in usage.json: read again as they were
usage.saveUsage();
const file = path.join(home, ".config", "foxhole-vpn", "usage.json");
const kept = JSON.parse(readFileSync(file, "utf8"));
assert.equal(kept.day, usage.utcDay());
assert.equal(kept.n["cf:a.one.workers.dev"], 5);
usage.forgetUsage();
assert.equal(usage.used("gs:script-one"), 16_003, "a restart keeps the day's counts");
assert.ok(usage.isSpent("cf:a.one.workers.dev"), "and what's spent");
// another day's counts start from none; a spent mark still ahead is kept
writeFileSync(file, JSON.stringify({ ...kept, day: "2020-01-01" }));
usage.forgetUsage();
assert.equal(usage.used("gs:script-one"), 0, "yesterday's counts aren't today's");
assert.ok(usage.isSpent("cf:a.one.workers.dev"), "a Worker spent till tonight still is");
// a file that isn't one: none
writeFileSync(file, "{not json");
usage.forgetUsage();
assert.deepEqual(usage.usage().n, {});
console.log("ok - a day's counts: each way's, its 80% said once, a spent one left out till then, kept across a restart, a new day's from none");

// ── the bridges' Cloudflare accounts
assert.equal(bridgeAccount("https://foxhole.some-name-here.workers.dev/Q7mWx2Lp9RtZ4kVb8NcYh3Ds6FjGa1Ue"), "some-name-here");
assert.equal(bridgeAccount("foxhole.Some-One.workers.dev"), "some-one", "an address alone, as typed");
assert.equal(bridgeAccount("  https://a.b.workers.dev:443/key"), "b");
for (const other of ["https://bridge.example.com/abcdefgh", "https://workers.dev/abcdefgh", "https://b.workers.dev/abcdefgh", "https://x.y.z.workers.dev/abcdefgh", "nothing"])
  assert.equal(bridgeAccount(other), null, `no account in ${other}`);
const A1 = "https://foxhole.one.workers.dev/" + "a".repeat(32);
const A2 = "https://other.one.workers.dev/" + "b".repeat(32);
const B1 = "https://foxhole.two.workers.dev/" + "c".repeat(32);
const OWN = "https://bridge.example.com/" + "d".repeat(32);
assert.deepEqual(sameAccounts([A1, B1, OWN]), [], "each on its own");
assert.deepEqual(sameAccounts([A1, B1, A2, OWN]), [{ account: "one", at: [0, 2] }], "two on one: where they are");
assert.equal(bridgeWay(A1), "cf:foxhole.one.workers.dev", "counted by its address, not its key");
assert.equal(bridgeWay("https://127.0.0.1:8443/abcdefgh"), "cf:127.0.0.1:8443", "a port that isn't 443 is part of it");
assert.ok(cloudflareSpent(429, "error code: 1027"), "Cloudflare's own words");
assert.ok(cloudflareSpent(429, "<html><title>Worker exceeded resource limits | Cloudflare</title>Error 1027</html>"));
assert.equal(cloudflareSpent(429, "Too many requests, slow down"), false, "a site's own 429");
assert.equal(cloudflareSpent(200, "error code: 1027"), false);
console.log("ok - bridges' Cloudflare accounts: read from their workers.dev names, two on one found, none for another address");

// ── a bridge whose day is spent: its connections go to the next
const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-spares-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(path.join(dir, "k.pem")), cert: readFileSync(path.join(dir, "c.pem")) };
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
const echo = net.createServer((s) => s.on("error", () => {}).pipe(s));
const echoPort = await listen(echo);
const KEY = "the-key-0123456789";
/** A stand-in bridge: spent (Cloudflare's 429 for each), or one that carries to the echo; what it was asked, counted. */
function standIn(spentDay) {
  const asked = [];
  const server = https.createServer(keys, (req, res) => res.end("foxhole bridge 2\n"));
  server.on("upgrade", (req, socket) => {
    socket.on("error", () => {});
    asked.push(req.url);
    if (spentDay) return void socket.end("HTTP/1.1 429 Too Many Requests\r\nContent-Type: text/plain\r\nContent-Length: 16\r\nConnection: close\r\n\r\nerror code: 1027");
    const tcp = net.connect(echoPort, "127.0.0.1");
    tcp.on("error", () => socket.destroy());
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(req.headers["sec-websocket-key"])}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) {
        const len = buf[1] & 0x7f; // the test's frames are small
        if (buf.length < 6 + len) break;
        const mask = buf.subarray(2, 6);
        const data = Buffer.from(buf.subarray(6, 6 + len)).map((b, i) => b ^ mask[i & 3]);
        if ((buf[0] & 0x0f) === 2) tcp.write(data);
        buf = buf.subarray(6 + len);
      }
    });
    tcp.on("data", (d) => socket.write(Buffer.concat([Buffer.from([0x82, d.length]), d])));
    socket.on("close", () => tcp.destroy());
  });
  return { server, asked };
}
const spentOne = standIn(true), fine = standIn(false);
const SPENT_LINK = `https://127.0.0.1:${await listen(spentOne.server)}/${KEY}`;
const FINE_LINK = `https://127.0.0.1:${await listen(fine.server)}/${KEY}`;
usage.forgetUsage();
useBridges([SPENT_LINK, FINE_LINK]);
assert.equal(bridgeFor(SPENT_LINK), SPENT_LINK, "not known to be spent yet: itself");
const s = await openBridge(SPENT_LINK, "echo.m1.fastly-masque.net", 2499, 5000);
const back = await new Promise((resolve) => (s.once("data", (d) => resolve(String(d))), s.write("hello")));
assert.equal(back, "hello", "carried by the next bridge");
assert.equal(spentOne.asked.length, 1, "the spent one was asked once");
assert.equal(fine.asked.length, 1, "then the next");
assert.ok(usage.isSpent(bridgeWay(SPENT_LINK)), "the spent one's left out");
assert.ok(usage.spentUntil(bridgeWay(SPENT_LINK)) === usage.nextUtcMidnight(), "till midnight UTC");
assert.equal(usage.used(bridgeWay(FINE_LINK)), 1, "the next one's request counted");
assert.equal(usage.used(bridgeWay(SPENT_LINK)), 0, "the spent one's 429 isn't");
assert.equal(bridgeFor(SPENT_LINK), FINE_LINK, "from now on, the next one");
s.destroy();
const s2 = await openBridge(SPENT_LINK, "echo.m1.fastly-masque.net", 2499, 5000);
assert.equal(spentOne.asked.length, 1, "a connection for the spent one goes to the next straight");
assert.equal(fine.asked.length, 2);
s2.destroy();
// with none other left: its answer says why
usage.forgetUsage();
writeFileSync(file, "{}");
usage.forgetUsage();
useBridges([SPENT_LINK]);
await assert.rejects(openBridge(SPENT_LINK, "echo.m1.fastly-masque.net", 2499, 5000), (err) => err.message === SPENT && err.status === 429);
useBridges([]);
console.log("ok - a bridge whose day is spent: left out till midnight UTC, its connection carried by the next (asked of it straight after), none other left: why");

// ── a relay whose quota's used up: its calls go through its spares
const R1 = { url: "https://script.google.com/macros/s/AKfycb-one-aaaaaaaaaaaaaaaaaa/exec", key: "k1" };
const R2 = { url: "https://script.google.com/macros/s/AKfycb-two-bbbbbbbbbbbbbbbbbb/exec", key: "k2" };
const R3 = { url: "https://script.google.com/macros/s/AKfycb-three-cccccccccccccccc/exec", key: "k3" };
assert.equal(relayWay(R1), "gs:AKfycb-one-aaaaaaaaaaaaaaaaaa", "counted by its Deployment ID, not its key");
assert.equal(quotaSpent("relay: Exception: Service invoked too many times for one day: urlfetch."), "day");
assert.equal(quotaSpent("relay: Exception: Bandwidth quota exceeded: https://example.com"), "day");
assert.equal(quotaSpent("relay: Exception: Service invoked too many times in a short time: urlfetch. Try Utilities.sleep(1000) between calls."), "now");
assert.equal(quotaSpent("relay: unauthorized"), null);
assert.equal(quotaSpent("fetch failed"), null);
const relay = { ...R1, spares: [R2, R3] };
assert.deepEqual(relaysFor(relay), [R1, R2, R3]);
const called = [];
const out = await withSpares(relay, 3, async (r) => {
  called.push(r.key);
  if (r.key === "k1") throw new Error("relay: Exception: Service invoked too many times for one day: urlfetch.");
  return "answered";
});
assert.equal(out, "answered");
assert.deepEqual(called, ["k1", "k2"], "the first's used up: the next one called");
assert.ok(usage.isSpent(relayWay(R1)));
const back1h = usage.spentUntil(relayWay(R1)) - Date.now();
assert.ok(back1h > 59 * 60_000 && back1h <= 60 * 60_000, "tried again an hour on");
assert.equal(usage.used(relayWay(R2)), 3, "the batch's fetches counted against the one that made them");
assert.equal(usage.used(relayWay(R1)), 0, "not the one that refused");
assert.deepEqual(relaysFor(relay), [R2, R3], "the used-up one's left out");
// the script's own answer that isn't a quota's: counted, and the call's
await assert.rejects(withSpares(relay, 1, async () => Promise.reject(new Error("relay: unauthorized"))), /unauthorized/);
assert.equal(usage.used(relayWay(R2)), 4);
// Google out of reach: not counted
await assert.rejects(withSpares(relay, 1, async () => Promise.reject(new Error("fetch failed"))), /fetch failed/);
assert.equal(usage.used(relayWay(R2)), 4);
// all used up: the last's answer is the call's
await assert.rejects(
  withSpares(relay, 1, async () => Promise.reject(new Error("relay: Exception: Service invoked too many times for one day: urlfetch."))),
  /too many times/,
);
assert.deepEqual(relaysFor(relay), [R1], "all used up: the first, whose answer says so");
// one with no spares (a check of it): itself alone
assert.deepEqual(relaysFor(R3), [R3]);
console.log("ok - a relay whose quota's used up: left out an hour, its calls made by its spares, each counted against its own day");

// ── kept in the settings: the first where an older Foxhole looks, the others after
const r1 = { deploymentId: "AKfycb-one-aaaaaaaaaaaaaaaaaa", authKey: "k".repeat(20) };
const r2 = { deploymentId: "AKfycb-two-bbbbbbbbbbbbbbbbbb", authKey: "j".repeat(20) };
const s1 = parseSettings(JSON.stringify({ bridge: A1, moreBridges: [B1, A1, "not one", OWN], relay: r1, moreRelays: [r2, { ...r1, authKey: "x" }, { deploymentId: "" }] }));
assert.equal(s1.bridge, A1);
assert.deepEqual(s1.moreBridges, [B1, OWN], "each once, those that aren't links left out");
assert.deepEqual(s1.moreRelays, [r2], "each script once");
assert.deepEqual(bridgesOf(s1), [A1, B1, OWN]);
assert.deepEqual(relaysOf(s1), [r1, r2]);
const s2b = parseSettings(JSON.stringify({ moreBridges: [B1] }));
assert.equal(s2b.bridge, B1, "the others with no first: the first of them is");
assert.equal("moreBridges" in s2b, false, "and no others");
assert.equal("moreBridges" in parseSettings(JSON.stringify({ bridge: A1 })), false, "none: no key at all");
assert.deepEqual(bridgesPatch([]), { bridge: undefined, moreBridges: undefined });
assert.deepEqual(bridgesPatch([A1]), { bridge: A1, moreBridges: undefined });
assert.deepEqual(relaysPatch([r1, r2]), { relay: r1, moreRelays: [r2] });
assert.deepEqual(parseSettings(JSON.stringify({ ...DEFAULTS, ...bridgesPatch([A1, B1]), ...relaysPatch([r1, r2]) })).moreRelays, [r2], "as saved, read back");
// the relay in use: the first, the others its spares (on while Relay's switch is)
const used1 = loadRelay({ ...s1, relayOn: true });
assert.equal(used1.url, "https://script.google.com/macros/s/AKfycb-one-aaaaaaaaaaaaaaaaaa/exec");
assert.deepEqual(used1.spares, [{ url: "https://script.google.com/macros/s/AKfycb-two-bbbbbbbbbbbbbbbbbb/exec", key: r2.authKey }]);
assert.equal("spares" in loadRelay({ relay: r1, relayOn: true }), false, "one alone: no spares");
assert.equal(loadRelay({ ...s1, relayOn: false }), null);
console.log("ok - kept in the settings: the first, the others after it (each once, checked); the relay in use with its spares");

// ── shared: a link carries them all; an older Foxhole's reads the first of each
const mine = { ...DEFAULTS, ...bridgesPatch([A1, B1]), ...relaysPatch([r1, r2]), relayOn: true };
const data = shareData(mine, true);
const sh = parseShared(data);
assert.equal(sh.bridge, A1);
assert.deepEqual(sh.moreBridges, [B1]);
assert.deepEqual(sh.relay, r1);
assert.deepEqual(sh.moreRelays, [r2]);
assert.deepEqual(sharedWhat(sh), ["Bridge foxhole.one.workers.dev, foxhole.two.workers.dev", "VPN relay AKfycb-o…aaaa, AKfycb-t…bbbb"]);
assert.deepEqual(sharedWhat(sh, mine), ["Bridge foxhole.one.workers.dev, foxhole.two.workers.dev, yours already", "VPN relay AKfycb-o…aaaa, AKfycb-t…bbbb, yours already"]);
const plan = importPlan({ ...DEFAULTS, bridge: OWN }, sh);
assert.equal(plan.bridge, A1);
assert.deepEqual(plan.moreBridges, [B1], "in place of the ones here");
assert.deepEqual(plan.moreRelays, [r2]);
assert.equal(shareData(mine, false), null, "without Bridge & Relay: none of them");
// a relay among the others the setup wouldn't take: the link isn't one
const bad = { ...mine, moreRelays: [{ deploymentId: "short", authKey: "k" }] };
assert.equal(parseShared(shareData(bad, true))?.moreRelays, undefined);
console.log("ok - shared: a link carries all of the bridges and relays, said as a line each, imported in place of these");

echo.close();
spentOne.server.close();
fine.server.close();
