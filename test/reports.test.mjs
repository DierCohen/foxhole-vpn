// Usage reports (reports.ts) and the Worker that passes them to Google Analytics (reports/worker.js): the Worker's
// lists are Foxhole's own, and only what's on them gets through it; nothing's counted or sent before the user's yes or
// after a no; only a screen's action is counted, never what it says; the day's counts go once, and are kept till they
// do; through the VPN or not at all; crashes and updates; and a report from here, all the way to Google (a stand-in).
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in's self-signed cert
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

const home = mkdtempSync(join(tmpdir(), "foxhole-reports-"));
process.env.HOME = process.env.USERPROFILE = home; // userHome(): reports.json goes here, not in ~/.config
delete process.env.FOXHOLE_REPORTS;
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
const R = await import("../dist/reports.js");
const W = await import("../reports/worker.js");
const { useTunnel, GuardianBlocked, GuardianError } = await import("../dist/guardian.js");
const { VpnCheckError } = await import("../dist/proxy.js");
const { FxaError } = await import("../dist/auth.js");
const { useBlocker } = await import("../dist/blocker.js");
const { VERSION } = await import("../dist/update.js");
const worker = W.default;

// ── the Worker: what Foxhole has to say it takes, and nothing else
assert.deepEqual(W.PLATFORMS, R.PLATFORMS);
assert.deepEqual(W.SYSTEMS, R.SYSTEMS);
assert.deepEqual(W.EVENTS, R.EVENTS, "reports/worker.js's lists are src/reports.ts's");


const report = { v: 1, id: "123.456", session: "789", version: "2.1.0", platform: "desktop", system: "linux", systemVersion: "", events: [{ name: "active" }] };
const [google] = W.toGoogle(report);
assert.deepEqual(google, {
  client_id: "123.456",
  consent: { ad_user_data: "DENIED", ad_personalization: "DENIED" },
  events: [{ name: "active", params: { session_id: "789", engagement_time_msec: 1000, platform: "desktop", system: "linux", system_version: "unknown", version: "2.1.0" } }],
});
for (const bad of [null, 1, "x", [], {}, { ...report, v: 2 }, { ...report, id: "fox@example.com" }, { ...report, id: 5 }, { ...report, session: "" }, { ...report, version: "2.1.0-x" }, { ...report, platform: "web" }, { ...report, system: "bbc.com" }, { ...report, systemVersion: "Pixel 9" }, { ...report, events: [] }, { ...report, events: "active" }, { ...report, events: Array(101).fill({ name: "active" }) }])
  assert.equal(W.toGoogle(bad), null, JSON.stringify(bad));
const feature = { name: "feature", feature: "shield", action: "opened", times: 3 };
const passed = (e) => W.toGoogle({ ...report, events: [e] })[0]?.events.map((x) => x.params);
assert.equal(passed(feature)[0].times, 3);
for (const bad of [null, "x", { name: "page_view" }, { name: "constructor" }, { ...feature, feature: "bbc.com" }, { ...feature, action: "porn" }, { ...feature, times: 0 }, { ...feature, times: 1e9 }, { ...feature, times: "3" }, { ...feature, times: 1.5 }, { name: "feature" }])
  assert.equal(passed(bad), undefined, JSON.stringify(bad));
// a field it doesn't know isn't passed on, in an event or in the report's head
assert.ok(!JSON.stringify(W.toGoogle({ ...report, email: "fox@example.com", events: [{ ...feature, site: "bbc.com" }] })).match(/example|bbc/));
const many = W.toGoogle({ ...report, events: Array(60).fill(feature) });
assert.deepEqual(many.map((r) => r.events.length), [25, 25, 10], "25 events at most to Google at once");

