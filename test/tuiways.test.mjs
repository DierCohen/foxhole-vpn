// The TUI's Bridge and Relay, as the window's (app.js dayLeft, drawWaysSum, guestInvite): what's left of today through
// the bridges or relays kept, in a line a way and in each one's warning; the invite to sign in while signed out; and the
// account the TUI runs on with none (cli.ts's start without one: Relay needs none).
import assert from "node:assert";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-tuiways-")); // nothing read from, or kept in, the real ~/.config
const { dayLeft, waysSum, waysWarn, guestInvite, NO_ACCOUNT } = await import("../dist/tui.js");

const day = (today, max = 100_000, spent = null) => ({ today, day: max, spent });

// ── dayLeft: today's left of all their days together ───────────────────────────────────────────────────────────────
assert.strictEqual(dayLeft([]), null, "none kept: nothing to say");
{
  const d = dayLeft([day(15_345)]);
  assert.deepStrictEqual(
    { left: d.left, all: d.all, sent: d.sent, pct: d.pct, tone: d.tone },
    { left: 84_655, all: 100_000, sent: 15_345, pct: "84%", tone: "ok" },
  );
  assert.strictEqual(d.words, "84,655 of 100,000 left today (84%)", "en-US separators, the percent rounded down");
}
assert.strictEqual(dayLeft([day(0)]).pct, "100%", "none sent: all of it");
assert.strictEqual(dayLeft([day(0, 20_000)]).words, "20,000 of 20,000 left today (100%)", "a relay's day: 20,000");
{
  // two Workers: their days together; one found spent has none left, whatever its count says
  const d = dayLeft([day(3_000, 100_000, Date.now() + 3_600_000), day(0)]);
  assert.strictEqual(d.all, 200_000);
  assert.strictEqual(d.left, 100_000);
  assert.strictEqual(d.sent, 3_000);
  assert.strictEqual(d.words, "100,000 of 200,000 left today (50%)");
  assert.strictEqual(d.tone, "ok");
}
assert.strictEqual(dayLeft([day(85_000)]).tone, "low", "a fifth or less left: low");
assert.strictEqual(dayLeft([day(80_000)]).tone, "low", "a fifth exactly: low");
assert.strictEqual(dayLeft([day(79_999)]).tone, "ok");
{
  const d = dayLeft([day(99_990)]);
  assert.strictEqual(d.pct, "<1%", "a little left: not 0%");
  assert.strictEqual(d.left, 10);
}
{
  const d = dayLeft([day(120_000)]);
  assert.strictEqual(d.left, 0, "past its day (other devices' too): none, not less");
  assert.strictEqual(d.pct, "0%");
  assert.strictEqual(d.tone, "spent");
}
assert.strictEqual(dayLeft([day(10, 100_000, Date.now() + 1000)]).tone, "spent", "found spent: none left");

// ── waysSum: Settings' Bridge and Relay in short, a line a way ────────────────────────────────────────────────────────
assert.deepStrictEqual(waysSum([], [], true), { bridge: "Cloudflare Bridge — Not set up yet", relay: "Google Relay — Not set up yet" });
assert.deepStrictEqual(waysSum([day(0)], [day(100, 20_000)], true), {
  bridge: "Cloudflare Bridge — 1 Worker — 100,000 of 100,000 left today (100%)",
  relay: "Google Relay — 1 script — 19,900 of 20,000 left today (99%)",
});
assert.strictEqual(waysSum([day(0), day(15_345)], [], true).bridge, "Cloudflare Bridge — 2 Workers — 184,655 of 200,000 left today (92%)");
assert.strictEqual(waysSum([], [day(0, 20_000), day(0, 20_000)], true).relay, "Google Relay — 2 scripts — 40,000 of 40,000 left today (100%)");
assert.strictEqual(waysSum([], [day(0, 20_000)], false).relay, "Google Relay — Kept, and not used while Relay is off", "Relay's switch off: kept, not used");
assert.strictEqual(waysSum([day(0)], [], false).bridge, "Cloudflare Bridge — 1 Worker — 100,000 of 100,000 left today (100%)", "the bridge goes on with Relay off");

// ── waysWarn: what needs doing about each, under its box ────────────────────────────────────────────────────────────
assert.deepStrictEqual(waysWarn([], false), { bridge: "", relay: "" });
assert.deepStrictEqual(waysWarn([{ host: "a.alice.workers.dev", need: null, fault: null, spent: null }], false), { bridge: "", relay: "" });
{
  const w = waysWarn([{ host: "a.alice.workers.dev", need: null, fault: null, spent: null }, { host: "b.bob.workers.dev", need: "old", fault: null, spent: null }], true);
  assert.match(w.bridge, /^b\.bob\.workers\.dev's Worker is an older one: update it/, "an older Worker, under the bridge's box");
  assert.match(w.relay, /^Your Apps Script has older code: update it/, "and the older script under Relay's, each its own");
}
assert.deepStrictEqual(waysWarn([], true).bridge, "");
{
  // the one that matters most is said: an update needed now, then one that doesn't work, then an older Worker
  const a = { host: "a.alice.workers.dev", need: "old", fault: null, spent: null };
  const b = { host: "b.bob.workers.dev", need: null, fault: "it doesn't answer on this network", spent: null };
  const c = { host: "c.carol.workers.dev", need: "urgent", fault: null, spent: null };
  assert.strictEqual(waysWarn([a, b], false).bridge, "b.bob.workers.dev doesn't work: it doesn't answer on this network.");
  assert.strictEqual(waysWarn([a, b, c], false).bridge, "c.carol.workers.dev's Worker must be updated now: in Cloudflare Bridge, c copies its code.");
  assert.strictEqual(waysWarn([a, c, { ...b, need: "stop" }], false).bridge, "b.bob.workers.dev's Worker must be updated before Foxhole uses it again: in Cloudflare Bridge, c copies its code.");
}
{
  const back = new Date(2026, 11, 6, 3, 30).getTime();
  const later = new Date(2026, 11, 6, 9, 5).getTime();
  assert.strictEqual(
    waysWarn([{ host: "a.alice.workers.dev", need: null, fault: null, spent: later }, { host: "b.bob.workers.dev", need: null, fault: null, spent: back }], false).bridge,
    "Your bridges' requests are used up for today: back at 03:30.",
    "every bridge spent: back with the first that's back",
  );
  assert.strictEqual(waysWarn([{ host: "a.alice.workers.dev", need: null, fault: null, spent: back }, { host: "b.bob.workers.dev", need: null, fault: null, spent: null }], false).bridge, "", "one left: no warning");
}

// ── guestInvite: the Locations' invite while signed out ─────────────────────────────────────────────────────────────
assert.deepStrictEqual(guestInvite("choose", 31, null), { title: "Firefox VPN's 31 locations", line: "Free with a Mozilla account: sign in to use them." });
assert.strictEqual(guestInvite("choose", 0, null).title, "Firefox VPN's locations", "the list not in yet: no count");
assert.deepStrictEqual(guestInvite("expired", 31, "fox@example.com"), { title: "Your sign-in has ended", line: "Sign in to fox@example.com again for Firefox VPN's locations." });
assert.strictEqual(guestInvite("expired", 31, null).line, "Sign in to your account again for Firefox VPN's locations.");

// ── NO_ACCOUNT: Firefox VPN's token asked for with none signed in ───────────────────────────────────────────────────
await assert.rejects(NO_ACCOUNT.getAccessToken(), /not signed in to a Mozilla account/);

console.log("tuiways: ok");
