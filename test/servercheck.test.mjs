// node test/servercheck.test.mjs: which of Firefox VPN's servers answer on this network (servercheck.ts), for the
// Locations to say before one's picked. The look at a server (proxy.ts knockServer, on the connect's own dial): its TLS
// handshake, the server's hello timed, against one that answers, a port that refuses, one that takes the connection and
// says nothing, one slow to say hello, and one that drops the first handshake's hello. Then the looks' book: a silence
// said only once a server's answered (or the network's found up), a network that's down saying nothing, one look at a
// time and not again till it's old, what a connect heard, another network, the head's count and when, the quickest that
// answers, steady times, a second knock before a server that answered is called blocked, "Fastest here"'s pick, the
// server in use failing, the log, a location with many servers (its doors) knocked on till three answer, the knock
// before a connect to one, "Fox Knocks Hub"'s hub proxies after its own and its bridge's, and a pick among a country's
// servers by what's heard.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in server's own certificate

import assert from "node:assert/strict";
import net from "node:net";
import tls from "node:tls";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
process.env.HOME = process.env.USERPROFILE = mkdtempSync(path.join(os.tmpdir(), "foxhole-home-")); // nothing in ~/.config
const { knockServer } = await import("../dist/proxy.js");
const { ServerCheck, STALE_MS, sortLocations } = await import("../dist/servercheck.js");
const { hubAlone, pickServer } = await import("../dist/serverlist.js");
const { logLines } = await import("../dist/log.js");

setTimeout(() => {
  console.error("FAIL - test timed out");
  process.exit(1);
}, 30000).unref();

// ── the look at a server
const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-servercheck-"));
const key = path.join(dir, "k.pem"), cert = path.join(dir, "c.pem");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", key, "-out", cert, "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));

const answers = tls.createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (s) => s.on("error", () => {}));
const port = await listen(answers);
const ms = await knockServer({ hostname: "localhost", ip: "127.0.0.1", port });
assert.ok(Number.isInteger(ms) && ms >= 1 && ms < 2000, `one that answers: the ms it took (${ms})`);
assert.ok(Number.isInteger(await knockServer({ hostname: "localhost", port })), "by its name, looked up");

const refuses = net.createServer();
const closed = await listen(refuses);
await new Promise((r) => refuses.close(r)); // nothing listens there now
assert.equal(await knockServer({ hostname: "localhost", ip: "127.0.0.1", port: closed }), null, "a port that refuses: null");

const held = [];
const silent = net.createServer((s) => (held.push(s), s.on("error", () => {}))); // takes the connection, never says a word
const quiet = await listen(silent);
let t0 = Date.now();
assert.equal(await knockServer({ hostname: "localhost", ip: "127.0.0.1", port: quiet }, 300), null, "one that's silent: null");
assert.ok(Date.now() - t0 < 1500, "given up on at its time");
held.forEach((s) => s.destroy());

// stopped (its look started again from the start: servercheck.ts again): null at once, each of its connections closed,
// not left open till its time's out
held.length = 0;
const stop = new AbortController();
const knocking = knockServer({ hostname: "localhost", ip: "127.0.0.1", port: quiet }, 5000, stop.signal);
for (const end = Date.now() + 2000; held.length < 4 && Date.now() < end; ) await new Promise((r) => setTimeout(r, 10));
assert.equal(held.length, 4, "its routes connected");
const gone = held.map((s) => (s.resume(), new Promise((r) => s.once("close", r)))); // read: the end's seen, still not a word back
t0 = Date.now();
stop.abort();
assert.equal(await knocking, null, "stopped: null");
assert.ok(Date.now() - t0 < 200, "at once");
await Promise.race([Promise.all(gone), new Promise((_, no) => setTimeout(() => no(new Error("a stopped knock's connection is still open")), 2000))]);
held.length = 0;
assert.equal(await knockServer({ hostname: "localhost", ip: "127.0.0.1", port: quiet }, 5000, AbortSignal.abort()), null, "stopped before it began: null");
await new Promise((r) => setTimeout(r, 50));
assert.equal(held.length, 0, "and nothing dialled");

/**
 * A hop in front of `to` (the server that answers): each connection's hello through to it, and its answer `delay` ms
 * later; `hold`: the first connection to send a hello gets no answer, its connection kept (a filter dropping its packets).
 */
function hop(to, { delay = 0, hold = false } = {}) {
  const sockets = [];
  let holding = hold;
  const srv = net.createServer((s) => {
    sockets.push(s);
    s.on("error", () => {});
    s.once("data", (hello) => {
      s.pause();
      if (holding) return void (holding = false);
      const up = net.connect(to, "127.0.0.1", () => (up.write(hello), s.pipe(up)));
      sockets.push(up);
      up.on("error", () => {});
      up.once("data", (answer) => {
        up.pause();
        setTimeout(() => (s.write(answer), up.pipe(s)), delay);
      });
    });
  });
  return { srv, close: () => (sockets.forEach((x) => x.destroy()), srv.close()) };
}

// the server's hello is what's timed, not the connection: here a hop on this computer, which connects at once
const slow = hop(port, { delay: 300 });
const slowMs = await knockServer({ hostname: "localhost", ip: "127.0.0.1", port: await listen(slow.srv) });
assert.ok(slowMs >= 290 && slowMs < 2000, `its hello's round trip, 300 ms late (${slowMs})`);
slow.close();

// the first handshake's hello dropped (its connection taken): after 2 s another route's handshake goes, and gets through;
// what's timed is that hello, not the wait
const dropping = hop(port, { hold: true });
t0 = Date.now();
const droppedMs = await knockServer({ hostname: "localhost", ip: "127.0.0.1", port: await listen(dropping.srv) });
assert.ok(Number.isInteger(droppedMs) && droppedMs < 1000, `answered on another route (${droppedMs})`);
assert.ok(Date.now() - t0 >= 1900, "after the first's hello went unanswered for 2 s");
dropping.close();
answers.close();
silent.close();

