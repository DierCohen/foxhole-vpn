// node guest.test.mjs: Foxhole without a Mozilla account (controller.js #guest). Firefox VPN's locations are held back
// (none of a bridge's requests spent looking at them), and a connect to one brings the sign-in screen up rather than
// failing, made once it's signed in; the screen closes and comes back. Relay goes all the same: a bridge kept leaves
// Relay's switch as it was (Relay is the user's Google script's), a script kept turns it on, and its row connects
// through the script (a stand-in of Google's front and Apps Script) with no account. A connect waiting for the internet
// goes through Relay at once when asked, without the look that found none. A start with no account and Relay set up
// opens with the sign-in screen closed and doesn't wait on it. Fox Knocks Hub is there to pick with no account: its
// proxies (hub.ts, a list of this test's own) go through the user's bridge (a stand-in answering as
// assets/bridge/worker.js does) alone, so with none a pick says so and offers its setup, and with one it's asked for
// through the bridge, with no pass and no sign-in.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in's own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-guest-")); // userHome()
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

// the hub's list (hub.ts): this test's own, one proxy, signed and sealed with keys of its own, in place of GitHub's
const { generateKeyPairSync, randomBytes, sign } = await import("node:crypto");
const hubMod = await import("./dist/hub.js");
const hubKeys = generateKeyPairSync("ed25519");
const hubAes = randomBytes(32);
hubMod.trustForTest(hubKeys.publicKey, hubAes);
const hubData = { issued: "2026-12-06T00:00:00.000Z", proxies: [{ username: "u", password: "p", protocol: "https", port: 49120, addresses: ["hub-1.proxy.example"], regionDescription: "Netherlands" }] };
const hubSigned = JSON.stringify({ data: hubData, sig: sign(null, Buffer.from(hubMod.SIGNED_AS + JSON.stringify(hubData)), hubKeys.privateKey).toString("base64") });
writeFileSync(join(process.env.HOME, "hub.json"), hubMod.sealHub(hubSigned, hubAes));
process.env.FOXHOLE_HUB = join(process.env.HOME, "hub.json");
const throughBridge = (u) => /^upgrade \/the-key-0123456789\/hub-1\.proxy\.example(:|%3A)49120$/.test(u); // the hub's proxy, asked for of the bridge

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

// Relay: the user's Apps Script behind Google's front (relaymode.ts FRONT_AT), stood in for here: its envelope around
// each fetch's answer, Google's connectivity check (relayCheck) a 204, anything else a page of its own
const RELAY_ID = "AKfycb_guest_test_0123456789";
const RELAY_KEY = "guest-key-0123456789";
const scripted = [];
const wrapped = (obj) => `<html><script>goog.script.init("${JSON.stringify({ userHtml: JSON.stringify(obj) }).replace(/"/g, "\\x22")}", "", undefined, true);</script></html>`;
const fetched = (item) => (/\/generate_204$/.test(item.u) ? { s: 204, h: {}, b: "" } : { s: 200, h: { "content-type": "text/plain" }, b: Buffer.from("through the relay").toString("base64") });
const front = https.createServer({ key: readFileSync(join(certs, "k.pem")), cert: readFileSync(join(certs, "c.pem")) }, (req, res) => {
  let body = "";
  req.on("data", (d) => (body += d));
  req.on("end", () => {
    if (req.headers.host !== "script.google.com" || req.url !== `/macros/s/${RELAY_ID}/exec`) return void res.writeHead(404).end();
    const p = JSON.parse(body);
    scripted.push(p.u ?? `${p.q?.length} at once`);
    res.setHeader("content-type", "text/html");
    res.end(wrapped(p.k !== RELAY_KEY ? { e: "unauthorized" } : p.q ? { q: p.q.map(fetched) } : fetched(p)));
  });
});
await new Promise((r) => front.listen(0, "127.0.0.1", r));
const toFront = https.Agent.prototype.createConnection;
https.Agent.prototype.createConnection = function (o, ...rest) {
  return toFront.call(this, o.host === "www.gstatic.com" ? { ...o, host: "127.0.0.1", port: front.address().port } : o, ...rest);
};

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
assert.deepEqual(s.countries.map((r) => r.code), ["HUB"], "Fox Knocks Hub alone, with no Relay: its row there to pick");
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

