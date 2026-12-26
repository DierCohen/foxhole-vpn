// node test/internet.test.mjs: internet.ts, whether the internet's there while the VPN's off (the dot under the big
// status). Its looks are played here: one that finds nothing is said once a second agrees; none while it isn't on
// screen; and what's known is forgotten then. And reach() for them: sites at home knocked at only if the world's don't open.
import assert from "node:assert/strict";
import net from "node:net";

const { Internet } = await import("../dist/internet.js");
const { reach } = await import("../dist/proxy.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 2000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(5);
  return ok();
};

let now = "online", looks = 0;
const said = [];
const i = new Internet(() => said.push(i.is), async () => (looks++, now), 40, 10);
await sleep(60);
assert.equal(looks, 0, "no look till it's on screen");
i.now();
assert.equal(looks, 0, "nor one asked for");

i.follow(true);
assert.ok(await until(() => i.is === "online"), "on screen: looked at, at once");
await until(() => looks >= 4);
assert.deepEqual(said, ["online"], "told once, not at each look");

// one look that finds nothing, between two that do: a slow network's, not said
now = "offline";
const n = looks;
await until(() => looks > n);
now = "online";
await sleep(80);
assert.deepEqual(said, ["online"], "one look alone doesn't say it's gone");

now = "offline";
assert.ok(await until(() => i.is === "offline"), "two do");
now = "cut";
assert.ok(await until(() => i.is === "cut"), "abroad's cut off");
now = "online";
assert.ok(await until(() => i.is === "online"), "back: at the first look");
assert.deepEqual(said, ["online", "offline", "cut", "online"]);
now = null;
assert.ok(await until(() => i.is === null), "it can't be told (the kill switch on): not known");

i.saw("offline");
assert.equal(i.is, "offline", "a connect's own look is taken as it is");
i.follow(false);
assert.equal(i.is, null, "off the screen: forgotten");
const m = looks;
await sleep(80);
assert.ok(looks <= m + 1, "and no more looks");

// a look under way as it goes off the screen says nothing
let answer;
const told = [];
const slow = new Internet(() => told.push(slow.is), () => new Promise((r) => (answer = r)), 40, 10);
slow.follow(true);
slow.follow(false);
answer("online");
await sleep(20);
assert.deepEqual([slow.is, told], [null, []]);
// and one asked for meanwhile (another network) has a look of its own after it, the first unheeded
slow.follow(true);
const first = answer;
slow.now();
first("offline");
assert.ok(await until(() => answer !== first), "looked at again");
answer("online");
assert.ok(await until(() => slow.is === "online"));
assert.deepEqual(told, ["online"]);
slow.follow(false);

// reach(…, false): the sites at home aren't knocked at while the world opens
const door = net.createServer((s) => s.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
const realConnect = net.connect;
const HOME = /digikala|aparat|^ya\.ru$|^vk\.com$/, WORLD = /cloudflare|microsoft/;
let worldUp = true;
const dialed = [];
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !(HOME.test(o.host) || WORLD.test(o.host))) return realConnect(o, ...rest);
  dialed.push(o.host);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: HOME.test(o.host) || worldUp ? door.address().port : 1 }, ...rest);
};
assert.equal(await reach(undefined, false), "online");
assert.ok(dialed.length && !dialed.some((h) => HOME.test(h)), "home's left alone");
worldUp = false;
assert.equal(await reach(undefined, false), "cut");
assert.ok(dialed.some((h) => HOME.test(h)), "till the world doesn't open");
net.connect = realConnect;
door.close();
console.log("internet: ok");