// ── the looks' book, on stand-in looks
const server = (hostname) => ({ hostname, port: 2499, quarantined: false });
const country = (code, ...names) => ({ code, name: code, locked: false, available: true, servers: names.map(server) });
const LIST = [country("NL", "nl"), country("BE", "be"), country("US", "us1", "us2"), country("CH")]; // CH: no servers
const wait = (n) => new Promise((r) => setTimeout(r, n));

/** A book whose looks answer as `say` has it, by name: ms, null (silence), undefined (can't tell), after `after` ms. */
function book(say, { online = true, after = 0 } = {}) {
  const asked = [];
  let changes = 0;
  const check = new ServerCheck(
    () => changes++,
    async (s) => (asked.push(s.hostname), await wait(typeof after === "function" ? after(s.hostname) : after), say[s.hostname]),
    async () => online,
  );
  return { check, asked, changes: () => changes };
}

// before any look: nothing known, no head
let { check, asked } = book({ nl: 120, be: null, us1: null, us2: 300 });
assert.equal(check.of(LIST[0]), null);
assert.equal(check.summary(LIST), null, "no head before a look");

// a look: each server once, the blocked country, the country one of whose servers answers (its quickest)
const looking = check.look(LIST);
assert.deepEqual(check.of(LIST[0]), { s: "checking" }, "being looked at");
assert.equal(check.summary(LIST).checking, true);
assert.equal(check.look(LIST), looking, "one look at a time");
await looking;
assert.deepEqual(asked.sort(), ["be", "nl", "us1", "us2"], "each server once");
assert.deepEqual(check.of(LIST[0]), { s: "ok", ms: 120 });
assert.deepEqual(check.of(LIST[1]), { s: "blocked" });
assert.deepEqual(check.of(LIST[2]), { s: "ok", ms: 300 }, "one of its servers answers: it does");
assert.equal(check.of(LIST[3]), null, "no servers: nothing to say");
const { at, ...head } = check.summary(LIST);
assert.deepEqual(head, { checking: false, done: 3, total: 3, looked: true, ok: 2, of: 3 }, "the head counts locations, not their servers");
assert.ok(at > Date.now() - 5000 && at <= Date.now(), "when the look ended");
assert.equal(check.answers(server("us1")), false);
assert.equal(check.answers(server("us2")), true);
assert.equal(check.answers(server("xx")), undefined);
assert.equal(check.best(LIST)?.code, "NL", "the quickest that answers");
assert.equal(check.best(LIST, LIST[0])?.code, "US", "other than the one asked about");
assert.match(logLines.at(-1), /servers: 2 of 3 locations answer on this network \(NL US\); it blocks the rest$/);
const told = logLines.length;

// not again till it's old; forced, at once; the same heard: not logged again
asked.length = 0;
await check.look(LIST);
assert.deepEqual(asked, [], "a look that isn't old isn't done again");
await check.look(LIST, true);
assert.equal(asked.length, 4, "forced: done again");
assert.equal(logLines.length, told, "it heard the same: not logged again");

// a connect's look: what it found, said at once; ok keeps the ms a look timed
check.heard(server("be"), true);
assert.deepEqual(check.of(LIST[1]), { s: "ok" }, "a connect got through: it answers (not timed)");
check.heard(server("nl"), true);
assert.deepEqual(check.of(LIST[0]), { s: "ok", ms: 120 }, "its ms stay");
check.heard(server("nl"), false);
assert.deepEqual(check.of(LIST[0]), { s: "blocked" });
assert.equal(check.best(LIST)?.code, "US", "a timed one before one only a connect heard");

// another network: nothing known
check.forget();
assert.equal(check.of(LIST[0]), null);
assert.equal(check.summary(LIST), null);

// a re-look: what was heard stays said till it's heard anew (no flicker), and a silence waits for a server to answer
({ check } = book({ nl: 120, be: null, us1: null, us2: null }, { after: (n) => (n === "nl" ? 60 : 10) }));
await check.look(LIST);
assert.deepEqual(check.of(LIST[1]), { s: "blocked" });
const again = check.look(LIST, true);
assert.deepEqual(check.of(LIST[1]), { s: "blocked" }, "while looked at again: as it was");
await again;
({ check } = book({ nl: 120, be: null, us1: null, us2: null }, { after: (n) => (n === "nl" ? 80 : 10) }));
const first = check.look(LIST);
await wait(40);
assert.deepEqual(check.of(LIST[1]), { s: "checking" }, "silent, but no server's answered yet: maybe the network, not said");
await first;
assert.deepEqual(check.of(LIST[1]), { s: "blocked" }, "once one answers, it is");

// none answers: the network's looked at; up, every one's blocked; down, nothing's known, and it's looked at again next time
({ check, asked } = book({ nl: null, be: null, us1: null, us2: null }, { online: true }));
await check.look(LIST);
assert.deepEqual(check.of(LIST[0]), { s: "blocked" });
assert.equal(check.summary(LIST).ok, 0);
assert.match(logLines.at(-1), /servers: none of the 3 locations answer on this network: it blocks them$/);
({ check, asked } = book({ nl: null, be: null, us1: null, us2: null }, { online: false }));
await check.look(LIST);
assert.equal(check.of(LIST[0]), null, "the network's down: nothing said of the servers");
assert.equal(check.summary(LIST), null);
asked.length = 0;
await check.look(LIST);
assert.equal(asked.length, 4, "looked at again on the next ask, not kept as a look");

// can't tell now (global mode's tun going up): what was heard stays, looked at again next time
({ check, asked } = book({ nl: undefined, be: undefined, us1: undefined, us2: undefined }));
await check.look(LIST);
assert.equal(check.of(LIST[0]), null);
assert.equal(check.summary(LIST), null);

// a look that ends after its network did: what it heard is the old network's
({ check } = book({ nl: 120, be: null, us1: null, us2: 300 }, { after: 30 }));
const old = check.look(LIST);
check.forget();
await old;
assert.equal(check.of(LIST[0]), null, "the old network's answers aren't kept");
assert.equal(check.summary(LIST), null);
await check.look(LIST);
assert.deepEqual(check.of(LIST[0]), { s: "ok", ms: 120 }, "the new network's own look");