const env = { GA_ID: "G-TEST123456", GA_SECRET: "the secret" };
const asked = []; // of Google
let googleUp = true;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  asked.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
  return new Response(null, { status: googleUp ? 204 : 503 });
};
const ask = (init = {}, path = "/report", e = env) => worker.fetch(new Request(`https://reports.example${path}`, init), e);
const send = (body, e = env, headers = {}) => ask({ method: "POST", body: typeof body === "string" ? body : JSON.stringify(body), headers }, "/report", e);
assert.equal((await send(report)).status, 204);
assert.equal(asked[0].url, "https://www.google-analytics.com/mp/collect?measurement_id=G-TEST123456&api_secret=the%20secret");
assert.deepEqual(asked[0].body, google);
assert.deepEqual(asked[0].headers, { "content-type": "application/json" }, "nothing of the sender's goes on to Google");
asked.length = 0;
for (const [status, body] of [[400, "not json"], [400, { ...report, id: "x" }], [413, "x".repeat(20_000)]]) assert.equal((await send(body)).status, status);
assert.equal((await ask()).status, 405);
assert.equal((await ask({}, "/elsewhere")).status, 404);
for (const e of [{}, { GA_ID: "G-TEST123456" }, { GA_ID: "UA-1", GA_SECRET: "x" }]) assert.equal((await send(report, e)).status, 503, "not set up yet: Foxhole keeps its counts");
assert.equal((await send(report, { ...env, OFF: "1" })).status, 204, "switched off: taken, and thrown away");
assert.equal(asked.length, 0);
googleUp = false;
assert.equal((await send(report)).status, 502);
googleUp = true;
const page = await (await ask({}, "/")).text();
assert.match(page, /: ready\./);
assert.ok(!page.includes("secret") && !page.includes("G-TEST"));
assert.match(await (await ask({}, "/", {})).text(), /not set up yet/);
let refused = 0;
for (let i = 0; i < 320; i++) if ((await send(report, env, { "cf-connecting-ip": "192.0.2.1" })).status === 429) refused++;
assert.ok(refused >= 19, "a flood from one address is held off");
assert.equal((await send(report, env, { "cf-connecting-ip": "192.0.2.2" })).status, 204, "another's isn't");
console.log("ok - the Worker passes on what's on its lists, and nothing else");

// ── what's counted of the screens' actions: never what they say
const c = R.countedOf;
const f = (feature, action) => ({ name: "feature", feature, action });
assert.deepEqual(c("opened", ["shield"]), f("shield", "opened"));
assert.equal(c("opened", ["bbc.com"]), null);
assert.equal(c("opened", []), null);
assert.deepEqual(c("addRule", ["bbc.co.uk", "direct"], true), f("site_rule", "used"));
assert.deepEqual(c("addRule", ["app:Telegram", "direct"], true), f("app_rule", "used"));
assert.equal(c("addRule", ["bbc.co.uk"], false), null, "a rule refused isn't one");
assert.deepEqual(c("setSmart", ["ir"]), f("country_sites_direct", "on"));
assert.deepEqual(c("setSmart", [null]), f("country_sites_direct", "off"));
assert.deepEqual(c("setBlockList", ["ads", true]), f("block_ads", "on"));
assert.deepEqual(c("setBlockList", ["malware", false]), f("block_malware", "off"));
for (const list of ["porn", "gambling", "adult", "x"]) assert.equal(c("setBlockList", [list, true]), null, "Shield's other lists aren't counted");
assert.deepEqual(c("setLang", ["fa"]), f("language", "used"));
assert.deepEqual(c("autostart", []), null, "only asked");
assert.deepEqual(c("autostart", [true]), f("start_at_login", "on"));
assert.deepEqual(c("setupStep", ["bridge", 3]), { name: "setup", setup: "bridge", step: "3" });
assert.equal(c("setupStep", ["bridge", 12]), null);
assert.equal(c("setupStep", ["bridge", "my-worker.workers.dev"]), null);
assert.deepEqual(c("bridgeFinish", ["https://my.workers.dev", "key"], true), { name: "setup", setup: "bridge", step: "done" });
assert.deepEqual(c("bridgeFinish", ["x"], { why: "no" }), { name: "setup", setup: "bridge", step: "failed" });
assert.equal(c("setBridge", [""], true), null, "taken away, not set up");
assert.deepEqual(c("setRelay", ["id", "key", "wizard"], true), { name: "setup", setup: "relay", step: "done" });
for (const name of ["disguise", "connect", "power", "state", "constructor", "__proto__", "hideSite", "toString"]) assert.equal(c(name, ["us"]), null, name);
const secret = "secret-typed-thing.example";
for (const name of ["opened", "addRule", "addBlockRule", "checkSite", "setLang", "setBridge", "setRelays", "setRelay", "setLogin", "setPort", "setNetRule", "useAccount", "addAccount", "tvSend", "importSettings", "setSmart", "setSort", "setBlockList", "setupStep"])
  assert.ok(!JSON.stringify(c(name, [secret, secret, secret], true) ?? "").includes("secret"), name);

