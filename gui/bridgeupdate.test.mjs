// node bridgeupdate.test.mjs: a bridge whose Worker must be updated (a signed worker.json says so: src/worker.ts): the
// window's dialog, with its new code to copy, its own key in it, till it answers as the new one; a notification, in
// Settings' language; a phone's alert in the dialog's place. And a bridge that doesn't work: why, in Settings.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, sign } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-bridgeupdate-")); // userHome()
for (const v of ["FOXHOLE_BRIDGE", "FOXHOLE_WORKER"]) delete process.env[v];
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
globalThis.fetch = async () => new Response("not here", { status: 503 }); // Mozilla and GitHub: nothing needed of them here

const pem = mkdtempSync(join(tmpdir(), "foxhole-gui-bridgeupdate-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(pem, "k.pem"), "-out", join(pem, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(join(pem, "k.pem")), cert: readFileSync(join(pem, "c.pem")) };
const { BRIDGE_VERSION, builtInWorker } = await import("./dist/bridge.js");
const NEW = BRIDGE_VERSION + 1;
// three bridges: an older Worker, the newest, and one that fails at Cloudflare
const says = [[200, `foxhole bridge ${BRIDGE_VERSION}\n`], [200, `foxhole bridge ${NEW}\n`], [500, "error code: 1101"]];
const links = [];
for (const i of says.keys()) {
  const s = https.createServer(keys, (_, res) => res.writeHead(says[i][0]).end(says[i][1]));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  links.push(`https://127.0.0.1:${s.address().port}/the-key-of-bridge-${i}`);
}

const dir = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const W = await import("./dist/worker.js");
W.trustForTest(publicKey);
const data = { issued: "2026-12-10T10:00:00.000Z", version: NEW, code: builtInWorker().replace(/^const VERSION = \d+;$/m, `const VERSION = ${NEW};`), urgent: NEW, why: { en: "Cloudflare changed something.", fa: "کلودفلر چیزی را عوض کرد." } };
writeFileSync(join(dir, "worker.json"), JSON.stringify({ data, sig: sign(null, Buffer.from(W.SIGNED_AS + JSON.stringify(data)), privateKey).toString("base64") }));
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ current: null, firefox: false, own: [], lowSeen: {} })); // none: not Firefox's
const settings = (lang) => writeFileSync(join(dir, "settings.json"), JSON.stringify({ port: 18_766, lang, bridge: links[0], moreBridges: links.slice(1) }));
settings("fa");

await import("./renderer/fa.js");
const { Controller } = await import("./controller.js");
const copied = [];
const until = async (what, ok) => {
  for (let i = 0; i < 200 && !ok(); i++) await new Promise((r) => setTimeout(r, 50));
  assert.ok(ok(), what);
};
const c = new Controller({ copy: (x) => copied.push(x), updates: { state: () => ({}), on() {} }, words: (lang) => foxholeWords(lang) });
const told = [];
c.on("bridgeNeeds", (note) => told.push(note));
void c.start();
await until("the dialog's up", () => c.state().bridgeUpdate);
assert.deepEqual(c.state().bridgeUpdate, { why: data.why.fa, stop: false, bridges: [{ host: "127.0.0.1", due: true }] }, "for the one to update, with the developer's reason in Settings' language");
assert.deepEqual(told, [{ title: FA["Update your bridge"], body: data.why.fa, until: 0 }]);
const row = (i) => c.state().settings.bridges[i];
await until("each asked", () => row(2).fault);
assert.deepEqual([0, 1, 2].map((i) => [row(i).old, row(i).need, row(i).paste]), [[true, "urgent", true], [false, null, false], [false, null, false]]);
assert.deepEqual([row(0).fault, row(1).fault], [null, null]);
assert.match(row(2).fault, /answered 500/, "and why the one that fails doesn't work");

// ── its new code, with its own key: pasted there, it answers as the new one
c.bridgeCode("127.0.0.1");
assert.equal(copied[0], data.code.replace('const KEY = "YOUR_KEY";', 'const KEY = "the-key-of-bridge-0";'));
await c.checkBridges();
assert.equal(c.state().bridgeUpdate.bridges[0].due, true, "not pasted yet");
says[0][1] = `foxhole bridge ${NEW}\n`;
says[2] = [200, `foxhole bridge ${NEW}\n`];
await c.checkBridges();
assert.deepEqual(c.state().bridgeUpdate.bridges, [{ host: "127.0.0.1", due: false }], "updated: the dialog says so");
assert.deepEqual([row(0).old, row(0).need, row(2).fault], [false, null, null]);
c.bridgeUpdateClosed();
assert.equal(c.state().bridgeUpdate, null);
assert.equal(told.length, 1, "said once");

// ── closed without it: not up again this run
says[0][1] = `foxhole bridge ${BRIDGE_VERSION}\n`;
await c.checkBridges();
assert.equal(c.state().bridgeUpdate, null);
assert.equal(row(0).need, "urgent", "Settings still say so");

// ── on a phone: an alert, how it's updated there said too; on a TV, that it's on the computer it was made on
const how = (start) => FA[Object.keys(FA).find((k) => k.startsWith(start))];
const phone = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, words: (lang) => foxholeWords(lang), android: { tv: false } });
void phone.start();
await until("the phone's alert", () => phone.state().notice);
assert.equal(phone.state().bridgeUpdate, null, "no dialog of the window's");
assert.equal(phone.state().notice.kind, "bridge");
assert.equal(phone.state().notice.text, `${data.why.fa} ${how("In Settings → Bridge → Manage, copy its code")}`);
const tv = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, words: (lang) => foxholeWords(lang), android: { tv: true } });
void tv.start();
await until("the TV's alert", () => tv.state().notice);
assert.equal(tv.state().notice.text, `${data.why.fa} ${how("Update it on the computer it was made on")}`);

// ── two of them: each named, on a phone and in the notification
says[1][1] = `foxhole bridge ${BRIDGE_VERSION}\n`;
await c.checkBridges();
const both = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, words: (lang) => foxholeWords(lang), android: { tv: false } });
const bothTold = [];
both.on("bridgeNeeds", (note) => bothTold.push(note));
void both.start();
await until("its alert", () => both.state().notice);
const names = "پل هایی که باید به روز شوند: 127.0.0.1, 127.0.0.1.";
assert.deepEqual(bothTold, [{ title: FA["Update your bridges"], body: `${data.why.fa} ${names}`, until: 0 }]);
assert.equal(both.state().notice.title, "Update your bridges", "in English: the screens' own words are its language's");
assert.equal(both.state().notice.text, `${data.why.fa} ${names} ${how("In Settings → Bridge → Manage, copy each one's code")}`);

console.log("ok - a bridge's Worker to update now: the dialog and its notification, the new code with its own key, updated; a bridge that doesn't work, why; a phone's alert");
process.exit(0);
