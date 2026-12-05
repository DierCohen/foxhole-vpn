// node guest.test.mjs: Foxhole without a Mozilla account (controller.js #guest). Firefox VPN's locations are held back
// (none of a bridge's requests spent looking at them), and a connect to one brings the sign-in screen up rather than
// failing, made once it's signed in; the screen closes and comes back. Relay & Bridge goes all the same: a bridge kept
// with no account turns Relay's switch on, and its row connects through the bridge's Worker (a stand-in answering as
// assets/bridge/worker.js does) with no account. A connect waiting for the internet goes through Relay & Bridge at once
// when asked, without the look that found none. A start with no account and Relay & Bridge set up opens with the
// sign-in screen closed and doesn't wait on it.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in's own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = mkdtempSync(join(tmpdir(), "foxhole-gui-guest-")); // userHome()
delete process.env.FOXHOLE_BRIDGE;
delete process.env.FOXHOLE_RELAY_ID;
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 5000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(20);
  return ok();
};

// the proxy's port: one that's free here
const free = net.createServer();
await new Promise((r) => free.listen(0, "127.0.0.1", r));
const PORT = free.address().port;
await new Promise((r) => free.close(r));
const dir = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
// no account, and not Firefox's: a settings.json with no accounts.json is an earlier version's, signed in through
// Firefox (accounts.ts migrate), whose sign-in opens this computer's own Firefox
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ current: null, firefox: false, own: [], lowSeen: {} }));
writeFileSync(join(dir, "settings.json"), JSON.stringify({ port: PORT }));
const kept = () => JSON.parse(readFileSync(join(dir, "settings.json"), "utf8"));

// the bridge: a Worker of this Foxhole's code (v2, which carries Relay), at its key
const certs = mkdtempSync(join(tmpdir(), "foxhole-gui-guest-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(certs, "k.pem"), "-out", join(certs, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const KEY = "the-key-0123456789";
const asked = [];
const bridge = https.createServer({ key: readFileSync(join(certs, "k.pem")), cert: readFileSync(join(certs, "c.pem")) }, (req, res) => {
  asked.push(req.url);
  if (req.url !== `/${KEY}`) return void res.writeHead(404).end("Not found");
  res.end("foxhole bridge 2\n");
});
bridge.on("upgrade", (req, sock) => (asked.push(`upgrade ${req.url}`), sock.destroy()));
await new Promise((r) => bridge.listen(0, "127.0.0.1", r));
const LINK = `https://127.0.0.1:${bridge.address().port}/${KEY}`;

// the world: up, till it's taken down to look offline (proxy.ts reach knocks at Cloudflare's and Microsoft's sites, then
// the country's own); Mozilla's account server and the server list are stand-ins
const door = net.createServer((sock) => sock.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
let worldUp = true;
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/cloudflare\.com|microsoft|digikala|aparat|^ya\.ru$|^vk\.com$/.test(o.host ?? "")) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: worldUp ? door.address().port : 1 }, ...rest);
};
const list = { data: [{ code: "DE", name: "Germany", cities: [{ servers: [{ hostname: "de.example", port: 443 }] }] }, { code: "NL", name: "Netherlands", cities: [{ servers: [{ hostname: "nl.example", port: 443 }] }] }] };
globalThis.fetch = async (url) => {
  const { hostname } = new URL(url);
  if (hostname === "api.accounts.firefox.com") return Response.json({ access_token: "at", expires_in: 86400 });
  if (hostname === "firefox.settings.services.mozilla.com") return Response.json(list);
  return new Response("not here", { status: 503 });
};

const { Controller } = await import("./controller.js");
(await import("./dist/guardian.js")).useDirect((url, init) => fetch(url, init)); // Mozilla, directly: the fetch() stood in for above
const make = () => new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
const c = make();
c.retrySignIn(); // no account: how to sign in
assert.ok(await until(() => c.state().auth.stage === "choose"), `no account: the sign-in's choices (${JSON.stringify(c.state().auth)})`);
await c.reloadList();
let s = c.state();

// ── Firefox VPN's locations held back: none listed, the invite says how many; the sign-in screen's up
assert.deepEqual(s.guest, { locations: c.state().guest.locations }, "signed out: held back");
assert.ok(s.guest.locations >= 2, `as many as there are (${s.guest.locations})`);
assert.deepEqual(s.countries, [], "nothing to pick, with no Relay & Bridge either");
assert.equal(s.signInOpen, true, "the sign-in screen's up");
assert.equal(s.usage, null);

// ── closed: Foxhole's window. A connect to Firefox VPN brings it up again, and isn't made
c.hideSignIn();
assert.equal(c.state().signInOpen, false, "closed");
await c.connect("DE");
s = c.state();
assert.deepEqual([s.signInOpen, s.signInAsked, s.busy, s.active, s.connecting], [true, 1, false, null, null], "up again for the connect, which waits for it");
c.hideSignIn();
await c.pick("NL");
assert.deepEqual([c.state().signInOpen, c.state().signInAsked], [true, 2], "each time");

// ── a bridge kept with no account: Relay's switch on (it was never set), its row the one location, no location looked at through it
asked.length = 0;
assert.equal(await c.setBridge(LINK), true);
assert.equal(kept().relayOn, true, "Relay's switch on: Relay & Bridge is the one way without an account");
s = c.state();
assert.deepEqual(s.countries.map((r) => r.code), ["RELAY"], "Relay & Bridge alone");
assert.equal(s.relayVia, "cloudflare");
await sleep(300);
assert.deepEqual([...new Set(asked)], [`/${KEY}`], "only the bridge's own check: none of its requests spent on locations held back");