// the terminal's, whose keys change settings: the same, of what changed
const { DEFAULTS } = await import("../dist/settings.js");
const change = (now, was = {}) => R.countedChange({ ...DEFAULTS, ...was }, { ...DEFAULTS, ...now }).map((e) => Object.values(e).join(" "));
assert.deepEqual(change({}), []);
assert.deepEqual(change({ share: true, port: 2080, lang: "fa", hiddenSites: ["bbc.com"], proxyOnly: true }), ["feature share_network on", "feature proxy_port used"]);
assert.deepEqual(change({}, { smartDns: true }), ["feature smart_dns off"]);
assert.deepEqual(change({ sort: "name", countSites: false, relayOn: false }), ["feature relay off", "feature sort_locations used", "feature usage_monitor off"]);
assert.deepEqual(change({ username: "fox", password: "secret" }), ["feature proxy_login used"]);
const site = { match: "bbc.com", via: "direct" };
assert.deepEqual(change({ split: { ...DEFAULTS.split, rules: [site, { match: "app:Telegram", via: "vpn" }] } }), ["feature site_rule used", "feature app_rule used"]);
assert.deepEqual(change({ split: { ...DEFAULTS.split, rules: [] } }, { split: { ...DEFAULTS.split, rules: [site] } }), []);
const { blockerOf } = await import("../dist/blocker.js");
const lists = blockerOf(undefined).lists;
assert.ok(lists.includes("ads"));
assert.deepEqual(change({ blocker: { lists: lists.filter((l) => l !== "ads") } }), ["feature block_ads off"]);
assert.deepEqual(change({ blocker: { lists: [...lists, "porn", "gambling"] } }).filter((x) => !x.includes("malware")), [], "Shield's other lists aren't");
assert.deepEqual(change({ bridge: "https://my.workers.dev/key-0123456789abcdef" }), ["setup bridge done"]);
assert.deepEqual(change({ relay: { deploymentId: "x", authKey: "y" } }), ["setup relay done"]);
assert.deepEqual(change({}, { bridge: "https://my.workers.dev/key-0123456789abcdef" }), []);
assert.ok(!JSON.stringify(change({ bridge: "https://my.workers.dev/key-0123456789abcdef", username: "fox", split: { ...DEFAULTS.split, rules: [site] } })).match(/workers|fox|bbc/));

const is = (reason, err, o) => assert.equal(R.reasonOf(err, o), reason);
is("timeout", new Error("x"), { limit: true });
is("port_in_use", Object.assign(new Error("x"), { code: "EADDRINUSE" }), { relay: true });
is("relay", new Error("x"), { relay: true });
is("region", new GuardianBlocked(new Error("x"), true));
is("mozilla_blocked", new GuardianBlocked(new Error("x")));
is("server_blocked", new VpnCheckError("x", false));
is("server_trouble", new VpnCheckError("x", true));
is("signed_out", new FxaError("x"));
for (const [status, reason] of [[401, "signed_out"], [403, "not_turned_on"], [429, "no_data_left"], [500, "other"]]) is(reason, new GuardianError("x", status));
is("other", new Error("my-worker.workers.dev said no"));
is("other", null);
assert.equal(R.wayOf(null), "relay");
assert.equal(R.wayOf({ hub: {} }), "hub");
assert.equal(R.wayOf({ via: "https://x" }), "bridge");
assert.equal(R.wayOf({}), "vpn");
assert.equal(R.systemVersion("win32", "10.0.22631"), "11");
assert.equal(R.systemVersion("win32", "10.0.19045"), "10");
assert.equal(R.systemVersion("darwin", "24.1.0"), "15");
assert.equal(R.systemVersion("darwin", "25.0.0"), "26");
assert.equal(R.systemVersion("linux", "7.3.7-1-omarchy"), "");
console.log("ok - an action's counted by its name, with nothing it says");

