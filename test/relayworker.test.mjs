// Relay through Cloudflare end to end, offline: the proxy in relay mode with the bridge's Worker as the way
// (relaymode.ts workerServe, viaWorker), a stand-in that speaks as Worker v2 does (assets/bridge/worker.js: a
// connection to any site on 80 and 443, a 502 for one on Cloudflare, and pages fetched at /fetch) and a stand-in site.
// Checks a site's own TLS end to end, one on Cloudflare opened here and fetched by the Worker, a form, a WebSocket, a
// plain-HTTP proxy request, what's dropped on the way, and the Worker refusing.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate, and Foxhole's for a site it opens
import os from "node:os";
import path from "node:path";
import { mkdtempSync, readFileSync } from "node:fs";
process.env.HOME = process.env.USERPROFILE = mkdtempSync(path.join(os.tmpdir(), "foxhole-relayworker-")); // the CA is made here
delete process.env.FOXHOLE_BRIDGE;

import assert from "node:assert/strict";
import { X509Certificate } from "node:crypto";
import { execFileSync } from "node:child_process";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";

const { startProxy } = await import("../dist/proxy.js");
const { loadCa, CA_NAME } = await import("../dist/mitm.js");
const { useYoutube } = await import("../dist/youtube.js");
loadCa(); // made before relay mode starts, as the app does
const { acceptOf } = await import("../dist/bridge.js");
const { relayStats, setDirectDial, onRelaySplit, onRelayNotice } = await import("../dist/relaymode.js");
const { useSplit } = await import("../dist/split.js");

setTimeout(() => {
  console.error("FAIL - test timed out");
  process.exit(1);
}, 30000).unref();

const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-relayworker-keys-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(path.join(dir, "k.pem")), cert: readFileSync(path.join(dir, "c.pem")) };
const SITE_CERT = new X509Certificate(keys.cert).fingerprint256;
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));

