// The bridge's Worker's code from a signed worker.json (worker.ts, sign-worker.mjs): only what its own key signed, with
// code a user can be given; the newest there is, to copy and to show; which Workers are older ones, must be updated, or
// aren't connected through any more (bridge.ts stopWorkers); from a mirror (a stand-in here) to ~/.config in a
// throwaway HOME; what's known of the bridges kept (bridgewatch.ts); and what sign-worker.mjs won't sign.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' self-signed localhost cert
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const home = mkdtempSync(join(tmpdir(), "foxhole-worker-"));
process.env.HOME = process.env.USERPROFILE = home; // userHome(): what's kept, and the day's counts, go here, not in ~/.config
for (const v of ["FOXHOLE_WORKER", "FOXHOLE_BRIDGE", "FOXHOLE_WORKER_KEY", "FOXHOLE_WORKER_PASS"]) delete process.env[v];
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
const { KEY_LINE, BRIDGE_VERSION, STOPPED, askBridge, bridgeFor, bridgeStopped, bridgeVersion, builtInWorker, openBridge, stopWorkers, useBridges } = await import("../dist/bridge.js");
const W = await import("../dist/worker.js");
const { parseHot } = await import("../dist/hot.js");
const { bridgeTemplate, BRIDGE_PLACEHOLDER } = await import("../dist/bridgesetup.js");
const { BridgeWatch } = await import("../dist/bridgewatch.js");
const { tryWorker, workerData } = await import("../sign-worker.mjs");

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const signed = (data, key = privateKey, as = W.SIGNED_AS) => JSON.stringify({ data, sig: sign(null, Buffer.from(as + JSON.stringify(data)), key).toString("base64") });
const codeOf = (v) => builtInWorker().replace(/^const VERSION = \d+;$/m, `const VERSION = ${v};`);
const NEW = BRIDGE_VERSION + 1;
const data = { issued: "2026-12-10T10:00:00.000Z", version: NEW, code: codeOf(NEW) };

// ── only what the key signed, as worker.json
assert.deepEqual(W.parseWorker(signed(data), publicKey), data);
assert.equal(W.parseWorker(signed(data)), null, "not the key Foxhole trusts");
assert.equal(W.parseWorker(signed(data, generateKeyPairSync("ed25519").privateKey), publicKey), null, "another key");
for (const as of ["", "foxhole-news\n", "foxhole-hub\n"]) assert.equal(W.parseWorker(signed(data, privateKey, as), publicKey), null, "signed as something else");
assert.equal(parseHot(signed(data), publicKey), null, "nor is it taken for hot.json");
const forged = JSON.parse(signed(data));
forged.data.code += "\n// and more";
assert.equal(W.parseWorker(JSON.stringify(forged), publicKey), null, "code changed after signing");
for (const bad of [null, "", "{}", "[1]", JSON.stringify({ data })]) assert.equal(W.parseWorker(bad, publicKey), null, String(bad));
// and only with code a user can be given
const no = (d, why) => assert.equal(W.parseWorker(signed({ ...data, ...d }), publicKey), null, why);
no({ issued: "soon" }, "no time");
no({ code: data.code.replace(KEY_LINE, "") }, "no place for the key");
no({ code: `${data.code}\n${KEY_LINE}` }, "two places for it");
no({ version: NEW + 1 }, "a version that isn't its code's");
no({ code: data.code.replace(/^const VERSION = .*$/m, "") }, "code that doesn't say its version");
no({ code: 5 }, "no code");
no({ code: `${data.code}${" ".repeat(140_000)}` }, "too long");
no({ urgent: NEW + 1 }, "urgent past its own version: no Worker would be new enough");
no({ stop: NEW + 1 }, "nor stop");
no({ stop: 0 }, "a stop that isn't a version");
no({ urgent: "3" }, "nor a word");
assert.deepEqual(W.parseWorker(signed({ ...data, urgent: NEW, stop: 1, why: { en: " Cloudflare changed. ", fa: "", de: "x", ru: 5 } }), publicKey), { ...data, urgent: NEW, stop: 1, why: { en: "Cloudflare changed." } });
assert.equal(W.parseWorker(signed({ ...data, why: "x" }), publicKey).why, undefined);

// ── the repo's own: its version this Foxhole's, and worker.json, if there's one, signed with the key src/worker.ts trusts
assert.equal(W.versionOf(builtInWorker()), BRIDGE_VERSION, "worker.js's VERSION is bridge.ts's BRIDGE_VERSION");
const repo = fileURLToPath(new URL("../worker.json", import.meta.url));
if (existsSync(repo)) {
  const w = W.parseWorker(readFileSync(repo, "utf8"));
  assert.ok(w, "the repo's worker.json is signed with the key src/worker.ts trusts");
  assert.ok(w.version <= BRIDGE_VERSION, "and no newer than worker.js");
  if (w.version === BRIDGE_VERSION) assert.equal(w.code, builtInWorker(), "the same version is the same code: sign-worker.mjs again, with a new VERSION");
}

