// node list.test.mjs: the Locations on a bad network (controller.js #loadList). The list kept from last time is shown at
// once, while Mozilla's is asked for and nothing answers, then Mozilla's in its place; with none kept, one that didn't
// come is loaded again by itself, once the internet's back, or in a while where it was there all along; not while a
// load's under way. Mozilla's a stand-in that answers, fails or stays silent; the network's sites, a door here or port 1.
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import { EventEmitter } from "node:events";
import { tmpdir } from "node:os";
import { join } from "node:path";

const HOME = (process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-list-"))); // userHome()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 8000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(25);
  return ok();
};
// the wait before a list that didn't come is asked for again (LIST_AGAIN_MS), shorter here
const realTimeout = globalThis.setTimeout;
globalThis.setTimeout = (fn, ms, ...rest) => realTimeout(fn, ms === 20_000 ? 300 : ms, ...rest);

const door = net.createServer((sock) => sock.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
let worldUp = true;
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/digikala|aparat|^ya\.ru$|^vk\.com$|cloudflare|microsoft/.test(o.host)) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: worldUp ? door.address().port : 1 }, ...rest);
};
// Google doesn't answer: what fails is the network, not Mozilla blocked on it (guardian.ts reachable)
const realRequest = https.request;
https.request = (o, ...rest) => {
  if (o?.host !== "script.google.com") return realRequest(o, ...rest);
  const req = Object.assign(new EventEmitter(), { end() {}, destroy() {} });
  setImmediate(() => req.emit("error", new Error("ENETUNREACH")));
  return req;
};

const listOf = (...codes) => ({ data: codes.map((code) => ({ code, name: code, cities: [{ servers: [{ hostname: `${code.toLowerCase()}.example`, port: 443 }] }] })) });
const { Controller } = await import("./controller.js");
let asked = 0, answer = null; // Mozilla's: a list, "fail", or null: silent till `later` is called with one
let later = () => {};
(await import("./dist/guardian.js")).useDirect(async () => {
  asked++;
  const said = answer ?? (await new Promise((r) => (later = r)));
  if (said === "fail") throw new Error("ENETUNREACH");
  return Response.json(said);
});
const make = () => new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
const codes = (c) => c.state().countries.map((x) => x.code).filter((x) => x !== "FASTEST" && x !== "HUB").sort().join();
const dir = join(HOME, ".config", "foxhole-vpn");
const file = join(dir, "serverlist.json");
mkdirSync(dir, { recursive: true });

// ── a list kept: shown at once, Mozilla silent; then Mozilla's ──────────────────────────────────────────────────────
writeFileSync(file, JSON.stringify(listOf("DE", "NL")));
let c = make();
let load = c.reloadList();
assert.ok(await until(() => codes(c) === "DE,NL", 1000), "the list kept is shown while Mozilla's silent");
assert.equal(c.state().listError, null);
assert.ok(c.state().selected, "and there's one to connect to");
assert.equal(c.reloadList(), load, "one load at a time");
await until(() => asked === 1);
later(listOf("DE", "FR", "NL"));
await load;
assert.equal(codes(c), "DE,FR,NL", "Mozilla's in its place once it's come");

// one that fails: the list kept stays, with no error over it
answer = "fail";
c = make();
await c.reloadList();
assert.deepEqual([codes(c), c.state().listError], ["DE,FR,NL", null], "Mozilla's didn't come: the list kept stays");

// a kept file that isn't a list of countries stops nothing
writeFileSync(file, JSON.stringify({ data: [{ code: "DE", cities: 5 }, null] }));
answer = listOf("SE");
c = make();
await c.reloadList();
assert.equal(codes(c), "SE", "a broken file: Mozilla's all the same");

// ── none kept, no internet: said, and loaded by itself once it's back ───────────────────────────────────────────────
rmSync(file);
[worldUp, answer] = [false, "fail"];
c = make();
await c.reloadList();
assert.match(c.state().listError ?? "", /server list failed/, "none kept: said");
await sleep(3500); // a look or more at the network: still down
assert.match(c.state().listError ?? "", /server list failed/, "still said while there's no internet");
[worldUp, answer] = [true, listOf("DE")];
assert.ok(await until(() => codes(c) === "DE"), "the internet back: loaded by itself, with no Try again");
assert.equal(c.state().listError, null);

// ── none kept, the internet there: asked for again in a while ───────────────────────────────────────────────────────
rmSync(file);
answer = "fail";
c = make();
await c.reloadList();
assert.match(c.state().listError ?? "", /server list failed/);
answer = listOf("JP");
assert.ok(await until(() => codes(c) === "JP"), "asked for again by itself");
const n = asked;
await sleep(1000);
assert.equal(asked, n, "and once it's come, no more");

net.connect = realConnect;
https.request = realRequest;
door.close();
rmSync(HOME, { recursive: true, force: true });
console.log("ok - list: the one kept is shown at once on a bad network, and Mozilla's in its place; none kept, it's loaded again by itself once the internet's back, or in a while");
process.exit(0); // the controller's looks go on in the background