// one name on two ports: two servers
{
  const two = [
    { code: "DE", name: "DE", locked: false, available: true, servers: [{ hostname: "h", port: 1, quarantined: false }] },
    { code: "JP", name: "JP", locked: false, available: true, servers: [{ hostname: "h", port: 2, quarantined: false }] },
  ];
  const ports = new ServerCheck(() => {}, async (s) => (s.port === 1 ? 50 : null), async () => true);
  await ports.look(two);
  assert.deepEqual([ports.of(two[0]), ports.of(two[1])], [{ s: "ok", ms: 50 }, { s: "blocked" }], "each by its name and port");
}

// all answer
({ check } = book({ nl: 1, be: 2, us1: 3, us2: 4 }));
await check.look(LIST);
assert.match(logLines.at(-1), /servers: all 3 locations answer on this network$/);
void STALE_MS;

// steady times: a look's new time for a server is shown only if it's off by 25 ms, or a tenth of a slow one's, or more
{
  const say = { nl: 120 };
  const one = [country("NL", "nl")];
  ({ check } = book(say));
  const again = async (ms) => ((say.nl = ms), await check.look(one, true), check.of(one[0]).ms);
  await check.look(one);
  assert.equal(await again(135), 120, "15 ms off: as it was");
  assert.equal(await again(150), 150, "30 ms off: the new time");
  assert.equal(await again(900), 900);
  assert.equal(await again(980), 900, "80 ms off a slow 900: under a tenth, as it was");
  assert.equal(await again(1000), 1000, "100 ms off: the new time");
}

// one that answered before, silent now: knocked once more before it's said to be blocked (a few packets lost)
{
  const knocked = [];
  let nl = [120];
  const two = [country("NL", "nl"), country("BE", "be")];
  check = new ServerCheck(() => {}, async (s) => (knocked.push(s.hostname), s.hostname === "be" ? 50 : nl.length > 1 ? nl.shift() : nl[0]), async () => true);
  await check.look(two);
  nl = [null, 130];
  knocked.length = 0;
  await check.look(two, true);
  assert.deepEqual(knocked.filter((n) => n === "nl"), ["nl", "nl"], "silent once: knocked again");
  assert.deepEqual(check.of(two[0]), { s: "ok", ms: 120 }, "it answered the second time: as it was (and steady)");
  nl = [null];
  knocked.length = 0;
  await check.look(two, true);
  assert.equal(knocked.filter((n) => n === "nl").length, 2);
  assert.deepEqual(check.of(two[0]), { s: "blocked" }, "silent twice: blocked");
  knocked.length = 0;
  await check.look(two, true);
  assert.equal(knocked.filter((n) => n === "nl").length, 1, "one already blocked: knocked once");
}

// "Fastest here"'s pick (quickest): the quickest heard, other than those tried; none heard, the first a look hears; none
// that answers, null once the look's over; stopped, the wait ends
{
  ({ check } = book({ nl: 120, be: null, us1: null, us2: 300 }));
  await check.look(LIST);
  assert.equal((await check.quickest(LIST))?.code, "NL", "the quickest heard");
  assert.equal((await check.quickest(LIST, [LIST[0]]))?.code, "US", "other than those tried");
  assert.equal(await check.quickest(LIST, [LIST[0], LIST[2]]), null, "none other answers: null, once a look's over");
  ({ check } = book({ nl: 120, be: null, us1: null, us2: 300 }, { after: (n) => (n === "us2" ? 10 : 300) }));
  t0 = Date.now();
  assert.equal((await check.quickest(LIST))?.code, "US", "none heard yet: the first a look hears");
  assert.ok(Date.now() - t0 < 250, "not waiting for the look's end");
  assert.equal(check.summary(LIST).checking, true, "the look goes on");
  ({ check } = book({ nl: null, be: null, us1: null, us2: null }));
  assert.equal(await check.quickest(LIST), null, "none answers here: null");
  ({ check } = book({ nl: null, be: null, us1: null, us2: null }, { after: 200 }));
  const stop = new AbortController();
  const waiting = check.quickest(LIST, [], stop.signal);
  stop.abort(new Error("stopped"));
  await assert.rejects(waiting, /stopped/, "stopped: the wait ends");
}

// the server in use failing while the network's fine (trouble): it's knocked, then they all are
{
  const say = { nl: 120, be: null, us1: null, us2: 300 };
  ({ check } = book(say));
  await check.look(LIST);
  assert.deepEqual(await check.trouble(LIST, LIST[0], server("nl")), { kind: "fine" }, "it answers: the trouble's elsewhere");
  assert.deepEqual(await check.trouble(LIST, LIST[2], server("us1")), { kind: "server" }, "another of its servers answers");
  say.us2 = null;
  assert.deepEqual(await check.trouble(LIST, LIST[2], server("us2")), { kind: "blocked", to: LIST[0] }, "its location blocked now: the quickest that answers");
  say.nl = null;
  assert.deepEqual(await check.trouble(LIST, LIST[0], server("nl")), { kind: "blocked", to: null }, "none answers");
  say.nl = undefined;
  assert.equal(await check.trouble(LIST, LIST[0], server("nl")), null, "can't tell now: null");
  ({ check } = book({ nl: null, be: null, us1: null, us2: null }, { online: false }));
  assert.equal(await check.trouble(LIST, LIST[0], server("nl")), null, "the network's gone meanwhile: nothing known, null");
}