// ── with none, the code is what this Foxhole came with
W.trustForTest(publicKey);
assert.equal(W.workerVersion(), BRIDGE_VERSION);
assert.equal(W.workerCode(), builtInWorker());
assert.deepEqual([null, BRIDGE_VERSION - 1, BRIDGE_VERSION, NEW].map(W.needOf), [null, "old", null, null]);

// ── a newer one from a mirror: kept, and the code to copy and to show; what its older ones need
const pem = mkdtempSync(join(tmpdir(), "foxhole-worker-tls-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(pem, "k.pem"), "-out", join(pem, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(join(pem, "k.pem")), cert: readFileSync(join(pem, "c.pem")) };
let served = signed({ ...data, urgent: NEW, why: { en: "Cloudflare changed.", fa: "کلودفلر عوض شد." } });
const mirror = https.createServer(keys, (_, res) => res.end(served));
await new Promise((r) => mirror.listen(0, "127.0.0.1", r));
W.WORKER_MIRRORS.splice(0, W.WORKER_MIRRORS.length, `https://127.0.0.1:${mirror.address().port}/worker.json`);
let told = 0;
W.onWorker(() => told++);
await Promise.all([W.refreshWorker(), W.refreshWorker()]);
assert.equal(told, 1, "in, once");
assert.equal(readFileSync(join(home, ".config", "foxhole-vpn", "worker.json"), "utf8"), served, "kept as it came");
assert.equal(W.workerVersion(), NEW);
assert.equal(W.workerCode(), data.code);
assert.equal(W.workerFor("k".repeat(32)), data.code.replace(KEY_LINE, `const KEY = "${"k".repeat(32)}";`), "its key put in");
assert.equal(bridgeTemplate(), data.code.replace(KEY_LINE, `const KEY = "${BRIDGE_PLACEHOLDER}";`), "and shown so, by the setup");
assert.deepEqual([null, BRIDGE_VERSION, NEW].map(W.needOf), [null, "urgent", null]);
assert.equal(W.workerWhy(), "Cloudflare changed.");
assert.equal(W.workerWhy("fa"), "کلودفلر عوض شد.");
assert.equal(W.workerWhy("ru"), "Cloudflare changed.", "not in Russian: the English");

// ── the bridges kept: an older Worker, one that's new, one that fails and one with another key, asked
const answers = { old: [200, `foxhole bridge ${BRIDGE_VERSION}\n`], new: [200, `foxhole bridge ${NEW}\n`], gone: [500, "error code: 1101"], key: [404, "Not found"], spent: [429, "error code: 1027"] };
const asked = {};
const link = {};
for (const name of Object.keys(answers)) {
  const s = https.createServer(keys, (_, res) => ((asked[name] = (asked[name] ?? 0) + 1), res.writeHead(answers[name][0]).end(answers[name][1])));
  s.on("upgrade", (_, sock) => ((asked[name] = (asked[name] ?? 0) + 1), sock.on("error", () => {}).end("HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n")));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  link[name] = `https://127.0.0.1:${s.address().port}/the-key-0123456789`;
}
let kept = [link.old, link.new, link.gone, link.key, link.spent];
let changes = 0;
const watch = new BridgeWatch(() => kept, () => changes++);
assert.equal(bridgeVersion(link.old), null, "not asked yet");
await watch.look();
assert.equal(changes, 5, "each heard of");
assert.equal(bridgeVersion(link.old), BRIDGE_VERSION);
assert.deepEqual(kept.map((l) => watch.need(l)), ["urgent", null, null, null, null]);
assert.match(watch.fault(link.gone), /it answered 500/);
assert.match(watch.fault(link.key), /doesn't take this key/);
assert.deepEqual([link.old, link.new, link.spent].map((l) => watch.fault(l)), [null, null, null], "a day that's spent is no fault");
assert.deepEqual(watch.urgent(), [link.old]);
assert.deepEqual(watch.news(), [link.old], "said");
assert.deepEqual(watch.news(), [], "once");
await watch.look();
assert.deepEqual([asked.old, asked.new, asked.gone, asked.key], [1, 1, 2, 2], "asked again: only those not known to work");
answers.gone = [200, `foxhole bridge ${NEW}\n`];
await watch.look(true);
assert.deepEqual([asked.old, watch.fault(link.gone)], [2, null], "or all; the one that failed works again");
kept = [link.old];
watch.forget();
assert.equal(watch.fault(link.key), null, "one no longer kept is forgotten");

// ── what's to be pasted at Cloudflare: an older one's new code, or a failing one's again
kept = [link.old, link.new, link.gone];
assert.deepEqual(kept.map((l) => watch.paste(l)), [true, false, false]);
watch.heard(link.gone, { ok: false, fault: "code", why: "its Worker fails at Cloudflare (error 1101): paste its code there again" });
assert.equal(watch.paste(link.gone), true);
watch.heard(link.gone, { ok: false, fault: "silent", why: "it doesn't answer on this network" });
assert.equal(watch.paste(link.gone), false, "not where pasting it mends nothing");
watch.heard(link.gone, { ok: true, version: NEW });

// ── one to update now, asked again by itself till it's updated (foxhole proxy, foxhole global)
{
  const { old, new: n, gone } = asked;
  assert.deepEqual(await watch.updated(), [], "not yet");
  answers.old = [500, "error code: 1101"];
  assert.deepEqual(await watch.updated(), [], "nor where it fails, as its code's pasted");
  answers.old = [200, `foxhole bridge ${NEW}\n`];
  assert.deepEqual(await watch.updated(), [link.old], "updated");
  assert.deepEqual(await watch.updated(), [], "said once");
  assert.deepEqual([asked.old - old, asked.new - n, asked.gone - gone], [3, 0, 0], "it alone is asked, and no more once it's updated");
  answers.old = [200, `foxhole bridge ${BRIDGE_VERSION}\n`];
  kept = [link.old];
  await watch.look(true);
}

// ── a Worker too old to use: not connected through, another of the user's is; updated, it's used again
useBridges([link.old, link.new]);
assert.equal(bridgeFor(link.old), link.old);
stopWorkers(NEW);
assert.ok(bridgeStopped(link.old) && !bridgeStopped(link.new) && !bridgeStopped("https://never.asked.workers.dev/the-key-0123456789"), "one whose version isn't known is used");
assert.equal(bridgeFor(link.old), link.new, "the user's other one, in its place");
{
  const [o, n] = [asked.old, asked.new];
  await assert.rejects(openBridge(link.old, "de.example", 2499, 2000), /can't reach the server/);
  assert.deepEqual([asked.old, asked.new], [o, n + 1], "a connection too: the work isn't shared with it (balance.ts)");
}
useBridges([link.old]);
const before = asked.old;
await assert.rejects(openBridge(link.old, "de.example", 2499, 2000), { code: "EBRIDGE", message: STOPPED });
assert.equal(asked.old, before, "none asked of it");
answers.old = [200, `foxhole bridge ${NEW}\n`];
assert.deepEqual(await askBridge(link.old), { ok: true, version: NEW }, "its check still asks it");
await assert.rejects(openBridge(link.old, "de.example", 2499, 2000), /can't reach the server/, "its code new now: connected through again");
stopWorkers(0);

// ── what sign-worker.mjs signs
const at = "2026-12-11T00:00:00.000Z";
const was = { ...data, urgent: NEW, why: { en: "x" } };
assert.deepEqual(workerData(data.code, NEW, null, {}, at), { issued: at, version: NEW, code: data.code });
assert.deepEqual(workerData(data.code, NEW, was, {}, at), { ...was, issued: at }, "signed again: what it said is kept");
assert.deepEqual(workerData(data.code, NEW, was, { calm: true }, at), { issued: at, version: NEW, code: data.code }, "--calm: no longer");
assert.deepEqual(workerData(codeOf(NEW + 1), NEW + 1, was, { stop: true, why: { en: "y" } }, at), { issued: at, version: NEW + 1, code: codeOf(NEW + 1), urgent: NEW + 1, stop: NEW + 1, why: { en: "y" } });
assert.throws(() => workerData(codeOf(NEW - 1), NEW - 1, was), /worker\.json has/, "a version that went back");
assert.throws(() => workerData(`${data.code}\n`, NEW, was), /raise its VERSION/, "code changed, its version not: nobody would be told");
await tryWorker(builtInWorker(), BRIDGE_VERSION, KEY_LINE);
await assert.rejects(tryWorker(builtInWorker(), NEW, KEY_LINE), /answers its check/);
await assert.rejects(tryWorker("export default {", NEW, KEY_LINE), /connect\(\)/);
// the whole of it, with a key and a passphrase of its own: made, locked out without it, signed with it
{
  const script = fileURLToPath(new URL("../sign-worker.mjs", import.meta.url));
  const run = (args, env = {}) => {
    try {
      return execFileSync(process.execPath, [script, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, FOXHOLE_WORKER_KEY: join(home, "w.pem"), ...env } });
    } catch (err) {
      return `failed: ${err.stderr}`;
    }
  };
  assert.match(run(["--new-key"]), /made .*w\.pem/);
  assert.match(run(["--new-key"]), /failed: .*is there already/s);
  assert.match(run([]), /failed: .*isn't the key src\/worker\.ts trusts/s, "another key than the apps': nothing signed");
  const own = generateKeyPairSync("ed25519").privateKey;
  writeFileSync(join(home, "w.pem"), own.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: "open sesame" }));
  assert.match(run([]), /failed: .*passphrase.*FOXHOLE_WORKER_PASS/s, "a key with a passphrase asks for it");
  assert.match(run([], { FOXHOLE_WORKER_PASS: "open sesame" }), /failed: .*isn't the key src\/worker\.ts trusts/s, "and opens with it");
  assert.match(run(["--urgnt"]), /failed: .*no such option/s);
  assert.match(run(["--why", "--urgent"]), /failed: .*needs its words/s);
}

console.log("ok - the bridge's Worker's code from a signed worker.json: its own key's alone, with code that can be pasted; kept, copied and shown; older Workers told of, asked to update or not used");
process.exit(0);
