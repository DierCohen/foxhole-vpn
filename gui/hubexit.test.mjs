// node hubexit.test.mjs: "Fox Knocks Hub" has no country of its own, so once it's connected the controller asks where it
// comes out (controller.js #refreshNet: Cloudflare's trace through it, its loc=), and its row says so (`exit`): "now"
// while it's what's connected, the last time's once it isn't, nothing once the network changes. Another location's row
// has none. Mozilla's account server, the server list and Guardian are stand-ins, the VPN's server a TLS one that
// answers the trace with the country it's told (`loc`).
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

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-hubexit-")); // userHome()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 8000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(25);
  return ok();
};
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();

// a free port for the proxy, not 1080
const free = net.createServer();
await new Promise((r) => free.listen(0, "127.0.0.1", r));
const proxyPort = free.address().port;
free.close();
mkdirSync(join(process.env.HOME, ".config", "foxhole-vpn"), { recursive: true });
writeFileSync(join(process.env.HOME, ".config", "foxhole-vpn", "settings.json"), JSON.stringify({ port: proxyPort }));

// Firefox VPN's server: each CONNECT taken, and the page asked through it answered: Cloudflare's trace with `loc`, else
// ipify's IP. `traces`: the trace asked for where it comes out (not a connect's look)
const dir = mkdtempSync(join(tmpdir(), "foxhole-gui-hubexit-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
let loc = "NL";
const traces = [];
const server = tls.createServer({ key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) }, (s) => {
  s.on("error", () => {});
  s.once("data", () => {
    s.write("HTTP/1.1 200 OK\r\n\r\n");
    s.once("data", (d) => {
      const trace = String(d).includes("/cdn-cgi/trace");
      if (trace && !/^User-Agent: foxhole\r$/m.test(String(d))) traces.push(loc); // not a connect's look through it (proxy.ts checkVpn), which asks it too
      const body = trace ? `fl=1\nh=www.cloudflare.com\nip=1.2.3.4\nts=1\nloc=${loc}\n` : "1.2.3.4";
      s.end(`HTTP/1.1 200 OK\r\nContent-Length: ${body.length}\r\n\r\n${body}`);
    });
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

// the network: the world opens (proxy.ts reach: not offline)
const door = net.createServer((sock) => sock.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/digikala|aparat|^ya\.ru$|^vk\.com$|cloudflare\.com$|microsoft/.test(o.host ?? "") || o.port !== 443) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: door.address().port }, ...rest);
};
// Mozilla: its account server and the server list: Fox Knocks Hub, and Germany and the Netherlands, each on the stand-in
const at = [{ servers: [{ hostname: "127.0.0.1", port: server.address().port }] }];
const list = { data: [{ code: "HUB", name: "Fox Knocks Hub", cities: at }, { code: "DE", name: "Germany", cities: at }, { code: "NL", name: "Netherlands", cities: at }] };
globalThis.fetch = async (url) => {
  const { hostname } = new URL(url);
  if (hostname === "api.accounts.firefox.com") return Response.json({ access_token: "at", expires_in: 86400 });
  if (hostname === "firefox.settings.services.mozilla.com") return Response.json(list);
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
// a phone's network (main.mjs): its Wi-Fi's name, which changes (`wifi`)
let wifi = "Home";
const android = {
  network: async () => `Wi-Fi · ${wifi}`,
  netPaused: () => false, // Settings → On this network: no rules here
  globalSession: () => ({ async start() {}, async stop() {}, onExit() {}, onNetworkChange() {}, async addServer() {}, verifyExitIp: async () => "1.2.3.4" }),
};
const { Controller } = await import("./controller.js");
(await import("./dist/guardian.js")).useDirect((url, init) => fetch(url, init)); // Mozilla, directly: the fetch() stood in for above
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, android, connectLimit: 5000 });
const { logLines } = await import("./dist/log.js");
c.signedIn({ uid: "u1", email: "me@example.com", sessionToken: "a".repeat(64) });
assert.ok(await until(() => c.state().auth.stage === "ready"), "signed in");
await c.start(); // its look at the network every 5 seconds: another one's seen
assert.ok(await until(() => c.state().countries.length > 0), "the list");
const row = (code) => c.state().countries.find((x) => x.code === code);
const text = () => c.state().message?.text ?? "";
assert.equal(row("HUB").exit, null, "not known before it's connected");
assert.ok(!("exit" in row("DE")), "a country's row has none");

// connected: where it comes out, from the trace through it
await c.connect("HUB");
assert.equal(c.state().active, "HUB", text());
assert.ok(await until(() => row("HUB").exit !== null), "where it comes out, heard");
assert.deepEqual(row("HUB").exit, { code: "NL", name: "Netherlands", now: true }, "the Netherlands, now");
assert.equal(c.state().ip, "1.2.3.4", "the trace's IP is the one shown");
assert.ok(traces.length >= 1, "asked of Cloudflare's trace, through the VPN");
assert.ok(logLines.some((l) => l.endsWith("Fox Knocks Hub comes out in NL")), "in the log");

// disconnected: the last time's
await c.disconnect();
assert.equal(c.state().active, null);
assert.deepEqual(row("HUB").exit, { code: "NL", name: "Netherlands", now: false }, "the last time's");

// another location: Fox Knocks Hub's row keeps the last time's, that location's has none; nothing asked of the trace
const asked = traces.length;
await c.connect("DE");
assert.equal(c.state().active, "DE", text());
assert.ok(await until(() => c.state().ip !== null && !c.state().ipChecking), "its IP, from ipify");
assert.deepEqual(row("HUB").exit, { code: "NL", name: "Netherlands", now: false });
assert.ok(!("exit" in row("DE")));
assert.equal(traces.length, asked, "ipify asked, not the trace");

// Fox Knocks Hub again, where Cloudflare doesn't say (XX): what was heard stays the last time's (no hub proxy to say)
loc = "XX";
await c.connect("HUB");
assert.equal(c.state().active, "HUB", text());
assert.ok(await until(() => traces.length > asked && !c.state().ipChecking), "asked again");
assert.deepEqual(row("HUB").exit, { code: "NL", name: "Netherlands", now: false }, "not said: the last time's stays");
// where it comes out changes (Fastly's nearest place, another time): now that one
loc = "BE";
await c.disconnect();
await c.connect("HUB");
assert.ok(await until(() => row("HUB").exit?.now === true), "heard again");
assert.equal(row("HUB").exit.code, "BE");
assert.ok(row("HUB").exit.name.length > 2, `named (${row("HUB").exit.name}): ICU's, as Belgium isn't on the list`);

// another network: what was heard of the last one's put away, and asked again while it's connected
await c.disconnect();
wifi = "Cafe";
assert.ok(await until(() => row("HUB").exit === null, 8000), "another network: not known");
loc = "NL";
await c.connect("HUB");
assert.ok(await until(() => row("HUB").exit?.now === true), "heard on this one");
assert.equal(row("HUB").exit.code, "NL");
await c.disconnect();

console.log("ok - Fox Knocks Hub's exit: where it comes out asked through it once it's connected (Cloudflare's trace), its row's now, the last time's once it isn't, the same where the trace doesn't say, another time's, none on another network; another location's row has none and asks ipify");
process.exit(0);
