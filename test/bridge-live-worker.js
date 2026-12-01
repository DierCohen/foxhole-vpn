// Foxhole's bridge, as a test Worker (test/bridge-live.mjs runs the tests): assets/bridge/worker.js, carrying a
// connection the same way, plus a few more places it may open and a few questions it answers, for what only Cloudflare
// itself can tell. Make it a Worker of its own, not your bridge, and delete it once the tests are done: it opens more
// than Firefox VPN's servers (only those listed below, and only for whoever has the key).
//
//   GET /KEY                   "foxhole bridge 1 test", then what Cloudflare knows of this request and of this isolate
//   GET /KEY/reach/HOST:PORT   whether this Worker can open a TCP connection there, and how quickly
//   GET /KEY/egress            the address this Worker's connections come from, and where that is
//   WS  /KEY/HOST:PORT         a connection there, carried both ways as the real bridge carries one
//   WS  /KEY/echo:7            each binary message sent back as it came: a long connection of small ones, as a call is
//
// Its first line answers Foxhole's check of a bridge (bridge.ts checkBridge), so it can stand in as your bridge too, to
// count a day's requests (test/bridge-live.mjs says how).
import { connect } from "cloudflare:sockets";

const KEY = "YOUR_KEY";

// Firefox VPN's servers, as the real bridge has them
const VPN_PORT = 2499;
const isServer = (host) => /^[a-z0-9-]{1,40}\.m1\.fastly-masque\.net$/i.test(host) || /^23\.235\.42\.(\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])$/.test(host);
// The rest it may open, and nothing else
const OPEN = new Set([
  // Mozilla: the first pass, the VPN token, the server list
  "vpn.mozilla.org:443",
  "api.accounts.firefox.com:443",
  "firefox.settings.services.mozilla.com:443",
  // GitHub: hot.json, the news, the releases and their files
  "raw.githubusercontent.com:443",
  "github.com:443",
  "objects.githubusercontent.com:443",
  "release-assets.githubusercontent.com:443",
  // big files, for the long tests: none of them on Cloudflare
  "proof.ovh.net:443",
  "fsn1-speed.hetzner.com:443",
  "nbg1-speed.hetzner.com:443",
  "hel1-speed.hetzner.com:443",
  "ash-speed.hetzner.com:443",
  // on Cloudflare, or partly: a Worker's connect() isn't let reach Cloudflare's own addresses, so these show whether
  // a mirror or npm's registry could be reached through a bridge
  "www.cloudflare.com:443",
  "registry.npmjs.org:443",
  "cdn.jsdelivr.net:443",
  "testingcf.jsdelivr.net:443",
  "raw.githack.com:443",
]);
const allowed = (host, port) => (port === VPN_PORT && isServer(host)) || OPEN.has(`${host}:${port}`);

// How far ahead of Foxhole the server's bytes may get, as the real bridge's (worker.js WINDOW)
const WINDOW = 2 * 1024 * 1024;

// This isolate: Cloudflare runs many requests in one, and its 128 MB of memory is theirs together. Made at the first
// request: a Worker's global scope may not make random numbers, and its clock reads 0 there.
let isolate = null;
let born = 0;
let served = 0; // requests this isolate has taken
let open = 0; // its connections open now
let held = 0; // of those, the server's bytes sent on that Foxhole hasn't said it has yet

const json = (o, status = 200) => new Response(JSON.stringify(o, null, 1) + "\n", { status, headers: { "content-type": "application/json" } });
const late = (ms) => new Promise((_, no) => setTimeout(() => no(new Error(`no answer in ${ms / 1000} s`)), ms));

/** `spec` ("host:port", as a path's part has it) as a host and a port; null if it isn't one. */
function target(spec) {
  let asked = "";
  try {
    asked = decodeURIComponent(spec);
  } catch {
    return null;
  }
  const at = /^(.+):(\d{1,5})$/.exec(asked);
  return at ? { host: at[1], port: Number(at[2]) } : null;
}

export default {
  async fetch(request) {
    const [, key, what = "", ...more] = new URL(request.url).pathname.split("/");
    if (KEY === "YOUR_KEY" || key !== KEY) return new Response("Not found", { status: 404 });
    isolate ??= crypto.randomUUID().slice(0, 8);
    born ||= Date.now();
    served++;
    const upgrade = request.headers.get("Upgrade")?.toLowerCase() === "websocket";
    if (!upgrade) {
      if (!what) return hello(request);
      if (what === "reach" && more.length === 1) return reach(target(more[0]));
      if (what === "egress" && !more.length) return egress();
      return new Response("Not found", { status: 404 });
    }
    if (more.length) return new Response("Not found", { status: 404 });
    const to = target(what);
    if (to?.host === "echo" && to.port === 7) return echo();
    if (!to || !allowed(to.host, to.port)) return new Response("Not a place this test Worker opens", { status: 403 });
    return carry(to.host, to.port);
  },
};

/** The check's answer: the real bridge's first line, then where Cloudflare served this from, and this isolate's state. */
function hello(request) {
  const cf = request.cf ?? {};
  const about = {
    colo: cf.colo ?? null, // Cloudflare's place that took the request: an airport's code
    country: cf.country ?? null, // where Cloudflare thinks the caller is
    asn: cf.asn ?? null,
    asOrganization: cf.asOrganization ?? null,
    isolate,
    isolateAgeS: Math.round((Date.now() - born) / 1000),
    servedHere: served,
    openHere: open,
    heldHereBytes: held,
  };
  return new Response(`foxhole bridge 1 test\n${JSON.stringify(about)}\n`);
}