// ── nothing before a yes
const file = join(home, ".config", "foxhole-vpn", "reports.json");
const kept = () => JSON.parse(readFileSync(file, "utf8"));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, what) => {
  for (let i = 0; i < 200; i++, await wait(10)) if (ok()) return;
  assert.fail(`never: ${what}`);
};
const TO = "https://reports.example/report";
const sent = [];
let status = 204;
const fake = { platform: "desktop", to: TO, send: async (url, body) => (sent.push({ url, ...JSON.parse(body) }), status), wait: { first: 30, ping: 60, again: 40 } };

assert.equal(new R.Reports({ platform: "desktop" }).state(), null, "Foxhole run from its source has no reports");
assert.equal(new R.Reports({ ...fake, to: null }).state(), null, "nor a build without the Worker's address");
assert.equal(new R.Reports({ ...fake, to: null }).answer(true), false);

let told = 0;
const r = new R.Reports({ ...fake, changed: () => told++ });
assert.deepEqual(r.state(), { ask: false, on: false });
await r.started();
r.did("opened", ["shield"]);
r.connected("vpn", 1000);
r.follow(true, false);
await wait(80);
assert.equal(r.state().ask, false, "not asked through Relay: nothing could be sent");
r.follow(true, true);
assert.equal(r.state().ask, false, "nor at once");
await until(() => r.state().ask, "asked once it's been connected a while");
await until(() => told > 0, "the screens are told");
await wait(150);
assert.equal(existsSync(file), false, "nothing kept before an answer");
assert.equal(sent.length, 0, "nor sent");

// no
assert.equal(r.answer(false), true);
assert.deepEqual(r.state(), { ask: false, on: false }, "asked once");
assert.deepEqual(kept(), { share: false });
r.did("opened", ["shield"]);
await wait(150);
assert.deepEqual(kept(), { share: false });
assert.equal(sent.length, 0);
assert.equal(await r.report(), true);
assert.equal(sent.length, 0, "nothing sent after a no");
assert.equal(new R.Reports(fake).state().on, false);

// yes
r.follow(false, false);
assert.equal(r.answer(true), true);
assert.deepEqual(r.state(), { ask: false, on: true });
const { id } = kept();
assert.match(id, /^\d{1,10}\.\d{1,10}$/);
assert.equal(r.answer(true), true);
assert.equal(kept().id, id, "the same ID, on already");
r.did("opened", ["shield"]);
r.did("opened", ["shield"]);
r.did("setBlockList", ["porn", true]);
r.connected("bridge", 5_000);
r.connectFailed("vpn", "server_blocked");
r.trouble("no_internet");
r.did("update", [], false);
r.count({ name: "feature", feature: "shield", action: "opened", site: "bbc.com" });
r.count({ name: "feature", feature: "bbc.com", action: "opened" });
assert.equal(sent.length, 0, "nothing sent while it's off");
status = 503;
r.follow(true, true);
await until(() => sent.length >= 2, "tried again once it doesn't go through");
assert.equal(Object.keys(kept().counts).length, 6, "kept till it does");
status = 204;
sent.length = 0;
await until(() => sent.length >= 1, "a report");
const [one] = sent;
assert.deepEqual({ ...one, session: "" }, {
  url: TO, v: 1, id, session: "", version: VERSION, platform: "desktop", system: { win32: "windows", darwin: "mac" }[process.platform] ?? "linux", systemVersion: one.systemVersion,
  events: [
    { name: "active" },
    { name: "feature", feature: "shield", action: "opened", times: 2 },
    { name: "connect", result: "ok", way: "bridge", reason: "none", speed: "3_to_10s", times: 1 },
    { name: "connect", result: "failed", way: "vpn", reason: "server_blocked", speed: "none", times: 1 },
    { name: "trouble", kind: "no_internet", times: 1 },
    { name: "feature", feature: "update_button", action: "used", times: 1 },
    { name: "update", result: "failed", times: 1 },
  ],
});
// all of it's the Worker's to pass on: none dropped (a version with a word after it would be)
const { url: _, ...body } = one;
assert.equal(W.toGoogle(body).flatMap((x) => x.events).length, one.events.length, "the Worker passes all of it on");
await until(() => !Object.keys(kept().counts).length, "its counts are done");
r.did("opened", ["data"]);
sent.length = 0;
await until(() => sent.length >= 2, "one every so often");
for (const s of sent) assert.deepEqual(s.events, [{ name: "active" }], "the counts once a day");
assert.equal(Object.keys(kept().counts).length, 1);
writeFileSync(file, JSON.stringify({ ...kept(), day: "2020-01-01" }));
sent.length = 0;
await until(() => sent.length >= 1, "the next day's");
assert.deepEqual(sent[0].events, [{ name: "active" }, { name: "feature", feature: "data", action: "opened", times: 1 }]);
const { session } = sent[0];