// ── a location with many servers (its doors: serverlist.ts): knocked on till three answer, not all of them
{
  const door = (n) => ({ hostname: "any", port: 2499, quarantined: false, at: `10.0.0.${n}` });
  const near = { code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [server("any"), ...Array.from({ length: 11 }, (_, i) => door(i + 1))] };
  const list = [country("NL", "nl"), near];
  const say = { nl: null, any: null, "10.0.0.2": 80, "10.0.0.5": 60, "10.0.0.7": 70, "10.0.0.10": 90 };
  const asked = [];
  // a silence is waited out (here 150 ms), an answer comes sooner: .2's, then .5's, then .7's
  const after = (n) => ({ "10.0.0.2": 10, "10.0.0.5": 30, "10.0.0.7": 50 })[n] ?? 150;
  const check = new ServerCheck(() => {}, async (s) => (asked.push(s.at ?? s.hostname), await wait(after(s.at ?? s.hostname)), say[s.at ?? s.hostname] ?? null), async () => true);
  await check.look(list);
  const first = asked.filter((n) => n !== "nl");
  assert.deepEqual(first, ["any", ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `10.0.0.${n}`)], "eight at once, as the list has them, and one more as each of the first two answers; the third answers, and no more are asked");
  assert.deepEqual(check.of(near), { s: "ok", ms: 60 }, "it answers: its quickest door's time");
  assert.equal(check.answers(door(5)), true, "a door by its address");
  assert.equal(check.answers(door(1)), false);
  assert.equal(check.answers(server("any")), false, "its own server, by its name: another than its doors");
  assert.equal(check.answers(door(10)), undefined, "one not asked: not known");
  assert.deepEqual(check.of(list[0]), { s: "blocked" });
  const { at: _, ...head } = check.summary(list);
  assert.deepEqual(head, { checking: false, done: 2, total: 2, looked: true, ok: 1, of: 2 }, "the head counts locations: its doors are one, however many were asked");
  assert.match(logLines.at(-1), /servers: 1 of 2 locations answer on this network \(HUB\); it blocks the rest$/);
  // a pick among them: one that answers
  for (let i = 0; i < 20; i++) assert.ok(["10.0.0.2", "10.0.0.5", "10.0.0.7"].includes(pickServer(near, (s) => check.answers(s)).at), "a connect picks a door that answers");

  // the next look: the three that answer, alone
  asked.length = 0;
  await check.look(list, true);
  assert.deepEqual(asked.filter((n) => n !== "nl").sort(), ["10.0.0.2", "10.0.0.5", "10.0.0.7"], "the three known to answer, and no more");
  // one of them silent now: knocked again, then on to those never asked, before the ones that were silent
  say["10.0.0.2"] = null;
  asked.length = 0;
  await check.look(list, true);
  const next = asked.filter((n) => n !== "nl");
  assert.deepEqual(next.slice(0, 3).sort(), ["10.0.0.2", "10.0.0.5", "10.0.0.7"]);
  assert.equal(next.filter((n) => n === "10.0.0.2").length, 2, "one that answered, silent now: knocked once more");
  assert.deepEqual(next.slice(4, 6), ["10.0.0.10", "10.0.0.11"], "then those never asked, before the silent ones");
  assert.deepEqual(next.slice(6, 9), ["any", "10.0.0.1", "10.0.0.3"], "and the silent ones, the longest unasked first");
  assert.equal(check.answers(door(2)), false);
  assert.equal(check.answers(door(10)), true);
  assert.deepEqual(check.of(near), { s: "ok", ms: 60 });

  // none of a sample answers: blocked, the ones not asked taken as silent too; the next look asks those first
  const big = { code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: Array.from({ length: 60 }, (_, i) => door(i + 1)) };
  const quiet = [];
  const none = new ServerCheck(() => {}, async (s) => (quiet.push(s.at), null), async () => true);
  await none.look([big]);
  assert.equal(quiet.length, 48, "a sample of them, not all sixty");
  assert.deepEqual(none.of(big), { s: "blocked" }, "none of the sample answers: blocked here");
  quiet.length = 0;
  await none.look([big], true);
  assert.deepEqual(quiet.slice(0, 12).sort(), Array.from({ length: 12 }, (_, i) => `10.0.0.${i + 49}`).sort(), "the next look: the ones not asked yet first");
  // the network down: nothing said of them
  const down = new ServerCheck(() => {}, async () => null, async () => false);
  await down.look([big]);
  assert.equal(down.of(big), null, "the network's down: nothing known of its doors");

  // before a connect (sure): none known to answer, they're knocked on now, and the first to answer isn't kept waiting
  const knocks = [];
  const sure = new ServerCheck(() => {}, async (s) => (knocks.push(s.at ?? s.hostname), await wait(s.at === "10.0.0.5" ? 20 : 400), s.at === "10.0.0.5" ? 55 : null), async () => true);
  t0 = Date.now();
  await sure.sure(near);
  assert.ok(Date.now() - t0 < 300, "the silent ones' knocks aren't waited out");
  assert.equal(sure.answers(door(5)), true);
  assert.equal(pickServer(near, (s) => sure.answers(s)).at, "10.0.0.5", "the connect's pick: the one that answered");
  knocks.length = 0;
  await sure.sure(near);
  assert.deepEqual(knocks, [], "one's known to answer: no knock");
  await sure.sure(list[0]);
  assert.deepEqual(knocks, [], "a location with one server: left to the connect's own check");
  await wait(450); // the knocks still under way end
  const never = new ServerCheck(() => {}, async () => null, async () => true);
  await never.sure(near);
  assert.equal(never.of(near), null, "none answered: nothing said (the network may be down), the connect's check says why");
}

