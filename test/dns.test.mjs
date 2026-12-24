// Checks the DoH-over-SOCKS forwarder: a DNS query in (UDP and TCP) comes back
// as the DoH server's answer, carried through a fake SOCKS proxy. No real tunnel.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // self-signed localhost cert

import net from "node:net";
import tls from "node:tls";
import dgram from "node:dgram";
import assert from "node:assert";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { startDnsForwarder, withFastlyFallback } from "../dist/dns.js";
import { useBlocker } from "../dist/blocker.js";

setTimeout(() => {
  console.error("FAIL - timed out");
  process.exit(1);
}, 15000).unref();

// withFastlyFallback: Mozilla's hosts on Fastly's 146.75 (dropped in Iran) get its 151.101 anycast after, and one on
// 151.101 (vpn.mozilla.org's only one) the other three; others don't
const fallback = withFastlyFallback((host, opts, cb) => cb(null, [{ address: host === "elsewhere.com" ? "146.75.1.5" : host === "vpn.mozilla.org" ? "151.101.1.91" : "146.75.117.91", family: 4 }]));
const ask = (host, opts) => new Promise((r) => fallback(host, opts, (err, address, family) => r(family ? [address, family] : address)));
assert.deepEqual((await ask("api.accounts.firefox.com", { all: true })).map((a) => a.address), ["146.75.117.91", "151.101.1.91", "151.101.65.91", "151.101.129.91", "151.101.193.91"]);
assert.deepEqual(await ask("api.accounts.firefox.com", {}), ["146.75.117.91", 4], "one address: the answer's own");
assert.deepEqual((await ask("vpn.mozilla.org", { all: true })).map((a) => a.address), ["151.101.1.91", "151.101.65.91", "151.101.129.91", "151.101.193.91"], "its own first, each once");
assert.deepEqual((await ask("elsewhere.com", { all: true })).map((a) => a.address), ["146.75.1.5"], "not Mozilla's: as it was");

const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));
const ANSWER = Buffer.from([0xab, 0xcd, 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0]); // arbitrary DNS-ish bytes

const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-vpn-dns-"));
const key = path.join(dir, "k.pem");
const cert = path.join(dir, "c.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=cloudflare-dns.com"], { stdio: "ignore" });

// Fake DoH server: for each POST (keep-alive), reply 200 with ANSWER, under the question's ID; nothing while `mute`.
let dohRequests = 0;
let mute = false;
const questions = []; // each one's last byte, to tell them apart
const doh = tls.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (s) => {
  let buf = Buffer.alloc(0);
  s.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      const i = buf.indexOf("\r\n\r\n");
      if (i < 0) return;
      const len = Number(buf.toString("latin1", 0, i).match(/content-length:\s*(\d+)/i)[1]);
      if (buf.length < i + 4 + len) return;
      const q = buf.subarray(i + 4, i + 4 + len);
      buf = buf.subarray(i + 4 + len);
      dohRequests++;
      questions.push(q.at(-1));
      if (mute) continue;
      s.write(
        `HTTP/1.1 200 OK\r\nContent-Type: application/dns-message\r\nContent-Length: ${ANSWER.length}\r\nConnection: keep-alive\r\n\r\n`,
      );
      s.write(Buffer.concat([q.subarray(0, 2), ANSWER.subarray(2)]));
    }
  });
});
const dohPort = await listen(doh);

// Fake SOCKS5 proxy: no-auth, CONNECT (any addr) -> the fake DoH server.
let dials = 0; // connections made through it so far
const open = new Set(); // and those still there
let refuse = 0; // the next so many are closed as they ask for the server, with no answer
const socks = net.createServer((c) => {
  dials++;
  open.add(c);
  c.on("close", () => open.delete(c));
  let stage = 0;
  const onData = (d) => {
    if (stage === 0) {
      c.write(Buffer.from([0x05, 0x00]));
      stage = 1;
    } else {
      assert.equal(d[3], 0x03, "forwarder used a DOMAIN address (server-side resolve)");
      if (refuse > 0) return void (refuse--, c.destroy());
      c.removeListener("data", onData); // hand the socket to the pipe
      c.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
      const up = net.connect(dohPort, "127.0.0.1", () => {
        c.pipe(up);
        up.pipe(c);
      });
      up.on("error", () => c.destroy());
    }
  };
  c.on("data", onData);
  c.on("error", () => c.destroy());
});
const socksPort = await listen(socks);