// ── connected through it with no account; the sign-in screen closed by it
c.showSignIn();
assert.equal(c.state().signInOpen, true, "brought up again (the Locations' invite)");
await c.connectRelay();
s = c.state();
assert.equal(s.active, "RELAY", `connected through Relay & Bridge: ${s.message?.text}`);
assert.equal(s.relayOn, true);
assert.equal(s.signInOpen, false, "the sign-in screen closed by it");
assert.equal(s.auth.stage, "choose", "with no account");
await c.disconnect();
assert.equal(c.state().active, null);

// ── no internet as the look finds it: a connect to Relay & Bridge waits; Relay & Bridge now goes without the look
worldUp = false;
let again = 0;
await c.connect("RELAY", { again: () => void again++ });
assert.equal(c.state().offline?.code, "RELAY", "waiting for the internet");
await c.connectRelay();
s = c.state();
assert.equal(s.offline, null, "the wait's over");
assert.equal(s.active, "RELAY", `through it at once, though the look found no internet: ${s.message?.text}`);
assert.equal(again, 0, "not by the wait's own connect");
worldUp = true;

// ── signed in: the locations back, and the connect that brought the sign-in screen up is made
c.hideSignIn();
await c.connect("DE"); // asks for the sign-in again; on Relay & Bridge meanwhile
assert.equal(c.state().signInOpen, true);
c.signedIn({ uid: "u1", email: "me@example.com", sessionToken: "a".repeat(64) });
assert.ok(await until(() => c.state().auth.stage === "ready"), "signed in");
s = c.state();
assert.equal(s.guest, null);
assert.deepEqual(s.countries.map((r) => r.code).filter((x) => x !== "RELAY").sort(), ["DE", "FASTEST", "NL"].sort(), "Firefox VPN's locations back");
assert.ok(await until(() => c.logs().some((l) => / connect: to DE/.test(l))), "the connect it held, made");
await until(() => !c.state().busy, 20_000);
await c.disconnect();

// ── signed out of it while on Relay & Bridge: it goes on; Firefox VPN's held back again, the screen closed (one's set up)
await c.connect("RELAY");
assert.equal(c.state().active, "RELAY");
await c.removeAccount("u1");
assert.ok(await until(() => c.state().auth.stage === "choose"));
s = c.state();
assert.equal(s.active, "RELAY", "Relay & Bridge needs no account: still connected");
assert.deepEqual([s.email, s.usage, s.signInOpen], [null, null, false], "nothing of the account left, and no sign-in screen over it");
await c.disconnect();

// ── a start with no account and Relay & Bridge set up: the sign-in screen closed, and it doesn't wait on a sign-in
const started = make();
await Promise.race([started.start(), sleep(15_000).then(() => assert.fail("start() waited on a sign-in there's no account for"))]);
s = started.state();
assert.deepEqual([s.auth.stage, s.signInOpen, s.countries.map((r) => r.code)], ["choose", false, ["RELAY"]], "Foxhole's window, Relay & Bridge in it");

// ── a phone's (mobile/node/main.mjs's Controller): as a computer's, its Relay row through Cloudflare; Relay & Bridge's
// Connect made as the phone's screens make theirs (android.connectTo: the whole system there, a Resume while paused)
const toPhone = [];
const phone = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, android: { tv: false, name: "Phone", connectTo: (code) => (toPhone.push(code), phone.connect(code, { again: () => {} })) } });
await Promise.race([phone.start(), sleep(15_000).then(() => assert.fail("a phone's start() waited on a sign-in there's no account for"))]);
s = phone.state();
assert.deepEqual([s.auth.stage, s.signInOpen, s.countries.map((r) => r.code), s.relayVia], ["choose", false, ["RELAY"], "cloudflare"], "a phone's: Relay & Bridge, through the bridge");
assert.ok(s.guest?.locations >= 2, "Firefox VPN's held back, its invite");
await phone.connect("DE");
assert.deepEqual([phone.state().signInOpen, phone.state().signInAsked, phone.state().active], [true, 1, null], "a phone's connect to Firefox VPN brings its sign-in screen up");
await phone.connectRelay();
s = phone.state();
assert.deepEqual(toPhone, ["RELAY"], "made by the phone's own connect");
assert.deepEqual([s.active, s.signInOpen], ["RELAY", false], `a phone's, connected through Relay & Bridge: ${s.message?.text}`);
await phone.disconnect();

// ── a TV's: no Relay row, its sign-in screen up all along (nothing to bring up, nor closed by a start)
const tv = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, android: { tv: true, name: "TV", connectTo: () => assert.fail("a TV has no Relay & Bridge to connect to") } });
await Promise.race([tv.start(), sleep(15_000).then(() => assert.fail("a TV's start() waited on a sign-in"))]);
s = tv.state();
assert.deepEqual([s.auth.stage, s.signInOpen, s.guest, s.countries.some((r) => r.code === "RELAY")], ["choose", true, null, false], "a TV's: its sign-in screen, no Relay row");
await tv.connect("DE");
assert.deepEqual([tv.state().signInAsked, tv.state().active], [0, null], "nothing brought up: it's up");

console.log("ok - without an account: Firefox VPN's locations held back (and not looked at), a connect to one brings the sign-in screen up and is made once signed in; Relay & Bridge connects with none (a bridge kept turns its switch on), at once from a wait for the internet, and stays on as the account's signed out of; a start with it set up opens with the sign-in screen closed; a phone's as a computer's, its connect made the phone's way; a TV's with its sign-in screen and no Relay row");
process.exit(0);