// ── a location's server through the user's bridge (serverlist.ts withBridge): looked at only once none of its own answers
{
  const B = "https://fox.me.workers.dev/abcdefgh";
  const across = (hostname) => ({ hostname, port: 2499, quarantined: false, via: B });
  const withB = (code, name) => ({ code, name, locked: false, available: true, servers: [server(name), across(name)] });
  const list = [withB("NL", "nl"), withB("DE", "de"), withB("JP", "jp"), withB("TH", "th")];
  const key = (s) => `${s.via ? "bridge " : ""}${s.hostname}`;
  const say = { nl: 40, de: null, jp: null, th: null, "bridge de": 300, "bridge jp": 420, "bridge th": null, "bridge nl": 500 };
  const asked = [];
  const check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), say[key(s)] ?? null), async () => true);
  await check.look(list);
  assert.deepEqual(asked.slice(0, 4).sort(), ["de", "jp", "nl", "th"], "first, each location's own");
  assert.deepEqual(asked.slice(4).sort(), ["bridge de", "bridge jp", "bridge th"], "then the bridged one of those whose own didn't answer, and of no other");
  assert.deepEqual(check.of(list[0]), { s: "ok", ms: 40 }, "its own answers: as ever");
  assert.deepEqual(check.of(list[1]), { s: "ok", ms: 300, bridge: true }, "only through the bridge: said so, with the time through it");
  assert.deepEqual(check.of(list[3]), { s: "blocked" }, "neither its own nor through the bridge: blocked");
  assert.equal(check.answers(across("de")), true);
  assert.equal(check.answers(server("de")), false, "its own, another than the bridged one");
  assert.equal(check.answers(across("nl")), undefined, "one not asked: not known");
  const { at: _, ...head } = check.summary(list);
  assert.deepEqual(head, { checking: false, done: 4, total: 4, looked: true, ok: 3, of: 4 }, "the head counts locations, the bridged ones once");
  assert.match(logLines.at(-1), /servers: 3 of 4 locations answer on this network \(DE JP NL\); it blocks the rest$/);
  for (let i = 0; i < 20; i++) {
    assert.deepEqual(pickServer(list[1], (s) => check.answers(s)), list[1].servers[1], "a connect's pick: the bridged one, where it alone answers");
    assert.deepEqual(pickServer(list[0], (s) => check.answers(s)), list[0].servers[0], "its own, where that answers");
  }
  // its own answers again: the bridged one isn't asked, and the location's time is its own
  say.de = 90;
  asked.length = 0;
  await check.look(list, true);
  assert.ok(!asked.includes("bridge de") && asked.includes("bridge jp"));
  assert.deepEqual(check.of(list[1]), { s: "ok", ms: 90 }, "its own time, though the bridged one answered before");
  assert.deepEqual(pickServer(list[1], (s) => check.answers(s)), list[1].servers[0]);
  assert.equal(check.best(list)?.code, "NL");

  // the bridge itself doesn't answer: its first six knocks fail, and the rest aren't asked
  const many = Array.from({ length: 12 }, (_, i) => withB(`C${i}`, `c${i}`));
  const quiet = [];
  const dead = new ServerCheck(() => {}, async (s) => (quiet.push(key(s)), await wait(s.via ? 20 : 2), null), async () => true);
  await dead.look(many);
  assert.equal(quiet.filter((k) => k.startsWith("bridge ")).length, 6, "six at once, all silent: no more asked");
  assert.ok(many.every((c) => dead.of(c)?.s === "blocked"), "each blocked, the ones not asked too");
  assert.deepEqual([dead.summary(many).done, dead.summary(many).total], [12, 12], "the head's count: each location, the ones whose bridge wasn't asked too");
  // one of the first answers: all of them are asked
  quiet.length = 0;
  const alive = new ServerCheck(() => {}, async (s) => (quiet.push(key(s)), await wait(s.via ? 20 : 2), key(s) === "bridge c3" ? 200 : null), async () => true);
  await alive.look(many);
  assert.equal(quiet.filter((k) => k.startsWith("bridge ")).length, 12, "one answers: the bridge is there, and each is asked");
  assert.deepEqual(alive.of(many[3]), { s: "ok", ms: 200, bridge: true });
  // the network down: the bridge isn't asked, and nothing's said
  quiet.length = 0;
  const down = new ServerCheck(() => {}, async (s) => (quiet.push(key(s)), null), async () => false);
  await down.look(many);
  assert.ok(!quiet.some((k) => k.startsWith("bridge ")), "no server answers and the network's down: the Worker isn't asked");
  assert.equal(down.of(many[0]), null);

  // before a connect (sure): its own silent, the bridged one answers, and the connect picks it without the silence waited out
  const sure = new ServerCheck(() => {}, async (s) => (await wait(s.via ? 30 : 400), s.via ? 250 : null), async () => true);
  t0 = Date.now();
  await sure.sure(list[2]);
  assert.ok(Date.now() - t0 < 300);
  assert.deepEqual(pickServer(list[2], (s) => sure.answers(s)), list[2].servers[1]);
  assert.deepEqual(sure.of(list[2]), { s: "ok", ms: 250, bridge: true });
  await wait(420);
}

