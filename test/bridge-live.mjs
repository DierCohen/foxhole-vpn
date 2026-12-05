// node test/bridge-live.mjs: the bridge (src/bridge.ts) on Cloudflare itself, for what a stand-in can't tell
// (test/bridge.test.mjs has the rest): whether Mozilla takes a Worker's address, whether a long connection outlasts the
// free plan's 10 ms of CPU, and whether many at once outgrow its 128 MB. Through a test Worker of your own
// (test/bridge-live-worker.js): a Worker of its own, not your bridge, deleted once the tests are done. Not in npm test.
//
//   node test/bridge-live.mjs worker > worker.js    the test Worker's code, a key made for it put in; the steps on stderr
//   node test/bridge-live.mjs <link> [test…]        the tests named, else the quick ones; "all" for every one
//
// Quick (a few dozen of the Worker's requests, a few hundred KB):
//   hello     the Worker answers, and from which of Cloudflare's places
//   reach     where the Worker can open a connection: Mozilla's hosts, GitHub's, Firefox VPN's servers, a few on Cloudflare
//   egress    the address the Worker's connections come from, and its country: what Mozilla judges a region by
//   vpn       a TLS handshake with Firefox VPN's servers through it (their certificate checked), and directly
//   mozilla   Mozilla's hosts and GitHub's through it, and directly: is a Worker's address refused (451, 406)?
//             --account: then a real VPN token, a pass and a page through Firefox VPN, through the bridge alone, with
//             the account signed in to Foxhole here (npm run build first). The token lives an hour and is destroyed after.
// Long, run only when named, on this line's data:
//   download  one big file through it, till --mb (1000) or it's cut: the free plan's CPU time
//   call      a call's small messages both ways, 50 a second, for --minutes (30) or till it's cut
//   parallel  --n (8,16,32) downloads at once, each paused 30 s so the Worker holds up to 2 MB of it: its memory
//             (about 50 MB, plus 2 MB for each connection, a round)
//
// Two more, by hand. A day's requests: keep the test Worker as Foxhole's bridge (foxhole bridge <link>), use a location
// that answers only through it (Locations says "bridge"), and the next day read Workers & Pages → the Worker → Metrics →
// Requests. Another network: run the quick tests on a phone's hotspot (MCI, Irancell).
//
// <link>: https://<the worker's name>.<yours>.workers.dev/<its key>. It's a secret: only its host is printed.
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { Duplex } from "node:stream";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const REPO = "Diercohen/foxhole-vpn";
const FIREFOX_CLIENT_ID = "5882386c6d801776"; // auth.ts: Firefox's, whose VPN tokens Guardian takes
const VPN_SERVER = "p.m1.fastly-masque.net"; // serverlist.ts CATCH_ALL: the "Fox Knocks Hub" location's own server
const UA = "foxhole-bridge-live";

// ── What's asked ─────────────────────────────────────────────────────────────────────────────────────────────────────

const argv = process.argv.slice(2);
const VALUED = new Set(["--mb", "--minutes", "--n"]);
const opt = {};
const words = [];
for (let i = 0; i < argv.length; i++) {
  if (VALUED.has(argv[i])) opt[argv[i].slice(2)] = argv[++i];
  else if (argv[i].startsWith("--")) opt[argv[i].slice(2)] = true;
  else words.push(argv[i]);
}

if (words[0] === "worker") {
  const key = randomBytes(24).toString("base64url");
  const code = readFileSync(new URL("./bridge-live-worker.js", import.meta.url), "utf8");
  if (!code.includes('const KEY = "YOUR_KEY";')) throw new Error("the test Worker's code has no place for its key");
  process.stdout.write(code.replace('const KEY = "YOUR_KEY";', `const KEY = ${JSON.stringify(key)};`));
  console.error(
    [
      "",
      "The test Worker's code is above (node test/bridge-live.mjs worker > worker.js keeps it in a file).",
      "Make it a Worker of its own, not your bridge, and delete it once the tests are done: it opens more than",
      "Firefox VPN's servers (only the places listed in it, and only for whoever has its link).",
      "1. dash.cloudflare.com → Workers & Pages → Create → Start with Hello World → name it (bridge-test) → Deploy",
      "2. Edit code: paste this over what's there → Deploy",
      `3. node test/bridge-live.mjs https://<its name>.<yours>.workers.dev/${key}`,
    ].join("\n"),
  );
  process.exit(0);
}

const QUICK = ["hello", "reach", "egress", "vpn", "mozilla"];
const LONG = ["download", "call", "parallel"];
/** `text` as a bridge's link (bridge.ts parseBridge): https://name/key, nothing after; null if it isn't one. */
function parseLink(text) {
  try {
    const u = new URL(String(text).trim());
    const key = u.pathname.replace(/^\/+|\/+$/g, "");
    return u.protocol === "https:" && u.hostname && /^[A-Za-z0-9_-]{8,128}$/.test(key) ? `https://${u.host}/${key}` : null;
  } catch {
    return null;
  }
}
const link = parseLink(words[0]);
const asked = words.slice(1);
const unknown = asked.filter((w) => ![...QUICK, ...LONG, "all"].includes(w));
if (!link || unknown.length) {
  console.error(
    [
      !link ? (words[0] ? "That isn't a Worker's link: https://<its name>.<yours>.workers.dev/<its key>" : "") : `No such test: ${unknown.join(", ")}`,
      "  node test/bridge-live.mjs worker > worker.js",
      `  node test/bridge-live.mjs <link> [${[...QUICK, ...LONG, "all"].join("|")}…] [--account] [--mb N] [--minutes N] [--n 8,16,32]`,
    ]
      .filter(Boolean)
      .join("\n"),
  );
  process.exit(2);
}
const tests = asked.length ? [...QUICK, ...LONG].filter((t) => asked.includes(t) || asked.includes("all")) : QUICK;