// ── Fox Knocks Hub with no bridge: no connect, nor the sign-in screen: said it goes through one's own bridge, and its
// setup offered (the toast's button); the sign-in screen's card the same
c.hideSignIn();
await c.connect("HUB");
s = c.state();
assert.deepEqual([s.active, s.signInOpen, s.signInAsked], [null, false, 2], "not connected, and no sign-in screen for it");
assert.equal(s.message?.text, "Without a Mozilla account, Fox Knocks Hub goes through your own Cloudflare bridge");
assert.deepEqual(s.message.act, { kind: "setupBridge" }, "its button: the bridge's setup");
c.showSignIn();
await c.connectHub();
assert.deepEqual([c.state().active, c.state().signInOpen], [null, false], "from the sign-in screen's card: the same, the screen closed for its setup");

// ── a bridge kept with no account: Fox Knocks Hub through it, Relay's switch as it was (Relay is a Google script's, and
// there's none), no location looked at through it
asked.length = 0;
assert.equal(await c.setBridge(LINK), true);
assert.equal(kept().relayOn, undefined, "Relay's switch as it was: a bridge isn't Relay's way");
s = c.state();
assert.deepEqual(s.countries.map((r) => r.code), ["HUB"], "Fox Knocks Hub, through the bridge now; no Relay row without a script");
await sleep(300);
assert.ok(asked.includes(`/${KEY}`) && asked.every((u) => u === `/${KEY}` || throughBridge(u)), `only the bridge's own check, and the hub's proxy through it: none of its requests spent on locations held back (${asked.join(" ")})`);

