// node hubkeep.test.mjs: Fox Knocks Hub while it's in use (hubkeep.ts, as controller.js has it), with no account: the
// hub's proxies through the user's bridge. One that carries nothing as it's picked gives way to another, with no word
// of it. The one in use stopping, hours in: nothing's moved while it carries, or while the toast would be a guess; once
// it carries nothing, another's connected to, one of its country, its address let out of whole-system mode first, and
// what hung on the old one dropped; the toast and a notification ("hubNote", in Settings' language) say where it comes
// out now. With none that works, that's said, once, and it stays on. A disconnect ends it. The bridge is a stand-in that
// speaks as assets/bridge/worker.js does, the hub's proxies and the pages too.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-hubkeep-")); // userHome()
delete process.env.FOXHOLE_BRIDGE;
delete process.env.FOXHOLE_RELAY_ID;
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 90_000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 20_000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(25);
  return ok();
};
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
const pem = mkdtempSync(join(tmpdir(), "foxhole-gui-hubkeep-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(pem, "k.pem"), "-out", join(pem, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(join(pem, "k.pem")), cert: readFileSync(join(pem, "c.pem")) };

// the hub's proxies: each carries to a page, or to Google (whom none but `refused` is refused by), till it's `down`:
// its handshake and login fine still, and every connection through it refused
const page = await listen(http.createServer((_, res) => res.end("ip=203.0.113.7\n")));
const google = await listen(https.createServer(keys, (_, res) => res.end("in")));
const down = new Set();
const ports = {};
const tunnels = new Map(); // how many are open through each
const proxies = [["hub-1", "Netherlands", "NL"], ["hub-2", "Germany", "DE"], ["hub-3", "Netherlands", "NL"]];
for (const [name] of proxies) {
  tunnels.set(name, 0);
  ports[`${name}.proxy.example`] = await listen(
    tls.createServer(keys, (s) => {
      s.on("error", () => {});
      s.once("data", (d) => {
        const host = /^CONNECT (\S+?):\d+ /.exec(String(d))[1];
        if (down.has(name)) return void s.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
        const t = net.connect(host === "analytics.google.com" ? google : page, "127.0.0.1", () => (s.write("HTTP/1.1 200 OK\r\n\r\n"), s.pipe(t).pipe(s)));
        tunnels.set(name, tunnels.get(name) + 1);
        s.on("close", () => (tunnels.set(name, tunnels.get(name) - 1), t.destroy()));
        t.on("error", () => s.destroy());
      });
    }),
  );
}
const dir = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
const { generateKeyPairSync, randomBytes, sign } = await import("node:crypto");
const hubMod = await import("./dist/hub.js");
const hubKeys = generateKeyPairSync("ed25519");
const hubAes = randomBytes(32);
hubMod.trustForTest(hubKeys.publicKey, hubAes);
const hubData = { issued: "2026-12-06T00:00:00.000Z", proxies: proxies.map(([name, place, region]) => ({ username: "u", password: "p", protocol: "https", port: 49120, addresses: [`${name}.proxy.example`], region, regionName: region, regionDescription: place })) };
const signed = JSON.stringify({ data: hubData, sig: sign(null, Buffer.from(hubMod.SIGNED_AS + JSON.stringify(hubData)), hubKeys.privateKey).toString("base64") });
writeFileSync(join(process.env.HOME, "hub.json"), hubMod.sealHub(signed, hubAes));
process.env.FOXHOLE_HUB = join(process.env.HOME, "hub.json");

// the bridge: a Worker, its WebSocket to the proxy asked for
const { acceptOf } = await import("./dist/bridge.js");
const KEY = "the-key-0123456789";
const bridge = https.createServer(keys, (req, res) => (req.url === `/${KEY}` ? res.end("foxhole bridge 3\n") : res.writeHead(404).end()));
bridge.on("upgrade", (req, socket) => {
  socket.on("error", () => {});
  const to = /^(.+):\d+$/.exec(decodeURIComponent(req.url.split("/")[2] ?? ""))?.[1];
  if (!ports[to]) return void socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  const tcp = net.connect(ports[to], "127.0.0.1");
  tcp.on("error", () => socket.destroy());
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(req.headers["sec-websocket-key"])}\r\n\r\n`);
  let buf = Buffer.alloc(0);
  socket.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) (len = buf.length >= 4 ? buf.readUInt16BE(2) : Infinity), (at = 4);
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((x, i) => x ^ mask[i & 3]);
      const op = buf[0] & 0x0f;
      buf = buf.subarray(at + 4 + len);
      if (op === 2) tcp.write(data);
      else if (op === 8) return void (socket.destroy(), tcp.destroy());
    }
  });
  tcp.on("data", (d) => socket.write(Buffer.concat([d.length < 126 ? Buffer.from([0x82, d.length]) : d.length < 65536 ? Buffer.from([0x82, 126, d.length >> 8, d.length & 255]) : Buffer.concat([Buffer.from([0x82, 127]), Buffer.from(BigInt(d.length).toString(16).padStart(16, "0"), "hex")]), d])));
  tcp.on("close", () => socket.destroy());
  socket.on("close", () => tcp.destroy());
});
const LINK = `https://127.0.0.1:${await listen(bridge)}/${KEY}`;

// the network's up (proxy.ts reach); Mozilla isn't there, nor needed
const door = await listen(net.createServer((s) => s.destroy()));
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/cloudflare\.com|microsoft|digikala|aparat|^ya\.ru$|^vk\.com$/.test(o.host ?? "")) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: door }, ...rest);
};
globalThis.fetch = async () => new Response("not here", { status: 503 });