// ── What's said ──────────────────────────────────────────────────────────────────────────────────────────────────────

const found = []; // what the tests found, said again at the end
const good = (text) => console.log(`ok   ${text}`);
const bad = (text) => console.log(`FAIL ${text}`);
const note = (text) => console.log(`     ${text}`);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const mb = (n) => `${(n / 1e6).toFixed(n < 1e7 ? 1 : 0)} MB`;
const secs = (ms) => `${Math.round(ms / 1000)} s`;
const mins = (ms) => `${(ms / 60_000).toFixed(1)} min`;
const rate = (bytes, ms) => `${(bytes / 1e6 / Math.max(ms / 1000, 0.001)).toFixed(1)} MB/s`;
const pct = (list, p) => (list.length ? Math.round([...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor((list.length * p) / 100))]) : "—");

// ── A connection through the Worker ──────────────────────────────────────────────────────────────────────────────────
// As bridge.ts's BridgeSocket makes one (a WebSocket; binary frames the connection's bytes; a text one, every 256 KB,
// how much has been taken), and noting how it ended: the Worker's close frame and its code, or a cut with no word.

const GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"; // RFC 6455 §1.3
const acceptOf = (key) => createHash("sha1").update(key + GUID).digest("base64");
const TAKEN_EVERY = 256 * 1024; // bridge.ts: how often the Worker's told how much has been taken
const PING_MS = 40_000; // bridge.ts: Cloudflare ends a connection silent for 100 s

/** A client's WebSocket frame: whole, masked. `op`: 1 text, 2 binary, 8 close, 9 ping, 10 pong. (bridge.ts frame) */
function frame(op, data) {
  const n = data.length;
  const head = n < 126 ? 2 : n < 65536 ? 4 : 10;
  const out = Buffer.allocUnsafe(head + 4 + n);
  out[0] = 0x80 | op;
  if (n < 126) out[1] = 0x80 | n;
  else if (n < 65536) (out[1] = 0x80 | 126), out.writeUInt16BE(n, 2);
  else (out[1] = 0x80 | 127), out.writeBigUInt64BE(BigInt(n), 2);
  const mask = randomBytes(4);
  mask.copy(out, head);
  for (let i = 0, p = head + 4; i < n; i++, p++) out[p] = data[i] ^ mask[i & 3];
  return out;
}

class Pipe extends Duplex {
  /** How it ended, once it has: { by: "close", code, reason } (the Worker's close frame), { by: "cut" } (its connection closed with no close frame) or { by: "error", message }; `after`: ms since it opened, `when`: the time. */
  ended = null;
  bytesIn = 0;
  #tcp;
  #accept;
  #ack;
  #since = Date.now();
  #open = false;
  #refused = null; // a status other than 101, and the body that came with it
  #in = Buffer.alloc(0);
  #left = 0; // of the data frame being read, the bytes still to come
  #waiting = null; // a write made before it opened
  #closing = false;
  #eof = false;
  #said = 0; // of bytesIn, what the Worker has been told of
  #ping;