/** Whether a TCP connection to `to` opens from here, and how quickly (the clock moves only as I/O does: near enough). */
async function reach(to) {
  if (!to || !allowed(to.host, to.port)) return json({ ok: false, error: "not a place this test Worker opens" }, 403);
  const t0 = Date.now();
  let socket;
  try {
    socket = connect({ hostname: to.host, port: to.port });
    const info = await Promise.race([socket.opened, late(8000)]);
    return json({ ok: true, ms: Date.now() - t0, remoteAddress: info?.remoteAddress ?? null, localAddress: info?.localAddress ?? null });
  } catch (err) {
    return json({ ok: false, ms: Date.now() - t0, error: String(err?.message ?? err) });
  } finally {
    socket?.close().catch(() => {});
  }
}

/** A plain HTTP GET over a TCP connection of this Worker's own (what its bridged connections are): the body, as text. */
async function get(hostname, port, path) {
  const socket = connect({ hostname, port });
  try {
    const writer = socket.writable.getWriter();
    await writer.write(new TextEncoder().encode(`GET ${path} HTTP/1.1\r\nHost: ${hostname}\r\nUser-Agent: foxhole-bridge-test\r\nConnection: close\r\n\r\n`));
    const reader = socket.readable.getReader();
    const parts = [];
    let size = 0;
    const read = (async () => {
      for (;;) {
        const { value, done } = await reader.read();
        if (done || !value) break;
        parts.push(value);
        if ((size += value.byteLength) > 65536) break;
      }
    })();
    read.catch(() => {}); // given up on (late), it fails as the socket's closed: nothing to say then
    await Promise.race([read, late(8000)]);
    const all = new Uint8Array(size);
    let at = 0;
    for (const p of parts) all.set(p, at), (at += p.byteLength);
    const text = new TextDecoder().decode(all);
    const end = text.indexOf("\r\n\r\n");
    if (end < 0) throw new Error("no answer's head");
    const head = text.slice(0, end);
    let body = text.slice(end + 4);
    if (/^transfer-encoding:\s*chunked/im.test(head)) body = body.replace(/^[0-9a-f]+\r\n/gim, "").replace(/\r\n/g, ""); // small bodies: their chunks' sizes taken out
    return { status: Number(/^HTTP\/1\.[01] (\d{3})/.exec(head)?.[1]), body };
  } finally {
    socket.close().catch(() => {});
  }
}

/** The address this Worker's own connections come from (Amazon's echo of it), and where that is (ip-api.com's). */
async function egress() {
  try {
    const { body } = await get("checkip.amazonaws.com", 80, "/");
    const ip = body.trim();
    let where = null;
    try {
      where = JSON.parse((await get("ip-api.com", 80, `/json/${ip}?fields=status,message,country,countryCode,regionName,city,isp,org,as`)).body);
    } catch (err) {
      where = { error: String(err?.message ?? err) };
    }
    return json({ ip, where });
  } catch (err) {
    return json({ error: String(err?.message ?? err) }, 502);
  }
}

/** Each binary message sent back as it came; a text one (how much Foxhole has taken, as the real bridge is told) not. */
function echo() {
  const [client, ours] = Object.values(new WebSocketPair());
  ours.accept();
  open++;
  let over = false;
  const end = (code = 1000) => {
    if (over) return;
    over = true;
    open--;
    try {
      ours.close(code);
    } catch {} // closed already
  };
  ours.addEventListener("message", ({ data }) => {
    if (typeof data !== "string") ours.send(data);
  });
  ours.addEventListener("close", () => end());
  ours.addEventListener("error", () => end(1011));
  return new Response(null, { status: 101, webSocket: client });
}

/** A connection to `hostname`:`port`, carried as the real bridge carries one (worker.js), counted in this isolate's. */
async function carry(hostname, port) {
  let server;
  try {
    server = connect({ hostname, port });
    await server.opened;
  } catch (err) {
    return new Response(`The server can't be reached: ${err?.message ?? err}`, { status: 502 }); // the real bridge says only the first part
  }

  const [client, ours] = Object.values(new WebSocketPair());
  ours.binaryType = "arraybuffer";
  ours.accept();
  open++;
  const writer = server.writable.getWriter();
  let given = 0; // the server's bytes sent on to Foxhole
  let taken = 0; // of them, what it says it has
  let room = null; // the server's next bytes wait for this
  let over = false;
  const end = (code = 1000) => {
    if (over) return;
    over = true;
    open--;
    held -= given - taken;
    room?.();
    writer.close().catch(() => {});
    server.close().catch(() => {});
    try {
      ours.close(code);
    } catch {} // closed already
  };
  let sent = Promise.resolve();
  ours.addEventListener("message", ({ data }) => {
    if (typeof data === "string") {
      const n = Number(data);
      if (n > taken && n <= given) (held -= n - taken), (taken = n);
      if (room && given - taken < WINDOW) room(), (room = null);
      return;
    }
    const bytes = new Uint8Array(data);
    sent = sent.then(() => writer.write(bytes)).catch(() => end(1011));
  });
  ours.addEventListener("close", () => end());
  ours.addEventListener("error", () => end(1011));
  server.readable
    .pipeTo(
      new WritableStream({
        async write(chunk) {
          if (over) return;
          ours.send(chunk);
          given += chunk.byteLength;
          held += chunk.byteLength;
          if (given - taken >= WINDOW && !over) await new Promise((go) => (room = go));
        },
      }),
    )
    .then(() => end(), () => end(1011));

  return new Response(null, { status: 101, webSocket: client });
}