// ── "Fox Knocks Hub"'s hub proxies (serverlist.ts withHub, hub.ts): looked at only once none of its own, nor its server
// through the bridge, answers; then so many at once, till three answer; picked, and its row said, only then
{
  const B = "https://fox.me.workers.dev/abcdefgh";
  const proxy = (n) => ({ hostname: `h${n}.example`, port: 49120, quarantined: false, hub: { username: "u", password: "p" } });
  const door = (n) => ({ hostname: "any", port: 2499, quarantined: false, at: `10.0.0.${n}` });
  const key = (s) => `${s.via ? "bridge " : s.hub ? "hub " : ""}${s.at ?? s.hostname}`;
  const hubLoc = (...more) => ({ code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [server("any"), ...Array.from({ length: 5 }, (_, i) => door(i + 1)), ...more, ...Array.from({ length: 12 }, (_, i) => proxy(i + 1))] });
  const hubs = (asked) => asked.filter((k) => k.startsWith("hub "));

  // its own answers: no hub proxy's asked
  let asked = [];
  let hub = hubLoc();
  let check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), s.at === "10.0.0.3" ? 70 : s.hub ? 40 : null), async () => true);
  await check.look([country("NL", "nl"), hub]);
  assert.deepEqual(hubs(asked), [], "Firefox VPN's own answer: the hub's proxies aren't asked");
  assert.deepEqual(check.of(hub), { s: "ok", ms: 70 });

  // none of its own answers: the hub's, after all of them, six at once, and no more once three answer
  asked = [];
  const say = { "hub h1.example": null, "hub h2.example": 90, "hub h3.example": 50, "hub h4.example": 60, "hub h5.example": null, "hub h6.example": 80, "hub h7.example": 20 };
  // a silence is waited out, an answer comes sooner
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(!s.hub ? 5 : say[key(s)] ? 10 : 50), say[key(s)] ?? null), async () => true);
  const list = [country("NL", "nl"), hub];
  await check.look(list);
  const first = asked.findIndex((k) => k.startsWith("hub "));
  assert.ok(first > 0 && asked.slice(first).every((k) => k.startsWith("hub ")), "after every one of its own");
  assert.deepEqual(hubs(asked), [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `hub h${n}.example`), "six at once, as hub.json has them, and one more as each of the first two answers; the third answers, and no more are asked");
  assert.deepEqual(check.of(hub), { s: "ok", ms: 20, hub: true }, "only a hub proxy answers: said so, with its quickest's time");
  assert.equal(check.answers(proxy(3)), true);
  assert.equal(check.answers(proxy(1)), false);
  assert.equal(check.answers(proxy(9)), undefined, "one not asked: not known");
  assert.equal(check.answers(door(1)), false, "its doors, silent");
  for (let i = 0; i < 20; i++) assert.ok(["h2.example", "h3.example", "h4.example", "h6.example", "h7.example"].includes(pickServer(hub, (s) => check.answers(s)).hostname), "a connect's pick: a hub proxy that answers");
  const { at: _, ...head } = check.summary(list);
  assert.deepEqual(head, { checking: false, done: 2, total: 2, looked: true, ok: 1, of: 2 }, "the head counts it once");
  assert.match(logLines.at(-1), /servers: 1 of 2 locations answer on this network \(HUB\); it blocks the rest$/);
  // "Fastest here", and a blocked one's way out: a location Firefox VPN's servers answer for before it, slower or not
  const th = country("TH", "th");
  check.heard(server("th"), true);
  assert.equal(check.best([...list, th])?.code, "TH", "Firefox VPN's before the hub's, whatever the times");
  assert.equal(check.best(list)?.code, "HUB", "the hub alone answers: it");
  // one of its own answers again: the hub's aren't asked, and its time is its own
  say["10.0.0.4"] = 110;
  asked = [];
  await check.look(list, true);
  assert.ok(asked.includes("10.0.0.4") && !hubs(asked).length, "its own answers: no hub proxy asked");
  assert.deepEqual(check.of(hub), { s: "ok", ms: 110 }, "its own time, though hub proxies answered before");
  for (let i = 0; i < 10; i++) assert.equal(pickServer(hub, (s) => check.answers(s)).at, "10.0.0.4", "and the pick's its own");
  delete say["10.0.0.4"];

  // the bridge before the hub: through it answers, no hub proxy's asked; neither does, the hub's are
  asked = [];
  const bridged = hubLoc({ hostname: "any", port: 2499, quarantined: false, via: B });
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), s.via ? 300 : s.hub ? 40 : null), async () => true);
  await check.look([bridged]);
  assert.ok(asked.includes("bridge any") && !hubs(asked).length, "the bridge answers: the hub's aren't asked");
  assert.deepEqual(check.of(bridged), { s: "ok", ms: 300, bridge: true });
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), s.hub ? 40 : null), async () => true);
  await check.look([bridged]);
  assert.ok(asked.indexOf("bridge any") >= 0 && asked.indexOf("bridge any") < asked.findIndex((k) => k.startsWith("hub ")), "the bridge first, then the hub's");
  assert.deepEqual(check.of(bridged), { s: "ok", ms: 40, hub: true });

  // the network down: no hub proxy's asked, nothing said
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), null), async () => false);
  await check.look([hub]);
  assert.deepEqual(hubs(asked), [], "nothing answers and the network's down: the hub's aren't asked");
  assert.equal(check.of(hub), null);

  // before a connect (sure): its own knocked first, the silence waited out, then the hub's, and the pick's one of those
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(s.hub ? 10 : 150), s.hub ? 30 : null), async () => true);
  t0 = Date.now();
  await check.sure(hub);
  const took = Date.now() - t0;
  assert.ok(took >= 140 && took < 600, `its own's silence waited out, then a hub proxy (${took} ms)`);
  const firstHub = asked.findIndex((k) => k.startsWith("hub "));
  assert.ok(firstHub === 6 && asked.slice(0, 6).every((k) => !k.startsWith("hub ")), "its own six, then the hub's");
  assert.equal(pickServer(hub, (s) => check.answers(s)).hub?.username, "u", "the pick: a hub proxy");
  assert.equal(check.answers(door(2)), false, "its own, silent, said so once one answered");
  // its own answering: no hub proxy knocked
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), s.at === "10.0.0.2" ? 60 : s.hub ? 30 : null), async () => true);
  await check.sure(hub);
  assert.deepEqual(hubs(asked), [], "one of its own answers: the hub's aren't knocked");
  assert.equal(pickServer(hub, (s) => check.answers(s)).at, "10.0.0.2");
  await wait(200);
}

