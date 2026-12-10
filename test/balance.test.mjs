// node test/balance.test.mjs: several bridges, and several relays, sharing the day's work (balance.ts). The bridges'
// connections go to the account used least today, by requests and by data, those under way counted too; with three or
// more, the last is a spare, asked only once the others are spent or don't answer; one that doesn't answer (nothing
// there, no word from it, not its key) has its connection carried by another, and is left for last for a while. A
// relay's sites each stay on one, shared out between them, and the spare's untouched. The bridges are stand-ins that
// speak as worker.js does.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate

import assert from "node:assert/strict";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
const home = mkdtempSync(path.join(os.tmpdir(), "foxhole-home-"));
process.env.HOME = process.env.USERPROFILE = home; // nothing in ~/.config
delete process.env.FOXHOLE_BRIDGE;
const usage = await import("../dist/usage.js");
const { inTurn, spareOf } = await import("../dist/balance.js");
const { acceptOf, bridgeWay, openBridge, spareBridges, useBridges } = await import("../dist/bridge.js");
const { relayWay, relaysFor, withSpares } = await import("../dist/httprelay.js");

setTimeout(() => {
  console.error("FAIL - test timed out");
  process.exit(1);
}, 60000).unref();
/** A new day: no counts, nothing spent. */
function newDay() {
  usage.forgetUsage();
  rmSync(path.join(home, ".config", "foxhole-vpn", "usage.json"), { force: true });
}

// ── the data's count
usage.countData("cf:a", 1000);
usage.countData("cf:a", 500);
usage.countData("cf:a", 0);
assert.equal(usage.usedData("cf:a"), 1500);
assert.equal(usage.used("cf:a"), 0, "data isn't a request");
usage.saveUsage();
usage.forgetUsage();
assert.equal(usage.usedData("cf:a"), 1500, "kept across a restart");
newDay();
assert.equal(usage.usedData("cf:a"), 0);

// ── the order
assert.equal(spareOf([]), null);
assert.equal(spareOf(["a", "b"]), null, "two: both used");
assert.equal(spareOf(["a", "b", "c"]), "c");
assert.equal(spareOf(["a", "b", "a"]), null, "two accounts, however many on them");
const order = (list, more = {}) => inTurn(list, (x) => ({ keys: [`cf:${x}`], ...more[x] })).join(" ");
assert.equal(order(["a", "b"]), "a b", "alike: in the user's order");
usage.count("cf:a", 10);
assert.equal(order(["a", "b"]), "b a", "the least requests first");
usage.count("cf:b", 10);
assert.equal(order(["a", "b"], { a: { soon: 1 } }), "b a", "requests under way are counted");
usage.countData("cf:b", 5e9);
assert.equal(order(["a", "b"]), "a b", "as many requests: the least data");
usage.count("cf:a", 5);
assert.equal(order(["a", "b"]), "a b", "a few more requests don't outweigh all the data");
assert.equal(order(["a", "b", "c"], { c: { spare: true } }), "a b c", "the spare last, though it's used none");
assert.equal(order(["a", "b", "c"], { a: { resting: true }, c: { spare: true } }), "b c a", "one that doesn't answer after the spare");
usage.count("cf:a", 80_000);
usage.countData("cf:b", 5e12);
usage.count("cf:b", 79_000);
assert.equal(order(["a", "b"]), "b a", "one near its day's end after one that isn't");
newDay();
// two Workers on one account (settings from before they were refused) are one to share with
const link = (worker, account) => `https://${worker}.${account}.workers.dev/${"k".repeat(16)}`;
assert.deepEqual(spareBridges([link("x", "one"), link("y", "two"), link("z", "one")]), []);
assert.deepEqual(spareBridges([link("x", "one"), link("y", "two"), link("z", "three")]), [link("z", "three")]);
assert.deepEqual(spareBridges([link("x", "one"), "https://bridge.example.com/" + "k".repeat(16), link("z", "three"), link("y", "three")]), [link("z", "three"), link("y", "three")], "all of the spare account's");
console.log("ok - the order: the least used first, by requests and by data; the spare after them, one that doesn't answer last");

