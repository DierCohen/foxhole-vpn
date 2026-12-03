// node test/reach.test.mjs: proxy.ts reach(), the look at the network the window's offline dialog and a connection
// that lost the internet go by (Iran's or Russia's own sites, as picked, and the world's, sent here: a door that
// opens, or port 1, refused), and watchReach(), its looks every few seconds; netState() on it, as the VPN's failed
// dials have it. A look that isn't online logs what each site answered, its name's lookup through dns.lookup here.
import assert from "node:assert/strict";
import net from "node:net";
import dnsPromises from "node:dns/promises";
import { syncBuiltinESMExports } from "node:module";

const { reach, watchReach, netState, NET_CUT, NET_OFF } = await import("../dist/proxy.js");
const { useSplit } = await import("../dist/split.js");
const { logLines } = await import("../dist/log.js");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const door = net.createServer((sock) => sock.destroy());
await new Promise((r) => door.listen(0, "127.0.0.1", r));
const realConnect = net.connect;
const IRAN = /digikala|aparat/, RUSSIA = /^(ya\.ru|vk\.com)$/, WORLD = /cloudflare|microsoft/;
const LOOKED = /digikala|aparat|^ya\.ru$|^vk\.com$|cloudflare|microsoft/;
let iranUp = false, russiaUp = false, worldUp = false, names = 0;
const dialed = new Set();
net.connect = (o, ...rest) => {
  if (typeof o !== "object") return realConnect(o, ...rest);
  const up = IRAN.test(o.host) ? iranUp : RUSSIA.test(o.host) ? russiaUp : WORLD.test(o.host) ? worldUp : null;
  if (up === null) return realConnect(o, ...rest);
  names++; // by name: the lookup's Node's (lookupOnce), not done before
  dialed.add(o.host);
  const { lookup: _, ...rest0 } = o;
  return realConnect({ ...rest0, host: "127.0.0.1", port: up ? door.address().port : 1 }, ...rest);
};

assert.equal(await reach(), "offline", "nothing opens: offline");
assert.ok(names >= 2, "the sites dialed by name");
iranUp = true;
assert.equal(await reach(), "cut", "Iran's own sites only: cut off");
assert.equal(await netState(), NET_CUT, "netState says so in words");
worldUp = true;
assert.equal(await reach(), "online", "the world opens: online");
assert.equal(await netState(), null);
[iranUp, worldUp] = [false, false];
assert.equal(await netState(), NET_OFF);
russiaUp = true;
assert.equal(await reach(), "cut", "with no country picked, Russia's own sites count too");
russiaUp = false;
assert.ok(!/Iran|Russia/.test(NET_CUT + NET_OFF), "the words name no country: they're the same everywhere");

// a country picked (its sites direct): only its own sites are looked at
let split = { default: "vpn", rules: [], smart: "ru" };
useSplit(() => split);
dialed.clear();
iranUp = true;
assert.equal(await reach(), "offline", "Russia's picked: Iran's sites don't count");
assert.ok(dialed.has("ya.ru") && dialed.has("vk.com") && ![...dialed].some((h) => IRAN.test(h)), "Russia's dialed, Iran's not");
[iranUp, russiaUp] = [false, true];
assert.equal(await reach(), "cut", "Russia's own sites only: cut off");
assert.equal(await netState(), NET_CUT);
split = { default: "vpn", rules: [], smart: true };
dialed.clear();
assert.equal(await reach(), "offline", "Iran's picked: Russia's sites don't count");
assert.ok(dialed.has("www.digikala.com") && ![...dialed].some((h) => RUSSIA.test(h)), "Iran's dialed, Russia's not");
[iranUp, russiaUp] = [true, false];
assert.equal(await reach(), "cut", "Iran's own sites only: cut off");
split = { default: "vpn", rules: [] };
iranUp = false;

// a site that takes no answer at all (a dropped packet): the look ends at its time, not the system's
net.connect = (o, ...rest) => (typeof o === "object" && LOOKED.test(o.host) ? new net.Socket() : realConnect(o, ...rest));
const t0 = Date.now();
assert.equal(await reach(200), "offline", "silence: offline");
assert.ok(Date.now() - t0 < 1000, "within its time");
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !LOOKED.test(o.host)) return realConnect(o, ...rest);
  const { lookup: _, ...rest0 } = o;
  return realConnect({ ...rest0, host: "127.0.0.1", port: (WORLD.test(o.host) ? worldUp : IRAN.test(o.host) ? iranUp : russiaUp) ? door.address().port : 1 }, ...rest);
};

