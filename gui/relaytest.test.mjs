// node relaytest.test.mjs: a relay turned on is tested first (controller.js #testRelay), whichever way it came: its
// fields saved (only when they changed), its setup finished, Check again from its dialog; the dialog's closed, and a
// relay turned off takes its test away. Google's front is out of reach here (refused), so each test fails at once.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync } from "node:fs";
import https from "node:https";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-relaytest-")); // userHome()
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 5000) => {
  for (const end = Date.now() + ms; !ok() && Date.now() < end; ) await sleep(20);
  return ok();
};
const realRequest = https.request;
let fronted = 0;
https.request = (o, ...rest) => {
  if (o?.host !== "www.gstatic.com") return realRequest(o, ...rest);
  fronted++;
  const req = Object.assign(new EventEmitter(), { end() {}, write() {}, destroy() {}, setTimeout() {} });
  setImmediate(() => req.emit("error", Object.assign(new Error("connect ECONNREFUSED"), { code: "ECONNREFUSED" })));
  return req;
};
globalThis.fetch = async () => new Response("not here", { status: 503 }); // Mozilla: nothing needed of it here

const { Controller } = await import("./controller.js");
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
const ID = "DEPLOY_ID_0123456789abcdefgh", KEY = "test-key-0123456789abcdef";

// the Settings fields saved: tested, its answer for Settings (no dialog: via settings)
assert.equal(await c.setRelay(ID, KEY), true);
let t = c.state().relayTest;
assert.equal(t?.via, "settings", "turned on: tested at once");
assert.ok(await until(() => c.state().relayTest.tone === "error"));
t = c.state().relayTest;
assert.match(t.steps[0].text, /^Couldn't reach Google: /);
assert.equal(t.title, "Couldn't check your relay", "Google out of reach: not the relay's fault");
const first = t.id;

// saved again unchanged (the field left): not tested again
await c.setRelay(ID, "");
assert.equal(c.state().relayTest.id, first, "the same relay: no new test");

// its setup finished: tested again, for its dialog
await c.setRelay(ID, KEY, "wizard");
assert.equal(c.state().relayTest.via, "wizard", "the setup's: always tested, its dialog shows it");
assert.ok(await until(() => c.state().relayTest.tone));
c.closeRelayTest();
assert.equal(c.state().relayTest.closed, true, "the dialog closed: Settings still has it");

// Check again in that dialog: the dialog's own test again
const again = await c.checkRelay(ID, "", "wizard");
assert.equal(again.via, "wizard");
assert.ok(!again.closed && again.id > first);
// Settings' Check of typed fields not saved: said so
const typed = await c.checkRelay("OTHER_ID_0123456789abcdefgh", "another-key-0123456789");
assert.deepEqual([typed.via, typed.unsaved], ["check", true]);
assert.deepEqual(await c.checkRelay("", ""), { tone: "error", text: "Type the Deployment ID first." }, "nothing to test");

// ── Relay's switch (Settings → Relay): one saved is on, its row in Locations; off, kept but not used, its row
// gone; saved again, it's on again
const relayRow = () => c.state().countries.some((r) => r.code === "RELAY");
assert.equal(c.state().settings.relayOn, true, "a relay saved: its switch on");
assert.ok(relayRow(), "Relay in Locations");
assert.equal(await c.setRelayOn(false), true);
assert.deepEqual([c.state().settings.relayOn, c.state().settings.relay?.set], [false, true], "switched off: still saved");
assert.ok(!relayRow(), "and not in Locations");
assert.equal(JSON.parse(readFileSync(join(process.env.HOME, ".config", "foxhole-vpn", "settings.json"), "utf8")).relayOn, false, "kept so");
await c.setRelay(ID, KEY);
assert.equal(c.state().settings.relayOn, true, "saved again: on");
assert.ok(relayRow());
await c.setRelayOn(false);
await c.setRelayOn(true);
assert.ok(relayRow(), "switched on again: back, the same relay");

// ── Settings' box: a relay a line (its Deployment ID, a space, its auth key), each its own script; the window has them
// as typed, with each one's day; the first that's new tested; a wrong line said by its number, and nothing saved
const ID2 = "SECOND_ID_0123456789abcdefgh", KEY2 = "second-key-0123456789ab";
const before = c.state().relayTest.id;
assert.equal(await c.setRelays(`${ID} ${KEY}\n\n  ${ID2}   ${KEY2}  `), true);
const relays = () => c.state().settings.relays;
assert.deepEqual(relays().map((r) => [r.deploymentId, r.authKey, r.day, r.spent]), [[ID, KEY, 20_000, null], [ID2, KEY2, 20_000, null]], "both, in their order");
assert.equal(c.state().settings.relay.deploymentId, ID, "the first where an older Foxhole looks");
assert.ok(c.state().relayTest.id > before && c.state().relayTest.of === ID2, "the new one tested, not the one kept already");
const note = () => c.state().settingsNote?.text;
assert.deepEqual(await c.setRelays(`${ID} ${KEY}\n\n${ID} ${KEY2}`), { line: 3, why: "Lines 1 and 3 are the same relay: put each script in once." }, "refused, by its line (the window's table: its row)");
assert.equal(note(), "Lines 1 and 3 are the same relay: put each script in once.");
assert.equal((await c.setRelays(ID)).line, 1);
assert.equal(note(), "Type the Deployment ID, a space, then its auth key.");
assert.deepEqual(await c.setRelays(`${ID} ${KEY}\nnot-an-id ${KEY}`), { line: 2, why: "That isn't a Deployment ID or web app URL: copy it again from Google." }, "said of its row alone");
assert.equal(note(), "Line 2 isn't a Deployment ID or web app URL: copy it again from Google.");
assert.equal((await c.setRelays(`${ID} short`)).line, 1);
assert.equal(note(), "An auth key is 16 or more letters, digits, - or _, as in the script.");
assert.equal(relays().length, 2, "none of those saved");
// the setup's: one more after them (the same script again: in its place); a phone's fields: in place of the first
await c.setRelay("THIRD_ID_0123456789abcdefghij", KEY, "wizard");
assert.deepEqual(relays().map((r) => r.deploymentId), [ID, ID2, "THIRD_ID_0123456789abcdefghij"]);
await c.setRelay(ID2, "new-key-for-it-0123456789", "wizard");
assert.deepEqual(relays().map((r) => [r.deploymentId, r.authKey]).slice(1, 2), [[ID2, "new-key-for-it-0123456789"]], "the same script: in its place");
await c.setRelay("FOURTH_ID_0123456789abcdefgh", KEY);
assert.deepEqual(relays().map((r) => r.deploymentId), ["FOURTH_ID_0123456789abcdefgh", ID2, "THIRD_ID_0123456789abcdefghij"]);
// Check of one of them: its own key, the one kept with it
const checked = await c.checkRelay(ID2, "");
assert.deepEqual([checked.of, checked.unsaved], [ID2, false]);
assert.equal(await c.setRelays(""), true, "the box emptied: none");
assert.deepEqual(relays(), []);

// turned off: no test left, and none of an old script
await c.setRelay("", "");
assert.equal(c.state().settings.relayOn, true, "removed: the switch as it was, its fields still there for another");
assert.ok(!relayRow(), "none to use: no row");
assert.equal(c.state().relayTest, null);
assert.equal(c.state().relayOld, false);
assert.ok(fronted >= 4, "each test asked Google's front");

https.request = realRequest;
console.log("ok - relay test: a relay turned on is tested first (its fields saved when changed, its setup, Check again), its dialog closed, gone with the relay; its switch: on when saved, off keeps it unused and out of Locations");
process.exit(0);
