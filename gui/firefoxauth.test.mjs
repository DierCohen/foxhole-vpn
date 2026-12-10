// node firefoxauth.test.mjs: signed in with Firefox's account (controller.js #firefoxAuth), the Browser Console's
// snippet only where Mozilla's account server refused the login itself. Where it didn't take the request up (the Apps
// Script relay turned away: 406, too many tries: 429, its own trouble: 503) the window says it can't reach Mozilla and
// asks again in a while; where Firefox's sign-in has ended (errno 110) it asks for Firefox to be signed in to again,
// opens Firefox's Sync settings once, and goes on as Firefox has a new session. Mozilla's account server is a stand-in,
// and so is Firefox's opening: profile.ts openBrowser would start this computer's own Firefox.
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
if (process.platform !== "linux") console.log("ok - signed in with Firefox's account # SKIP: Linux only: elsewhere the real Firefox is found before PATH's stand-in, and opened"), process.exit(0);

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-firefoxauth-")); // userHome()
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 8000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(25);
  return ok();
};

// Firefox's opening: written down, not done (openBrowser starts it through systemd-run, or directly where that fails)
const bin = mkdtempSync(join(tmpdir(), "foxhole-gui-firefoxauth-bin-"));
const opened = join(bin, "opened");
for (const cmd of ["systemd-run", "firefox", "xdg-open", "open"]) writeFileSync(join(bin, cmd), `#!/bin/sh\necho "$@" >> '${opened}'\n`, { mode: 0o755 });
process.env.PATH = `${bin}:${process.env.PATH}`;
const opens = () => (existsSync(opened) ? readFileSync(opened, "utf8").split("\n").filter((l) => l.includes("about:preferences#sync")).length : 0);

// Firefox signed in, and its account the one in use
const profile = join(process.env.HOME, ".mozilla", "firefox", "p.default-release");
mkdirSync(profile, { recursive: true });
writeFileSync(join(profile, "..", "profiles.ini"), "[Profile0]\nName=default\nIsRelative=1\nPath=p.default-release\nDefault=1\n");
writeFileSync(join(profile, "prefs.js"), "");
const firefoxSignsIn = (session) =>
  writeFileSync(join(profile, "signedInUser.json"), JSON.stringify({ version: 1, accountData: { email: "fox@example.com", uid: "uf", verified: true, sessionToken: session } }));
firefoxSignsIn("a".repeat(64));
const dir = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ current: "firefox", firefox: true, own: [], lowSeen: {} }));

// the world: up (proxy.ts reach knocks at Cloudflare's and Microsoft's sites, then the country's own)
const door = net.createServer((sock) => sock.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/cloudflare|microsoft|digikala|aparat|^ya\.ru$|^vk\.com$/.test(o.host ?? "")) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: door.address().port }, ...rest);
};
// Mozilla's account server answers as `answer` has it; the rest of Mozilla isn't here
let answer = () => new Response("Not Acceptable", { status: 406 });
let asks = 0;
globalThis.fetch = async (url) => {
  if (new URL(url).hostname === "api.accounts.firefox.com") return asks++, answer();
  return new Response("not here", { status: 503 });
};
const fxa = (status, errno, message) => () => Response.json({ code: status, errno, error: "Error", message }, { status });

const { Controller } = await import("./controller.js");
(await import("./dist/guardian.js")).useDirect((url, init) => fetch(url, init)); // Mozilla, directly: the fetch() stood in for above
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
const auth = () => c.state().auth;

/** Signs in again (as Try again does) and waits for the screen it comes to after asking Mozilla. */
async function tryWith(next, stage) {
  answer = next;
  const before = asks;
  c.retrySignIn();
  assert.ok(await until(() => asks > before && auth().stage === stage), `${stage}, not ${auth().stage}`);
  return auth();
}

// ── Mozilla not taking it up: "Can't reach Mozilla", tried again in a while; never the Browser Console ──────────────
let a = await tryWith(() => new Response("Not Acceptable", { status: 406 }), "offline");
assert.equal(a.net, null, "the internet's there");
assert.match(a.error, /HTTP 406.*Apps Script relay.*bridge/, "the relay's 406, said as what it is");
a = await tryWith(fxa(429, 114, "Client has sent too many requests"), "offline");
assert.match(a.error, /too many requests/);
a = await tryWith(fxa(503, 201, "Service unavailable"), "offline");
assert.match(a.error, /Service unavailable/);
a = await tryWith(() => new Response("<html>gateway</html>", { status: 502 }), "offline");
assert.match(a.error, /HTTP 502/, "a proxy's page, not Mozilla's answer");
assert.equal(opens(), 0, "Firefox isn't opened for any of them");

// ── the login itself refused: the Browser Console's snippet, as before ───────────────────────────────────────────────
a = await tryWith(fxa(400, 162, "Unknown client_id"), "console");
assert.match(a.error, /Couldn't get a token from your Firefox login: .*Unknown client_id/);
assert.ok(a.snippet, "the snippet to paste");

// ── Firefox's sign-in ended: sign in to Firefox again, its Sync settings opened once, and on with the new session ──
a = await tryWith(fxa(401, 110, "Invalid authentication token in request signature"), "signin");
assert.match(a.error, /Firefox's sign-in to fox@example\.com has ended .*sign in to Firefox again/);
assert.ok(await until(() => opens() === 1), "Firefox's Sync settings opened");
const waited = asks;
await sleep(2500);
assert.deepEqual([asks, opens(), auth().stage], [waited, 1, "signin"], "not asked again with the ended session, nor Firefox opened again");
answer = () => Response.json({ access_token: "at", expires_in: 86400 });
firefoxSignsIn("b".repeat(64)); // signed in to Firefox again: a new session
assert.ok(await until(() => auth().stage === "ready"), `signed in with the new one, not ${auth().stage}`);
assert.equal(c.state().email, "fox@example.com");

console.log("ok - Firefox's account: the Browser Console only where Mozilla refused the login; the relay's 406, too many tries and Mozilla's or a proxy's trouble say they can't reach Mozilla and try again; an ended sign-in asks for Firefox to be signed in to again, opens it once, and goes on with the new session");
process.exit(0);
