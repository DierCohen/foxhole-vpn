// node updatevpn.test.mjs: the Update button's download by Firefox VPN while it's off (controller.js downloadWays,
// #vpnForUpdate): on a computer, signed in, it's turned on for it once its way's reached, in proxy only (whole-system
// mode as it's set: the window shows it again once it's off), and off again once the download's done, the location
// picked put back; one the user's taken up meanwhile (a location picked) stays on. On already: by its proxy, nothing
// turned on or off. A connect that fails: the next way. Mozilla's account server, the server list and Guardian are
// stand-ins, the VPN's server a TLS one.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in server's own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-updatevpn-")); // userHome()
delete process.env.FOXHOLE_BRIDGE;
delete process.env.FOXHOLE_RELAY_ID;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 8000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(25);
  return ok();
};
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();

// a free port for the proxy; whole-system mode the one set (no proxyOnly); no account of Firefox's (accounts.json:
// without it, settings.json alone is an earlier version's, signed in through Firefox, which opens this computer's own)
const free = net.createServer();
await new Promise((r) => free.listen(0, "127.0.0.1", r));
const PORT = free.address().port;
await new Promise((r) => free.close(r));
const conf = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(conf, { recursive: true });
writeFileSync(join(conf, "accounts.json"), JSON.stringify({ current: null, firefox: false, own: [], lowSeen: {} }));
writeFileSync(join(conf, "settings.json"), JSON.stringify({ port: PORT }));

// Firefox VPN's server: answers each CONNECT's page
const certs = mkdtempSync(join(tmpdir(), "foxhole-gui-updatevpn-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(certs, "k.pem"), "-out", join(certs, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const server = tls.createServer({ key: readFileSync(join(certs, "k.pem")), cert: readFileSync(join(certs, "c.pem")) }, (s) => {
  s.on("error", () => {});
  s.once("data", () => {
    s.write("HTTP/1.1 200 OK\r\n\r\n");
    s.once("data", () => s.end("HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\n1.2.3.4"));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const closed = net.createServer();
await new Promise((r) => closed.listen(0, "127.0.0.1", r));
const nowhere = closed.address().port; // a server the network blocks: nothing answers there
closed.close();

// the network: the world opens (proxy.ts reach: not offline, so a failure is the VPN's)
const door = net.createServer((sock) => sock.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/digikala|aparat|^ya\.ru$|^vk\.com$|cloudflare\.com$|microsoft/.test(o.host ?? "") || o.port !== 443) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: door.address().port }, ...rest);
};
// Mozilla: its account server and the server list (Germany answers here, Japan's blocked)
globalThis.fetch = async (url) => {
  const { hostname } = new URL(url);
  if (hostname === "api.accounts.firefox.com") return Response.json({ access_token: "at", expires_in: 86400 });
  if (hostname === "firefox.settings.services.mozilla.com")
    return Response.json({ data: [
      { code: "DE", name: "Germany", cities: [{ servers: [{ hostname: "127.0.0.1", port: server.address().port }] }] },
      { code: "JP", name: "Japan", cities: [{ servers: [{ hostname: "127.0.0.1", port: nowhere }] }] },
    ] });
  return new Response("not here", { status: 503 });
};
// Guardian: a pass
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const realRequest = https.request;
https.request = (o, cb) => {
  if (o?.servername !== "vpn.mozilla.org") return realRequest(o, cb);
  const req = Object.assign(new EventEmitter(), { destroy() {} });
  req.end = () =>
    setImmediate(() => {
      const res = Object.assign(new EventEmitter(), { statusCode: 200, rawHeaders: [] });
      cb(res);
      if (o.method === "GET") res.emit("data", Buffer.from(JSON.stringify({ token: `${b64({})}.${b64({ nbf: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })}.x` })));
      res.emit("end");
    });
  return req;
};

const { Controller } = await import("./controller.js");
(await import("./dist/guardian.js")).useDirect((url, init) => fetch(url, init)); // Mozilla, directly: the fetch() stood in for above
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, connectLimit: 5000 });
c.signedIn({ uid: "u1", email: "me@example.com", sessionToken: "a".repeat(64) });
await c.reloadList();
assert.ok(await until(() => c.state().auth.stage === "ready" && c.state().countries.length > 1), "signed in, the locations in");
const vias = (ways) => ways.map((w) => w.via);
const st = () => c.state();
assert.equal(st().selected, "FASTEST", "a new install's on \"Fastest here\"");

// ── off: turned on for the download once its way's reached, in proxy only; off again once it's done ────────────────
const ways = c.downloadWays();
assert.deepEqual(vias(ways), ["vpn", "direct"], "Firefox VPN, then directly (no bridge or relay here)");
const way = ways[0];
assert.equal(typeof way.on, "function", "to turn on");
assert.equal(st().active, null, "not before its way's reached");
const proxy = await way.on();
assert.deepEqual(proxy, { host: "127.0.0.1", port: PORT }, "by the local proxy");
assert.equal(st().active, "DE", "connected, to the quickest here");
assert.equal(st().globalOn, false, "in proxy only");
assert.equal(st().wantGlobal, true, "whole-system mode still the one set");
assert.deepEqual(await way.on(), proxy, "asked again (a redirect, a resume): the same, not connected again");
assert.ok("proxy" in c.downloadWays().find((w) => w.via === "vpn"), "on now: another download goes by it as it is");
await way.off();
assert.equal(st().active, null, "off again, as it was");
assert.equal(st().selected, "FASTEST", "the location picked put back");
assert.equal(st().wantGlobal, true, "and whole-system mode the one shown");
await way.off(); // a second off: nothing
assert.equal(st().active, null);

// ── taken up by the user meanwhile (a location picked): theirs, left on ──────────────────────────────────────────
const mine = c.downloadWays()[0];
await mine.on();
assert.equal(st().active, "DE");
await c.pick("DE");
await mine.off();
assert.equal(st().active, "DE", "the user's now: stays on");
await c.disconnect();
// turned off by the user meanwhile: nothing more
const gone = c.downloadWays()[0];
await gone.on();
await c.disconnect();
await gone.off();
assert.equal(st().active, null);

// ── on already: by its proxy, nothing turned on or off ──────────────────────────────────────────────────────────
await c.connect("DE");
const on = c.downloadWays();
assert.deepEqual(vias(on), ["vpn", "direct"]);
assert.ok("proxy" in on[0] && !("on" in on[0]), "the proxy that's running");
await c.disconnect();

// ── a connect that fails (the location picked is blocked here): the next way's tried, the pick as it was ───────────
await c.pick("JP"); // picked, and blocked
assert.equal(st().active, null);
const blocked = c.downloadWays()[0];
await assert.rejects(blocked.on(), /Firefox VPN didn't connect/);
assert.equal(st().selected, "JP", "the pick as it was");
await blocked.off();

server.close();
door.close();
console.log("ok - the Update button's download by Firefox VPN while it's off: turned on for it in proxy only (whole-system mode as set), off again once done and the pick put back, left on once the user's taken it up; on already, by its proxy; a failed connect, the next way");
process.exit(0);
