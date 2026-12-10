// node blocked.test.mjs: where Mozilla's VPN service is blocked (guardian.ts GuardianBlocked), the window's dialog that
// says so waits for a connect to Firefox VPN, signed in (controller.js state().blocked counts them). Not the start's
// look for the locations, with no account yet: a first start had it under the sign-in screen, there as that was closed;
// nor a connect that brings the sign-in screen up, nor a look at the data left. With no locations, as Mozilla's server
// for them is the one blocked, a connect says so too, where it did nothing. What it offers is the user's own Cloudflare
// bridge, never the relay (which is for emergencies), on a TV too; with one kept that doesn't get through either, that's
// what it says. Mozilla's hosts and Google's are stand-ins.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import https from "node:https";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-blocked-")); // userHome()
delete process.env.FOXHOLE_BRIDGE;
delete process.env.FOXHOLE_RELAY_ID;
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
const until = async (ok, ms = 5000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 25));
  return ok();
};
// no account, and not Firefox's (accounts.ts migrate), whose sign-in would open this computer's own Firefox
const dir = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ current: null, firefox: false, own: [], lowSeen: {} }));
writeFileSync(join(dir, "settings.json"), JSON.stringify({ port: 1080 }));

// Mozilla's account server answers; its server list only once it's let through
const blocked = () => Object.assign(new TypeError("fetch failed"), { cause: { code: "ETIMEDOUT" } });
const list = { data: [{ code: "DE", name: "Germany", cities: [{ servers: [{ hostname: "de.example", port: 443 }] }] }] };
let listUp = false;
globalThis.fetch = async (url) => {
  const { hostname } = new URL(url);
  if (hostname === "api.accounts.firefox.com") return Response.json({ access_token: "at", expires_in: 86400 });
  if (hostname === "firefox.settings.services.mozilla.com") {
    if (!listUp) throw blocked();
    return Response.json(list);
  }
  return new Response("not here", { status: 503 });
};
// Google answers (guardian.ts reachable): the internet's fine, so it's Mozilla that's blocked
const realRequest = https.request;
https.request = (o, ...rest) => {
  if (o?.host !== "script.google.com") return realRequest(o, ...rest);
  setImmediate(() => rest[0]?.({ resume() {} }));
  return Object.assign(new EventEmitter(), { end() {}, destroy() {} });
};

const { Controller } = await import("./controller.js");
const guardian = await import("./dist/guardian.js");
guardian.useDirect((url, init) => fetch(url, init));
let dialled = 0; // vpn.mozilla.org, never let through: the VPN's pass, and the data left
guardian.useDial(async () => (dialled++, Promise.reject(new Error("ETIMEDOUT"))));
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });

// ── a first start: no account, the locations blocked
c.retrySignIn();
assert.ok(await until(() => c.state().auth.stage === "choose"), "no account: how to sign in");
await c.reloadList();
assert.match(c.state().listError ?? "", /firefox\.settings\.services\.mozilla\.com seems blocked/, "the Locations say why there are none");
assert.equal(c.state().listBlocked, true, "and offer a bridge");
c.hideSignIn();
assert.equal(c.state().blocked, 0, "the sign-in screen closed: no dialog");
await c.connect();
assert.equal(c.state().signInOpen, true, "a connect: the sign-in first");
assert.equal(c.state().blocked, 0, "and no dialog yet");
c.hideSignIn();

// ── signed in: nothing said till a connect, the look at the data left blocked as it is
c.signedIn({ uid: "u1", email: "me@example.com", sessionToken: "a".repeat(64) });
assert.ok(await until(() => c.state().auth.stage === "ready"), `signed in (${JSON.stringify(c.state().auth)})`);
assert.ok(await until(() => dialled > 0), "the data left was asked for");
await new Promise((r) => setTimeout(r, 200));
assert.equal(c.state().blocked, 0, "no dialog for it");

// ── a connect: said, with no locations, and with them
await c.connect();
let s = c.state();
assert.deepEqual([s.blocked, s.blockedHost, s.active, s.busy], [1, "firefox.settings.services.mozilla.com", null, false], "a connect with no locations to go to");
assert.equal(s.message?.tone, "error");
assert.match(s.message.text, /: set up a bridge \(Settings → Bridge\)/);
assert.deepEqual(s.message.act, { kind: "setupBridge", blocked: true }, "its button: a bridge's setup");
listUp = true;
await c.reloadList();
assert.equal(c.state().listError, null);
assert.equal(c.state().listBlocked, false);
assert.equal(c.state().blocked, 1, "the locations loaded: not said again");
await c.connect("DE");
s = c.state();
assert.deepEqual([s.blocked, s.blockedHost, s.active], [2, "vpn.mozilla.org", null], "and each connect after");
assert.deepEqual(s.message.act, { kind: "setupBridge", blocked: true });

// ── a TV's the same
const tv = new Controller({ copy: () => {}, android: { tv: true, model: "TV" }, updates: { state: () => ({}), on() {} } });
tv.retrySignIn();
assert.ok(await until(() => tv.state().auth.stage === "ready"), "a TV, signed in");
await tv.reloadList();
await tv.connect("DE");
assert.deepEqual(tv.state().message?.act, { kind: "setupBridge", blocked: true }, "a TV's button too");

// ── a bridge kept, which doesn't get through either (nothing's there): said, with nothing more to set up
writeFileSync(join(dir, "settings.json"), JSON.stringify({ port: 1080, bridge: "https://127.0.0.1:1/aaaaaaaaaaaa" }));
const kept = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
kept.retrySignIn();
assert.ok(await until(() => kept.state().auth.stage === "ready"), "signed in");
await kept.reloadList();
await kept.connect("DE");
assert.match(kept.state().message.text, /vpn\.mozilla\.org seems blocked on this network, and your bridge didn't get through/);
assert.equal(kept.state().message.act, undefined, "no bridge's setup");

console.log("blocked: Mozilla's VPN service blocked is said by a connect, signed in, alone ok");
process.exit(0);