// ── the site: the same on HTTPS and plain HTTP, whatever name it's asked by
const got = []; // what it was asked: method, path, Host, headers
const site = (req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    got.push({ method: req.method, url: req.url, host: req.headers.host, headers: req.headers });
    if (req.url === "/hello") return res.writeHead(200, { "content-type": "text/plain", "alt-svc": 'h3=":443"', "set-cookie": ["a=1; Path=/", "b=2; Path=/"] }).end(`hello from ${req.headers.host}`);
    if (req.url === "/echo") return res.end(`${req.method} ${req.headers["content-type"]} ${body}`);
    if (req.url.startsWith("/youtubei/v1/player")) return res.writeHead(200, { "content-type": "application/json" }).end('{"adPlacements":[1],"videoDetails":{}}');
    // Cloudflare's bot check, as it answers a Worker: its page, whose script Cloudflare then won't give a Worker
    if (req.url.startsWith("/challenge")) return res.writeHead(403, { "cf-mitigated": "challenge", "content-type": "text/html" }).end("<title>Just a moment...</title>");
    res.writeHead(404).end("nope");
  });
};
const onUpgrade = (req, socket) => {
  socket.on("error", () => {});
  got.push({ ws: true, url: req.url, host: req.headers.host });
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(req.headers["sec-websocket-key"])}\r\n\r\n`);
  socket.on("data", (d) => socket.write(Buffer.concat([Buffer.from("site got "), d])));
};
const tlsSite = https.createServer(keys, site).on("upgrade", onUpgrade);
const tlsPort = await listen(tlsSite);
const plainSite = http.createServer(site).on("upgrade", onUpgrade);
const plainPort = await listen(plainSite);

// ── the bridge: as Worker v2 answers
const KEY = "the-key-0123456789";
const asked = []; // the connections asked for: host:port
const fetched = []; // the pages fetched at /fetch: their Foxhole-Url, and the headers that came with it
/** Where a connection's asked to: the site's port; "cloudflare": on Cloudflare, which a Worker can't open (a 502); null: not carried (a 403). */
const where = (host, port) => (port !== 443 && port !== 80 ? null : host.startsWith("cf.") ? "cloudflare" : port === 443 ? tlsPort : plainPort);
/** A site's port for a page's URL. */
const portOf = (url) => (url.protocol === "https:" ? tlsPort : plainPort);
const read = (b) => {
  let len = b[1] & 0x7f, at = 2;
  if (len === 126) (len = b.readUInt16BE(2)), (at = 4);
  else if (len === 127) (len = Number(b.readBigUInt64BE(2))), (at = 10);
  if (b.length < at + 4 + len) return null;
  const mask = b.subarray(at, at + 4);
  const data = Buffer.from(b.subarray(at + 4, at + 4 + len));
  for (let i = 0; i < len; i++) data[i] ^= mask[i & 3];
  return { op: b[0] & 0x0f, data, rest: b.subarray(at + 4 + len) };
};
const sframe = (op, data) => Buffer.concat([data.length < 126 ? Buffer.from([0x80 | op, data.length]) : Buffer.from([0x80 | op, 126, data.length >> 8, data.length & 255]), data]);
const bridge = https.createServer(keys, (req, res) => {
  const [, key, to, ...more] = req.url.split("/");
  if (key !== KEY || more.length) return void res.writeHead(404).end("Not found");
  if (to !== "fetch") return void res.end("foxhole bridge 2\n");
  const url = new URL(req.headers["foxhole-url"]);
  fetched.push({ url: url.href, headers: req.headers });
  if (url.pathname === "/refuse") return void res.writeHead(403, { "foxhole-error": "refused" }).end("Not a page this bridge fetches");
  const headers = { ...req.headers, host: url.host };
  delete headers["foxhole-url"];
  const up = (url.protocol === "https:" ? https : http).request({ host: "127.0.0.1", port: portOf(url), path: url.pathname + url.search, method: req.method, headers, servername: url.hostname }, (r) => {
    res.writeHead(r.statusCode, r.rawHeaders);
    r.pipe(res);
  });
  up.on("error", () => res.writeHead(502, { "foxhole-error": "unreachable" }).end("The site can't be reached"));
  req.pipe(up);
});
bridge.on("upgrade", (req, socket, head) => {
  socket.on("error", () => {});
  const say = (status) => socket.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`);
  const [, key, to = ""] = req.url.split("/");
  if (key !== KEY) return say("404 Not Found");
  if (to === "fetch") {
    // a site's WebSocket, fetched: its request sent on as it came, then both ways
    const url = new URL(req.headers["foxhole-url"]);
    fetched.push({ url: url.href, headers: req.headers, ws: true });
    const up = url.protocol === "https:" ? tls.connect({ host: "127.0.0.1", port: portOf(url), servername: url.hostname }) : net.connect(portOf(url), "127.0.0.1");
    up.on("error", () => socket.destroy());
    const lines = [`GET ${url.pathname}${url.search} HTTP/1.1`, `Host: ${url.host}`];
    for (let i = 0; i < req.rawHeaders.length; i += 2) if (!/^(host|foxhole-url)$/i.test(req.rawHeaders[i])) lines.push(`${req.rawHeaders[i]}: ${req.rawHeaders[i + 1]}`);
    up.write(`${lines.join("\r\n")}\r\n\r\n`);
    if (head.length) up.write(head);
    return void up.pipe(socket).pipe(up);
  }
  const at = /^(.+):(\d+)$/.exec(decodeURIComponent(to));
  asked.push(decodeURIComponent(to));
  const port = at && where(at[1].replace(/^\[|\]$/g, ""), Number(at[2]));
  if (!port) return say("403 Forbidden");
  if (port === "cloudflare") return say("502 Bad Gateway");
  const tcp = net.connect(port, "127.0.0.1");
  tcp.once("error", () => say("502 Bad Gateway"));
  tcp.once("connect", () => {
    tcp.removeAllListeners("error").on("error", () => socket.destroy());
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(req.headers["sec-websocket-key"])}\r\n\r\n`);
    let buf = Buffer.alloc(0);
    socket.on("data", (d) => {
      buf = Buffer.concat([buf, d]);
      for (let f; (f = read(buf)); buf = f.rest) {
        if (f.op === 2) tcp.write(f.data);
        else if (f.op === 8) socket.end(sframe(8, f.data)), tcp.end();
      }
    });
    tcp.on("data", (d) => {
      for (let i = 0; i < d.length; i += 60000) socket.write(sframe(2, d.subarray(i, i + 60000)));
    });
    tcp.on("end", () => socket.writable && socket.write(sframe(8, Buffer.from([0x03, 0xe8]))));
    socket.on("close", () => tcp.destroy());
  });
});
const bridgePort = await listen(bridge);
const LINK = `https://localhost:${bridgePort}/${KEY}`;

// ── the proxy, in relay mode through Cloudflare (controller.js connects so: Connection.selectRelayWorker)
const conn = { relay: null, relayWorker: LINK, server: { hostname: "localhost", ip: "127.0.0.1", port: bridgePort, quarantined: false } };
const proxy = await startProxy(conn, "127.0.0.1", 0);

/** A connection through the proxy (HTTP CONNECT) to host:port. */
const connectVia = (host, port) =>
  new Promise((resolve, reject) => {
    const s = net.connect(proxy.port, "127.0.0.1", () => s.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\n\r\n`));
    let buf = "";
    const onData = (d) => {
      buf += d.toString("latin1");
      if (!buf.includes("\r\n\r\n")) return;
      s.removeListener("data", onData);
      if (!/^HTTP\/1\.1 200/.test(buf)) return reject(new Error(buf.split("\r\n")[0]));
      resolve(s);
    };
    s.on("data", onData);
    s.on("error", reject);
  });

/** Everything a stream sends till it ends. */
const all = (s) => new Promise((resolve) => {
  const parts = [];
  s.on("data", (d) => parts.push(d));
  s.on("end", () => resolve(Buffer.concat(parts).toString()));
  s.on("close", () => resolve(Buffer.concat(parts).toString()));
  s.on("error", () => resolve(Buffer.concat(parts).toString()));
});

/** A request over HTTPS through the proxy, its connection closed after: status, headers (lower case, all of each), body, and the certificate the client saw. */
async function httpsVia(host, method, pathname, body = "", headers = {}) {
  const raw = await connectVia(host, 443);
  const t = tls.connect({ socket: raw, servername: host, ALPNProtocols: ["http/1.1"] });
  await new Promise((r, j) => t.once("secureConnect", r).once("error", j));
  const cert = t.getPeerX509Certificate();
  const extra = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join("");
  t.write(`${method} ${pathname} HTTP/1.1\r\nHost: ${host}\r\nConnection: close\r\nContent-Length: ${Buffer.byteLength(body)}\r\n${extra}\r\n${body}`);
  return { ...parse(await all(t)), cert };
}

/** An HTTP/1.1 answer's parts; a chunked body put together. */
function parse(text) {
  const end = text.indexOf("\r\n\r\n");
  const [first, ...lines] = text.slice(0, end).split("\r\n");
  const headers = {};
  for (const l of lines) {
    const i = l.indexOf(":");
    const k = l.slice(0, i).trim().toLowerCase();
    (headers[k] ??= []).push(l.slice(i + 1).trim());
  }
  let body = text.slice(end + 4);
  if (headers["transfer-encoding"]?.[0] === "chunked") {
    let out = "";
    for (let at = 0; ; ) {
      const nl = body.indexOf("\r\n", at);
      const n = parseInt(body.slice(at, nl), 16);
      if (!n) break;
      out += body.slice(nl + 2, nl + 2 + n);
      at = nl + 2 + n + 2;
    }
    body = out;
  }
  return { status: Number(first.split(" ")[1]), headers, body };
}

// 1. a site anywhere else: through the Worker as a connection, its own TLS end to end (no certificate of Foxhole's)
let r = await httpsVia("site.example", "GET", "/hello");
assert.equal(r.status, 200);
assert.equal(r.body, "hello from site.example");
assert.equal(r.cert.fingerprint256, SITE_CERT, "the site's own certificate: Foxhole didn't open it");
assert.ok(r.headers["alt-svc"], "its answer as it gave it: untouched");
assert.deepEqual(asked, ["site.example:443"], "the Worker was asked for it as a connection");
assert.equal(fetched.length, 0, "and fetched nothing");

// 2. on port 80, the same: a connection, the request as the browser sent it
{
  const s = await connectVia("plain.example", 80);
  s.write("GET /hello HTTP/1.1\r\nHost: plain.example\r\nConnection: close\r\n\r\n");
  const p = parse(await all(s));
  assert.equal(p.body, "hello from plain.example");
  assert.equal(asked.at(-1), "plain.example:80");
}

// 3. a site on Cloudflare: the Worker can't open it (502), so Foxhole opens it and the Worker fetches each request
r = await httpsVia("cf.example", "GET", "/hello", "", { "Proxy-Connection": "keep-alive", "Accept-Encoding": "gzip" });
assert.equal(r.status, 200);
assert.equal(r.body, "hello from cf.example");
assert.notEqual(r.cert.fingerprint256, SITE_CERT, "Foxhole's own certificate: it opened the page");
assert.ok(r.cert.checkHost("cf.example"), "made for the site");
assert.equal(asked.at(-1), "cf.example:443", "tried as a connection first");
assert.equal(fetched.at(-1).url, "https://cf.example/hello", "then fetched by the Worker");
assert.equal(fetched.at(-1).headers["accept-encoding"], "gzip", "the browser's own headers sent on");
assert.equal(fetched.at(-1).headers["proxy-connection"], undefined, "not the proxy's");
assert.equal(got.at(-1).host, "cf.example", "the site was asked by its name");
assert.equal(r.headers["alt-svc"], undefined, "no HTTP/3 offered: it's UDP, which doesn't go");
assert.deepEqual(r.headers["set-cookie"], ["a=1; Path=/", "b=2; Path=/"], "both cookies, as the site set them");
assert.equal(relayStats.fetched, 1);

// 4. again: straight to the Worker's fetch, no connection tried
const tries = asked.length;
r = await httpsVia("cf.example", "POST", "/echo", "q=fox&n=42", { "Content-Type": "application/x-www-form-urlencoded" });
assert.equal(r.body, "POST application/x-www-form-urlencoded q=fox&n=42", "a form, its body as it was");
assert.equal(asked.length, tries, "the Worker isn't asked for a connection to it again");
assert.equal(fetched.at(-1).url, "https://cf.example/echo");

// 5. what the Worker won't fetch: Foxhole's own page says so
r = await httpsVia("cf.example", "GET", "/refuse");
assert.equal(r.status, 403);
assert.match(r.body, /won't fetch cf\.example/);

// 6. a WebSocket on a site on Cloudflare, through the Worker's fetch
{
  const raw = await connectVia("cf.example", 443);
  const t = tls.connect({ socket: raw, servername: "cf.example", ALPNProtocols: ["http/1.1"] });
  await new Promise((res, j) => t.once("secureConnect", res).once("error", j));
  const wsKey = "dGhlIHNhbXBsZSBub25jZQ==";
  t.write(`GET /live?x=1 HTTP/1.1\r\nHost: cf.example\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${wsKey}\r\nSec-WebSocket-Version: 13\r\n\r\n`);
  let buf = "";
  const said = await new Promise((resolve) => {
    t.on("data", (d) => {
      buf += d.toString("latin1");
      if (buf.includes("\r\n\r\n") && !buf.includes("site got")) {
        if (!buf.startsWith("HTTP/1.1 101")) return resolve(buf);
        if (!buf.includes("ping")) t.write("ping");
      }
      if (buf.includes("site got ping")) resolve(buf);
    });
    t.on("close", () => resolve(buf));
  });
  t.destroy();
  assert.match(said, /^HTTP\/1\.1 101/, "the site's 101, through the Worker");
  assert.ok(said.includes(acceptOf(wsKey)), "its own accept");
  assert.ok(said.includes("site got ping"), "and both ways after it");
  const ws = fetched.at(-1);
  assert.ok(ws.ws && ws.url === "https://cf.example/live?x=1", "asked of the Worker's fetch as a WebSocket");
}

// 7. a plain-HTTP proxy request (absolute URL): fetched by the Worker
{
  const p = await new Promise((resolve, reject) => {
    http.get({ host: "127.0.0.1", port: proxy.port, path: "http://plain.example/hello", headers: { host: "plain.example" } }, (res) => {
      let b = "";
      res.on("data", (d) => (b += d));
      res.on("end", () => resolve({ status: res.statusCode, body: b }));
    }).on("error", reject);
  });
  assert.equal(p.body, "hello from plain.example");
  assert.equal(fetched.at(-1).url, "http://plain.example/hello");
}

// 7b. a page on Cloudflare showing its bot check, which Cloudflare won't run for a Worker: Foxhole's page in its place,
// whose button sends the site direct, as through Google's script
{
  r = await httpsVia("cf.example", "GET", "/challenge?x=1", "", { "Sec-Fetch-Mode": "navigate" });
  assert.equal(r.status, 403);
  assert.match(r.body, /checks for bots[\s\S]*Worker can't pass[\s\S]*name="u" value="\/challenge\?x=1"[\s\S]*Open it directly[\s\S]*Firefox VPN/, "a page saying why and what to do, not a blank one");
  assert.equal(fetched.at(-1).url, "https://cf.example/challenge?x=1", "fetched by the Worker first");
  r = await httpsVia("cf.example", "GET", "/challenge");
  assert.match(r.body, /Just a moment/, "...a script's request gets the site's answer");
  let split = { default: "vpn", rules: [] };
  useSplit(() => split);
  onRelaySplit((s) => (split = s));
  const notices = [];
  onRelayNotice((m) => notices.push(m));
  const press = (from = "same-origin") =>
    httpsVia("cf.example", "POST", "/.foxhole/direct", "u=%2Fchallenge%3Fx%3D1", { "Content-Type": "application/x-www-form-urlencoded", "Sec-Fetch-Site": from });
  const before = fetched.length;
  setDirectDial(async () => null); // blocked where the user is
  const blocked = await press();
  assert.equal(blocked.status, 502);
  assert.match(blocked.body, /blocked where you are[\s\S]*Firefox VPN/);
  assert.equal(split.rules.length, 0, "...and no rule");
  setDirectDial(async () => net.connect(tlsPort, "127.0.0.1")); // the site, from the user's own connection
  assert.equal((await press("cross-site")).status, 403, "another site's page can't press it");
  const opened = await press();
  assert.equal(opened.status, 303, "it opens directly...");
  assert.deepEqual(opened.headers.location, ["https://cf.example/challenge?x=1"], "...so back to the page");
  assert.deepEqual(split.rules, [{ match: "cf.example", via: "direct" }], "the site goes direct from now on, its other names too");
  assert.ok(notices.some((m) => /cf\.example goes direct/.test(m)), "and the app says so");
  assert.equal(fetched.length, before, "the button is Foxhole's own: never sent to the Worker");
  useSplit(() => ({ default: "vpn", rules: [] }));
}

// 7c. Shield's YouTube switch, the certificate trusted: YouTube's pages opened here and their ads taken out, YouTube
// itself reached through the Worker as a connection (its own TLS, checked by Foxhole); switched off, as it is
{
  useYoutube(() => true, () => true);
  r = await httpsVia("www.youtube.com", "POST", "/youtubei/v1/player?prettyPrint=false", "{}");
  assert.equal(r.status, 200);
  assert.ok(r.cert.issuer.includes(`CN=${CA_NAME}`), "Foxhole's certificate: it opened the page");
  assert.equal(r.body, '{"no_ads":[1],"videoDetails":{}}', "the player's answer without its ads");
  assert.equal(asked.at(-1), "www.youtube.com:443", "YouTube asked of the Worker as a connection");
  assert.equal(got.at(-1).url, "/youtubei/v1/player?prettyPrint=false");
  useYoutube(() => false, () => true);
  r = await httpsVia("www.youtube.com", "POST", "/youtubei/v1/player", "{}");
  assert.equal(r.cert.fingerprint256, SITE_CERT, "switched off: YouTube's own certificate, through the Worker as it is");
  assert.equal(r.body, '{"adPlacements":[1],"videoDetails":{}}');
}

// 8. a port that isn't the web's: not asked of the Worker (it goes direct, as relay mode's rest does)
{
  const before = asked.length;
  await connectVia("site.example", 8443).then((s) => s.destroy(), () => {});
  await new Promise((res) => setTimeout(res, 300));
  assert.equal(asked.length, before, "the Worker wasn't asked for :8443");
}

await proxy.close();
for (const s of [tlsSite, plainSite, bridge]) s.close();
console.log("relayworker: OK - Relay through Cloudflare: connections as they are, sites on Cloudflare fetched, a form, a WebSocket, refusals");
process.exit(0);
