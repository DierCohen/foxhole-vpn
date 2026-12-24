// node test/hubkeep.test.mjs: Fox Knocks Hub's proxies looked after (hubkeep.ts). A connect's pick among them: one that
// carries nothing gives way to another, and so does one Google refuses, taken after all where there's no better; none
// that carries, the connect fails, and none is held against the next. A move from the one in use: another of its
// country's first. The one in use failing: asked for a page a few times, and kept where one comes (one lost isn't
// reason to move); else moved from, said; with none to move to, said once, and tried again till one's found or it
// carries again; not for a network that's gone. And what has it looked at (proxy.ts): connections through it refused,
// or given nothing back, some in a row with nothing through it meanwhile, where its handshake answers. The hub's
// proxies, the pages and Google are stand-ins.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import net from "node:net";
import tls from "node:tls";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-hubkeep-"));
delete process.env.FOXHOLE_BRIDGE;
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 120_000).unref();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 5000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(10);
  return ok();
};

const dir = mkdtempSync(join(tmpdir(), "foxhole-hubkeep-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) };
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));

// the network: up (proxy.ts reach knocks at Cloudflare's, Microsoft's and the country's own sites), till it's taken down
const door = await listen(net.createServer((s) => s.destroy()));
let worldUp = true;
const realConnect = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/cloudflare\.com|microsoft|digikala|aparat|^ya\.ru$|^vk\.com$/.test(o.host ?? "")) return realConnect(o, ...rest);
  const { lookup: _, ...to } = o;
  return realConnect({ ...to, host: "127.0.0.1", port: worldUp ? door : 1 }, ...rest);
};

// what a hub proxy comes out at: a page, an echo, and Google (200, or 403 where it takes the address for Iran's)
const page = await listen(net.createServer((s) => s.on("error", () => {}).once("data", () => s.end("HTTP/1.1 200 OK\r\nContent-Length: 2\r\nConnection: close\r\n\r\nhi"))));
const echo = await listen(net.createServer((s) => s.on("error", () => {}).pipe(s)));
const google = (status) => listen(tls.createServer(keys, (s) => s.on("error", () => {}).once("data", () => s.end(`HTTP/1.1 ${status}\r\nContent-Length: 0\r\nConnection: close\r\n\r\n`))));
const [takes, refuses] = [await google("200 OK"), await google("403 Forbidden")];

/** A hub proxy: how it does is `its.how`: "good"; "new", it refuses its login the first time for each site (407); "iran", Google refuses it; "refuse", every CONNECT's refused; "mute", taken and nothing given back; "cut", then closed as it's said something; "shut", closed at once. */
async function hubProxy(how, place = "Germany") {
  const its = { how, asked: [], country: { Germany: "DE", France: "FR" }[place] };
  const server = tls.createServer(keys, (s) => {
    s.on("error", () => {});
    s.once("data", (d) => {
      const [, host] = /^CONNECT (\S+?):\d+ /.exec(String(d));
      const first = !its.asked.includes(host);
      its.asked.push(host);
      if (its.how === "new" && first) return void s.end("HTTP/1.1 407 Proxy Authentication Required\r\n\r\n");
      if (its.how === "refuse") return void s.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
      if (its.how === "shut") return void s.end("HTTP/1.1 200 OK\r\n\r\n");
      if (its.how === "mute" || its.how === "cut") return s.write("HTTP/1.1 200 OK\r\n\r\n"), void (its.how === "cut" && s.once("data", () => s.end()));
      const t = realConnect({ host: "127.0.0.1", port: host === "analytics.google.com" ? (its.how === "iran" ? refuses : takes) : host === "echo.example" ? echo : page }, () => {
        s.write("HTTP/1.1 200 OK\r\n\r\n");
        s.pipe(t).pipe(s);
      });
      t.on("error", () => s.destroy());
    });
  });
  its.server = { hostname: "localhost", port: await listen(server), quarantined: false, hub: { username: "u", password: "p", place, country: its.country } };
  return its;
}
const { HubKeeper, HubTries, GoogleRefuses, forgetHub, hubNote, stillCarries } = await import("../dist/hubkeep.js");
const { useSplit } = await import("../dist/split.js");
const { googleTakes, startProxy, onServerTrouble, VpnCheckError, NET_CUT } = await import("../dist/proxy.js");
const { networkChanged } = await import("../dist/roam.js");
const hubOf = (...its) => ({ code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: its.map((x) => x.server) });
const pass = { currentPass: async () => assert.fail("a hub proxy needs no pass") };