// ── the bridges
const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-balance-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(path.join(dir, "k.pem")), cert: readFileSync(path.join(dir, "c.pem")) };
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
const KEY = "the-key-0123456789";
const linkAt = (port) => `https://127.0.0.1:${port}/${KEY}`;
/** A stand-in bridge: `status` in place of carrying (429: spent), `wait` ms first; it sends back each byte it's sent. `asked`: how many connections it was. */
async function bridge() {
  const b = { asked: 0, status: 101, wait: 0, link: "" };
  b.server = https.createServer(keys, (req, res) => res.end("foxhole bridge 2\n"));
  b.server.on("upgrade", async (req, socket) => {
    socket.on("error", () => {});
    b.asked++;
    if (b.wait) await new Promise((r) => setTimeout(r, b.wait));
    if (b.status !== 101) return void socket.end(`HTTP/1.1 ${b.status} No\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(req.headers["sec-websocket-key"])}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (;;) {
        if (buf.length < 8) return;
        const short = (buf[1] & 0x7f) < 126;
        const len = short ? buf[1] & 0x7f : buf.readUInt16BE(2); // none over 32 KB: never the long form
        const at = short ? 2 : 4;
        if (buf.length < at + 4 + len) return;
        const mask = buf.subarray(at, at + 4);
        const data = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((x, i) => x ^ mask[i & 3]);
        if ((buf[0] & 0x0f) === 2) {
          const head = Buffer.from([0x82, 126, len >> 8, len & 255]);
          socket.write(Buffer.concat([head, data]));
        }
        buf = buf.subarray(at + 4 + len);
      }
    });
  });
  b.link = linkAt(await listen(b.server));
  return b;
}
const open = () => openBridge(a.link, "echo.m1.fastly-masque.net", 2499, 10_000); // always asked for the first: it's what a location's server goes by
const echo = async (s, bytes) => {
  let got = 0;
  const done = new Promise((r) => s.on("data", (d) => (got += d.length) >= bytes && r()));
  s.write(Buffer.alloc(bytes, 7));
  await done;
};
const asked = (...of) => of.map((b) => b.asked);
const reset = (...of) => of.forEach((b) => Object.assign(b, { asked: 0, status: 101, wait: 0 }));
const a = await bridge(), b = await bridge(), c = await bridge();

useBridges([a.link, b.link]);
for (let i = 0; i < 20; i++) (await open()).destroy();
assert.deepEqual(asked(a, b), [10, 10], "two: half each, though each was asked of the first");
assert.deepEqual([a, b].map((x) => usage.used(bridgeWay(x.link))), [10, 10], "each counted against its own");
reset(a, b);
newDay();
for (const x of [a, b]) x.wait = 300;
const burst = await Promise.all(Array.from({ length: 12 }, open));
assert.deepEqual(asked(a, b), [6, 6], "at once, before any is answered: half each too");
burst.forEach((s) => s.destroy());
console.log("ok - two bridges: half the connections each, one after another or at once");

// the data: a connection that carries much, on the first, sends those after it to the other
reset(a, b);
newDay();
const big = await open();
await echo(big, 600_000);
assert.equal(a.asked, 1);
assert.ok(usage.usedData(bridgeWay(a.link)) >= 1_000_000, "counted as it goes, both ways");
const small = [];
for (let i = 0; i < 4; i++) {
  const s = await open();
  await echo(s, 1000);
  small.push(s);
}
assert.deepEqual(asked(a, b), [1, 4], "the one with the data isn't asked for more");
big.destroy();
small.forEach((s) => s.destroy());
await new Promise((r) => setTimeout(r, 50));
assert.equal(usage.usedData(bridgeWay(a.link)), 1_200_000, "all of it, once it's ended");
assert.equal(usage.usedData(bridgeWay(b.link)), 8000);
console.log("ok - the data's counted too: a bridge that carried much isn't asked for more till the other has caught up");

// three: the last's a spare
reset(a, b);
newDay();
useBridges([a.link, b.link, c.link]);
for (let i = 0; i < 10; i++) (await open()).destroy();
assert.deepEqual(asked(a, b, c), [5, 5, 0], "the spare isn't asked");
a.status = 429;
for (let i = 0; i < 4; i++) (await open()).destroy();
assert.deepEqual(asked(a, b, c), [6, 9, 0], "one spent: asked once, the other has them all");
b.status = 429;
for (let i = 0; i < 3; i++) (await open()).destroy();
assert.deepEqual(asked(a, b, c), [6, 10, 3], "both spent: the spare");
c.status = 429;
await assert.rejects(open(), (err) => err.status === 429, "all spent: the answer says so");
console.log("ok - three bridges: the last a spare, asked once the others are spent");

// one that doesn't answer as a bridge: its connection's carried by another, and it's left for last
reset(a, b, c);
newDay();
useBridges([a.link, b.link]);
a.status = 404; // its key's wrong
for (let i = 0; i < 5; i++) (await open()).destroy();
assert.deepEqual(asked(a, b), [1, 5], "asked once, then left for last");
reset(a, b);
b.status = 404; // the only other fails as well: the first's asked, and answers again
(await open()).destroy();
assert.deepEqual(asked(a, b), [1, 1], "left for last, but not left out");
reset(a, b);
a.status = 502; // a bridge's own answer: it can't reach the server, as no other could
useBridges([a.link, b.link]);
newDay();
await assert.rejects(open(), /can't reach the server/);
assert.deepEqual(asked(a, b), [1, 0], "the server's failure, not the bridge's: no other's asked");
// nothing listens there; the server for it isn't reached at all
reset(a, b);
newDay();
const nothing = linkAt(await (async () => { const s = net.createServer(); const p = await listen(s); await new Promise((r) => s.close(r)); return p; })());
useBridges([nothing, b.link]);
const go = (l) => openBridge(l, "echo.m1.fastly-masque.net", 2499, 10_000);
for (let i = 0; i < 4; i++) (await go(nothing)).destroy();
assert.equal(b.asked, 4, "all carried by the one that's there");
// one that takes the connection and says nothing (its name dropped on the way)
const mute = net.createServer((s) => s.on("error", () => {}));
const silent = linkAt(await listen(mute));
reset(b);
newDay();
useBridges([silent, b.link]);
const from = Date.now();
(await go(silent)).destroy();
assert.ok(Date.now() - from > 3000 && Date.now() - from < 8000, "another's asked in a few seconds, not at the caller's time out");
const then = Date.now();
(await go(silent)).destroy();
assert.ok(Date.now() - then < 2000, "and at once from then on");
assert.equal(b.asked, 2);
// one that isn't the user's (FOXHOLE_BRIDGE's, or one just removed): itself alone
reset(a, b);
useBridges([a.link, b.link]);
await assert.rejects(go(nothing));
(await go(c.link)).destroy();
assert.deepEqual(asked(a, b), [0, 0], "none of the user's is asked in its place");
useBridges([]);
console.log("ok - a bridge that doesn't answer: another carries its connection, and it's left for last; a server's failure isn't a bridge's");

// ── the relays
newDay();
const R = (n) => ({ url: `https://script.google.com/macros/s/AKfycb-${n}-aaaaaaaaaaaaaaaaaa/exec`, key: `k${n}` });
const two = { ...R(1), spares: [R(2)] };
const ran = {};
const call = (relay, site, n = 1) => withSpares(relay, n, async (r) => ((ran[r.key] ??= []).push(site), r.key), site);
const where = new Map();
for (let round = 0; round < 3; round++)
  for (const site of ["a.com", "b.com", "c.com", "d.com"]) {
    const on = await call(two, site);
    if (where.has(site)) assert.equal(on, where.get(site), `${site} stays on its relay`);
    where.set(site, on);
  }
assert.deepEqual([ran.k1.length, ran.k2.length], [6, 6], "the sites shared out, half each");
const slow = ["e.com", "f.com", "g.com", "h.com"].map((site) => withSpares(two, 1, (r) => new Promise((ok) => setTimeout(() => ok(r.key), 50)), site));
assert.deepEqual((await Promise.all(slow)).sort(), ["k1", "k1", "k2", "k2"], "at once, too");
// with a third: never called, till the others' day is used up; and the sites go back to them after
newDay();
const three = { ...R(3), spares: [R(4), R(5)] };
for (const k of Object.keys(ran)) delete ran[k];
for (let i = 0; i < 10; i++) await call(three, `site${i}.com`);
assert.deepEqual(Object.keys(ran).sort(), ["k3", "k4"], "the spare isn't called");
for (const n of [3, 4]) usage.markSpent(relayWay(R(n)), Date.now() + 100);
assert.equal(await call(three, "site0.com"), "k5", "both used up: the spare");
await new Promise((r) => setTimeout(r, 150));
assert.notEqual(await call(three, "site0.com"), "k5", "they're back: it's off the spare");
// a site whose relay's used up moves, and stays where it went
newDay();
const first = await call(two, "a.com");
usage.markSpent(relayWay(first === "k1" ? R(1) : R(2)), Date.now() + 60_000);
const next = await call(two, "a.com");
assert.notEqual(next, first);
// used up as it's called: the call's made by the other
newDay();
const list = relaysFor(two, "new.com");
assert.equal(relaysFor(two, "new.com")[0].key, list[0].key);
const out = await withSpares(two, 1, async (r) => { if (r.key === list[0].key) throw new Error("relay: Exception: Service invoked too many times for one day: urlfetch."); return r.key; }, "new.com");
assert.equal(out, list[1].key);
assert.deepEqual(relaysFor(two, "new.com").map((r) => r.key), [list[1].key]);
assert.ok(!JSON.stringify(usage.usage()).includes("undefined"));
console.log("ok - relays: each site stays on one, shared out between them; the spare called only while the others are used up");
process.exit(0);
