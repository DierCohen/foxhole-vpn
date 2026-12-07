// node bridge.test.mjs: Settings' bridge (controller.js setBridge, bridgeCode; src/bridge.ts): a link is asked before
// it's kept, and kept only when a Foxhole bridge answers there; the window has whose Worker it is, never the link; the
// Worker's code copied has a key, and that Worker's address alone, typed next, is its link; removed, it's gone from the
// settings and from use. The bridge is a stand-in that answers as assets/bridge/worker.js does.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-in's own certificate
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import https from "node:https";
import net from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = mkdtempSync(join(tmpdir(), "foxhole-gui-bridge-")); // userHome()
delete process.env.FOXHOLE_BRIDGE;
setTimeout(() => (console.error("FAIL - test timed out"), process.exit(1)), 60_000).unref();
globalThis.fetch = async () => new Response("not here", { status: 503 }); // Mozilla: nothing needed of it here

const dir = mkdtempSync(join(tmpdir(), "foxhole-gui-bridge-cert-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(dir, "k.pem"), "-out", join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const tlsKeys = { key: readFileSync(join(dir, "k.pem")), cert: readFileSync(join(dir, "c.pem")) };
let KEY = "the-key-0123456789"; // the Worker's
let VERSION = 2; // its code's (worker.js VERSION): this Foxhole's
const asked = [];
const bridge = https.createServer(tlsKeys, (req, res) => {
  asked.push(req.url);
  if (req.url !== `/${KEY}`) return void res.writeHead(404).end("Not found");
  res.end(`foxhole bridge ${VERSION}\n`);
});
await new Promise((r) => bridge.listen(0, "127.0.0.1", r));
const AT = `127.0.0.1:${bridge.address().port}`;
// another, as on another account: the same Worker's code, at another address
const bridge2 = https.createServer(tlsKeys, (req, res) => (asked.push(`2${req.url}`), req.url === `/${KEY}` ? res.end(`foxhole bridge ${VERSION}\n`) : res.writeHead(404).end("Not found")));
await new Promise((r) => bridge2.listen(0, "127.0.0.1", r));
const AT2 = `127.0.0.1:${bridge2.address().port}`;
const site = https.createServer(tlsKeys, (_, res) => res.end("<html>a site</html>"));
await new Promise((r) => site.listen(0, "127.0.0.1", r));
const closed = net.createServer();
await new Promise((r) => closed.listen(0, "127.0.0.1", r));
const closedPort = closed.address().port;
closed.close();

const { Controller } = await import("./controller.js");
const { bridgeInUse } = await import("./dist/serverlist.js");
const copied = [];
const c = new Controller({ copy: (text) => copied.push(text), updates: { state: () => ({}), on() {} } });
const kept = () => JSON.parse(readFileSync(join(process.env.HOME, ".config", "foxhole-vpn", "settings.json"), "utf8")).bridge;
const note = () => c.state().settingsNote;

assert.equal(c.state().settings.bridge, null, "none to begin with");

// ── what isn't a link, or isn't a bridge: not kept, and why
assert.deepEqual(await c.setBridge("not a link at all"), { line: 1, why: "That isn't a bridge's link: it's the Worker's address with its key after it." }, "refused, by its line (the window's table: its row)");
assert.deepEqual(note(), { tone: "error", text: "That isn't a bridge's link: it's the Worker's address with its key after it." });
assert.equal((await c.setBridge(`https://${AT}`)).line, 1, "an address with no key, and no code copied here: not one");
assert.equal(note().tone, "error");
assert.match((await c.setBridge(`https://${AT}/another-key-000`)).why, /^The bridge isn't kept: the Worker doesn't take this key/);
assert.match(note().text, /^The bridge isn't kept: the Worker doesn't take this key/);
assert.equal((await c.setBridge(`https://127.0.0.1:${site.address().port}/${KEY}`)).line, 1);
assert.equal(note().text, "The bridge isn't kept: it isn't a Foxhole bridge (it answered 200).");
assert.equal((await c.setBridge(`https://127.0.0.1:${closedPort}/${KEY}`)).line, 1);
assert.equal(note().text, "The bridge isn't kept: it can't be reached (ECONNREFUSED).");
assert.equal(c.state().settings.bridge, null);
assert.equal(bridgeInUse(), null, "nothing's in use");

// ── a bridge that answers: kept, in use at once, and the window has it: its link (its box shows it), whose it is, its day
assert.equal(await c.setBridge(`  https://${AT}/${KEY}/ `), true);
assert.deepEqual(note(), { tone: "ok", text: "The bridge answers, and is kept: the locations this network blocks are tried through it." });
assert.equal(kept(), `https://${AT}/${KEY}`, "in the settings, as a link is kept");
assert.equal(bridgeInUse(), `https://${AT}/${KEY}`, "in use from now on, no restart");
assert.deepEqual(c.state().settings.bridge, { host: "127.0.0.1", set: true, old: false });
const shown1 = c.state().settings.bridges;
assert.deepEqual(shown1.map((b) => [b.link, b.host, b.account, b.old, b.day, b.spent]), [[`https://${AT}/${KEY}`, "127.0.0.1", null, false, 100_000, null]], "the link as its box shows it, and its day");
assert.ok(shown1[0].today >= 1, `this device's requests through it today: its checks (${shown1[0].today})`);
assert.equal(c.state().settings.moreBridges, undefined, "the others only as the box's lines");

// ── several, a link a line: two on one Cloudflare account refused, by their lines (blank ones counted, as the box
// shows them), and nothing asked; a line that isn't a link, by its number; each new one asked, then all kept in order
asked.length = 0;
const one1 = `https://foxhole.one.workers.dev/${"a".repeat(32)}`, one2 = `https://other.ONE.workers.dev/${"b".repeat(32)}`;
assert.equal((await c.setBridge(`https://${AT}/${KEY}\n${one1}\n\n${one2}`)).line, 4, "the later of the two");
assert.equal(note().text, "Lines 2 and 4 are on the same Cloudflare account, one: its Workers share its 100,000 requests a day, so a second one there adds none. Make each bridge on another account.");
assert.deepEqual(asked, [], "nothing asked of them");
assert.deepEqual(await c.setBridge(`https://${AT}/${KEY}\n\nnot a link`), { line: 3, why: "That isn't a bridge's link: it's the Worker's address with its key after it." }, "said of its row alone");
assert.equal(note().text, "Line 3 isn't a bridge's link: it's the Worker's address with its key after it.");
const wrong = await c.setBridge(`https://${AT}/${KEY}\nhttps://${AT2}/wrong-key-0000`);
assert.equal(wrong.line, 2);
assert.match(wrong.why, /^The bridge isn't kept: the Worker doesn't take this key/);
assert.match(note().text, /^Line 2's bridge isn't kept: the Worker doesn't take this key/);
asked.length = 0;
assert.equal(await c.setBridge(` https://${AT}/${KEY} \n\nhttps://${AT2}/${KEY}\nhttps://${AT}/${KEY}`), true);
assert.deepEqual(note(), { tone: "ok", text: "The bridges answer, and are kept: the first with requests left today is used, then the next." });
assert.deepEqual(asked.sort(), [`/${KEY}`, `2/${KEY}`], "each asked, once");
assert.deepEqual(c.state().settings.bridges.map((b) => b.link), [`https://${AT}/${KEY}`, `https://${AT2}/${KEY}`], "each once, in their order");
const file = JSON.parse(readFileSync(join(process.env.HOME, ".config", "foxhole-vpn", "settings.json"), "utf8"));
assert.deepEqual([file.bridge, file.moreBridges], [`https://${AT}/${KEY}`, [`https://${AT2}/${KEY}`]], "the first where an older Foxhole looks, the others after");
assert.equal(bridgeInUse(), `https://${AT}/${KEY}`, "the first in use");
assert.equal(await c.setBridge(`https://${AT}/${KEY}`), true, "back to one");
assert.equal(c.state().settings.bridges.length, 1);
assert.equal(JSON.parse(readFileSync(join(process.env.HOME, ".config", "foxhole-vpn", "settings.json"), "utf8")).moreBridges, undefined);

// ── an older Worker (version 1: Firefox VPN's servers alone): kept, as it carries those, and the window has it's old,
// to update: the code copied then has the link's own key, so pasted over the old code, the link stays
VERSION = 1;
assert.equal(await c.setBridge(`https://${AT}/${KEY}`), true);
assert.deepEqual(note(), { tone: "ok", text: "The bridge answers, and is kept. Its Worker is an older one: update it, and Mozilla's sign-in and Foxhole's updates go through it too." });
assert.deepEqual(c.state().settings.bridge, { host: "127.0.0.1", set: true, old: true });
assert.equal(c.bridgeCode(), true);
assert.ok(copied.at(-1).includes(`const KEY = "${KEY}";`), "the update's code has the link's key");
assert.equal(c.bridgeCode("127.0.0.1"), true);
assert.ok(copied.at(-1).includes(`const KEY = "${KEY}";`), "a bridge's own, by its name (Settings' Copy its code)");
assert.equal(c.bridgeCode("new"), true);
assert.ok(!copied.at(-1).includes(`const KEY = "${KEY}";`), "a new Worker's: a key of its own");
copied.length = 0;
VERSION = 2; // updated at Cloudflare: saved again, it's not old
assert.equal(await c.setBridge(`https://${AT}/${KEY}`), true);
assert.equal(c.state().settings.bridge.old, false);

// ── Relay through Cloudflare: with a bridge kept, Relay's switch on shows its row, going by the bridge's Worker. Google
// picked with no script saved: still the Worker's (the window opens the script's place in Settings), the pick kept for
// when there's one
const relayRow = () => c.state().countries.some((r) => r.code === "RELAY");
assert.ok(relayRow(), "no account here: the first bridge kept turned Relay's switch on, Relay & Bridge the one way without one (guest.test.mjs)");
assert.equal(await c.setRelayOn(false), true);
assert.ok(!relayRow(), "Relay's switch off: no row");
assert.equal(await c.setRelayOn(true), true);
assert.ok(relayRow(), "on, with a bridge: Relay's row");
assert.equal(c.state().relayVia, "cloudflare", "through the bridge's Worker");
assert.equal(await c.setRelayVia("google"), true);
assert.equal(c.state().relayVia, "cloudflare", "Google picked, none set up: still the Worker's");
assert.equal(JSON.parse(readFileSync(join(process.env.HOME, ".config", "foxhole-vpn", "settings.json"), "utf8")).relayVia, "google", "the pick kept");
assert.equal(await c.setRelayVia("pigeons"), undefined, "no other way");
assert.equal(await c.setRelayOn(false), true);
assert.ok(!relayRow());

// ── removed
assert.equal(await c.setBridge(""), true);
assert.equal(kept(), undefined);
assert.equal(c.state().settings.bridge, null);
assert.equal(bridgeInUse(), null);
const fresh = new Controller({ copy: (text) => copied.push(text), updates: { state: () => ({}), on() {} } }); // its key, copied before, is the old link's

// ── the Worker's code copied, none kept: it has a key, the same one each time, and the Worker's address alone is then its link
assert.equal(fresh.bridgeCode(), true);
const code = copied.at(-1);
const made = /const KEY = "([A-Za-z0-9_-]{20,})";/.exec(code)?.[1];
assert.ok(made, "the code copied has a key made for it");
assert.match(code, /from "cloudflare:sockets"/);
fresh.bridgeCode();
assert.equal(copied.at(-1), code, "copied again: the same key, so a Worker made with the first still fits");
assert.ok(!code.includes(`const KEY = "${KEY}";`), "a key of its own, not the removed link's");
KEY = made; // the Worker, deployed with that code
asked.length = 0;
assert.equal(await fresh.setBridge(AT), true, "its address alone, as Cloudflare shows it");
assert.deepEqual(asked, [`/${made}`], "asked with the code's key");
assert.equal(kept(), `https://${AT}/${made}`);
// a whole link is still taken as it is
assert.equal(await fresh.setBridge(`https://${AT}/${made}`), true);
assert.equal(kept(), `https://${AT}/${made}`);

// ── a start with one kept: in use
const again = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
assert.deepEqual(again.state().settings.bridge, { host: "127.0.0.1", set: true, old: false });

// ── the setup step by step (bridgesetup.ts): its steps and the Worker's code, its key's place marked and the key itself
// never in it; at the end the Worker's address, the key of the code copied put after it, asked and kept, or why not
assert.equal(await again.setBridge(""), true);
const wizard = new Controller({ copy: (text) => copied.push(text), updates: { state: () => ({}), on() {} } });
const setup = wizard.bridgeSetup();
assert.deepEqual(setup.steps.map((x) => x.short), ["Open", "Create", "Paste", "Finish"]);
assert.equal(setup.limits, null, "no box to tick on its first step: that note is the relay's");
assert.ok(wizard.relaySetup().limits.check && wizard.relaySetup().limits.text.includes("80%"), "the relay's first step's note: not every site opens through Relay & Bridge");
const shown = setup.tokens.map((tk) => tk[1]).join("");
assert.equal(shown.split(setup.placeholder).length, 2, "its key's place, marked once");
assert.ok(shown.includes('if (KEY === "YOUR_KEY"'), "the Worker's own check of an unset key stays as it is");
assert.deepEqual(await wizard.bridgeFinish("  "), { why: "Paste the Worker's address first." });
assert.deepEqual(await wizard.bridgeFinish("not an address"), { why: "That isn't the Worker's address: copy it again from Cloudflare (it ends in .workers.dev)." });
assert.deepEqual(await wizard.bridgeFinish(AT), { why: "Copy the code in step 3 first, and paste it at Cloudflare: the bridge's link needs the key that's in it." }, "no code copied here: no key");
assert.equal(wizard.bridgeCode(), true); // step 3's Copy code
const wizardKey = /const KEY = "([A-Za-z0-9_-]{20,})";/.exec(copied.at(-1))?.[1];
assert.ok(!JSON.stringify(setup).includes(wizardKey), "the key isn't in what the window's shown");
assert.deepEqual(await wizard.bridgeFinish(AT), { why: "The bridge isn't kept: the Worker doesn't take this key: the link's last part must be the KEY in its code." }, "the Worker's still the old code");
KEY = wizardKey; // deployed with the code copied
assert.equal(await wizard.bridgeFinish(`https://${AT}/`), true, "the address as Cloudflare shows it");
assert.equal(kept(), `https://${AT}/${wizardKey}`);
assert.equal(bridgeInUse(), `https://${AT}/${wizardKey}`);
// the window's wizard: its key made there, shown in the code and copied with it, sent with the address at the end
KEY = "window-made-key-0123456789abcdef"; // the Worker, deployed with the code the window copied
const fromWindow = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
assert.equal(await fromWindow.bridgeFinish(AT, KEY), true, "no code copied by the core: the wizard's own key");
assert.equal(kept(), `https://${AT}/${KEY}`, "the same Worker: in its place");
assert.equal(await fromWindow.setBridge(AT), true, "its address alone in Settings next: the same key");
assert.equal(kept(), `https://${AT}/${KEY}`);

// ── the setup with a bridge kept: one more after it, not on its Cloudflare account
writeFileSync(join(process.env.HOME, ".config", "foxhole-vpn", "settings.json"), JSON.stringify({ bridge: one1 }));
const more = new Controller({ copy: (text) => copied.push(text), updates: { state: () => ({}), on() {} } });
more.bridgeCode("new");
assert.deepEqual(await more.bridgeFinish("another.one.workers.dev"), {
  why: "Your bridge foxhole.one.workers.dev is on this Cloudflare account already, one: its Workers share its 100,000 requests a day, so a second one there adds none. Sign in to Cloudflare with another account, and make this Worker there.",
});
assert.equal(more.state().settings.bridges[0].account, "one", "whose it is, for the window to light");

console.log("ok - Settings' bridges: asked before they're kept, in use at once, a link a line in the window's box (two on one Cloudflare account refused), an older Worker said and updated with its own key, the Worker's code with its key, removed; its setup step by step (one more, on another account), the key kept from the window; Relay's row through its Worker");
process.exit(0);