// watchReach: a look every `ms`, one at a time; now() at once; nothing after stop()
const looks = [];
const watch = watchReach((r) => looks.push(r), 30);
await sleep(200);
assert.ok(looks.length >= 2 && looks.every((r) => r === "offline"), "looks again and again while offline");
worldUp = true;
watch.now();
for (let i = 0; looks.at(-1) !== "online" && i < 50; i++) await sleep(20);
assert.equal(looks.at(-1), "online", "the internet back, seen");
watch.stop();
const n = looks.length;
await sleep(150);
assert.equal(looks.length, n, "no look after stop()");

// the log: a look that isn't online says what each site answered (where its name was found, or the lookup's code; the
// connection's code, or no answer in its time), once while that stays the same; online, nothing, and the next that
// isn't is logged again. The names looked up here: found at 127.0.0.1, not found (EAI_AGAIN), or no answer at all
let dns = "found";
const realLookup = dnsPromises.lookup;
dnsPromises.lookup = (host, opts) => {
  if (!LOOKED.test(host)) return realLookup(host, opts);
  if (dns === "hangs") return new Promise(() => {});
  if (dns === "down") return Promise.reject(Object.assign(new Error(`getaddrinfo EAI_AGAIN ${host}`), { code: "EAI_AGAIN" }));
  return Promise.resolve({ address: "127.0.0.1", family: 4 });
};
syncBuiltinESMExports(); // proxy.ts's lookup, the one above
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !LOOKED.test(o.host)) return realConnect(o, ...rest);
  const up = WORLD.test(o.host) ? worldUp : IRAN.test(o.host) ? iranUp : russiaUp;
  return realConnect({ ...o, port: up ? door.address().port : 1 }, ...rest); // by name, through proxy.ts's lookup
};
const checks = () => logLines.filter((l) => l.slice(10).startsWith("network check: "));
[worldUp, iranUp, russiaUp] = [false, false, false];
const n0 = checks().length;
assert.equal(await reach(), "offline");
assert.equal(checks().length, n0 + 1, "offline: logged");
assert.equal(checks().at(-1).slice(10),
  "network check: nothing opens — abroad: www.cloudflare.com (127.0.0.1) ECONNREFUSED, www.microsoft.com (127.0.0.1) ECONNREFUSED; " +
  "at home: www.digikala.com (127.0.0.1) ECONNREFUSED, www.aparat.com (127.0.0.1) ECONNREFUSED, ya.ru (127.0.0.1) ECONNREFUSED, vk.com (127.0.0.1) ECONNREFUSED",
  "each site, where it was found and what it answered");
assert.equal(await reach(), "offline");
assert.equal(checks().length, n0 + 1, "the same again: not logged again");
dns = "down";
assert.equal(await reach(), "offline");
assert.equal(checks().length, n0 + 2, "the names not found now: logged");
assert.match(checks().at(-1), /abroad: www\.cloudflare\.com DNS EAI_AGAIN, www\.microsoft\.com DNS EAI_AGAIN; at home: www\.digikala\.com DNS EAI_AGAIN,/, "with the lookup's code");
dns = "found";
iranUp = true;
assert.equal(await reach(), "cut");
assert.match(checks().at(-1), /network check: only sites at home open — abroad: www\.cloudflare\.com \(127\.0\.0\.1\) ECONNREFUSED, www\.microsoft\.com \(127\.0\.0\.1\) ECONNREFUSED; at home: www\.(digikala|aparat)\.com \(127\.0\.0\.1\) opens$/,
  "cut off: the world's answers, and the site at home that opened");
worldUp = true;
const n1 = checks().length;
assert.equal(await reach(), "online");
assert.equal(checks().length, n1, "online: nothing logged");
[worldUp, iranUp] = [false, false];
assert.equal(await reach(), "offline");
assert.equal(checks().length, n1 + 1, "offline again after it was online: logged again, though it's as before");
dns = "hangs";
assert.equal(await reach(200), "offline");
assert.match(checks().at(-1), /abroad: www\.cloudflare\.com no DNS answer in 0\.2 s, www\.microsoft\.com no DNS answer in 0\.2 s;/, "a lookup with no answer: said so, in the look's time");

dnsPromises.lookup = realLookup;
syncBuiltinESMExports();
net.connect = realConnect;
door.close();
console.log("ok - reach: online, cut off (the country's own sites only: Iran's or Russia's, as picked, both with none) or offline, by name and within its time; watchReach looks till it's stopped; not online, what each site answered is logged, once while it's the same");
