// node test/bridgecli.test.mjs: `foxhole bridge` (src/cli.ts cmdBridge) with several bridges kept: each listed with how it
// is, `update` gives the code with the key of the one named, `off` forgets that one, and a link is one more. Run as the
// command it is, with nothing of the network but stand-ins here.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const home = mkdtempSync(join(tmpdir(), "foxhole-bridgecli-"));
const dir = join(home, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
process.env.HOME = process.env.USERPROFILE = home;
const { BRIDGE_VERSION, bridgeNamed } = await import("../dist/bridge.js");

// ── which one is named
const A = "https://a.one.workers.dev/key-of-a-0123456789", B = "https://b.two.workers.dev/key-of-b-0123456789";
assert.deepEqual(["1", "2", "a.one.workers.dev", " B.Two.workers.dev ", B, "https://b.two.workers.dev"].map((w) => bridgeNamed([A, B], w)), [A, B, A, B, B, B]);
assert.deepEqual(["0", "3", "one", "a", "", "c.three.workers.dev"].map((w) => bridgeNamed([A, B], w)), [null, null, null, null, null, null]);

// ── two that answer, under two names: an older Worker, and the newest
const pem = mkdtempSync(join(tmpdir(), "foxhole-bridgecli-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(pem, "k.pem"), "-out", join(pem, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(join(pem, "k.pem")), cert: readFileSync(join(pem, "c.pem")) };
const serve = async (version) => {
  const s = https.createServer(keys, (_, res) => res.end(`foxhole bridge ${version}\n`));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  return s.address().port;
};
const OLD = `https://127.0.0.1:${await serve(BRIDGE_VERSION - 1)}/key-of-old-0123456789`;
const NEW = `https://localhost:${await serve(BRIDGE_VERSION)}/key-of-new-0123456789`;

const file = join(dir, "settings.json");
const keep = (...links) => writeFileSync(file, JSON.stringify({ port: 18_767, bridge: links[0], moreBridges: links.slice(1) }));
const kept = () => (({ bridge, moreBridges = [] }) => [bridge, ...moreBridges].filter(Boolean))(JSON.parse(readFileSync(file, "utf8")));
/** `foxhole bridge …args`, its colors out; npm and GitHub aren't asked. */
const run = (...args) =>
  new Promise((resolve) => {
    const env = { ...process.env, NODE_TLS_REJECT_UNAUTHORIZED: "0", NODE_NO_WARNINGS: "1", FOXHOLE_WORKER: join(home, "none.json") };
    delete env.FOXHOLE_BRIDGE;
    const p = spawn(process.execPath, ["--import", "data:text/javascript,globalThis.fetch=async()=>new Response('',{status:503})", fileURLToPath(new URL("../dist/cli.js", import.meta.url)), "bridge", ...args], { env, stdio: ["ignore", "pipe", "pipe"] });
    const got = { out: "", err: "" };
    p.stdout.on("data", (d) => (got.out += d));
    p.stderr.on("data", (d) => (got.err += d));
    p.on("close", (code) => resolve({ code, out: got.out.replace(/\x1b\[[\d;]*m/g, ""), err: got.err.replace(/\x1b\[[\d;]*m/g, "") }));
  });

// ── one kept: as it was, with nothing to say which
keep(OLD);
let r = await run();
assert.match(r.out, /^● A bridge is kept, and answers: 127\.0\.0\.1 · its Worker is an older one: foxhole bridge update\n/);
r = await run("update");
assert.equal(r.code, 0);
assert.match(r.out, /const KEY = "key-of-old-0123456789";/);

// ── several: each listed
keep(NEW, OLD);
r = await run();
assert.match(r.out, /^● Bridge 1 is kept, and answers: localhost\n● Bridge 2 is kept, and answers: 127\.0\.0\.1 · its Worker is an older one: foxhole bridge update 2\n/);
keep(NEW, OLD, A.replace("a.one.workers.dev", "127.0.0.2:9")); // three: the last is the spare
assert.match((await run()).out, /Bridge 3 is kept: 127\.0\.0\.2 · the spare, for when the others run out · but it (can't be reached|doesn't answer on this network)/);

// ── the code of the one named, with its own key; not a guess, where none is
keep(NEW, OLD);
r = await run("update");
assert.deepEqual([r.code, r.out], [1, ""], "no code at all: the wrong one's key would end its link");
assert.match(r.err, /Which of your 2 bridges\?\n {2}foxhole bridge update 1 {3}localhost\n {2}foxhole bridge update 2 {3}127\.0\.0\.1\n/);
for (const which of ["2", "127.0.0.1", OLD]) {
  r = await run("update", which);
  assert.equal(r.code, 0);
  assert.match(r.out, /const KEY = "key-of-old-0123456789";/, which);
}
assert.match((await run("update", "1")).out, /const KEY = "key-of-new-0123456789";/);
r = await run("update", "nope");
assert.deepEqual([r.code, r.out], [1, ""]);
assert.match(r.err, /None of your bridges is "nope"/);

// ── forgotten: the one named, or all of them; not the first, with the next in its place
r = await run("off");
assert.equal(r.code, 1);
assert.match(r.err, /foxhole bridge off all all of them/);
assert.deepEqual(kept(), [NEW, OLD], "none, till it's said which");
r = await run("off", "1");
assert.match(r.out, /The bridge is forgotten: localhost · still kept: 127\.0\.0\.1/);
assert.deepEqual(kept(), [OLD]);
assert.match((await run("off")).out, /^The bridge is forgotten\.\n/);
assert.deepEqual(kept(), []);
assert.match((await run("off")).out, /^There was no bridge\.\n/);
keep(A, B);
assert.match((await run("off", "all")).out, /^The bridges are forgotten\.\n/);
assert.deepEqual(kept(), []);

// ── a link: one more, or in its own place; not two on an account
keep(A);
r = await run(NEW);
assert.match(r.out, /The bridge answers, and is kept: localhost · Foxhole shares the work between your 2/);
assert.deepEqual(kept(), [A, NEW], "the one there stays, first");
await run(NEW);
assert.deepEqual(kept(), [A, NEW], "once");
r = await run("https://other.one.workers.dev/key-of-other-0123456789");
assert.equal(r.code, 1);
assert.match(r.err, /Not kept: your bridge a\.one\.workers\.dev is on this Cloudflare account already, one/);
assert.deepEqual(kept(), [A, NEW]);

console.log("ok - foxhole bridge with several kept: each listed, the code and the going of the one named, a link one more");
process.exit(0);
