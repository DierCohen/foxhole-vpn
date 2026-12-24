// node test/bridge.test.mjs: a bridge (bridge.ts), the user's Cloudflare Worker that carries the VPN's connection to a
// server this network drops. Its link; the WebSocket it's reached as (frames, a server's in pieces, pings, both ends'
// close, what's refused and why); its check, its key and the Worker's code with it; a server knocked on through it
// (proxy.ts knockServer: the bridge asked for the server, TLS the server's own inside); what it's told of the bytes taken,
// so that it reads no further ahead from the server (worker.js WINDOW); the list with a bridged server
// of each location (serverlist.ts withBridge) and the pick that takes one only where no other answers; the setting.
// The bridge is a stand-in that speaks as assets/bridge/worker.js does; the servers are stand-ins too.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate

import assert from "node:assert/strict";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import os from "node:os";
import path from "node:path";
import { createHash, randomBytes } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
const home = mkdtempSync(path.join(os.tmpdir(), "foxhole-home-"));
process.env.HOME = process.env.USERPROFILE = home; // nothing in ~/.config
delete process.env.FOXHOLE_BRIDGE;
const { acceptOf, askBridge, bridgeCarries, bridgeHost, bridgeKey, bridgeWorker, checkBridge, dialBridge, frame, newBridgeKey, notABridge, openBridge, parseBridge, spent, unreachable, BRIDGE_HOSTS, BRIDGE_VERSION, SPENT } = await import("../dist/bridge.js");
const { knockServer } = await import("../dist/proxy.js");
const { networkChanged } = await import("../dist/roam.js");
const { pickServer, withBridge, dialled, useBridge, bridgeInUse } = await import("../dist/serverlist.js");
const { parseSettings } = await import("../dist/settings.js");

setTimeout(() => {
  console.error("FAIL - test timed out");
  process.exit(1);
}, 60000).unref();
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 4000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await wait(10);
  return ok();
};

// ── a bridge's link
assert.equal(parseBridge("https://fox.me.workers.dev/abcDEF12_-"), "https://fox.me.workers.dev/abcDEF12_-");
assert.equal(parseBridge("  https://fox.me.workers.dev/abcdefgh/  "), "https://fox.me.workers.dev/abcdefgh", "as it's pasted: spaces and a last slash dropped");
assert.equal(parseBridge("https://127.0.0.1:8443/abcdefgh"), "https://127.0.0.1:8443/abcdefgh", "a port's kept");
for (const bad of ["http://fox.me.workers.dev/abcdefgh", "https://fox.me.workers.dev/", "https://fox.me.workers.dev/short", "https://fox.me.workers.dev/abcdefgh/more", "https://u:p@fox.me.workers.dev/abcdefgh", "https://fox.me.workers.dev/abc defgh", "fox.me.workers.dev/abcdefgh", "", null, 5, "https://fox.me.workers.dev/" + "a".repeat(300)])
  assert.equal(parseBridge(bad), null, `not a bridge's link: ${JSON.stringify(bad)}`);
assert.equal(bridgeHost("https://fox.me.workers.dev/abcdefgh"), "fox.me.workers.dev");
assert.equal(bridgeHost("nothing"), "");
assert.equal(acceptOf("dGhlIHNhbXBsZSBub25jZQ=="), "s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", "RFC 6455's own example");

// ── a client's frame: whole, masked, its length in each of the three ways
/** A masked frame's parts: what a server reads. */
const read = (b) => {
  let len = b[1] & 0x7f, at = 2;
  if (len === 126) (len = b.readUInt16BE(2)), (at = 4);
  else if (len === 127) (len = Number(b.readBigUInt64BE(2))), (at = 10);
  if (!(b[1] & 0x80) || b.length < at + 4 + len) return null;
  const mask = b.subarray(at, at + 4);
  const data = Buffer.from(b.subarray(at + 4, at + 4 + len));
  for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
  return { fin: !!(b[0] & 0x80), op: b[0] & 0x0f, data, rest: b.subarray(at + 4 + len) };
};
for (const n of [0, 1, 125, 126, 65535, 65536, 200_000]) {
  const data = randomBytes(n);
  const f = read(frame(2, data));
  assert.ok(f && f.fin && f.op === 2 && f.rest.length === 0 && f.data.equals(data), `a frame of ${n} bytes, read back`);
}
assert.equal(read(frame(9, Buffer.alloc(0))).op, 9);

// ── the stand-ins: a bridge that speaks as the Worker does, and what it carries to
const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-bridge-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(path.join(dir, "k.pem")), cert: readFileSync(path.join(dir, "c.pem")) };
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));

// an echo, as it is; and one of the VPN's servers: TLS, the names it's asked by kept
const echo = net.createServer((s) => s.on("error", () => {}).pipe(s));
const echoPort = await listen(echo);
const names = [];
const vpn = tls.createServer({ ...keys, SNICallback: (name, cb) => (names.push(name), cb(null, null)) }, (s) => s.on("error", () => {}));
const vpnPort = await listen(vpn);
const closed = net.createServer();
const closedPort = await listen(closed);
closed.close();

