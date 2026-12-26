// node killswitch.test.mjs: when the kill switch goes on and off (controller.js), as Windscribe's firewall. By hand: at
// once, the VPN on or not, and a Disconnect leaves it. "Automatic": before a connect, still on as one fails or
// whole-system mode drops, off at Disconnect, at a connect cancelled, in Proxy only, and as Foxhole quits. "After": once
// connected. "Always on": from the pick, through a quit, at the computer's start too. One a killed Foxhole left on is
// gone on with. Relay's refused with it on by hand. The firewall's rules, whole-system mode's session and the network
// helper are stand-ins (`sys`: nothing of this computer's is touched); so are Mozilla's servers, the VPN's a TLS one.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in server's own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { EventEmitter } from "node:events";
import { tmpdir, uptime } from "node:os";
import { join } from "node:path";

if (process.platform === "win32") {
  console.log("ok - kill switch (its rules on Windows: test/killswitch.test.mjs)");
  process.exit(0);
}
process.env.HOME = mkdtempSync(join(tmpdir(), "foxhole-gui-ks-")); // userHome()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 8000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(25);
  return ok();
};
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
const free = net.createServer();
await new Promise((r) => free.listen(0, "127.0.0.1", r));
const port = free.address().port;
free.close();
const conf = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(conf, { recursive: true });
const settings = (o) => writeFileSync(join(conf, "settings.json"), JSON.stringify({ port, ...o }));
const kept = () => JSON.parse(readFileSync(join(conf, "settings.json"), "utf8")).killSwitch;
settings({});

// Firefox VPN's server, answering while `vpn`; the network opens; Mozilla's account server, list and Guardian
const dir = mkdtempSync(join(tmpdir(), "foxhole-gui-ks-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
let vpn = true;
let silent = false; // it takes a connect's look, and says nothing
let dialled = null; // the kill switch's state as the server's first reached
const server = tls.createServer({ key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) }, (s) => {
  s.on("error", () => {});
  s.once("data", () => {
    dialled ??= rules ? "on" : "off";
    if (silent) return;
    if (!vpn) return void s.end("HTTP/1.1 403 Forbidden\r\n\r\n");
    s.write("HTTP/1.1 200 OK\r\n\r\n");
    s.once("data", () => s.end("HTTP/1.1 200 OK\r\nContent-Length: 7\r\n\r\n1.2.3.4"));
  });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const door = net.createServer((sock) => sock.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/digikala|aparat|^ya\.ru$|^vk\.com$|cloudflare\.com$|microsoft/.test(o.host ?? "") || o.port !== 443) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: door.address().port }, ...rest);
};
globalThis.fetch = async (url) => {
  const { hostname } = new URL(url);
  if (hostname === "api.accounts.firefox.com") return Response.json({ access_token: "at", expires_in: 86400 });
  if (hostname === "firefox.settings.services.mozilla.com") return Response.json({ data: [{ code: "DE", name: "Germany", cities: [{ servers: [{ hostname: "127.0.0.1", port: server.address().port }] }] }] });
  return new Response("not here", { status: 503 });
};
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const realRequest = https.request;
https.request = (o, cb) => {
  if (o?.servername !== "vpn.mozilla.org") return realRequest(o, cb);
  const req = Object.assign(new EventEmitter(), { destroy() {} });
  req.end = () => setImmediate(() => {
    const res = Object.assign(new EventEmitter(), { statusCode: 200, rawHeaders: [] });
    cb(res);
    if (o.method === "GET") res.emit("data", Buffer.from(JSON.stringify({ token: `${b64({})}.${b64({ nbf: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 3600 })}.x` })));
    res.emit("end");
  });
  return req;
};