  /** To `to` ("host:port") through the Worker at `link`. `ack`: tell it how much has been taken, as Foxhole does. */
  constructor(link, to, { ack = true } = {}) {
    super();
    const url = new URL(link);
    const key = randomBytes(16).toString("base64");
    this.#accept = acceptOf(key);
    this.#ack = ack;
    this.#tcp = tls.connect({ host: url.hostname, port: Number(url.port) || 443, ...sni(url.hostname), ALPNProtocols: ["http/1.1"] });
    this.#tcp.once("secureConnect", () =>
      this.#tcp.write(
        `GET ${url.pathname.replace(/\/+$/, "")}/${encodeURIComponent(to)} HTTP/1.1\r\nHost: ${url.host}\r\nUser-Agent: ${UA}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: ${key}\r\nSec-WebSocket-Version: 13\r\n\r\n`,
      ),
    );
    this.#tcp.on("data", (d) => this.#data(d));
    this.#tcp.on("error", (err) => this.#fail(err));
    this.#tcp.on("close", () => {
      if (this.#refused) return this.#refuse();
      if (!this.#open) return this.#fail(new Error("the Worker closed the connection before it answered"));
      this.#over({ by: "cut" });
    });
  }

  #mark(how) {
    if (!this.ended) this.ended = { ...how, after: Date.now() - this.#since, when: Date.now() };
    clearInterval(this.#ping);
  }

  /** The far end's done: what's come is all there is. */
  #over(how) {
    this.#mark(how);
    if (!this.#eof && !this.destroyed) (this.#eof = true), this.push(null);
  }

  #fail(err) {
    if (this.#open) this.#mark({ by: "error", message: err.code ?? err.message });
    this.destroy(err);
  }

  /** A status other than 101: what the Worker (or Cloudflare in front of it: 1027, the day's requests spent) said. */
  #refuse() {
    if (this.destroyed || !this.#refused) return;
    const { status, body } = this.#refused;
    const text = body
      .toString("utf8")
      .replace(/<[^>]*>/g, " ")
      .split(/\r?\n/)
      .filter((l) => !/^[0-9a-f]+$/i.test(l.trim())) // a chunked body's sizes
      .join(" ")
      .replace(/\s+/g, " ")
      .trim()
      .slice(0, 300);
    this.destroy(Object.assign(new Error(`the Worker answered ${status || "something else"}${text ? `: ${text}` : ""}`), { status }));
  }

  #data(d) {
    if (this.#refused) return void (this.#refused.body.length < 4096 && (this.#refused.body = Buffer.concat([this.#refused.body, d])));
    this.#in = this.#in.length ? Buffer.concat([this.#in, d]) : d;
    if (!this.#open) {
      const end = this.#in.indexOf("\r\n\r\n");
      if (end < 0) return void (this.#in.length > 16384 && this.#fail(new Error("the Worker's answer isn't one")));
      const head = this.#in.toString("latin1", 0, end).split("\r\n");
      const rest = this.#in.subarray(end + 4);
      this.#in = Buffer.alloc(0);
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(head[0])?.[1]);
      if (status !== 101) {
        this.#refused = { status, body: rest };
        setTimeout(() => this.#refuse(), 800).unref(); // the rest of its body, if it's on its way
        return;
      }
      const accept = head.map((h) => /^sec-websocket-accept:\s*(\S+)/i.exec(h)?.[1]).find(Boolean);
      if (accept !== this.#accept) return void this.#fail(new Error("the Worker's answer isn't a WebSocket's"));
      this.#open = true;
      this.#since = Date.now();
      this.#ping = setInterval(() => !this.#closing && this.#tcp.writable && this.#tcp.write(frame(9, Buffer.alloc(0))), PING_MS);
      this.#ping.unref();
      this.emit("connect");
      this.#waiting?.();
      this.#waiting = null;
      this.#in = rest;
    }
    while (!this.destroyed && !this.#eof) {
      if (this.#left > 0) {
        if (!this.#in.length) return;
        const take = this.#in.subarray(0, this.#left);
        this.#left -= take.length;
        this.#in = this.#in.subarray(take.length);
        this.bytesIn += take.length;
        if (!this.push(take)) this.#tcp.pause(); // the reader's behind: nothing more off the line till it asks
        if (this.#ack && this.bytesIn - this.#said >= TAKEN_EVERY && !this.#closing && this.#tcp.writable) {
          this.#said = this.bytesIn;
          this.#tcp.write(frame(1, Buffer.from(String(this.bytesIn))));
        }
        continue;
      }
      if (this.#in.length < 2) return;
      const op = this.#in[0] & 0x0f;
      let len = this.#in[1] & 0x7f;
      let at = 2;
      if (len === 126) {
        if (this.#in.length < 4) return;
        (len = this.#in.readUInt16BE(2)), (at = 4);
      } else if (len === 127) {
        if (this.#in.length < 10) return;
        (len = Number(this.#in.readBigUInt64BE(2))), (at = 10);
      }
      if (this.#in[1] & 0x80) return void this.#fail(new Error("the Worker sent a masked frame"));
      if (op < 8) {
        this.#in = this.#in.subarray(at);
        this.#left = len;
        continue;
      }
      if (this.#in.length < at + len) return;
      const body = this.#in.subarray(at, at + len);
      this.#in = this.#in.subarray(at + len);
      if (op === 9) this.#tcp.writable && this.#tcp.write(frame(10, Buffer.from(body)));
      else if (op === 8) {
        this.#over({ by: "close", code: body.length >= 2 ? body.readUInt16BE(0) : null, reason: body.subarray(2).toString("utf8") });
        this.#close();
      }
    }
  }

  #close(done) {
    if (this.#closing || !this.#tcp.writable) return void done?.();
    this.#closing = true;
    this.#tcp.end(frame(8, Buffer.from([0x03, 0xe8])), done);
  }

  _read() {
    this.#tcp.resume();
  }

  _write(chunk, enc, done) {
    if (!this.#open) return void (this.#waiting = () => this._write(chunk, enc, done));
    if (this.#closing || !this.#tcp.writable) return done(new Error("the Worker's connection has ended"));
    this.#tcp.write(frame(2, chunk), done);
  }

  _final(done) {
    this.#close(() => done());
  }

  _destroy(err, done) {
    clearInterval(this.#ping);
    this.#tcp.destroy();
    done(err);
  }
}

/** A Pipe once the Worker has the other end (its 101), within `ms`; rejects with why not. */
function openPipe(to, ms = 15_000, opts) {
  return new Promise((resolve, reject) => {
    const p = new Pipe(link, to, opts);
    const timer = setTimeout(() => p.destroy(new Error(`the Worker didn't open it in ${ms / 1000} s`)), ms);
    const fail = (err) => (clearTimeout(timer), reject(err));
    p.once("error", fail);
    p.once("connect", () => {
      clearTimeout(timer);
      p.removeListener("error", fail);
      p.on("error", () => {}); // from now on, `ended` says it
      resolve(p);
    });
  });
}

/** How `p` ended, in words. */
function endedSay(p) {
  const e = p?.ended;
  if (!e) return "it ended, why isn't known";
  if (e.by === "close") return `the Worker closed it (close code ${e.code ?? "none"}${e.reason ? `: ${e.reason}` : ""})`;
  if (e.by === "cut") return "its connection was cut, with no close frame";
  return `an error: ${e.message}`;
}

/** TLS on `socket` (TLS of its own: `{ socket, tlsMs }` once it's up), the certificate checked for `servername`. */
function handshake(socket, ms, onFail = () => {}) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => socket.destroy(new Error(`no answer in ${ms / 1000} s`)), ms);
    const fail = (err) => (clearTimeout(timer), onFail(), reject(err));
    socket.once("error", fail);
    socket.once("secureConnect", () => {
      clearTimeout(timer);
      socket.removeListener("error", fail);
      socket.on("error", () => {}); // from now on, the request on it says it
      resolve({ socket, tlsMs: Date.now() - t0 });
    });
  });
}
/** TLS's options for the name it's checked against: an address is sent no SNI (RFC 6066), its certificate checked for it. */
const sni = (name) => (net.isIP(name) ? { host: name } : { servername: name });
/** TLS inside `raw` (a pipe, or a tunnel inside one). */
const tlsOver = (raw, servername, ms = 15_000) => handshake(tls.connect({ socket: raw, ...sni(servername), ALPNProtocols: ["http/1.1"] }), ms, () => raw.destroy());
/** TLS straight to `host`:`port` from here, as without a bridge. */
const tlsDirect = (host, port = 443, servername = host, ms = 10_000) => handshake(tls.connect({ ...sni(servername), host, port, ALPNProtocols: ["http/1.1"] }), ms);
/** TLS to `host`:`port` through the bridge: its pipe opened (the Worker has the server), then TLS inside it. */
async function through(host, port = 443, servername = host, ms = 15_000) {
  const t0 = Date.now();
  const pipe = await openPipe(`${host}:${port}`, ms);
  const openMs = Date.now() - t0;
  const { socket, tlsMs } = await tlsOver(pipe, servername, ms);
  return { socket, pipe, openMs, tlsMs };
}

/** An HTTP/1.1 request on `socket` (TLS already up): its answer, the body as text; with `stream`, the response to read. */
function httpOn(socket, host, { method = "GET", path = "/", headers = {}, body = null, ms = 15_000, stream = false } = {}) {
  const t0 = Date.now();
  return new Promise((resolve, reject) => {
    const req = http.request(
      { createConnection: () => socket, host, method, path, headers: { host, "user-agent": UA, connection: "close", ...headers, ...(body !== null && { "content-length": Buffer.byteLength(body) }) } },
      (res) => {
        if (stream) return req.setTimeout(0), resolve({ status: res.statusCode, headers: res.headers, res, ms: Date.now() - t0 });
        const parts = [];
        let size = 0;
        res.on("data", (d) => ((size += d.length) <= 262_144 && parts.push(d)));
        res.on("end", () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts).toString("utf8"), ms: Date.now() - t0 }));
        res.on("aborted", () => reject(new Error("the answer was cut short")));
        res.on("error", reject);
      },
    );
    req.setTimeout(ms, () => req.destroy(new Error(`no answer in ${ms / 1000} s`)));
    req.on("error", reject);
    req.end(body ?? undefined);
  });
}

/** A GET of the Worker's own (its check, reach, egress): status and body. */
function getWorker(path = "", ms = 15_000) {
  return new Promise((resolve, reject) => {
    const req = https.get(`${link}${path ? `/${path}` : ""}`, { headers: { "user-agent": UA }, timeout: ms }, (res) => {
      let body = "";
      res.setEncoding("utf8");
      res.on("data", (d) => (body += d));
      res.on("end", () => resolve({ status: res.statusCode, body }));
    });
    req.on("timeout", () => req.destroy(new Error(`no answer in ${ms / 1000} s`)));
    req.on("error", reject);
  });
}

/** What the Worker's check says of its isolate as a request finds it now; null if it doesn't say. */
async function workerState() {
  try {
    const r = await getWorker();
    return JSON.parse(r.body.split("\n")[1]);
  } catch {
    return null;
  }
}

// ── The tests ────────────────────────────────────────────────────────────────────────────────────────────────────────

/** The Worker answers its check; false where nothing after can work (no answer, not its key, not the test Worker). */
async function hello() {
  console.log("\n# hello: the Worker answers");
  let r;
  try {
    r = await getWorker();
  } catch (err) {
    bad(`the Worker doesn't answer here: ${err.code ?? err.message}`);
    found.push(`${new URL(link).hostname} doesn't answer on this network (${err.code ?? err.message})`);
    return false;
  }
  if (r.status === 404) return bad("the Worker doesn't take this key: the link's last part must be the KEY in its code"), false;
  if (r.status === 200 && /^foxhole bridge \d+\s*$/.test(r.body)) {
    good(`it answers, as a bridge itself (${r.body.trim()}), not the test Worker: it opens only Firefox VPN's servers, so the vpn test alone can run on it`);
    found.push(`${new URL(link).hostname} is a bridge (${r.body.trim()}), not the test Worker: the rest needs the test Worker`);
    return "bridge";
  }
  if (r.status !== 200 || !r.body.startsWith("foxhole bridge 1 test\n")) return bad(`it isn't the test Worker (it answered ${r.status}: ${r.body.slice(0, 120).trim()})`), false;
  const a = JSON.parse(r.body.split("\n")[1]);
  good(`it answers, from Cloudflare's ${a.colo}; it sees this computer in ${a.country}, on ${a.asOrganization ?? `AS${a.asn}`}`);
  found.push(`Cloudflare serves the Worker here from ${a.colo}`);
  return true;
}

// Where the Worker is asked to open a connection: `cf`, on Cloudflare's addresses (a Worker isn't let reach those),
// expected to fail; `maybe`, partly on Cloudflare, either way
const REACH = [
  ["vpn.mozilla.org:443", "Mozilla: the first pass"],
  ["api.accounts.firefox.com:443", "Mozilla: the VPN token"],
  ["firefox.settings.services.mozilla.com:443", "Mozilla: the server list"],
  ["raw.githubusercontent.com:443", "GitHub: hot.json, the news"],
  ["github.com:443", "GitHub: the releases"],
  ["objects.githubusercontent.com:443", "GitHub: a release's file"],
  ["release-assets.githubusercontent.com:443", "GitHub: a release's file"],
  [`${VPN_SERVER}:2499`, "Firefox VPN: the nearest place, by name"],
  ["23.235.42.6:2499", "Firefox VPN: the US's other address"],
  ["23.235.42.41:2499", "Firefox VPN: Hong Kong's"],
  ["proof.ovh.net:443", "a big file, for the long tests"],
  ["www.cloudflare.com:443", "Cloudflare's own site", "cf"],
  ["registry.npmjs.org:443", "npm: the terminal app's updates", "maybe"],
  ["cdn.jsdelivr.net:443", "a mirror of hot.json", "maybe"],
  ["testingcf.jsdelivr.net:443", "a mirror of hot.json", "cf"],
  ["raw.githack.com:443", "a mirror of hot.json", "cf"],
];

async function reach() {
  console.log("\n# reach: where the Worker can open a connection");
  const answers = new Array(REACH.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: 4 }, async () => {
      for (let i; (i = next++) < REACH.length; ) {
        const r = await getWorker(`reach/${encodeURIComponent(REACH[i][0])}`).catch((err) => ({ status: 0, body: JSON.stringify({ ok: false, error: err.message }) }));
        try {
          answers[i] = JSON.parse(r.body);
        } catch {
          answers[i] = { ok: false, error: `it answered ${r.status}` };
        }
      }
    }),
  );
  const blocked = [];
  REACH.forEach(([spec, what, on], i) => {
    const a = answers[i];
    const said = `${spec} (${what}): ${a.ok ? `opens, ${a.ms} ms` : a.error}`;
    if (on === "cf") (a.ok ? note : good)(a.ok ? `${said}: so it isn't on Cloudflare's addresses from there` : `${said}: as expected, it's on Cloudflare`);
    else if (on === "maybe") note(said);
    else (a.ok ? good : bad)(said);
    if (!a.ok && on !== "cf") blocked.push(spec);
  });
  found.push(blocked.length ? `the Worker can't open: ${blocked.join(", ")}` : "the Worker opens every one of Mozilla's, GitHub's and Firefox VPN's places asked");
}

async function egress() {
  console.log("\n# egress: where the Worker's connections come from");
  const r = await getWorker("egress").catch((err) => ({ status: 0, body: JSON.stringify({ error: err.message }) }));
  let a;
  try {
    a = JSON.parse(r.body);
  } catch {
    a = { error: `it answered ${r.status}` };
  }
  if (a.error) return bad(`it didn't say: ${a.error}`);
  const w = a.where ?? {};
  good(`its connections come from ${a.ip}${w.country ? `, in ${w.country} (${w.city ?? "?"}), ${w.org || w.isp || w.as || ""}` : w.error ? ` (where: ${w.error})` : ""}`);
  found.push(`the Worker's connections come from ${a.ip}${w.countryCode ? ` (${w.countryCode}, ${w.org || w.isp || "?"})` : ""}: Mozilla judges a region by this`);
}

async function vpn() {
  console.log("\n# vpn: Firefox VPN's servers through the bridge, their certificate checked");
  // the nearest place by its name, and two of the block's other addresses (serverlist.ts doors), each with that name
  const knocks = [
    [VPN_SERVER, "the nearest place, by name"],
    ["23.235.42.42", "the nearest place, another address"],
    ["23.235.42.6", "the US's other address"],
  ];
  let ok = 0;
  for (const [at, what] of knocks) {
    const [b, d] = await Promise.all([
      through(at, 2499, VPN_SERVER).then((c) => (c.socket.destroy(), c), (err) => ({ error: err })),
      tlsDirect(at, 2499, VPN_SERVER).then((c) => (c.socket.destroy(), c), (err) => ({ error: err })),
    ]);
    const direct = d.error ? `no answer (${d.error.code ?? d.error.message})` : `${d.tlsMs} ms`;
    if (b.error) bad(`${what} (${at}): through the bridge, ${b.error.message} · directly: ${direct}`);
    else ok++, good(`${what} (${at}): through the bridge ${b.openMs + b.tlsMs} ms (the Worker's ${b.openMs}, TLS ${b.tlsMs}) · directly: ${direct}`);
  }
  found.push(`Firefox VPN's servers answer through the bridge: ${ok} of ${knocks.length}`);
}

const errnoOf = (r) => {
  try {
    return JSON.parse(r.body).errno;
  } catch {
    return undefined;
  }
};
// Mozilla's hosts and GitHub's as Foxhole asks them, with nothing of the account's: what the answer says of the
// address it came from. `judge`: [as wanted, what it means]
const PROBES = [
  {
    host: "vpn.mozilla.org",
    what: "the first pass",
    path: "/api/v1/fpn/status",
    headers: { authorization: "Bearer foxhole-bridge-live" },
    judge: (r) => (r.status === 451 ? [false, "refuses this address's region (451)"] : [true, `answers as it does anyone (${r.status} without a sign-in)`]),
  },
  {
    host: "api.accounts.firefox.com",
    what: "the VPN token",
    method: "POST",
    path: "/v1/oauth/token",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ client_id: FIREFOX_CLIENT_ID, grant_type: "refresh_token", refresh_token: "0".repeat(64), scope: "profile" }),
    judge: (r) =>
      r.status === 406 ? [false, "turns this address away (406), as it does Google's"] : [true, `answers as it does anyone (${r.status}${errnoOf(r) ? `, errno ${errnoOf(r)}` : ""} to a made-up token)`],
  },
  {
    host: "firefox.settings.services.mozilla.com",
    what: "the server list",
    path: "/v1/buckets/main/collections/vpn-serverlist/records",
    judge: (r) => {
      let n = 0;
      try {
        n = JSON.parse(r.body).data?.length ?? 0;
      } catch {}
      return r.status === 200 ? [true, `the list, ${n} records`] : [false, `answered ${r.status}`];
    },
  },
  { host: "raw.githubusercontent.com", what: "hot.json, the news", path: `/${REPO}/main/hot.json`, judge: (r) => [r.status === 200, `answered ${r.status}`] },
  {
    host: "github.com",
    what: "the latest release",
    path: `/${REPO}/releases/latest`,
    judge: (r) => [r.status === 302, r.status === 302 ? `the latest release, ${String(r.headers.location ?? "").split("/").pop()}` : `answered ${r.status}`],
  },
];

async function mozilla() {
  console.log("\n# mozilla: Mozilla's hosts and GitHub's through the bridge, and directly from here");
  for (const p of PROBES) {
    const ask = (socket) => httpOn(socket, p.host, p);
    const [b, d] = await Promise.all([
      through(p.host).then(({ socket, openMs }) => ask(socket).then((r) => ({ ...r, ms: r.ms + openMs }))).catch((err) => ({ error: err })),
      tlsDirect(p.host).then(({ socket }) => ask(socket)).catch((err) => ({ error: err })),
    ]);
    const direct = d.error ? `no answer (${d.error.code ?? d.error.message})` : `${d.status}`;
    if (b.error) {
      bad(`${p.host} (${p.what}): through the bridge, ${b.error.message} · directly: ${direct}`);
      found.push(`${p.host} (${p.what}) doesn't answer through the bridge: ${b.error.message}`);
      continue;
    }
    const [fine, means] = p.judge(b);
    (fine ? good : bad)(`${p.host} (${p.what}): through the bridge, ${means} · ${b.ms} ms · directly: ${direct}`);
    if (p.host.endsWith("mozilla.org") || p.host.startsWith("api.accounts")) found.push(`${p.host} (${p.what}), through the bridge: ${means}`);
  }
  if (opt.account) await withAccount();
}

/** CONNECT to `host`:`port` on Firefox VPN's server (`socket`, TLS up), on `pass`: the socket, once it's a tunnel. (proxy.ts connectThrough) */
function connectThrough(socket, host, port, pass, ms = 15_000) {
  return new Promise((resolve, reject) => {
    let got = Buffer.alloc(0);
    const done = (err) => {
      clearTimeout(timer);
      socket.removeListener("data", read);
      socket.removeListener("error", done);
      err ? reject(err) : resolve(socket);
    };
    const timer = setTimeout(() => done(new Error(`no answer in ${ms / 1000} s`)), ms);
    const read = (d) => {
      got = Buffer.concat([got, d]);
      const end = got.indexOf("\r\n\r\n");
      if (end < 0) return;
      const status = Number(/^HTTP\/1\.[01] (\d{3})/.exec(got.toString("latin1", 0, end))?.[1]);
      socket.pause(); // what follows is the tunnel's, for the TLS put on it
      if (got.length > end + 4) socket.unshift(got.subarray(end + 4));
      done(status === 200 ? null : Object.assign(new Error(`Firefox VPN's server answered ${status}`), { status }));
    };
    socket.on("data", read);
    socket.once("error", done);
    socket.write(`CONNECT ${host}:${port} HTTP/1.1\r\nHost: ${host}:${port}\r\nProxy-Authorization: Bearer ${pass}\r\n\r\n`);
  });
}

/**
 * The real thing, with the account signed in to Foxhole here: a VPN token from Mozilla's account server, a pass from
 * Guardian, and a page through Firefox VPN, each through the bridge and nothing else (no relay, nothing directly), so
 * what's answered is the bridge's. Foxhole's own code makes the token (auth.ts fxaPost, through guardian.ts
 * mozillaFetch's tunnel); it lives an hour, isn't kept, and is destroyed once the page has come.
 */
async function withAccount() {
  console.log("\n# mozilla --account: a real token, pass and page, through the bridge alone");
  let mods;
  try {
    mods = await Promise.all([import("../dist/accounts.js"), import("../dist/profile.js"), import("../dist/auth.js"), import("../dist/guardian.js"), import("../dist/log.js")]);
  } catch (err) {
    return bad(`Foxhole's code isn't built here: npm run build first (${err.message})`);
  }
  const [{ loadAccounts, FIREFOX }, { findAccount }, { fxaPost, VPN_SCOPES, destroyToken }, guardian, { logLines }] = mods;
  const accounts = loadAccounts();
  let session = null;
  let refresh = null;
  let email = null;
  if (accounts.current === FIREFOX) {
    const f = findAccount();
    if (f?.signedIn) {
      email = f.email;
      try {
        session = JSON.parse(readFileSync(join(f.profileDir, "signedInUser.json"), "utf8")).accountData?.sessionToken ?? null; // as auth.ts FirefoxAuth reads it
      } catch {}
    }
  } else if (accounts.current) {
    const own = accounts.own.find((a) => a.uid === accounts.current);
    email = own?.email ?? null;
    session = own?.sessionToken ?? null;
    refresh = own?.refreshToken ?? null;
  }
  if (!session && !refresh) return bad("no account is signed in to Foxhole here (or Firefox's sign-in can't be read)");
  note(`the account in use: ${email?.replace(/^(.).*(@.*)$/, "$1…$2") ?? "?"}, by ${refresh ? "a refresh token" : "a session"}`); // its address cut short: this output is for sharing

  // Mozilla through the bridge alone
  const never = async () => {
    throw new Error("not directly: this test goes through the bridge alone");
  };
  guardian.useRelay(null);
  guardian.useDirect(never);
  guardian.useDial(never);
  guardian.useTunnel((host, port) => openPipe(`${host}:${port}`));
  const from = logLines.length;
  const why = () => logLines.slice(from).map((l) => l.replace(/^\S+\s+/, "")).join("; ");

  const scope = VPN_SCOPES.join(" ");
  const t0 = Date.now();
  const made = await fxaPost(
    "/oauth/token",
    refresh
      ? { client_id: FIREFOX_CLIENT_ID, grant_type: "refresh_token", refresh_token: refresh, scope, ttl: 3600 }
      : { client_id: FIREFOX_CLIENT_ID, grant_type: "fxa-credentials", scope, ttl: 3600 },
    session ?? undefined,
    AbortSignal.timeout(30_000),
  ).catch((err) => ({ error: err }));
  if (made.error) {
    bad(`no VPN token through the bridge: ${made.error.message}${why() ? ` (${why()})` : ""}`);
    return found.push(`a real VPN token couldn't be made through the bridge: ${made.error.message}`);
  }
  if (made.status === 406) {
    bad("api.accounts.firefox.com turned the bridge away (406), as it does Google: no VPN token through a bridge");
    return found.push("api.accounts.firefox.com turns a real token request through the bridge away (406)");
  }
  if (!made.ok || typeof made.data.access_token !== "string") {
    bad(`api.accounts.firefox.com refused the token: ${made.status} ${made.data.message ?? ""}${made.data.errno ? ` (errno ${made.data.errno})` : ""}`);
    return found.push(`a real VPN token through the bridge was refused: ${made.status} ${made.data.message ?? ""}`);
  }
  const access = made.data.access_token;
  good(`a VPN token, made through the bridge (${Date.now() - t0} ms)`);
  found.push("a real VPN token is made through the bridge");

  let step = "the pass";
  try {
    const t1 = Date.now();
    const { socket } = await through("vpn.mozilla.org");
    const r = await httpOn(socket, "vpn.mozilla.org", { path: "/api/v1/fpn/token", headers: { authorization: `Bearer ${access}` } });
    if (r.status !== 200) {
      bad(`vpn.mozilla.org gave no pass: ${r.status}${r.status === 451 ? ", this address's region refused" : ""} ${r.body.slice(0, 120).trim()}`);
      return found.push(`a real pass through the bridge was refused: ${r.status}`);
    }
    const pass = JSON.parse(r.body).token;
    const { nbf, exp } = JSON.parse(Buffer.from(pass.split(".")[1], "base64url").toString("utf8"));
    good(`a pass, got through the bridge (${Date.now() - t1} ms), good for ${exp - nbf} s`);
    found.push("a real pass is got through the bridge");

    const t2 = Date.now();
    step = "Firefox VPN's server, through the bridge";
    const { socket: vpnSocket } = await through(VPN_SERVER, 2499);
    step = "a tunnel on the pass";
    await connectThrough(vpnSocket, "api.ipify.org", 443, pass);
    step = "the page through the tunnel";
    const { socket: page } = await tlsOver(vpnSocket, "api.ipify.org");
    const ip = JSON.parse((await httpOn(page, "api.ipify.org", { path: "/?format=json" })).body).ip;
    good(`a page through Firefox VPN, through the bridge (${Date.now() - t2} ms): it exits at ${ip}`);
    found.push(`a page comes through Firefox VPN through the bridge, exiting at ${ip}`);
  } catch (err) {
    bad(`${step}: ${err.message}`);
    found.push(`${step} failed: ${err.message}`);
  } finally {
    await destroyToken(access); // through the bridge too; its failure is let be: it ends within the hour anyway
  }
}

// Big files on servers not on Cloudflare (the test Worker opens these), the first that answers taken. BRIDGE_LIVE_FILE:
// another's in their place (a stand-in's, where this script itself is tried against a local workerd)
const DOWNLOADS = process.env.BRIDGE_LIVE_FILE
  ? [process.env.BRIDGE_LIVE_FILE]
  : ["https://proof.ovh.net/files/10Gb.dat", "https://fsn1-speed.hetzner.com/10GB.bin", "https://nbg1-speed.hetzner.com/10GB.bin", "https://hel1-speed.hetzner.com/10GB.bin", "https://ash-speed.hetzner.com/10GB.bin"];
let chosen = null;

/** A download of `url` through the bridge, its answer's head come: `{ socket, pipe, res }`. */
async function startDownload(url) {
  const u = new URL(url);
  const c = await through(u.hostname, Number(u.port) || 443);
  const r = await httpOn(c.socket, u.hostname, { path: u.pathname + u.search, stream: true });
  if (r.status !== 200) {
    c.socket.destroy();
    throw new Error(`${u.hostname} answered ${r.status}`);
  }
  r.res.on("error", () => {}); // a cut is seen as `aborted`, and in the pipe's `ended`
  return { ...c, res: r.res };
}

/** A download of the first of DOWNLOADS that opens through the bridge (found once). */
async function anyDownload() {
  if (chosen) return startDownload(chosen);
  for (const url of DOWNLOADS)
    try {
      const d = await startDownload(url);
      chosen = url;
      return d;
    } catch (err) {
      note(`${new URL(url).hostname}: ${err.message}`);
    }
  throw new Error("none of the big files opens through the bridge");
}

async function download() {
  const limit = Number(opt.mb ?? 1000) * 1e6;
  console.log(`\n# download: one big file through the bridge, till ${mb(limit)} or it's cut`);
  const d = await anyDownload();
  note(`from ${new URL(chosen).hostname}`);
  const t0 = Date.now();
  let got = 0;
  let mark = { at: t0, got: 0 };
  const tick = setInterval(() => {
    const now = Date.now();
    note(`${mb(got)} in ${secs(now - t0)} (${rate(got - mark.got, now - mark.at)} lately)`);
    mark = { at: now, got };
  }, 15_000);
  const how = await new Promise((resolve) => {
    d.res.on("data", (b) => (got += b.length) >= limit && resolve("limit"));
    d.res.on("end", () => resolve("end"));
    d.res.on("aborted", () => resolve("cut"));
    d.res.on("close", () => resolve("cut")); // after an end, resolved already
  });
  clearInterval(tick);
  d.socket.destroy();
  const t = Date.now() - t0;
  const line = `${mb(got)} in ${secs(t)}, ${rate(got, t)}`;
  if (how === "cut") {
    bad(`cut after ${line}: ${endedSay(d.pipe)}`);
    found.push(`a big download through the bridge was cut after ${mb(got)}, ${secs(t)}: ${endedSay(d.pipe)}`);
  } else {
    good(`${how === "limit" ? `the whole ${mb(limit)} asked` : "the file, whole"} came through the bridge: ${line}`);
    found.push(`a big download went ${mb(got)} through the bridge without being cut (${secs(t)}, ${rate(got, t)})`);
  }
}

async function call() {
  const minutes = Number(opt.minutes ?? 30);
  console.log(`\n# call: 160-byte messages both ways, 50 a second, for ${minutes} min or till it's cut`);
  const SIZE = 160;
  const p = await openPipe("echo:7");
  const t0 = Date.now();
  let sent = 0;
  let back = 0;
  let buf = Buffer.alloc(0);
  let rtts = [];
  const send = setInterval(() => {
    if (p.ended || p.destroyed) return;
    const m = Buffer.alloc(SIZE);
    m.writeUInt32BE(sent++, 0);
    m.writeDoubleBE(performance.now(), 4);
    p.write(m);
  }, 20);
  p.on("data", (d) => {
    buf = buf.length ? Buffer.concat([buf, d]) : d;
    for (; buf.length >= SIZE; buf = buf.subarray(SIZE)) back++, rtts.push(performance.now() - buf.readDoubleBE(4));
  });
  const report = setInterval(() => {
    note(`${mins(Date.now() - t0)}: ${sent} sent, ${back} back; a round trip ${pct(rtts, 50)} ms, 95% within ${pct(rtts, 95)} ms`);
    rtts = [];
  }, 60_000);
  const how = await new Promise((resolve) => {
    const timer = setTimeout(() => resolve("done"), minutes * 60_000);
    const cut = () => (clearTimeout(timer), resolve("cut"));
    p.once("end", cut);
    p.once("close", cut);
  });
  clearInterval(send);
  clearInterval(report);
  const t = Date.now() - t0;
  if (how === "done") {
    p.end();
    good(`a call's messages for ${minutes} min: ${sent} sent, ${back} back`);
    found.push(`a call-like connection lasted the whole ${minutes} min (${sent} messages each way)`);
  } else {
    bad(`cut after ${mins(t)} (${sent} sent, ${back} back): ${endedSay(p)}`);
    found.push(`a call-like connection was cut after ${mins(t)} (${sent} messages each way): ${endedSay(p)}`);
  }
}

async function parallel() {
  const ns = String(opt.n ?? "8,16,32")
    .split(",")
    .map(Number)
    .filter((n) => n > 0);
  console.log(`\n# parallel: ${ns.join(", ")} downloads at once, each paused 30 s so the Worker holds up to 2 MB of it`);
  (await anyDownload()).socket.destroy(); // which file opens, found once
  note(`from ${new URL(chosen).hostname}`);
  for (const n of ns) {
    const opened = await Promise.allSettled(Array.from({ length: n }, () => startDownload(chosen)));
    const live = opened.filter((o) => o.status === "fulfilled").map((o) => o.value);
    const failed = opened.filter((o) => o.status === "rejected");
    if (failed.length) note(`${failed.length} of ${n} didn't open: ${failed[0].reason.message}`);
    let bytes = 0;
    for (const d of live) d.res.on("data", (b) => (bytes += b.length));
    await sleep(5000);
    for (const d of live) d.res.pause(); // nothing more read: the Worker holds what it has sent on, up to its 2 MB each
    await sleep(20_000);
    const seen = await workerState(); // the isolate a request finds now
    await sleep(10_000);
    const gone = live.filter((d) => d.pipe.ended);
    for (const d of live) d.res.resume();
    await sleep(8000);
    const after = live.filter((d) => d.pipe.ended).length - gone.length;
    for (const d of live) d.socket.destroy();
    const when = gone.map((d) => d.pipe.ended.when);
    const spread = when.length > 1 ? Math.max(...when) - Math.min(...when) : null;
    const together = spread !== null && spread < 2000 ? `, together within ${spread} ms: one isolate ended at once (its memory?)` : "";
    const isolate = seen ? ` · a request then found isolate ${seen.isolate} with ${seen.openHere} open, ${mb(seen.heldHereBytes)} held` : "";
    const line = `${n} at once: ${live.length} opened, ${mb(bytes)} read; ${gone.length} ended while paused${together}${after ? `, ${after} more after` : ""}${isolate}`;
    if (gone.length || after || failed.length) {
      bad(`${line}${gone[0] ? ` (the first: ${endedSay(gone[0].pipe)})` : ""}`);
      found.push(`${n} downloads at once through the bridge: ${gone.length + after} of ${live.length} ended${together}${gone[0] ? `: ${endedSay(gone[0].pipe)}` : ""}`);
    } else {
      good(line);
      found.push(`${n} downloads at once, each held 30 s, all lasted`);
    }
    await sleep(3000); // the Worker's side closed before the next round
  }
}

// ── Run ──────────────────────────────────────────────────────────────────────────────────────────────────────────────

console.log(`The test Worker at ${new URL(link).hostname}: ${tests.join(", ")}`);
const RUN = { hello, reach, egress, vpn, mozilla, download, call, parallel };
const state = tests.includes("hello") ? await hello() : true;
const ON_A_BRIDGE = ["vpn"]; // what a bridge's own Worker (assets/bridge/worker.js) can be tried with: it opens Firefox VPN's servers alone
if (state)
  for (const t of tests.filter((t) => t !== "hello"))
    try {
      if (state === "bridge" && !ON_A_BRIDGE.includes(t)) {
        note(`${t}: not on a bridge, only on the test Worker`);
        continue;
      }
      await RUN[t]();
    } catch (err) {
      bad(`${t}: ${err.message}`);
      found.push(`${t} didn't run: ${err.message}`);
    }
console.log("\nWhat it says:");
for (const f of found) console.log(`  - ${f}`);
process.exit(0);