// a hub proxy (hub.ts): TLS, a CONNECT on its own login (HTTP Basic), to the echo or to a stand-in of the pages
// checkVpn asks for; what each CONNECT said, kept
const hubHeads = [];
const site = net.createServer((s) => s.on("error", () => {}).once("data", () => s.end("HTTP/1.1 200 OK\r\nContent-Length: 20\r\nConnection: close\r\n\r\nip=203.0.113.7\nloc=NL")));
const sitePort = await listen(site);
const hubProxy = tls.createServer(keys, (s) => {
  s.on("error", () => {});
  let buf = Buffer.alloc(0);
  const onData = (d) => {
    buf = Buffer.concat([buf, d]);
    const end = buf.indexOf("\r\n\r\n");
    if (end < 0) return;
    s.removeListener("data", onData);
    const head = buf.toString("latin1", 0, end);
    hubHeads.push(head);
    if (!head.includes(`Proxy-Authorization: Basic ${Buffer.from("u:p").toString("base64")}`)) return s.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n");
    const [, host, port] = /^CONNECT (\S+):(\d+) /.exec(head);
    const t = net.connect(host === "127.0.0.1" ? Number(port) : sitePort, "127.0.0.1", () => {
      s.write("HTTP/1.1 200 Connection established\r\n\r\n");
      s.pipe(t).pipe(s);
    });
    t.on("error", () => s.destroy());
  };
  s.on("data", onData);
});
const hubPort = await listen(hubProxy);

const KEY = "the-key-0123456789";
/** A server's frame, not masked: `fin` false for one more to come. */
const sframe = (op, data, fin = true) => {
  const n = data.length;
  const head = n < 126 ? Buffer.from([(fin ? 0x80 : 0) | op, n]) : n < 65536 ? Buffer.from([(fin ? 0x80 : 0) | op, 126, n >> 8, n & 255]) : Buffer.concat([Buffer.from([(fin ? 0x80 : 0) | op, 127]), Buffer.from(BigInt(n).toString(16).padStart(16, "0"), "hex")]);
  return Buffer.concat([head, data]);
};
const asked = []; // the servers asked for, as the link's last part had them
const seen = { pongs: [], closes: 0, sockets: new Set(), taken: [], biggest: 0 }; // taken: the counts Foxhole sent of the bytes it has (text messages); biggest: its largest message
let mode = "whole"; // how the server's bytes are sent: "whole" frames, or "pieces" (three frames a chunk, written a few bytes at a time)
let answer = "ok"; // "ok", or what's said in place of the WebSocket: "200" (a page), "accept" (another's Sec-WebSocket-Accept)
/** Where the bridge takes a server asked for: a stand-in's port; null, not one it carries to. */
const where = (host, port) => (host === "echo.m1.fastly-masque.net" ? echoPort : host === "down.m1.fastly-masque.net" ? closedPort : /\.m1\.fastly-masque\.net$|^23\.235\.42\.\d+$/.test(host) && port === 2499 ? vpnPort : host === "hub-1.proxy.example" && port === 49120 ? hubPort : null);
const bridge = https.createServer(keys, (req, res) => {
  const [, key, ...more] = req.url.split("/");
  if (key !== KEY || more.length) return void res.writeHead(404).end("Not found");
  res.end("foxhole bridge 1\n");
});
bridge.on("upgrade", (req, socket) => {
  socket.on("error", () => {});
  seen.sockets.add(socket);
  socket.on("close", () => seen.sockets.delete(socket));
  const say = (status) => socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
  const [, key, to = ""] = req.url.split("/");
  if (key !== KEY) return say("404 Not Found");
  const at = /^(.+):(\d+)$/.exec(decodeURIComponent(to));
  asked.push(decodeURIComponent(to));
  const port = at && where(at[1], Number(at[2]));
  if (!port) return say("403 Forbidden");
  if (answer === "200") return void socket.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\n\r\nhi");
  const tcp = net.connect(port, "127.0.0.1");
  tcp.once("error", () => say("502 Bad Gateway"));
  tcp.once("connect", () => {
    tcp.removeAllListeners("error").on("error", () => socket.destroy());
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(answer === "accept" ? "another" : req.headers["sec-websocket-key"])}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (let f; (f = read(buf)); buf = f.rest) {
        if (f.op === 2) tcp.write(f.data), (seen.biggest = Math.max(seen.biggest, f.data.length));
        else if (f.op === 1) seen.taken.push(Number(f.data.toString()));
        else if (f.op === 10) seen.pongs.push(f.data.toString());
        else if (f.op === 8) seen.closes++, socket.end(sframe(8, f.data)), tcp.end();
      }
    });
    tcp.on("data", (d) => {
      if (mode === "whole") return void socket.write(sframe(2, d));
      // in pieces: a ping between the frames of one message, and the bytes written a few at a time
      const a = Math.floor(d.length / 3), b = Math.floor((2 * d.length) / 3);
      const out = Buffer.concat([sframe(2, d.subarray(0, a), false), sframe(9, Buffer.from("mid")), sframe(0, d.subarray(a, b), false), sframe(0, d.subarray(b))]);
      for (let i = 0; i < out.length; i += 7) socket.write(out.subarray(i, i + 7));
    });
    tcp.on("end", () => socket.writable && socket.write(sframe(8, Buffer.from([0x03, 0xe8])))); // the server's end is the WebSocket's
    socket.on("close", () => tcp.destroy());
  });
});
const LINK = `https://127.0.0.1:${await listen(bridge)}/${KEY}`;
assert.equal(parseBridge(LINK), LINK);