const free = net.createServer();
const PORT = await listen(free);
await new Promise((r) => free.close(r));
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ current: null, firefox: false, own: [], lowSeen: {} })); // none: not Firefox's
writeFileSync(join(dir, "settings.json"), JSON.stringify({ port: PORT, lang: "fa", bridge: LINK, welcomed: true }));

await import("./renderer/fa.js");
const { Controller } = await import("./controller.js");
const { logLines } = await import("./dist/log.js");
// Android's VPN stands in for whole-system mode (no root here): the addresses it lets out
const pinned = [];
const android = {
  network: async () => "Wi-Fi",
  globalSession: () => ({ async start() {}, async stop() {}, onExit() {}, onNetworkChange() {}, addServer: async (s) => void pinned.push(s.hostname), verifyExitIp: async () => "203.0.113.7" }),
};
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, android, words: (lang) => foxholeWords(lang) });
const notes = [];
c.on("hubNote", (note) => notes.push(note));
const text = () => c.state().message?.text ?? "";
await Promise.race([c.start(), sleep(4000)]);
c.hideSignIn();

let skew = 0; // the network's looked at twice a minute at most: the clock's put forward for each
const realNow = Date.now;
Date.now = () => realNow() + skew;
/** A page through Foxhole's proxy: whether it came. */
const load = () =>
  new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port: PORT, path: "http://site.example/", headers: { Host: "site.example" }, agent: false, timeout: 8000 }, (res) => (res.resume(), resolve(res.statusCode === 200)));
    req.on("error", () => resolve(false)).on("timeout", () => (req.destroy(), resolve(false)));
  });
const inUse = () => [...logLines].reverse().map((l) => /hub's prox(?:y|ies), (hub-\d)\.proxy\.example/.exec(l)?.[1]).find(Boolean);

// ── one that carries nothing as it's picked: another, with no word of it
for (const [name] of proxies) if (name !== "hub-1") down.add(name);
for (let i = 0; i < 4; i++) {
  await c.connect("HUB");
  assert.equal(c.state().active, "HUB", `connected: ${text()}`);
  assert.equal(inUse(), "hub-1", "through the one that carries");
  assert.equal(text(), "connected through the hub's proxy");
  await c.disconnect();
}
assert.deepEqual(notes, [], "as it's picked: no notification");
down.clear();

// ── in use, the whole system through it: kept while it carries, whatever site is down
await c.connect("HUB");
assert.equal(inUse(), "hub-1", "those found dead a moment ago aren't picked");
await c.toggleGlobal();
assert.equal(c.state().globalOn, true);
assert.equal(await load(), true, "a page through it");

// ── it stops: moved, to one of its own country, its address let out first
const hung = realConnect({ host: "127.0.0.1", port: PORT });
let dropped = false;
hung.on("error", () => {}).on("close", () => (dropped = true));
hung.write("CONNECT hung.example:80 HTTP/1.1\r\n\r\n");
await new Promise((r) => hung.once("data", r));
pinned.length = 0;
skew += 11 * 60_000; // those found dead at the start may be picked again
down.add("hub-1");
for (let i = 0; i < 3; i++) assert.equal(await load(), false);
assert.ok(await until(() => notes.length), `moved (${text()})`);
assert.equal(inUse(), "hub-3", "the Netherlands' other, not Germany's");
assert.deepEqual(pinned, ["hub-3.proxy.example"], "let out of whole-system mode first");
assert.deepEqual([c.state().active, c.state().globalOn, c.state().busy], ["HUB", true, false], "still the whole system");
assert.equal(text(), "Fox Knocks Hub moved to another proxy (Netherlands)");
assert.deepEqual(notes, [{ title: FA["Fox Knocks Hub moved to another proxy"], body: FA["The last one stopped working. Your new location: {}."].replace("{}", "هلند") }], "in Persian, as Settings has it");
assert.ok(await until(() => dropped), "what hung on the old one, dropped");
assert.equal(await load(), true, "pages come again");

// ── and that one: Germany's
down.add("hub-3");
skew += 31_000;
for (let i = 0; i < 3; i++) await load();
assert.ok(await until(() => notes.length === 2));
assert.equal(inUse(), "hub-2");
assert.equal(text(), "Fox Knocks Hub moved to another proxy (Germany)");

// ── none works: said, once, and it stays on
down.add("hub-2");
skew += 11 * 60_000;
for (let i = 0; i < 3; i++) await load();
assert.ok(await until(() => notes.length === 3));
assert.deepEqual(notes[2], { title: FA["Fox Knocks Hub lost its connection"], body: FA["None of its proxies works right now: Foxhole keeps looking for one that does."] });
assert.equal(text(), "Fox Knocks Hub lost its connection: Foxhole keeps looking for a proxy that works");
assert.deepEqual([c.state().active, c.state().globalOn, c.state().message.tone], ["HUB", true, "error"], "still on: nothing goes around it");
skew += 60_000; // and looked for again, as its connections fail
for (let i = 0; i < 3; i++) await load();
await sleep(6000);
assert.equal(notes.length, 3, "not said again");

// ── one's back: moved to it
down.delete("hub-3");
skew += 11 * 60_000;
for (let i = 0; i < 3; i++) await load();
assert.ok(await until(() => notes.length === 4));
assert.equal(inUse(), "hub-3");
assert.equal(notes[3].title, FA["Fox Knocks Hub moved to another proxy"]);
assert.equal(await load(), true);

// ── disconnected: nothing more
await c.disconnect();
assert.deepEqual([c.state().active, c.state().globalOn], [null, false]);

console.log("ok - Fox Knocks Hub in use: a proxy that stops is left for another of its country's, by a notification in Settings' language, whole-system mode kept; none that works is said once, and looked for again; one that carries nothing as it's picked is passed over");
process.exit(0);