// ── a hub proxy through the bridge (serverlist.ts tierOf 3): looked at only once none of the location's own, its
// bridge's, nor the hub's proxies as they are answers; as the bridge's own, so many at once, and once those all fail the
// rest aren't asked; picked, and its row said, only then. Signed out (hubAlone), the hub's alone, and through the bridge
{
  const B = "https://fox.me.workers.dev/abcdefgh";
  const proxy = (n, via) => ({ hostname: `h${n}.example`, port: 49120, quarantined: false, hub: { username: "u", password: "p" }, ...(via && { via }) });
  const key = (s) => `${s.via ? "bridge " : ""}${s.hub ? "hub " : ""}${s.at ?? s.hostname}`;
  const twelve = (via) => Array.from({ length: 12 }, (_, i) => proxy(i + 1, via));
  const loc = { code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [server("any"), { ...server("any"), via: B }, ...twelve(), ...twelve(B)] };
  const across = (asked) => asked.filter((k) => k.startsWith("bridge hub "));
  let asked = [];
  // a hub proxy as it is answers: none through the bridge asked
  let check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), s.hub && !s.via ? 40 : null), async () => true);
  await check.look([loc]);
  assert.deepEqual(across(asked), [], "the hub's answer as they are: none through the bridge");
  assert.deepEqual(check.of(loc), { s: "ok", ms: 40, hub: true });
  // they're blocked too: through the bridge, after every other
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), s.hub && s.via ? 70 : null), async () => true);
  await check.look([loc]);
  const first = asked.findIndex((k) => k.startsWith("bridge hub "));
  assert.ok(first > 0 && asked.slice(0, first).filter((k) => k.startsWith("hub ")).length === 12 && asked.slice(first).every((k) => k.startsWith("bridge hub ")), "after the location's own, its bridge's and all of the hub's as they are");
  assert.equal(across(asked).length, 8, "six at once, and one more as each of the first two answers; the third answers, and no more are asked");
  assert.deepEqual(check.of(loc), { s: "ok", ms: 70, bridge: true, hub: true }, "said: a hub proxy, through the bridge");
  for (let i = 0; i < 10; i++) assert.equal(pickServer(loc, (s) => check.answers(s)).via, B, "a connect's pick: one through the bridge");
  // the bridge doesn't answer either: the first six asked, the rest not, and the location's blocked
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), null), async () => true);
  await check.look([loc]);
  assert.equal(across(asked).length, 6, "six through the bridge, all silent: the bridge's what doesn't answer, no more asked");
  assert.deepEqual(check.of(loc), { s: "blocked" });
  // before a connect (sure): its own and its bridge's, then the hub's as they are, then through the bridge
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(s.hub && s.via ? 10 : 60), s.hub && s.via ? 30 : null), async () => true);
  await check.sure(loc);
  const at = (k) => asked.findIndex((x) => x.startsWith(k));
  assert.ok(at("bridge any") < at("hub ") && at("hub ") < at("bridge hub ") && asked.slice(0, at("bridge hub ")).filter((k) => k.startsWith("hub ")).length === 12, "in that order: each tier's silence waited out");
  assert.equal(pickServer(loc, (s) => check.answers(s)).via, B);
  // signed out (hubAlone): the hub's proxies through the bridge alone, no server of Firefox VPN's, none as it is
  const alone = hubAlone([1, 2].map((n) => ({ host: `h${n}.example`, port: 49120, username: "u", password: "p" })), B);
  asked = [];
  check = new ServerCheck(() => {}, async (s) => (asked.push(key(s)), await wait(5), 50), async () => true);
  await check.look([alone]);
  assert.deepEqual(asked.sort(), ["bridge hub h1.example", "bridge hub h2.example"], "the hub's, through the bridge, and nothing else");
  assert.deepEqual(check.of(alone), { s: "ok", ms: 50, bridge: true, hub: true });
  await wait(100);
}

// ── the Locations' sorts (sortLocations): Firefox's way, by name, the quickest here first
{
  const c = (code, name, { locked = false, available = true } = {}) => ({ code, name, locked, available, servers: [] });
  const list = [c("NL", "Netherlands", { locked: true }), c("US", "United States"), c("CH", "Switzerland", { available: false }), c("AT", "Austria", { locked: true }), c("DE", "Germany"), c("JP", "Japan"), c("BE", "Belgium", { locked: true })];
  const heard = { NL: { s: "ok", ms: 124 }, AT: { s: "ok", ms: 90 }, DE: { s: "blocked" }, US: { s: "checking" }, BE: { s: "ok" }, CH: null, JP: null };
  const codes = (by, name = (x) => x.name, lang) => sortLocations(list, by, (x) => heard[x.code] ?? null, name, lang).map((x) => x.code).join(" ");
  assert.equal(codes("free"), "DE JP US CH AT BE NL", "Firefox's: free ones by name, then any with no servers, then the paid by name");
  assert.equal(codes("name"), "AT BE DE JP NL CH US", "all by name");
  assert.equal(codes("speed"), "AT NL BE JP US DE CH", "the quickest first, one heard but not timed after; then not known yet (Firefox's way), the blocked, none to use");
  assert.equal(list[0].code, "NL", "the list as it was: a sorted copy");
  // in the language shown: Persian's alphabet (گ before ل, though not in Unicode's numbers), not the English names'
  const fa = { DE: "گرجستان", JP: "لهستان", US: "آمریکا" };
  assert.equal(codes("name", (x) => fa[x.code] ?? x.name, "fa").split(" ").filter((x) => fa[x]).join(" "), "US DE JP", "by the names shown, in their alphabet");
  // where Node has no Intl (Android's, nodejs-mobile): sorted all the same, Persian in its alphabet's order too
  const intl = globalThis.Intl;
  delete globalThis.Intl;
  try {
    assert.equal(codes("free"), "DE JP US CH AT BE NL", "no Intl: Firefox's way");
    assert.equal(codes("name"), "AT BE DE JP NL CH US", "no Intl: by name");
    assert.equal(codes("speed"), "AT NL BE JP US DE CH", "no Intl: the quickest first");
    assert.equal(codes("name", (x) => fa[x.code] ?? x.name, "fa").split(" ").filter((x) => fa[x]).join(" "), "US DE JP", "no Intl: Persian's alphabet");
    const faNames = { AT: "اتریش", BE: "بلژیک", DE: "پرتغال", JP: "ژاپن", NL: "هلند", US: "ونزوئلا", CH: "یونان" };
    assert.equal(codes("name", (x) => faNames[x.code], "fa"), "AT BE DE JP US NL CH", "no Intl: ب پ ژ … و ه ی, as Persian has them");
  } finally {
    globalThis.Intl = intl;
  }
}