// disconnected, connected again: how long it was is counted, and it's another session
r.follow(false, false);
assert.deepEqual(Object.keys(kept().counts).map((k) => JSON.parse(k)), [{ name: "connected_for", length: "under_1h" }]);
sent.length = 0;
await wait(120);
assert.equal(sent.length, 0, "nothing sent while it's off");
r.follow(true, true);
await until(() => sent.length, "connected again");
assert.notEqual(sent[0].session, session);

// many counts, more than go at once
const lots = {};
for (const feature of R.FEATURES) for (const action of ["opened", "used", "on", "off"]) lots[JSON.stringify({ name: "feature", feature, action })] = 2;
writeFileSync(file, JSON.stringify({ ...kept(), day: "", counts: { ...lots, garbage: 3, '{"name":"feature","feature":"bbc.com","action":"used"}': 1 } }));
sent.length = 0;
await until(() => sent.reduce((n, s) => n + s.events.length, 0) > R.FEATURES.length * 4, "all of them");
assert.ok(sent.every((s) => s.events.length <= 81 && JSON.stringify(s).length < 16_000), "each small enough for the Worker");
assert.ok(!JSON.stringify(sent).includes("bbc") && !JSON.stringify(sent).includes("garbage"), "what isn't on the lists isn't sent, from the file either");

// a rule of the user's own in Shield holds them back; its lists don't
sent.length = 0;
for (const match of ["google-analytics.com", "*.google-analytics.com", "reports.example"]) {
  useBlocker(() => ({ lists: [], rules: [{ match, via: "block" }] }));
  await wait(20);
  sent.length = 0;
  await r.report();
  assert.equal(sent.length, 0, `blocked by the user: ${match}`);
}
useBlocker(() => ({ lists: ["ads"], rules: [] }));
await until(() => sent.length, "not by a list");

// off: at once, all of it gone
r.did("opened", ["logs"]);
assert.equal(r.answer(false), true);
assert.deepEqual(kept(), { share: false });
sent.length = 0;
await wait(150);
assert.equal(sent.length, 0, "nothing sent from then on");
assert.deepEqual(kept(), { share: false });
r.answer(true);
assert.notEqual(kept().id, id, "a new ID, turned on again");
// another Foxhole (the terminal's) turned it off: here too
writeFileSync(file, JSON.stringify({ share: false }));
r.did("opened", ["logs"]);
assert.deepEqual(r.state(), { ask: false, on: false });
assert.deepEqual(kept(), { share: false });
// a report on its way as it's turned off: what it sent isn't brought back
r.answer(true);
r.follow(false, false);
r.did("opened", ["logs"]);
let go;
const slow = new R.Reports({ ...fake, send: () => new Promise((res) => (go = () => res(204))) });
const going = slow.report();
await until(() => go, "on its way");
slow.answer(false);
go();
await going;
assert.deepEqual(kept(), { share: false });
console.log("ok - asked once; counted and sent only after a yes, and gone with a no");