/** A connect, as controller.js's, tui.ts's and cli.ts's are made: the server it's on, and those it looked through; throws as it fails. */
async function connect(country, from = null, heard = () => true) {
  const hubs = new HubTries(heard, from, country);
  const looked = [];
  for (;;) {
    const s = hubs.next ?? country.servers.filter((x) => hubs.answers(x) !== false)[0] ?? country.servers[0];
    looked.push(s);
    try {
      await hubs.check(pass, s);
      return { on: s, looked };
    } catch (err) {
      if (!hubs.again(err, country)) throw Object.assign(err, { looked });
    }
  }
}

// ── whether Google takes the address it comes out at
{
  const [good, iran, refused] = [await hubProxy("good"), await hubProxy("iran"), await hubProxy("refuse")];
  assert.equal(await googleTakes(good.server), true);
  assert.equal(await googleTakes(iran.server), false, "403: refused as Iran is");
  assert.equal(await googleTakes(refused.server), null, "the proxy refuses: it can't be told");
  assert.deepEqual(good.asked, ["analytics.google.com"]);
}

// ── one that refuses its login at first, as a proxy just come to does: asked again
{
  const it = await hubProxy("new");
  assert.equal(await googleTakes(it.server), true, "Google, at the second ask");
  const r = await connect(hubOf(it, await hubProxy("good")));
  assert.equal(r.on, it.server, "a connect's page too");
  const handle = await startProxy({ ...pass, server: it.server, anyServer: it.server }, "127.0.0.1", 0);
  const c = realConnect({ host: "127.0.0.1", port: handle.port });
  c.on("error", () => {});
  c.write("CONNECT echo.example:7 HTTP/1.1\r\n\r\n");
  assert.match(String(await new Promise((r) => c.once("data", r))), / 200 /, "and an app's connection");
  c.destroy();
  await handle.close();
}

// ── a connect's pick
{
  const [dead, iran, good] = [await hubProxy("refuse"), await hubProxy("iran"), await hubProxy("good")];
  let r = await connect(hubOf(dead, good));
  assert.deepEqual(r.looked, [dead.server, good.server], "the first carries nothing: another");
  r = await connect(hubOf(dead, good));
  assert.deepEqual(r.looked, [good.server], "nor is it picked at the next connect");
  r = await connect(hubOf(iran, good));
  assert.deepEqual(r.looked, [iran.server, good.server], "Google refuses the first: another");
  r = await connect(hubOf(iran, dead));
  assert.equal(r.on, iran.server, "no better one: that one, Google or not");
  assert.deepEqual(r.looked, [iran.server, iran.server], "not through one that's known to carry nothing");
  iran.asked.length = 0;
  await connect(hubOf(iran));
  assert.ok(!iran.asked.includes("analytics.google.com"), "known already: not asked of Google again");
  // silent on this network (heard): not tried
  forgetHub();
  r = await connect(hubOf(dead, iran, good), null, (s) => s !== iran.server);
  assert.deepEqual(r.looked, [dead.server, good.server], "one that doesn't answer here isn't tried");
  // none carries: it fails as the last did, and none's held against the next connect (the network, more likely)
  forgetHub();
  const dead2 = await hubProxy("mute");
  dead2.how = "refuse";
  await assert.rejects(connect(hubOf(dead, dead2)), (err) => err instanceof VpnCheckError && err.looked.length === 2, "each tried, once");
  r = await connect(hubOf(dead, good));
  assert.deepEqual(r.looked, [dead.server, good.server], "tried again at the next");
  // a connect's tries end
  const many = await Promise.all(Array.from({ length: 12 }, () => hubProxy("refuse")));
  const all = await connect(hubOf(...many)).catch((err) => err);
  assert.equal(all.looked.length, 8, `some of them, not all (${all.looked.length})`);
  const refused = await Promise.all(Array.from({ length: 6 }, () => hubProxy("iran")));
  r = await connect(hubOf(...refused));
  assert.deepEqual([r.looked.length, r.on], [4, refused[0].server], "Google refuses a few: the first of those, not all of them asked");
  // Firefox VPN's own isn't the hub's to judge
  const own = { hostname: "localhost", port: 1, quarantined: false };
  const tries = new HubTries(() => true);
  await assert.rejects(tries.check({ currentPass: async () => ({ token: "t" }) }, own), VpnCheckError);
  assert.equal(tries.again(new VpnCheckError("x", false), hubOf(good)), false);
  assert.ok(!(new GoogleRefuses("x") instanceof VpnCheckError));
}

// ── a move: another of the country it's leaving, before another country's
{
  for (let i = 0; i < 5; i++) {
    forgetHub();
    const [was, fr1, fr2, de] = [await hubProxy("refuse"), await hubProxy("good", "France"), await hubProxy("good", "France"), await hubProxy("good")];
    let r = await connect(hubOf(fr1, was, fr2, de), was.server);
    assert.deepEqual(r.looked, [de.server], "Germany's other");
    de.how = "refuse";
    r = await connect(hubOf(fr1, was, fr2, de), was.server);
    assert.equal(r.looked[0], de.server);
    assert.ok([fr1.server, fr2.server].includes(r.on), "none of Germany's: another country's");
    // those found dead lately are tried too, where there's no other: it may have been a bad moment of the network's
    fr1.how = fr2.how = "refuse";
    await connect(hubOf(fr1, fr2, de, was), was.server).catch(() => {});
    was.how = "refuse";
    de.how = "good";
    r = await connect(hubOf(was, de), was.server);
    assert.equal(r.on, de.server, "the one there's left, found dead before");
  }
}