// ── the Locations' refresh (again): the look under way stopped, each of its knocks too; all that was heard put away;
// every location looked at from the start. "Fastest here" waiting on the stopped look gets the new one's pick.
{
  /** A book whose knocks answer as `say` has it after `knob.delay` ms, and stop (null) at once on their look's signal; `stopped`: those stopped. */
  const stoppable = (say) => {
    const stopped = [], asked = [];
    const knob = { delay: 0 };
    const check = new ServerCheck(
      () => {},
      (s, signal) =>
        new Promise((resolve) => {
          asked.push(s.hostname);
          const t = setTimeout(() => resolve(say[s.hostname]), knob.delay);
          signal?.addEventListener("abort", () => (clearTimeout(t), stopped.push(s.hostname), resolve(null)), { once: true });
        }),
      async () => true,
    );
    return { check, stopped, asked, knob };
  };
  const say = { nl: 120, be: null, us1: null, us2: 300 };
  const { check, stopped, asked, knob } = stoppable(say);
  await check.look(LIST);
  assert.deepEqual(check.of(LIST[0]), { s: "ok", ms: 120 });
  assert.deepEqual(check.of(LIST[1]), { s: "blocked" });
  // a look under way (slow), and the button
  knob.delay = 400;
  const old = check.look(LIST, true);
  await wait(20);
  assert.deepEqual(check.of(LIST[0]), { s: "ok", ms: 120 }, "while it's looked at again: as it was");
  knob.delay = 20;
  say.nl = 110; // a look that kept what it had heard would say 120 still (steady)
  asked.length = 0;
  const fresh = check.again(LIST);
  assert.deepEqual(stopped.sort(), ["be", "nl", "us1", "us2"], "each of the look's knocks stopped");
  assert.deepEqual(check.of(LIST[0]), { s: "checking" }, "what was heard put away: checking again");
  assert.deepEqual(check.of(LIST[1]), { s: "checking" }, "the blocked too");
  assert.equal(check.answers(server("nl")), undefined);
  const { at, ...head } = check.summary(LIST);
  assert.deepEqual(head, { checking: true, done: 0, total: 3, looked: false, ok: 0, of: 3 }, "the head from 0, no last look");
  assert.equal(at, null);
  await old;
  assert.deepEqual(check.of(LIST[0]), { s: "checking" }, "the stopped look's end says nothing");
  assert.equal(check.summary(LIST).checking, true, "the new one's still under way");
  await fresh;
  assert.deepEqual(asked.sort(), ["be", "nl", "us1", "us2"], "each server once, none of the stopped look's knocked on again");
  assert.deepEqual(check.of(LIST[0]), { s: "ok", ms: 110 }, "the new look's own time");
  assert.deepEqual(check.of(LIST[1]), { s: "blocked" });
  assert.equal(check.summary(LIST).looked, true);
  // with no look under way: the same, from the start
  say.nl = 100;
  const again = check.again(LIST);
  assert.deepEqual(check.of(LIST[0]), { s: "checking" });
  await again;
  assert.deepEqual(check.of(LIST[0]), { s: "ok", ms: 100 });

  // "Fastest here" waiting for a look's first answer, the look stopped for one from the start: that one's pick, not none
  const fastest = stoppable({ nl: null, be: null, us1: null, us2: 300 });
  fastest.knob.delay = 200;
  const pick = fastest.check.quickest(LIST);
  await wait(20);
  fastest.knob.delay = 40;
  void fastest.check.again(LIST);
  assert.equal((await pick)?.code, "US", "the new look's pick");

  // another network: the look's knocks stopped too
  const moved = stoppable({ nl: 120, be: null, us1: null, us2: 300 });
  moved.knob.delay = 400;
  const was = moved.check.look(LIST);
  await wait(20);
  moved.check.forget();
  assert.equal(moved.stopped.length, 4, "the old network's knocks stopped");
  await was;
  assert.equal(moved.check.of(LIST[0]), null);
}

// ── the head's count as a look goes: the locations (the rows), its total the same throughout, and never going back,
// where the servers knocked on grow with a sample of doors none of which answers (a network that drops them: 38 for 35
// locations at the start, 83 by the end) and the bridge's knocks after a location's own were silent
{
  const B = "https://fox.me.workers.dev/abcdefgh";
  const door = (n) => ({ hostname: "any", port: 2499, quarantined: false, at: `10.1.0.${n}` });
  const near = { code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [server("any"), ...Array.from({ length: 60 }, (_, i) => door(i + 1))] };
  const bridgedDe = { code: "DE", name: "DE", locked: false, available: true, servers: [server("de"), { ...server("de"), via: B }] };
  const list = [near, country("NL", "nl"), country("BE", "be"), country("US", "us1", "us2"), bridgedDe, country("CH")];
  const say = { nl: 50, be: null, us1: null, us2: null, de: null, "bridge de": 200 };
  const seen = [];
  let check;
  check = new ServerCheck(
    () => { const sv = check?.summary(list); if (sv?.checking) seen.push([sv.done, sv.total]); },
    async (s) => (await wait(s.via ? 30 : s.at ? 3 : 10), say[`${s.via ? "bridge " : ""}${s.at ?? s.hostname}`] ?? null),
    async () => true,
  );
  await check.look(list);
  assert.ok(seen.length > 5, "said as it went");
  assert.ok(seen.every(([, total]) => total === 5), `its total: the five locations with servers, throughout (${JSON.stringify(seen.map(([, t]) => t))})`);
  assert.ok(seen.every(([done], i) => !i || done >= seen[i - 1][0]), `never going back (${JSON.stringify(seen.map(([d]) => d))})`);
  assert.deepEqual(seen[0], [0, 5], "from 0");
  assert.deepEqual(seen.at(-1), [5, 5], "to all of them");
  const { at: _, ...head } = check.summary(list);
  assert.deepEqual(head, { checking: false, done: 5, total: 5, looked: true, ok: 2, of: 5 });
  assert.deepEqual(check.of(bridgedDe), { s: "ok", ms: 200, bridge: true }, "Germany through the bridge");
  // forced again, what was heard kept for the rows: the count from 0 all the same
  seen.length = 0;
  await check.look(list, true);
  assert.deepEqual(seen[0], [0, 5], "a look again: its count from 0");
  assert.deepEqual(seen.at(-1), [5, 5]);
}

// ── a pick among a country's servers: one that answers, else one not known not to, else any
const us = LIST[2];
for (let i = 0; i < 20; i++) assert.equal(pickServer(us, (s) => s.hostname === "us2")?.hostname, "us2", "the one that answers");
for (let i = 0; i < 20; i++) assert.equal(pickServer(us, (s) => (s.hostname === "us1" ? false : undefined))?.hostname, "us2", "not the one known blocked");
assert.ok(["us1", "us2"].includes(pickServer(us, () => false)?.hostname), "all blocked: any");
assert.ok(["us1", "us2"].includes(pickServer(us)?.hostname), "nothing heard: any");
assert.equal(pickServer(LIST[3], () => true), null, "none: none");

console.log("servercheck: knocks, looks, what's heard and said, steady times, the second knock, the quickest, trouble, a location's many servers and the pick all ok");