// ── crashes and updates
writeFileSync(file, JSON.stringify({ share: true, id: "1.2", versions: { desktop: "1.0.0" }, runs: { 999999999: Date.now(), 999999998: 1000, [process.pid]: Date.now() } }));
const again = new R.Reports(fake);
await again.started();
const counted = () => Object.fromEntries(Object.entries(kept().counts ?? {}).map(([k, n]) => [Object.values(JSON.parse(k)).join(" "), n]));
// gone since: two that ended unasked, one of them this process's number; one from before the computer last started isn't one
assert.deepEqual(counted(), { "update installed": 1, "trouble crash": 2 });
assert.deepEqual(Object.keys(kept().runs), [String(process.pid)]);
assert.equal(kept().versions.desktop, VERSION);
again.ended();
assert.deepEqual(kept().runs, {}, "quit: no crash");
const other = spawn("sleep", ["30"]); // another Foxhole, still running
writeFileSync(file, JSON.stringify({ share: true, id: "1.2", versions: { desktop: VERSION }, runs: { [other.pid]: Date.now() } }));
await again.started();
assert.deepEqual(counted(), {});
assert.ok(kept().runs[other.pid]);
other.kill();
// Android's own list
writeFileSync(file, JSON.stringify({ share: true, id: "1.2", crashed: 5_000 }));
let since;
await new R.Reports({ ...fake, platform: () => "tv", crashes: async (at) => ((since = at), 2) }).started();
assert.equal(since, 5_000);
assert.deepEqual(counted(), { "trouble crash": 2 });
assert.equal(kept().runs && Object.keys(kept().runs).length, 0);
assert.deepEqual(kept().versions, { tv: VERSION });
console.log("ok - crashes and updates");

// ── all the way: Foxhole's report, through the VPN (a stand-in), to the Worker, to Google (a stand-in)
const pem = mkdtempSync(join(tmpdir(), "foxhole-reports-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(pem, "k.pem"), "-out", join(pem, "c.pem"), "-days", "1", "-subj", "/CN=reports.example"], { stdio: "ignore" });
let hits = 0;
const cloudflare = https.createServer({ key: readFileSync(join(pem, "k.pem")), cert: readFileSync(join(pem, "c.pem")) }, async (req, res) => {
  hits++;
  const chunks = [];
  for await (const x of req) chunks.push(x);
  const out = await worker.fetch(new Request(`https://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers, ...(chunks.length && { body: Buffer.concat(chunks) }) }), env);
  res.writeHead(out.status).end();
});
await new Promise((done) => cloudflare.listen(0, "127.0.0.1", done));
mkdirSync(join(home, ".config", "foxhole-vpn"), { recursive: true });
writeFileSync(file, JSON.stringify({ share: true, id: "11.22", counts: { [JSON.stringify(f("news", "opened"))]: 4 } }));
const real = new R.Reports({ platform: "terminal", to: TO });
asked.length = 0;
useTunnel(null);
assert.equal(await real.report(), false, "not connected: not sent");
useTunnel(async () => null);
assert.equal(await real.report(), false, "nor through Relay");
assert.equal(hits, 0);
const hosts = [];
useTunnel(async (host, port) => {
  hosts.push(`${host}:${port}`);
  const s = net.connect(cloudflare.address().port, "127.0.0.1");
  await new Promise((ok) => s.once("connect", ok));
  return s;
});
assert.equal(await real.report(), true);
assert.deepEqual(hosts, ["reports.example:443"], "through the VPN, its name for the far end to look up");
assert.deepEqual(asked[0].body.events.map((e) => [e.name, e.params.feature, e.params.times, e.params.platform]), [["active", undefined, undefined, "terminal"], ["feature", "news", 4, "terminal"]]);
assert.equal(asked[0].body.client_id, "11.22");
assert.deepEqual(kept().counts, {});
globalThis.fetch = realFetch;
console.log("ok - a report goes through the VPN alone, to Google by the Worker");
process.exit(0);