// root's: the rules that are in (null: none), and whether the network helper's in, so nothing's asked
let rules = null;
let boot = null; // Always on's at the computer's start: the app
let helper = true;
let asked = 0; // the times it had to be put in
let beside = null; // another VPN on
const priv = {
  run: async () => assert.fail("through the helper"),
  killSwitch: async (ips, lan) => void (rules = ips && { ips, lan }),
  killSwitchBoot: async (app) => void (boot = app),
};
let exit = () => {}; // whole-system mode's, ended
let refused = null; // whole-system mode doesn't come up: why
let atStart = null; // the kill switch as its session starts
const session = (o) => ({
  onExit: (cb) => void (exit = cb),
  onNetworkChange() {},
  async start() {
    atStart = rules ? "on" : "off";
    if (refused) throw new Error(refused);
    await o.firewall.pin(["198.51.100.1"]);
    await o.firewall.session(["198.51.100.1"]);
  },
  stop: () => o.firewall.sessionOver(),
  async firewallChanged() {},
  async addServer() {},
  splitChanged() {},
  verifyExitIp: async () => "1.2.3.4",
});
const sys = {
  otherVpn: async () => beside,
  isPrivileged: async () => true, // no password's asked for here: what has to be is the network helper's going in (helperFor)
  firewallPriv: async () => (helper ? priv : null),
  helperReady: async () => helper,
  helperFor: async () => (helper || asked++, (helper = true), { priv, tun2socksPath: "/x" }),
  session,
};
const { Controller } = await import("./controller.js");
(await import("./dist/guardian.js")).useDirect((url, init) => fetch(url, init)); // Mozilla, directly: the fetch() stood in for above
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, connectLimit: 5000, sys });
const ks = () => c.state().killSwitch;
const text = () => c.state().message?.text ?? "";
c.signedIn({ uid: "u1", email: "me@example.com", sessionToken: "a".repeat(64) });
assert.ok(await until(() => c.state().auth.stage === "ready"), "signed in");
await c.reloadList();
const fresh = () => ((dialled = null), (atStart = null));

// ── by hand (the default) ───────────────────────────────────────────────────────────────────────────────────────────
assert.deepEqual(ks(), { mode: "manual", lan: true, on: false, blocking: false, error: null });
await c.pick("DE");
assert.ok(c.state().globalOn, `connected: ${text()}`);
assert.equal(rules, null, "a connect doesn't turn it on");
await c.setKillSwitch(true);
assert.deepEqual([ks().on, ks().blocking], [true, false], "on, guarding the session");
await c.disconnect();
assert.deepEqual([ks().on, ks().blocking], [true, true], "Disconnect leaves it: the internet's blocked, as with Windscribe's");
assert.match(text(), /the kill switch is blocking the internet$/);
fresh();
await c.pick("DE");
assert.deepEqual([c.state().globalOn, dialled], [true, "on"], "and Foxhole connects through it");
await c.disconnect();
await c.setKillSwitch(false);
assert.deepEqual([ks().on, rules], [false, null], "off by hand: the internet's back");
await c.setKillSwitch(true);
assert.ok(ks().blocking && rules, "on with no VPN: the internet's blocked at once");
await c.setKillSwitchMode({ lan: false });
assert.equal(rules.lan, false, "the local network too, at once");
assert.deepEqual(kept(), { mode: "manual", lan: false });
await c.setKillSwitchMode({ lan: true });
assert.equal(kept(), undefined, "the defaults aren't kept");
await c.setKillSwitch(false);