// ── the one in use: kept while it carries
const waits = { tries: 3, between: 20, page: 800, again: [60, 60] };
{
  forgetHub();
  const it = await hubProxy("good");
  assert.equal(await stillCarries(pass, it.server, undefined, 3, 20, 800), true);
  it.how = "refuse";
  setTimeout(() => (it.how = "good"), 10);
  assert.equal(await stillCarries(pass, it.server, undefined, 3, 60, 800), true, "a page at the second ask");
  it.how = "mute";
  assert.equal(await stillCarries(pass, it.server, undefined, 2, 20, 200), false, "none in either");
  it.asked.length = 0;
  let asks = 0;
  assert.equal(await stillCarries(pass, it.server, () => ++asks > 1, 5, 20, 100), false);
  assert.equal(it.asked.length, 2, "moved meanwhile: not asked again (a page of each, once)");
}
/** A HubKeeper on `its` proxy; `next`: what a move goes to (null: none). What it's said, in order. */
const keeper = (its) => {
  const k = { conn: { ...pass, server: its.server }, next: null, said: [], moves: 0, busy: false };
  k.keep = new HubKeeper({
    conn: () => k.conn,
    idle: () => !k.busy,
    move: async () => (k.moves++, k.next ? ((k.conn.server = k.next.server), "moved") : "failed"),
    moved: () => k.said.push("moved"),
    lost: () => k.said.push("lost"),
    back: () => k.said.push("back"),
    offline: (said) => k.said.push(said),
    waits,
  });
  return k;
};
{
  forgetHub();
  const [it, other] = [await hubProxy("good"), await hubProxy("good")];
  let k = keeper(it);
  assert.equal(k.keep.trouble(), true, "a hub proxy's: this one's to look at");
  await sleep(200);
  assert.deepEqual([k.said, k.moves], [[], 0], "it carries: stayed on, and nothing said");
  k.conn.server = { hostname: "own", port: 1 };
  assert.equal(k.keep.trouble(), false, "Firefox VPN's own: not this one's");

  // it carries nothing: moved, once, though its connections fail many at a time
  k = keeper(it);
  it.how = "refuse";
  k.next = other;
  for (let i = 0; i < 5; i++) k.keep.trouble();
  assert.ok(await until(() => k.said.length));
  await sleep(100);
  assert.deepEqual([k.said, k.moves], [["moved"], 1]);

  // something else under way (a connect): not looked at
  k = keeper(it);
  k.busy = true;
  assert.equal(k.keep.trouble(), true);
  await sleep(200);
  assert.equal(k.moves, 0);

  // none to move to: said once, tried again by itself, till there's one
  k = keeper(it);
  k.keep.trouble();
  assert.ok(await until(() => k.moves >= 3), "tried again by itself");
  assert.deepEqual(k.said, ["lost"], "said once");
  k.next = other;
  assert.ok(await until(() => k.said.length > 1));
  assert.deepEqual(k.said, ["lost", "moved"]);

  // or till the one in use carries again
  k = keeper(it);
  k.keep.trouble();
  assert.ok(await until(() => k.said.length));
  it.how = "good";
  assert.ok(await until(() => k.said.length > 1));
  assert.deepEqual(k.said, ["lost", "back"]);

  // disconnected meanwhile: no more tries
  it.how = "refuse";
  k = keeper(it);
  k.keep.trouble();
  assert.ok(await until(() => k.said.length));
  k.conn.server = null;
  k.keep.reset();
  const moves = k.moves;
  await sleep(300);
  assert.equal(k.moves, moves);

  // the network's gone: that's said, not the proxy's end
  k = keeper(it);
  worldUp = false;
  k.keep.trouble();
  assert.ok(await until(() => k.said.length, 15_000));
  assert.equal(k.moves, 0, "not moved");
  assert.ok(!["moved", "lost", "back"].includes(k.said[0]), k.said[0]);
  worldUp = true;
}