// ── a connection through it: the bytes as they are, both ways
const open = (host, port = 2499, link = LINK) => openBridge(link, host, port, 5000);
/** What comes back for `data` sent on `s`, once so many bytes have. */
const back = (s, data) =>
  new Promise((resolve, reject) => {
    const got = [];
    let n = 0;
    const onData = (d) => {
      got.push(d);
      if ((n += d.length) >= data.length) s.removeListener("data", onData), resolve(Buffer.concat(got));
    };
    s.on("data", onData);
    s.once("error", reject);
    s.write(data);
  });
{
  const s = await open("echo.m1.fastly-masque.net");
  assert.equal(asked.at(-1), "echo.m1.fastly-masque.net:2499", "the bridge is asked for the server, by its name and port");
  assert.deepEqual(await back(s, Buffer.from("hello")), Buffer.from("hello"));
  const big = randomBytes(3_000_000);
  const sha = (b) => createHash("sha256").update(b).digest("hex");
  assert.equal(sha(await back(s, big)), sha(big), "3 MB there and back, as they were");
  // written at once, they went as messages Cloudflare takes: it ends a bridge sent one of more than 64 KiB
  assert.ok(seen.biggest > 0 && seen.biggest <= 65_536, `no message over 64 KiB (the largest: ${seen.biggest} bytes)`);
  // the bridge is told how much has been taken, as it's taken: each count more than the last, none of bytes not come
  assert.ok(await until(() => seen.taken.at(-1) > 3_000_005 - 256 * 1024), `the count it's told keeps up (${seen.taken.at(-1)})`);
  assert.ok(seen.taken.length >= 10 && seen.taken.length <= 13, `about every 256 KB (${seen.taken.length} for 3 MB)`);
  assert.ok(seen.taken.every((n, i) => Number.isInteger(n) && n <= 3_000_005 && (i === 0 || n > seen.taken[i - 1])), "rising, and never past what's come");
  // the bridge's frames in pieces, a ping among them: the same bytes, and the ping answered with what it had
  mode = "pieces";
  const some = randomBytes(40_000);
  assert.equal(sha(await back(s, some)), sha(some), "a message in three frames, a few bytes at a time");
  assert.ok(await until(() => seen.pongs.length > 0), "its ping is answered");
  assert.ok(seen.pongs.every((p) => p === "mid"), "with the ping's own bytes");
  mode = "whole";
  // our end: a close frame, then the bridge's connection goes
  const ended = new Promise((r) => s.once("end", r));
  s.end();
  assert.ok(await until(() => seen.closes === 1), "our end is a close frame");
  await ended;
  assert.ok(await until(() => seen.sockets.size === 0), "and the bridge's connection is closed");
}
{
  // the server's end: the stream ends, as a socket's
  const hangup = net.createServer((c) => c.end("bye"));
  const port = await listen(hangup);
  const b2 = https.createServer(keys);
  b2.on("upgrade", (req, socket) => {
    socket.on("error", () => {});
    const tcp = net.connect(port, "127.0.0.1");
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(req.headers["sec-websocket-key"])}\r\n\r\n`);
    tcp.on("data", (d) => socket.write(sframe(2, d)));
    tcp.on("end", () => socket.end(sframe(8, Buffer.from([0x03, 0xe8]))));
  });
  const s = await open("echo.m1.fastly-masque.net", 2499, `https://127.0.0.1:${await listen(b2)}/${KEY}`);
  let got = "";
  s.on("data", (d) => (got += d));
  await new Promise((r) => s.once("end", r));
  assert.equal(got, "bye", "the server's last bytes, then its end");
  s.destroy();
  b2.close();
  hangup.close();
}
{
  // a reader that's behind: the bridge isn't told of bytes not taken, so the Worker stops reading the server for it
  seen.taken.length = 0;
  const s = await open("echo.m1.fastly-masque.net");
  s.pause();
  const sent = randomBytes(1_500_000);
  s.write(sent);
  await wait(500);
  assert.deepEqual(seen.taken, [], "nothing read: nothing said to be taken, with 1.5 MB waiting");
  const got = [];
  let n = 0;
  s.on("data", (d) => (got.push(d), (n += d.length)));
  s.resume();
  assert.ok(await until(() => n === sent.length), "read again: all of it comes");
  assert.ok(Buffer.concat(got).equals(sent));
  assert.ok(await until(() => seen.taken.at(-1) > sent.length - 256 * 1024), "and the bridge is told so");
  s.destroy();
  await until(() => seen.sockets.size === 0);
}
{
  // destroyed: the bridge's connection goes with it
  const s = await open("echo.m1.fastly-masque.net");
  assert.equal(seen.sockets.size, 1);
  s.destroy();
  assert.ok(await until(() => seen.sockets.size === 0), "destroyed, its connection to the bridge is too");
}
{
  // its network left for another (roam.ts): the stream ends, as by the server; back on the same one, it goes on
  const s = await open("echo.m1.fastly-masque.net");
  networkChanged("127.0.0.1");
  assert.deepEqual(await back(s, Buffer.from("still here")), Buffer.from("still here"));
  const ended = new Promise((r) => s.once("end", r));
  networkChanged("192.0.2.7");
  await ended;
  assert.ok(await until(() => seen.sockets.size === 0), "its connection to the bridge closed");
  s.destroy();
}

// ── what a bridge refuses, and why
const refused = (host, port, link) => open(host, port, link).then(() => assert.fail("carried"), (err) => err);
{
  let err = await refused("echo.m1.fastly-masque.net", 2499, LINK.replace(KEY, "another-key-000"));
  assert.deepEqual([err.code, err.status], ["EBRIDGE", 404]);
  assert.match(err.message, /doesn't take this key/);
  err = await refused("example.com", 22);
  assert.deepEqual([err.code, err.status], ["EBRIDGE", 403], "not a place it carries to");
  err = await refused("down.m1.fastly-masque.net");
  assert.deepEqual([err.code, err.status], ["EBRIDGE", 502]);
  assert.match(err.message, /can't reach the server/);
  answer = "200";
  err = await refused("echo.m1.fastly-masque.net");
  assert.deepEqual([err.code, err.status], ["EBRIDGE", 200], "a page where a WebSocket was asked for");
  answer = "accept";
  err = await refused("echo.m1.fastly-masque.net");
  assert.match(err.message, /isn't a WebSocket's/, "an answer that isn't to this ask");
  answer = "ok";
  err = await refused("echo.m1.fastly-masque.net", 2499, `https://127.0.0.1:${closedPort}/${KEY}`);
  assert.equal(err.code, "ECONNREFUSED", "no bridge there: the connection's own error");
  // one that takes the connection and says nothing: given up on in its time
  const mute = tls.createServer(keys, (s) => s.on("error", () => {}));
  const t0 = Date.now();
  err = await openBridge(`https://127.0.0.1:${await listen(mute)}/${KEY}`, "echo.m1.fastly-masque.net", 2499, 300).then(() => assert.fail("carried"), (e) => e);
  assert.match(err.message, /timed out/);
  assert.ok(Date.now() - t0 < 2000);
  mute.close();
}

// ── its check, as Settings and `foxhole bridge <link>` ask it
assert.equal(await checkBridge(LINK), null, "a bridge that answers");
assert.deepEqual(await askBridge(LINK), { ok: true, version: 1 }, "and its version: this stand-in's is an older Worker's");
assert.deepEqual(await askBridge(LINK.replace(KEY, "another-key-000")), { ok: false, why: "the Worker doesn't take this key: the link's last part must be the KEY in its code", fault: "key" });
assert.match(await checkBridge(LINK.replace(KEY, "another-key-000")), /doesn't take this key/);
assert.match(await checkBridge(`https://127.0.0.1:${closedPort}/${KEY}`), /can't be reached \(ECONNREFUSED\)/);
{
  const page = https.createServer(keys, (_, res) => res.end("<html>a site</html>"));
  assert.match(await checkBridge(`https://127.0.0.1:${await listen(page)}/${KEY}`), /isn't a Foxhole bridge \(it answered 200\)/);
  page.close();
  const mute = tls.createServer(keys, (s) => s.on("error", () => {}));
  assert.match(await checkBridge(`https://127.0.0.1:${await listen(mute)}/${KEY}`, 300), /doesn't answer on this network/);
  mute.close();
  // its day's 100,000 requests spent: Cloudflare's 1027, said with when they're back
  const done = https.createServer(keys, (_, res) => res.writeHead(429).end("error code: 1027"));
  assert.equal(await checkBridge(`https://127.0.0.1:${await listen(done)}/${KEY}`), SPENT);
  done.close();
  assert.ok(spent(429, "") && spent(200, "Error 1027: worker exceeded resource limits") && !spent(200, "foxhole bridge 2"));
  assert.ok(!spent(503, "Error 1102: Worker exceeded resource limits"), "a Worker that ran too long isn't out of requests");
  assert.match(SPENT, /midnight UTC \(03:30 in Tehran\)/);
  // not a bridge's answer: the Worker's own 404 is another key's; any other on workers.dev is Cloudflare's, in its place
  const at = "https://notes.alice.workers.dev/the-key-0123456789";
  assert.equal(notABridge(at, 404, "Not found").fault, "key");
  assert.deepEqual(notABridge(at, 404, "<html>There is nothing here yet</html>"), { fault: "worker", why: "Cloudflare has no Worker at its address: it may have been removed, or blocked there" });
  assert.deepEqual(notABridge(at, 500, "error code: 1101"), { fault: "code", why: "its Worker fails at Cloudflare (error 1101): paste its code there again" });
  assert.match(notABridge(at, 403, "error code: 1020").why, /^Cloudflare answers in its Worker's place \(error 1020\)/);
  assert.match(notABridge(at, 530, "").why, /\(530\): it may be blocked there$/);
  assert.match(notABridge(at, 200, "<html>").why, /isn't a Foxhole bridge \(it answered 200\)/);
  assert.match(notABridge("https://example.com/the-key-0123456789", 503, "error code: 1101").why, /isn't a Foxhole bridge \(it answered 503\)/, "a domain of the user's own doesn't say it's Cloudflare's");
  // one whose day is spent, and one that isn't there, told apart
  assert.equal((await askBridge(`https://127.0.0.1:${closedPort}/${KEY}`)).fault, "silent");
}

// ── where Foxhole's own jobs go through the bridge, besides Firefox VPN's servers: Mozilla's hosts and GitHub's, on 443
{
  for (const host of ["vpn.mozilla.org", "api.accounts.firefox.com", "firefox.settings.services.mozilla.com", "raw.githubusercontent.com", "github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"])
    assert.ok(bridgeCarries(host, 443), host);
  assert.ok(bridgeCarries("GitHub.com", 443), "a name's case is no matter");
  assert.ok(!bridgeCarries("github.com", 80) && !bridgeCarries("registry.npmjs.org", 443) && !bridgeCarries("cdn.jsdelivr.net", 443), "nothing else: npm's and jsDelivr's are on Cloudflare, which a Worker can't reach");
}

// ── the Worker itself (worker.js as it's pasted, its key put in), run here with a stand-in for its connect(): what it
// opens, what it refuses, and what it says when it can't. Its WebSocket isn't here (no WebSocketPair): the stand-ins above speak it.
{
  const code = bridgeWorker(KEY);
  assert.match(code, new RegExp(`const VERSION = ${BRIDGE_VERSION};`), "its version this Foxhole's");
  const stub = 'const connect = (to) => globalThis.workerConnect(to);';
  assert.ok(code.includes('import { connect } from "cloudflare:sockets";'));
  const worker = (await import(`data:text/javascript,${encodeURIComponent(code.replace('import { connect } from "cloudflare:sockets";', stub))}`)).default;
  const dials = [];
  let says = "connection refused"; // how the stand-in's connection fails: the Worker answers before any WebSocket
  globalThis.workerConnect = (to) => (dials.push(to), { opened: Promise.reject(new Error(says)), close: async () => {} });
  const ask = async (to, key = KEY, ws = true) => {
    const res = await worker.fetch({ url: `https://fox.me.workers.dev/${key}${to === null ? "" : `/${encodeURIComponent(to)}`}`, headers: new Headers(ws ? { Upgrade: "websocket" } : {}) });
    return [res.status, await res.text()];
  };
  assert.deepEqual(await ask(null, KEY, false), [200, `foxhole bridge ${BRIDGE_VERSION}\n`], "its check");
  assert.equal((await ask("example.com:443", "another-key-000"))[0], 404, "not its key");
  // carried: Firefox VPN's servers on their port, and any site on 80 and 443, or above 1023 (the hub's proxies, each on
  // its provider's port), by name or address
  const carried = [
    ["p.m1.fastly-masque.net:2499", "p.m1.fastly-masque.net", 2499],
    ["23.235.42.6:2499", "23.235.42.6", 2499],
    ...[...BRIDGE_HOSTS].map((h) => [`${h}:443`, h, 443]),
    ["example.com:443", "example.com", 443],
    ["Example.COM:80", "Example.COM", 80],
    ["a_b.example.co.uk:443", "a_b.example.co.uk", 443],
    ["localhost:443", "localhost", 443],
    ["93.184.215.14:443", "93.184.215.14", 443],
    ["[2606:2800:21f:cb07:6820:80da:af6b:8b2c]:443", "[2606:2800:21f:cb07:6820:80da:af6b:8b2c]", 443], // its […] kept: workerd takes none without
    ["p.m1.fastly-masque.net:443", "p.m1.fastly-masque.net", 443],
    ["proxy-9-nl.example.net:49120", "proxy-9-nl.example.net", 49120],
    ["example.com:8443", "example.com", 8443],
    ["example.com:1024", "example.com", 1024],
    ["example.com:65535", "example.com", 65535],
    ["203.0.113.9:40478", "203.0.113.9", 40478],
    ["23.235.43.6:2499", "23.235.43.6", 2499],
  ];
  for (const [to, hostname, port] of carried) {
    dials.length = 0;
    assert.deepEqual(await ask(to), [502, "The server can't be reached"], to);
    assert.deepEqual(dials, [{ hostname, port }], `${to}: dialled as it was asked`);
  }
  // refused before anything's dialled: the other ports (below 1024: mail's, SSH's…, and none above 65535), and what
  // isn't a name or an address
  dials.length = 0;
  for (const to of ["example.com:22", "example.com:25", "example.com:1023", "example.com:65536", "example.com:99999", "github.com:0", "p.m1.fastly-masque.net:22", "example.com", "example.com:", ":443", "exa mple.com:443", "a@example.com:443", "-x.example.com:443", "x-.example.com:443", "a..b:443", "example.com/x:443", `${"a.".repeat(127)}a:443`, `${"a".repeat(64)}.com:443`, "[]:443", "[::1:443", "[zz::1]:443"])
    assert.deepEqual(await ask(to), [403, "Not a place this bridge carries to"], to);
  assert.deepEqual(dials, [], "none of them dialled");
  // a connection that fails, at once or as it's opened: one answer, whatever connect() says. Cloudflare's own
  // addresses are refused with the same words as a site that isn't there (workerd's, 2026-12-01), so it's not told apart
  says = "proxy request failed, cannot connect to the specified address";
  assert.deepEqual(await ask("registry.npmjs.org:443"), [502, "The server can't be reached"]);
  globalThis.workerConnect = (to) => {
    dials.push(to);
    throw new Error(says); // connect() failing at once, not its opened
  };
  assert.equal((await ask("cdn.jsdelivr.net:443"))[0], 502);
  delete globalThis.workerConnect;

  // its fetch route: a page fetched by the Worker itself, for a site on Cloudflare (its fetch() a stand-in here). The
  // site gets the request as Foxhole sent it, less what Cloudflare put on it and Foxhole's own Foxhole-Url; Foxhole
  // gets the site's answer as it is. What the Worker answers itself says why in Foxhole-Error.
  const realFetch = globalThis.fetch;
  const fetched = [];
  let site = () => new Response("hello", { headers: { "Set-Cookie": "a=1", "Content-Type": "text/plain" } });
  globalThis.fetch = async (url, init) => {
    fetched.push({ ...init, url: String(url), headers: Object.fromEntries(init.headers) });
    return site();
  };
  const page = (headers, method = "GET", body = null, key = KEY) =>
    worker.fetch({ url: `https://fox.me.workers.dev/${key}/fetch`, method, body, headers: new Headers(headers) });
  try {
    const sent = { "User-Agent": "Firefox", Accept: "text/html", Cookie: "s=1; t=2", "Accept-Language": "fa" };
    const added = { // Cloudflare's, on a request to the Worker: the caller's address, country, its own marks
      "CF-Connecting-IP": "2.191.62.85", "CF-IPCountry": "IR", "CF-Ray": "8f1", "CF-Visitor": '{"scheme":"https"}', "X-Forwarded-For": "2.191.62.85",
      "X-Forwarded-Proto": "https", "X-Real-IP": "2.191.62.85", "True-Client-IP": "2.191.62.85", "CDN-Loop": "cloudflare", Forwarded: "for=2.191.62.85",
      Via: "1.1 x", Host: "fox.me.workers.dev", Connection: "keep-alive",
    };
    let res = await page({ ...sent, ...added, "Foxhole-Url": "https://site.example/a/b?c=1&d=%20#part" });
    assert.equal(res.status, 200);
    assert.equal(await res.text(), "hello");
    assert.equal(res.headers.get("set-cookie"), "a=1", "the site's cookie, as it set it");
    assert.equal(res.headers.get("foxhole-error"), null, "the site's own answer");
    assert.deepEqual(fetched.map(({ url, method, redirect, headers }) => ({ url, method, redirect, headers })), [
      { url: "https://site.example/a/b?c=1&d=%20", method: "GET", redirect: "manual", headers: { "user-agent": "Firefox", accept: "text/html", cookie: "s=1; t=2", "accept-language": "fa" } },
    ], "the page asked for, its fragment dropped, nothing of Cloudflare's or the caller's address sent on, a redirect not followed");
    // a form sent: its method, body and length as they are
    fetched.length = 0;
    const body = new ReadableStream({ start: (c) => (c.enqueue(new TextEncoder().encode("q=1")), c.close()) });
    await page({ "Foxhole-Url": "http://site.example/form", "Content-Type": "application/x-www-form-urlencoded", "Content-Length": "3" }, "POST", body);
    assert.deepEqual([fetched[0].method, fetched[0].body, fetched[0].headers["content-length"], fetched[0].url], ["POST", body, "3", "http://site.example/form"]);
    // a site's WebSocket asked for: its Upgrade and key go on, so the site's 101 comes back
    fetched.length = 0;
    await page({ "Foxhole-Url": "https://site.example/live", Upgrade: "websocket", Connection: "Upgrade", "Sec-WebSocket-Key": "dGhlIHNhbXBsZSBub25jZQ==", "Sec-WebSocket-Version": "13" });
    assert.deepEqual(fetched[0].headers, { upgrade: "websocket", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==", "sec-websocket-version": "13" });
    // the site's redirect and its own error: as they are
    site = () => new Response(null, { status: 302, headers: { Location: "https://site.example/next" } });
    res = await page({ "Foxhole-Url": "https://site.example/" });
    assert.deepEqual([res.status, res.headers.get("location"), res.headers.get("foxhole-error")], [302, "https://site.example/next", null]);
    site = () => new Response("down", { status: 502 });
    res = await page({ "Foxhole-Url": "https://site.example/" });
    assert.deepEqual([res.status, res.headers.get("foxhole-error")], [502, null], "the site's 502, not the Worker's");
    // the Worker's own: one it couldn't fetch, and what it won't, before anything's fetched
    site = () => {
      throw new TypeError("Network connection lost.");
    };
    res = await page({ "Foxhole-Url": "https://site.example/" });
    assert.deepEqual([res.status, res.headers.get("foxhole-error"), await res.text()], [502, "unreachable", "The site can't be reached"]);
    fetched.length = 0;
    for (const [url, status] of [[undefined, 400], ["", 400], ["site.example/a", 400], ["ftp://site.example/", 403], ["file:///etc/passwd", 403], ["https://site.example:8443/", 403], ["https://site.example:22/", 403], ["https://u:p@site.example/", 403], ["https://fox.me.workers.dev/x", 403], ["https://-x.example/", 403]]) {
      res = await page(url === undefined ? {} : { "Foxhole-Url": url });
      assert.deepEqual([res.status, res.headers.get("foxhole-error")], [status, "refused"], String(url));
    }
    assert.deepEqual(fetched, [], "none of them fetched");
    site = () => new Response("ok");
    for (const url of ["http://site.example:80/", "https://site.example:443/", "https://[2606:2800:21f::1]/", "https://93.184.215.14/x"]) assert.equal((await page({ "Foxhole-Url": url })).status, 200, url);
    assert.equal((await page({ "Foxhole-Url": "https://site.example/" }, "GET", null, "another-key-000")).status, 404, "not its key");
  } finally {
    globalThis.fetch = realFetch;
  }
}

// ── a certificate "not valid yet": this computer's clock, said so with the time it shows (a Worker's first certificate
// is an hour old when its link is first tried, and a clock nine hours slow had it start in the future)
{
  const now = new Date("2026-11-28T11:06:14Z");
  assert.equal(unreachable("CERT_NOT_YET_VALID", "certificate is not yet valid", now), "this computer's clock is behind (it says 2026-11-28 11:06 UTC): the Worker's certificate, new as it is, isn't valid yet by it. Set the clock right, and try again");
  assert.equal(unreachable("CERT_HAS_EXPIRED", "certificate has expired", now), "the Worker's certificate has run out by this computer's clock (2026-11-28 11:06 UTC): if the clock is wrong, set it right, and try again");
  assert.equal(unreachable("ECONNRESET", "socket hang up", now), "it can't be reached (ECONNRESET)", "anything else: as it was");
  assert.equal(unreachable(undefined, "socket hang up", now), "it can't be reached (socket hang up)");
}

// ── a key for a new one, and the Worker's code with it
{
  const key = newBridgeKey();
  assert.notEqual(key, newBridgeKey(), "by chance");
  assert.equal(parseBridge(`https://fox.me.workers.dev/${key}`), `https://fox.me.workers.dev/${key}`, "one a link takes");
  const code = bridgeWorker(key);
  assert.ok(code.includes(`const KEY = "${key}";`) && !code.includes('const KEY = "YOUR_KEY"'), "the code to paste has the key");
  assert.match(code, /from "cloudflare:sockets"/);
  assert.match(code, /foxhole bridge \$\{VERSION\}/, "and says what the check looks for");
  assert.equal(bridgeKey(`https://fox.me.workers.dev/${key}`), key, "a link's key: its code made anew keeps the link");
  assert.equal(bridgeKey("nothing"), "");
}

// ── a server knocked on through it (proxy.ts dialServer): the bridge asked for the server, TLS the server's own inside
{
  asked.length = names.length = 0;
  const server = { hostname: "muc139.m1.fastly-masque.net", port: 2499, quarantined: false, via: LINK };
  const ms = await knockServer(server, 4000);
  assert.ok(Number.isInteger(ms) && ms >= 1, `it answers through the bridge (${ms})`);
  assert.deepEqual(asked, ["muc139.m1.fastly-masque.net:2499"], "one connection to the bridge, for the server by its name");
  assert.deepEqual([...new Set(names)], ["muc139.m1.fastly-masque.net"], "the server's own name in the hello it gets");
  // a door through it: asked for by its address, under its location's name
  asked.length = names.length = 0;
  assert.ok((await knockServer({ hostname: "p.m1.fastly-masque.net", port: 2499, quarantined: false, at: "23.235.42.41", via: LINK }, 4000)) >= 1);
  assert.deepEqual(asked, ["23.235.42.41:2499"]);
  assert.deepEqual([...new Set(names)], ["p.m1.fastly-masque.net"]);
  // what the bridge can't carry, or a bridge that isn't there: it doesn't answer
  assert.equal(await knockServer({ hostname: "down.m1.fastly-masque.net", port: 2499, quarantined: false, via: LINK }, 3000), null, "a server the bridge can't reach");
  assert.equal(await knockServer({ ...server, via: LINK.replace(KEY, "another-key-000") }, 3000), null, "a bridge that doesn't take the key");
  assert.equal(await knockServer({ ...server, via: `https://127.0.0.1:${closedPort}/${KEY}` }, 3000), null, "no bridge there");
  // global mode's pinned address is the bridge's: dialled as it is, the bridge's name not looked up
  asked.length = 0;
  const pinned = { ...server, via: `https://no-such-bridge.invalid:${new URL(LINK).port}/${KEY}` };
  assert.equal(await knockServer(pinned, 3000), null, "by a name no DNS has, it can't be reached");
  assert.ok((await knockServer({ ...pinned, ip: "127.0.0.1" }, 4000)) >= 1, "pinned, it's dialled at its address");
  assert.deepEqual(asked, ["muc139.m1.fastly-masque.net:2499"]);
}

// ── the list with a bridged server of each location, and the pick
{
  const server = (hostname, more = {}) => ({ hostname, port: 2499, quarantined: false, ...more });
  const country = (code, servers, locked = false) => ({ code, name: code, locked, available: servers.some((s) => !s.quarantined), servers });
  const LIST = [
    country("DE", [server("muc139.m1.fastly-masque.net")]),
    country("US", [server("us.m1.fastly-masque.net"), server("us.m1.fastly-masque.net", { at: "23.235.42.6" })]),
    country("HK", [server("p.m1.fastly-masque.net", { at: "23.235.42.41" })], true),
    country("JP", [server("old.m1.fastly-masque.net", { quarantined: true })]),
    country("XX", [server("xx.example")]),
  ];
  const B = "https://fox.me.workers.dev/abcdefgh";
  assert.equal(withBridge(LIST, null), LIST, "no bridge: the list as it is");
  const out = withBridge(LIST, B);
  assert.deepEqual(out[0].servers, [server("muc139.m1.fastly-masque.net"), server("muc139.m1.fastly-masque.net", { via: B })], "one more server: its own, through the bridge");
  assert.deepEqual(out[1].servers.at(-1), server("us.m1.fastly-masque.net", { via: B }), "by its name, where it has one, not its door");
  assert.equal(out[1].servers.length, 3);
  assert.deepEqual(out[2].servers.at(-1), server("p.m1.fastly-masque.net", { at: "23.235.42.41", via: B }), "a location of doors alone: its door through the bridge");
  assert.deepEqual(out[3], LIST[3], "none to use: none through the bridge");
  assert.deepEqual(out[4], LIST[4], "a server that isn't Fastly's: the Worker carries to no other");
  assert.deepEqual(LIST[0].servers.length, 1, "the list given isn't changed");
  assert.deepEqual(withBridge(out, B), out, "one that has its bridged server already: as it is");
  assert.equal(withBridge(out, B)[0], out[0], "its locations the same ones");
  // a list made before the bridge changed: brought up to the one in use now, or to none
  const B2 = "https://other.me.workers.dev/12345678";
  const moved = withBridge(out, B2);
  assert.deepEqual(moved[0].servers, [server("muc139.m1.fastly-masque.net"), server("muc139.m1.fastly-masque.net", { via: B2 })], "another bridge: its server in the old one's place");
  assert.deepEqual(moved[2].servers.at(-1), server("p.m1.fastly-masque.net", { at: "23.235.42.41", via: B2 }));
  assert.ok(!moved.some((c) => c.servers.some((s) => s.via === B)), "none left through the old one");
  assert.deepEqual(withBridge(out, null), LIST, "the bridge removed: the list as it was before it");
  assert.equal(withBridge(out, null)[4], out[4], "a location that had none through it: the same one");
  assert.equal(dialled(out[0].servers[1]), "fox.me.workers.dev", "what's dialled: the bridge");
  assert.equal(dialled(out[1].servers[1]), "23.235.42.6", "a door: its address");
  assert.equal(dialled(out[0].servers[0]), "muc139.m1.fastly-masque.net");

  // the pick: one of its own that answers before the bridged one; the bridged one where it alone answers, or may
  const [own, door, across] = out[1].servers;
  const by = (heard) => (s) => heard.get(s);
  for (let i = 0; i < 30; i++) {
    assert.notEqual(pickServer(out[1], by(new Map([[own, true], [door, true], [across, true]]))), across, "all answer: one of its own");
    assert.equal(pickServer(out[1], by(new Map([[own, false], [door, true], [across, true]]))), door);
    assert.equal(pickServer(out[1], by(new Map([[own, false], [door, false], [across, true]]))), across, "only the bridged one answers: it");
    assert.equal(pickServer(out[1], by(new Map([[own, false], [door, false]]))), across, "its own don't, the bridged one not known: it");
    assert.notEqual(pickServer(out[1], by(new Map())), across, "nothing known: one of its own");
    assert.notEqual(pickServer(out[1]), across);
    assert.notEqual(pickServer(out[1], by(new Map([[own, false], [door, false], [across, false]]))), across, "none answers: one of its own, as before");
  }

  // the one in use: FOXHOLE_BRIDGE's first, then the one set, then the settings' (none here)
  assert.equal(bridgeInUse(), null);
  useBridge(B);
  assert.equal(bridgeInUse(), B);
  process.env.FOXHOLE_BRIDGE = "https://other.me.workers.dev/12345678";
  assert.equal(bridgeInUse(), "https://other.me.workers.dev/12345678");
  process.env.FOXHOLE_BRIDGE = "not one";
  assert.equal(bridgeInUse(), B, "one that isn't a link: not taken");
  delete process.env.FOXHOLE_BRIDGE;
  useBridge(null);
  assert.equal(bridgeInUse(), null, "turned off");
}

// ── a hub proxy through the bridge (serverlist.ts tierOf 3): the Worker carries the connection to it, as to one of
// Firefox VPN's servers; TLS to the proxy by its name, inside, then a CONNECT on its own login, no pass of Mozilla's
{
  const { VpnCheckError, checkVpn, startProxy } = await import("../dist/proxy.js");
  let passAsked = 0;
  const server = { hostname: "hub-1.proxy.example", port: 49120, quarantined: false, hub: { username: "u", password: "p", place: "Netherlands" }, via: LINK };
  const conn = { server, anyServer: server, currentPass: async () => (passAsked++, Promise.reject(new Error("no account"))) };
  asked.length = hubHeads.length = 0;
  await checkVpn(conn, server, 5000);
  assert.ok(asked.includes("hub-1.proxy.example:49120"), "the bridge is asked for the hub proxy, by its name and port");
  assert.ok(hubHeads.length >= 1 && hubHeads.every((h) => /^CONNECT /.test(h) && !/Bearer/.test(h)), "the proxy gets CONNECTs on its own login, no pass");
  const handle = await startProxy(conn, "127.0.0.1", 0);
  const c = net.connect(handle.port, "127.0.0.1");
  c.on("error", () => {});
  await new Promise((r) => c.once("connect", r));
  c.write(`CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\nHost: 127.0.0.1:${echoPort}\r\n\r\n`);
  assert.match((await new Promise((r) => c.once("data", r))).toString(), /^HTTP\/1\.1 200 /, "an app's connection, through the local proxy, the bridge and the hub proxy");
  c.write("through the bridge and the hub");
  assert.equal((await new Promise((r) => c.once("data", r))).toString(), "through the bridge and the hub", "its bytes both ways");
  const ended = new Promise((r) => c.once("end", r));
  networkChanged("192.0.2.7");
  await ended; // its network left: the app's connection ends, so it connects again
  c.destroy();
  await handle.close();
  assert.equal(passAsked, 0, "no pass asked for");
  // a wrong login: refused, said as the hub's
  const wrong = { ...server, hub: { username: "u", password: "nope" } };
  await assert.rejects(checkVpn({ ...conn, server: wrong, anyServer: wrong }, wrong, 5000), (err) => err instanceof VpnCheckError && /^the hub's proxy refused it: HTTP\/1\.1 407 /.test(err.message));
  hubProxy.close();
  site.close();
}

// ── the setting: a link kept as one, anything else dropped
assert.equal(parseSettings(JSON.stringify({ bridge: " https://fox.me.workers.dev/abcdefgh/ " })).bridge, "https://fox.me.workers.dev/abcdefgh");
for (const bad of ["http://fox.me.workers.dev/abcdefgh", "x", 5, null, { url: "https://fox.me.workers.dev/abcdefgh" }]) assert.ok(!("bridge" in parseSettings(JSON.stringify({ bridge: bad }))), `not kept: ${JSON.stringify(bad)}`);

// ── its setup step by step (bridgesetup.ts): the steps' screenshots there, the code's key marked once, and the link
// from the Worker's address pasted at the end
const { BRIDGE_STEPS, BRIDGE_PLACEHOLDER, bridgeAsset, bridgeFromAddress, bridgeTemplate } = await import("../dist/bridgesetup.js");
const { existsSync: there } = await import("node:fs");
for (const st of BRIDGE_STEPS) for (const shot of st.shots) assert.ok(there(bridgeAsset(shot)), `assets/bridge/${shot}`);
assert.ok(BRIDGE_STEPS.every((st) => st.shots.length === 1 || st.shots.length === st.lines.length), "one screenshot, or one a line");
assert.equal(bridgeTemplate().split(BRIDGE_PLACEHOLDER).length, 2);
assert.equal(bridgeTemplate().replace(BRIDGE_PLACEHOLDER, "k".repeat(32)), bridgeWorker("k".repeat(32)), "shown as it's copied, but for its key");
const wk = "K".repeat(32);
assert.equal(bridgeFromAddress("photo-notes.me.workers.dev", wk), `https://photo-notes.me.workers.dev/${wk}`, "as Cloudflare shows it, no https://");
assert.equal(bridgeFromAddress(" https://photo-notes.me.workers.dev/ ", wk), `https://photo-notes.me.workers.dev/${wk}`);
assert.equal(bridgeFromAddress("https://photo-notes.me.workers.dev/other-key-0", wk), "https://photo-notes.me.workers.dev/other-key-0", "a whole link, as it is");
assert.equal(bridgeFromAddress("https://photo-notes.me.workers.dev", null), null, "no key: no link");
for (const bad of ["", "two words", "http://photo-notes.me.workers.dev", "https://photo-notes.me.workers.dev/?x=1", "https://photo-notes.me.workers.dev/a/b", "https://photo-notes.me.workers.dev/short"])
  assert.equal(bridgeFromAddress(bad, wk), null, bad);

console.log("bridge: its link, the WebSocket both ways, what's refused, its check and code, a server knocked on through it, the list and the pick, a hub proxy through it, its setup's steps all ok");
process.exit(0);