// ── "Automatic" ─────────────────────────────────────────────────────────────────────────────────────────────────────
await c.setKillSwitchMode({ mode: "auto" });
assert.equal(rules, null, "nothing till a connect");
fresh();
await c.pick("DE");
assert.ok(c.state().globalOn);
assert.deepEqual([dialled, atStart], ["on", "on"], "on before the VPN's server is reached");
await c.disconnect();
assert.deepEqual([rules, ks().on], [null, false], "off at Disconnect");
// it drops: blocked, and connected again through it
await c.pick("DE");
exit(1);
assert.ok(await until(() => /the kill switch is blocking the internet$/.test(text())), text());
assert.deepEqual([c.state().globalOn, ks().blocking], [false, true]);
await c.pick("DE");
assert.deepEqual([c.state().globalOn, ks().on, ks().blocking], [true, true, false], "whole-system mode back, the block its own again");
await c.disconnect();
assert.equal(rules, null);
// a connect that fails leaves it on; the switch, or a connect that works and a Disconnect, takes it off
vpn = false;
await c.pick("DE");
assert.equal(c.state().active, null);
assert.ok(ks().blocking, "the connect failed: still blocked");
await c.setKillSwitch(false);
assert.equal(rules, null);
vpn = true;
// whole-system mode that doesn't come up, too
refused = "no tun here";
await c.pick("DE");
assert.ok(ks().blocking && /no tun here — the kill switch is blocking the internet$/.test(text()), text());
refused = null;
await c.disconnect();
assert.equal(rules, null);
// a connect cancelled is the user's own doing
silent = true;
fresh();
const picked = c.pick("DE");
assert.ok(await until(() => dialled), "on its way");
assert.equal(dialled, "on");
c.cancelConnect();
await picked;
silent = false;
assert.deepEqual([c.state().active, rules], [null, null], "cancelled: off");
// Proxy only: nothing to guard
await c.pick("DE");
await c.setMode(false);
assert.deepEqual([c.state().globalOn, rules], [false, null], "to Proxy only: off");
await c.setMode(true);
assert.deepEqual([c.state().globalOn, ks().on], [true, true], "and back");
await c.disconnect();
await c.setMode(false);
fresh();
await c.pick("DE");
assert.deepEqual([c.state().active, rules, dialled], ["DE", null, "off"], "a connect in Proxy only: not on");
await c.disconnect();
await c.setMode(true);
// another VPN on: whole-system mode won't start, so its traffic isn't cut
beside = new Error("Windscribe is on");
await c.pick("DE");
assert.equal(rules, null, "not beside another VPN");
beside = null;
await c.disconnect();
// no network helper yet: nothing's asked before the connect; it's on once whole-system mode's been allowed, before that starts
helper = false;
fresh();
await c.pick("DE");
assert.deepEqual([c.state().globalOn, dialled, atStart, asked], [true, "off", "on", 1], text());
await c.disconnect();
assert.equal(rules, null);
// "After": once connected
await c.setKillSwitchMode({ when: "after" });
assert.deepEqual(kept(), { mode: "auto", when: "after" });
fresh();
await c.pick("DE");
assert.deepEqual([dialled, atStart, ks().on], ["off", "off", true]);
await c.disconnect();
assert.equal(rules, null);
vpn = false;
await c.pick("DE");
assert.equal(rules, null, "a connect that fails: never on");
vpn = true;
await c.disconnect();

// ── "Always on" ─────────────────────────────────────────────────────────────────────────────────────────────────────
helper = false;
await c.setKillSwitchMode({ mode: "always" });
assert.deepEqual([ks().on, ks().blocking, asked, boot], [true, true, 2, process.execPath], `on at once, the network helper put in for it, and at the computer's start: ${ks().error}`);
await c.setKillSwitch(false);
assert.ok(rules, "its switch doesn't turn it off");
await c.pick("DE");
assert.ok(c.state().globalOn, text());
await c.disconnect();
assert.ok(rules, "nor Disconnect");
await c.setKillSwitchMode({ mode: "manual" });
assert.deepEqual([boot, !!rules], [null, true], "by hand again: no longer at the start, and on till it's turned off");
await c.setKillSwitchMode({ mode: "always" });
await c.shutdown();
assert.ok(rules && boot, "nor quitting");

// ── Foxhole starts again ────────────────────────────────────────────────────────────────────────────────────────────
const again = async (o, file) => {
  settings(o);
  if (file) writeFileSync(join(conf, "killswitch.json"), JSON.stringify({ started: Math.round(Date.now() / 1000 - uptime()) }));
  const next = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, connectLimit: 5000, sys });
  void next.start();
  return next;
};
rules = boot = null;
const always = await again({ killSwitch: { mode: "always" } });
assert.ok(await until(() => rules && boot), "Always on: on again, and still at the computer's start");
await always.shutdown();
rules = null;
const crashed = await again({ killSwitch: { mode: "auto" } }, true);
assert.ok(await until(() => crashed.state().killSwitch.blocking), "a Foxhole killed left it on: gone on with, not lifted");
await crashed.shutdown();
assert.equal(rules, null, "quitting takes it off");

// ── Relay, which it doesn't guard ───────────────────────────────────────────────────────────────────────────────────
const relayed = await again({ relay: { deploymentId: `AKfycb${"x".repeat(66)}`, authKey: "secret-key-1234" } });
assert.ok(await until(() => relayed.state().countries.some((x) => x.code === "RELAY")), "Relay's set up");
await relayed.setKillSwitch(true);
await relayed.pick("RELAY");
assert.match(relayed.state().message?.text ?? "", /Relay doesn't work with the kill switch on: turn it off first/);
assert.ok(rules, "one turned on by hand isn't turned off for it");
await relayed.shutdown();
assert.equal(rules, null, "by hand or not, quitting takes it off");

console.log("ok - kill switch: by hand, Automatic (before and after connecting), Always on, at a start, as Windscribe's firewall");
process.exit(0);
