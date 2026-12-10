// node bridgeout.test.mjs: a bridge whose requests run out for the day (Cloudflare's 429, error 1027: usage.ts), as a
// connection through it finds out: said once, for a notification (controller.js "bridgeOut": main.js's on a computer,
// FoxholeService's on a phone), in Settings' language: the next bridge it goes on through, else when it's back. The
// bridges are stand-ins that answer as Cloudflare does then.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-bridgeout-")); // userHome()
delete process.env.FOXHOLE_BRIDGE;
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
globalThis.fetch = async () => new Response("not here", { status: 503 }); // Mozilla and GitHub: nothing needed of them here

const pem = mkdtempSync(join(tmpdir(), "foxhole-gui-bridgeout-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(pem, "k.pem"), "-out", join(pem, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const KEY = "the-key-0123456789";
let spent = [false, false]; // each one's day
const links = [];
for (const i of [0, 1]) {
  const s = https.createServer({ key: readFileSync(join(pem, "k.pem")), cert: readFileSync(join(pem, "c.pem")) }, (_, res) => res.end("foxhole bridge 2\n"));
  // a connection through it: refused as Cloudflare does once the day's spent, else by the server it's for
  s.on("upgrade", (_, sock) => sock.on("error", () => {}).end(spent[i] ? "HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\nerror code: 1027" : "HTTP/1.1 502 Bad Gateway\r\nConnection: close\r\n\r\n"));
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  links.push(`https://127.0.0.1:${s.address().port}/${KEY}`);
}
const at = links.map((l) => new URL(l).host);

const dir = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
writeFileSync(join(dir, "accounts.json"), JSON.stringify({ current: null, firefox: false, own: [], lowSeen: {} })); // none: not Firefox's
writeFileSync(join(dir, "settings.json"), JSON.stringify({ port: 18_765, lang: "fa", bridge: links[0], moreBridges: [links[1]] }));

await import("./renderer/fa.js");
const { Controller } = await import("./controller.js");
const { openBridge } = await import("./dist/bridge.js");
const { nextUtcMidnight, spentUntil } = await import("./dist/usage.js");
const said = [];
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} }, words: (lang) => foxholeWords(lang) });
c.on("bridgeOut", (note) => said.push(note));
await Promise.race([c.start(), new Promise((r) => setTimeout(r, 3000))]); // signed out: not waited on to its end
const dial = () => openBridge(links[0], "de.example", 2499, 5000).catch((err) => err.message);

for (let i = 0; i < 2; i++) assert.equal(await dial(), "the bridge can't reach the server"); // one each: they share the work (balance.ts), so it's the first's turn next
assert.deepEqual(said, [], "its day isn't spent: nothing said");

// ── the first one's day is spent, found as it's asked: the next carries on, and it's said so
spent = [true, false];
assert.equal(await dial(), "the bridge can't reach the server", "the next one's answer");
assert.deepEqual(said, [
  { title: FA["Cloudflare bridge ran out"], body: FA["Your bridge {} has spent its 100,000 requests for today: Foxhole goes on through {}."].replace("{}", at[0]).replace("{}", at[1]), until: spentUntil(`cf:${at[0]}`) },
], "in Persian, as Settings has it");
assert.equal(said[0].until, nextUtcMidnight(), "till midnight UTC");
assert.equal(c.state().message.tone, "warn", "the window's toast too");
assert.equal(c.state().message.text, `Your bridge ${at[0]} has spent its 100,000 requests for today: Foxhole goes on through ${at[1]}.`, "in English: the window puts it in its own language");

// ── asked again, it's the next one's alone: not said twice
await dial();
assert.equal(said.length, 1, "once for each");

// ── the last one's too: none is left
spent = [true, true];
assert.match(await dial(), /^the Worker's 100,000 requests for today are spent/);
assert.equal(said.length, 2);
assert.equal(said[1].body, FA["Your bridges have spent their requests for today: they work again after midnight UTC (03:30 in Tehran)."]);
assert.equal(c.state().message.tone, "error");
await dial();
assert.equal(said.length, 2);

console.log("ok - a bridge's requests run out for the day: a notification once for each, in Settings' language, with the next bridge or when they're back");
process.exit(0);