// ── Fox Knocks Hub with the bridge: its proxy asked for through the bridge (this stand-in carries nothing, so it fails
// there), with no pass and no sign-in asked for
asked.length = 0;
c.hideSignIn();
await c.connect("HUB");
s = c.state();
assert.ok(asked.some(throughBridge), `the hub's proxy, through the bridge (${asked.join(" ")})`);
assert.deepEqual([s.active, s.signInOpen, s.signInAsked, s.auth.stage], [null, false, 2, "choose"], `not through (the stand-in carries nothing), no sign-in asked for: ${s.message?.text}`);
assert.match(s.message?.text ?? "", /the hub's proxy/, "said as the hub's");

// ── a relay kept with no account (the user's Google script): Relay's switch on with it, its row there
assert.equal(await c.setRelay(RELAY_ID, RELAY_KEY), true);
assert.equal(kept().relayOn, true, "Relay's switch on with the first script kept");
assert.deepEqual(c.state().countries.map((r) => r.code), ["HUB", "RELAY"], "Fox Knocks Hub and Relay");

// ── connected through it with no account; the sign-in screen closed by it
c.showSignIn();
assert.equal(c.state().signInOpen, true, "brought up again (the Locations' invite)");
await c.connectRelay();
s = c.state();
assert.equal(s.active, "RELAY", `connected through Relay: ${s.message?.text}`);
assert.equal(s.relayOn, true);
assert.ok(scripted.includes("http://www.google.com/generate_204"), `through the script, checked first (${scripted.join(" ")})`);
assert.equal(s.signInOpen, false, "the sign-in screen closed by it");
assert.equal(s.auth.stage, "choose", "with no account");
await c.disconnect();
assert.equal(c.state().active, null);

// ── no internet as the look finds it: a connect to Relay waits; Relay now goes without the look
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
await c.connect("DE"); // asks for the sign-in again; on Relay meanwhile
assert.equal(c.state().signInOpen, true);
c.signedIn({ uid: "u1", email: "me@example.com", sessionToken: "a".repeat(64) });
assert.ok(await until(() => c.state().auth.stage === "ready"), "signed in");
s = c.state();
assert.equal(s.guest, null);
assert.deepEqual(s.countries.map((r) => r.code).filter((x) => x !== "RELAY").sort(), ["DE", "FASTEST", "HUB", "NL"].sort(), "Firefox VPN's locations back, Fox Knocks Hub among them (the hub's proxies, for this list that has none of Firefox's for it)");
assert.ok(await until(() => c.logs().some((l) => / connect: to DE/.test(l))), "the connect it held, made");
await until(() => !c.state().busy, 20_000);
await c.disconnect();

// ── signed out of it while on Relay: it goes on; Firefox VPN's held back again, the screen closed (one's set up)
await c.connect("RELAY");
assert.equal(c.state().active, "RELAY");
await c.removeAccount("u1");
assert.ok(await until(() => c.state().auth.stage === "choose"));
s = c.state();
assert.equal(s.active, "RELAY", "Relay needs no account: still connected");
assert.deepEqual([s.email, s.usage, s.signInOpen], [null, null, false], "nothing of the account left, and no sign-in screen over it");
await c.disconnect();

// ── a start with no account and Relay set up: the sign-in screen closed, and it doesn't wait on a sign-in
const started = make();
await Promise.race([started.start(), sleep(15_000).then(() => assert.fail("start() waited on a sign-in there's no account for"))]);
s = started.state();
assert.deepEqual([s.auth.stage, s.signInOpen, s.countries.map((r) => r.code)], ["choose", false, ["HUB", "RELAY"]], "Foxhole's window, Fox Knocks Hub and Relay in it");

// ── a phone's (mobile/node/main.mjs's Controller): as a computer's, its Relay row; Relay's Connect made as the
// phone's screens make theirs (android.connectTo: the whole system there, a Resume while paused)
const toPhone = [];
const phone = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, android: { tv: false, name: "Phone", connectTo: (code) => (toPhone.push(code), phone.connect(code, { again: () => {} })) } });
await Promise.race([phone.start(), sleep(15_000).then(() => assert.fail("a phone's start() waited on a sign-in there's no account for"))]);
s = phone.state();
assert.deepEqual([s.auth.stage, s.signInOpen, s.countries.map((r) => r.code)], ["choose", false, ["HUB", "RELAY"]], "a phone's: Fox Knocks Hub and Relay");
assert.ok(s.guest?.locations >= 2, "Firefox VPN's held back, its invite");
await phone.connect("DE");
assert.deepEqual([phone.state().signInOpen, phone.state().signInAsked, phone.state().active], [true, 1, null], "a phone's connect to Firefox VPN brings its sign-in screen up");
await phone.connectRelay();
s = phone.state();
assert.deepEqual(toPhone, ["RELAY"], "made by the phone's own connect");
assert.deepEqual([s.active, s.signInOpen], ["RELAY", false], `a phone's, connected through Relay: ${s.message?.text}`);
await phone.disconnect();

// ── a TV's: no Relay row, its sign-in screen up all along (nothing to bring up, nor closed by a start)
const tv = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, android: { tv: true, name: "TV", connectTo: () => assert.fail("a TV has no Relay to connect to") } });
await Promise.race([tv.start(), sleep(15_000).then(() => assert.fail("a TV's start() waited on a sign-in"))]);
s = tv.state();
assert.deepEqual([s.auth.stage, s.signInOpen, s.guest, s.countries.some((r) => r.code === "RELAY")], ["choose", true, null, false], "a TV's: its sign-in screen, no Relay row");
await tv.connect("DE");
assert.deepEqual([tv.state().signInAsked, tv.state().active], [0, null], "nothing brought up: it's up");

console.log("ok - without an account: Firefox VPN's locations held back (and not looked at), a connect to one brings the sign-in screen up and is made once signed in; Fox Knocks Hub there, which needs the user's bridge (said, its setup offered) and goes through it; Relay connects with none (a script kept turns its switch on, a bridge doesn't), at once from a wait for the internet, and stays on as the account's signed out of; a start with it set up opens with the sign-in screen closed; a phone's as a computer's, its connect made the phone's way; a TV's with its sign-in screen and no Relay row");
process.exit(0);