// port 0: the forwarder picks a port free for both UDP and TCP, and says which.
const f = await startDnsForwarder({ socksHost: "127.0.0.1", socksPort, dohHost: "cloudflare-dns.com", host: "127.0.0.1", port: 0 });
const PORT = f.port;
assert.ok(PORT > 0, "picked port reported");

// UDP query -> answer.
const QUERY = Buffer.from([0xab, 0xcd, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
const udpAns = await new Promise((resolve, reject) => {
  const c = dgram.createSocket("udp4");
  c.on("message", (m) => {
    c.close();
    resolve(m);
  });
  c.on("error", reject);
  c.send(QUERY, PORT, "127.0.0.1");
});
assert.deepEqual(udpAns, ANSWER, "UDP query returns the DoH answer");

// TCP query (2-byte length prefix) -> length-prefixed answer.
const framed = (q) => Buffer.concat([Buffer.from([q.length >> 8, q.length & 0xff]), q]);
const tcpAns = await new Promise((resolve, reject) => {
  const c = net.connect(PORT, "127.0.0.1", () => c.write(framed(QUERY)));
  let buf = Buffer.alloc(0);
  c.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    if (buf.length >= 2 && buf.length >= 2 + buf.readUInt16BE(0)) {
      c.destroy();
      resolve(buf.subarray(2, 2 + buf.readUInt16BE(0)));
    }
  });
  c.on("error", reject);
});
assert.deepEqual(tcpAns, ANSWER, "TCP query returns the DoH answer");
assert.ok(dohRequests >= 2, "DoH server was reached for both queries");

// Shield: a blocked name gets NXDOMAIN at once, the DoH server not asked
useBlocker(() => ({ lists: [], rules: [{ match: "ads.example", via: "block" }] }));
const asked = dohRequests;
const blockedQ = Buffer.concat([Buffer.from([0x0b, 0x0c, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]), Buffer.from([1, 0x78, 3, 0x61, 0x64, 0x73, 7, ...Buffer.from("example"), 0, 0, 1, 0, 1])]);
const nx = await new Promise((resolve, reject) => {
  const c = dgram.createSocket("udp4");
  c.on("message", (m) => (c.close(), resolve(m)));
  c.on("error", reject);
  c.send(blockedQ, PORT, "127.0.0.1");
});
assert.equal(nx.readUInt16BE(0), 0x0b0c, "its id");
assert.equal(nx.readUInt16BE(2) & 0xf, 3, "NXDOMAIN");
assert.equal(dohRequests, asked, "DoH not asked");
useBlocker(() => ({ lists: [] }));

// A TCP client that stays connected once answered, as systemd-resolved does: close() hangs it up instead of waiting
// for it (in global mode its own close can't come, once the tun and the address both ends are on are gone).
const held = net.connect(PORT, "127.0.0.1", () => held.write(framed(QUERY)));
held.on("error", () => {});
await new Promise((r) => held.once("data", r));
const hungUp = new Promise((r) => held.once("close", r));
const closed = await Promise.race([f.close().then(() => true), new Promise((r) => setTimeout(() => r(false), 2000))]);
assert.ok(closed, "close() doesn't wait for a TCP client that stays connected");
await hungUp;