// ── what has it looked at: through the local proxy, as an app's connections go. The network's looked at twice a minute
// at most: the clock's put forward for each
{
  let skew = 0;
  const realNow = Date.now;
  Date.now = () => realNow() + skew;
  let troubles = 0;
  onServerTrouble(() => void troubles++);
  const it = await hubProxy("good");
  const conn = { ...pass, server: it.server, anyServer: it.server };
  const handle = await startProxy(conn, "127.0.0.1", 0);
  /** An app's connection: CONNECT, `says` sent, and what came back of it (null: nothing, closed or after `ms`). */
  const app = (says = "hello", ms = 2000) =>
    new Promise((resolve) => {
      const c = realConnect({ host: "127.0.0.1", port: handle.port });
      const done = (got) => (clearTimeout(timer), c.destroy(), resolve(got));
      const timer = setTimeout(() => done(null), ms);
      c.on("error", () => {}).on("close", () => done(null));
      c.write("CONNECT echo.example:7 HTTP/1.1\r\n\r\n");
      c.once("data", (d) => {
        if (!/ 200 /.test(String(d))) return done(String(d).split("\r\n")[0]);
        c.once("data", (got) => done(String(got)));
        if (says) c.write(says);
      });
    });
  const settle = () => sleep(250); // the look at the network
  assert.equal(await app(), "hello", "a good one");
  it.how = "refuse";
  assert.match(await app(), / 502 /);
  assert.match(await app(), / 502 /);
  await settle();
  assert.equal(troubles, 0, "two refused: a site's, maybe");
  await app();
  await settle();
  assert.equal(troubles, 1, "three in a row: it's looked at");
  // something through it meanwhile: not in a row
  skew += 31_000;
  for (let i = 0; i < 3; i++) {
    it.how = "refuse";
    await app();
    await app();
    it.how = "good";
    assert.equal(await app(), "hello");
  }
  await settle();
  assert.equal(troubles, 1, "one that carries between them: not looked at");
  // taken, and closed with nothing given back
  it.how = "cut";
  for (let i = 0; i < 3; i++) assert.equal(await app(), null);
  await settle();
  assert.equal(troubles, 2, "closed with nothing given back, three in a row");
  // the apps' own doing: hung up before an answer, or nothing said
  skew += 31_000;
  it.how = "mute";
  for (let i = 0; i < 4; i++) await app("hello", 100);
  it.how = "shut";
  for (let i = 0; i < 4; i++) await app("", 500);
  await settle();
  assert.equal(troubles, 2, "apps' that hung up, or said nothing: not the proxy's");
  // taken, and silent
  it.how = "mute";
  skew += 31_000;
  await Promise.all(Array.from({ length: 3 }, () => app("hello", 11_000)));
  await settle();
  assert.equal(troubles, 3, "nothing given back in a while: it's looked at");
  // closed as this computer left their network for another
  skew += 31_000;
  const cut = Promise.all(Array.from({ length: 4 }, () => app("hello", 5000)));
  await sleep(300);
  networkChanged("192.0.2.7");
  await cut;
  await settle();
  assert.equal(troubles, 3, "a change of network: not the proxy's");
  // another in use by then: the old one's connections aren't its
  skew += 31_000;
  it.how = "mute";
  const left = Promise.all(Array.from({ length: 4 }, () => app("hello", 11_000)));
  await sleep(300);
  conn.server = (await hubProxy("good")).server;
  await left;
  await settle();
  assert.equal(troubles, 3, "one that's left: not the one in use's");

  // a move drops what's open through the one left, but nothing that goes around the VPN
  let way = "vpn";
  useSplit(() => ({ default: way, rules: [] }));
  const open = async (to) => {
    const c = realConnect({ host: "127.0.0.1", port: handle.port });
    const it = { c, closed: false };
    c.on("error", () => {}).on("close", () => (it.closed = true));
    c.write(`CONNECT ${to} HTTP/1.1\r\n\r\n`);
    const got = new Promise((r) => c.once("data", r));
    c.write("hello");
    assert.match(String(await got), / 200 /);
    return it;
  };
  const through = await open("echo.example:7");
  way = "direct";
  const around = await open(`127.0.0.1:${echo}`);
  way = "vpn";
  handle.reset(true);
  assert.ok(await until(() => through.closed), "dropped");
  await sleep(50);
  assert.equal(around.closed, false, "left alone");
  handle.reset();
  assert.ok(await until(() => around.closed), "a switch's drops them all");
  await handle.close();
  Date.now = realNow;
}

// ── the words of its notifications
assert.deepEqual(hubNote("moved", "Germany"), { title: "Fox Knocks Hub moved to another proxy", body: "The last one stopped working. Your new location: Germany." });
assert.equal(hubNote("moved").body, "The last one stopped working.");
assert.equal(hubNote("lost").title, "Fox Knocks Hub lost its connection");
assert.equal(hubNote("back").title, "Fox Knocks Hub works again");

console.log("ok - hubkeep: a connect's pick that carries nothing, or that Google refuses, gives way to another; the one in use is kept while it carries, and left for another, of its country first, once it doesn't; none, said once and tried again; connections through it refused or given nothing back have it looked at");
process.exit(0);