// Connections are made before the first question, four of the eight, and it listens once `after` is done: global mode's
// tun, whose address it's on, comes up meanwhile
const until = async (what, ok) => {
  for (const end = Date.now() + 5000; !ok(); ) {
    assert.ok(Date.now() < end, `timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
};
const eight = { socksHost: "127.0.0.1", socksPort, dohHost: "cloudflare-dns.com", host: "127.0.0.1", port: 0, connections: 8 };
{
  await until("the first forwarder's connections closed", () => open.size === 0);
  dials = 0;
  let there;
  let listening = null;
  void startDnsForwarder({ ...eight, after: new Promise((r) => (there = r)) }).then((g) => (listening = g));
  await until("four connections", () => dials === 4);
  await new Promise((r) => setTimeout(r, 100));
  assert.equal(dials, 4, "the others only when they're needed");
  assert.equal(listening, null, "its address isn't there yet");
  there();
  await until("listening", () => listening);
  const c = dgram.createSocket("udp4");
  const answers = [];
  c.on("message", (m) => answers.push(m));
  for (let i = 0; i < 4; i++) c.send(QUERY, listening.port, "127.0.0.1"); // at once: whole-system mode's own check asks four
  await until("four answers", () => answers.length === 4);
  c.close();
  assert.equal(dials, 4, "answered on those, no new one waited for");
  await listening.close();
  await until("hung up", () => open.size === 0);
}
// `after` failing, or a stop while a connection's still being made: none is left open
{
  dials = 0;
  let fail;
  const failed = startDnsForwarder({ ...eight, after: new Promise((_, r) => (fail = r)) });
  await until("connecting", () => dials > 0);
  fail(new Error("no tun"));
  await assert.rejects(failed, /^Error: no tun$/, "its failure, and nothing listens");
  const g = await startDnsForwarder(eight); // done at once, its connections not yet
  await g.close();
  await until("each hung up as it comes up", () => dials === 8 && open.size === 0);
}

// A connection closed with a question on it (its network's been left: roam.ts), or before it's made: the question's asked
// again at once on a new one, not once its 10 s are out, or never
/** Asks `g` the question whose last byte is `last`, under `id`; resolves with its answer's ID. */
const askIt = (g, id, last) => new Promise((resolve, reject) => {
  const c = dgram.createSocket("udp4");
  c.on("message", (m) => (c.close(), resolve(m.readUInt16BE(0))));
  c.on("error", reject);
  c.send(Buffer.from([id >> 8, id & 0xff, ...QUERY.subarray(2, -1), last]), g.port, "127.0.0.1");
});
{
  const g = await startDnsForwarder({ ...eight, connections: 1 });
  await until("its connection", () => open.size === 1);
  mute = true;
  questions.length = 0;
  const answer = askIt(g, 7, 1);
  await until("the question's sent", () => questions.length === 1);
  mute = false;
  let t = Date.now();
  for (const c of open) c.destroy();
  assert.equal(await answer, 7);
  assert.ok(Date.now() - t < 2000, `answered at once on a new connection (${Date.now() - t} ms)`);
  assert.deepEqual(questions, [1, 1]);

  for (const c of open) c.destroy();
  await until("closed", () => open.size === 0);
  refuse = 1;
  t = Date.now();
  assert.equal(await askIt(g, 8, 1), 8);
  assert.ok(refuse === 0 && Date.now() - t < 2000, `the next connection tried at once (${Date.now() - t} ms)`);

  // With no network the system asks the same again and again: those still waiting their turn are answered with the first,
  // each under its own ID. One already sent goes again: its connection may be a dead one.
  mute = true;
  questions.length = 0;
  const answers = [askIt(g, 10, 1)];
  await until("the first sent", () => questions.length === 1);
  for (const [id, last] of [[11, 2], [12, 2], [13, 1], [14, 2], [15, 1]]) answers.push(askIt(g, id, last));
  await new Promise((r) => setTimeout(r, 200));
  mute = false;
  for (const c of open) c.destroy();
  assert.deepEqual(await Promise.all(answers), [10, 11, 12, 13, 14, 15]);
  assert.deepEqual(questions, [1, 1, 2, 1], "six asked: the one that was sent again, then each of the two waiting once");
  await g.close();
}

socks.close();
doh.close();
console.log("ok - DoH-over-SOCKS forwarder resolves UDP and TCP queries through the tunnel, and closes with a client still connected");
process.exit(0);
