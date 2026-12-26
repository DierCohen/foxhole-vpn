// The terminal UI's theme (src/termtheme.ts): the look a theme gives on a terminal, a frame's colors in it, and what a
// terminal says of itself, taken out of the keys. No network.
import assert from "node:assert";
import { FIRST_THEME, THEMES } from "../dist/theme.js";
delete process.env.WT_SESSION;
process.env.COLORTERM = "truecolor";
const any = await import("../dist/termtheme.js");
process.env.COLORTERM = "";
const few = await import("../dist/termtheme.js?256"); // a terminal with 256 colors
const { answers, dress, groundIn, groundOf, lookOf, wear } = any;

// ── the look ──
assert.equal(FIRST_THEME, "dark", "none picked: dark, whatever the terminal is");
assert.deepEqual(lookOf("system", "light"), { light: true, paint: false });
for (const own of ["dark", null]) assert.deepEqual(lookOf("system", own), { light: false, paint: false }, "one that doesn't say: dark");
for (const t of ["dark", "light"]) {
  assert.deepEqual(lookOf(t, t), { light: t === "light", paint: false }, "the terminal's own ground");
  for (const own of ["dark", "light", null]) if (own !== t) assert.deepEqual(lookOf(t, own), { light: t === "light", paint: true }, "its own ground, on another's");
}

// ── a frame's colors ──
const E = "\x1b[";
const frame = `${E}1m${E}36mfoxhole${E}0m${E}0m ${E}2m│${E}0m${E}32mon${E}0m ${E}2mfaint words${E}0m ${E}1;7;32m[x]${E}0m ${E}0;38;5;208;48;5;220m▀${E}0m ${E}30;107m██${E}0m${E}K`;
const plain = (s) => s.replace(/\x1b\[[\d;]*m/g, "");
const looks = THEMES.flatMap((t) => ["dark", "light", null].map((own) => lookOf(t, own)));
for (const m of [any, few])
  for (const l of looks) {
    m.wear(l);
    const out = m.dress(frame);
    assert.equal(plain(out), plain(frame), "the words and all else stay");
    if (!l.light && !l.paint) assert.equal(out, frame, "dark on a dark terminal: as it's written");
    else {
      assert.ok(!/\x1b\[(1;7;)?(2|31|32|33|35|36)m/.test(out), "none of the terminal's own accents, nor its faint");
      assert.ok(/38;5;208;48;5;220m▀/.test(out) && out.includes(`${E}30;107m██`), "the fox's colors and a QR code's stay");
      const resets = [...out.matchAll(/\x1b\[0([;\d]*)m/g)].map((r) => r[1]);
      assert.ok(resets.length > 5 && resets.every((r) => (l.paint ? /^;38;[\d;]+;48;[\d;]+$/.test(r) : r === "")), "a reset goes back to the ground painted, or to the terminal's own");
      for (const [, code] of out.matchAll(/\x1b\[([\d;]*)m/g)) assert.ok(code.split(";").length <= 16, `no more numbers in a code than every terminal reads: ${code}`);
      // a box's line is paler than a word that's faint
      assert.notEqual(out.match(/\x1b\[([\d;]+)m│/)[1], out.match(/\x1b\[([\d;]+)mfaint/)[1]);
    }
  }

/** A color code's color, [r, g, b]. */
const rgbOf = (code) => {
  const [, how, rest] = /(?:38|48);([25]);([\d;]+)/.exec(code);
  if (how === "2") return rest.split(";").slice(0, 3).map(Number);
  const n = parseInt(rest);
  const step = [0, 95, 135, 175, 215, 255];
  return n >= 232 ? Array(3).fill(8 + (n - 232) * 10) : [step[Math.floor((n - 16) / 36)], step[Math.floor((n - 16) / 6) % 6], step[(n - 16) % 6]];
};
const lum = (c) => c.map((v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)).reduce((a, v, i) => a + v * [0.2126, 0.7152, 0.0722][i], 0);
const contrast = (a, b) => ((x, y) => (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05))(lum(a), lum(b));
for (const [m, name] of [[any, "any color"], [few, "256"]])
  for (const light of [true, false]) {
    m.wear({ light, paint: true });
    const base = m.dress(`${E}0m`);
    const ground = rgbOf(base.slice(base.indexOf("48;")));
    assert.ok(contrast(rgbOf(base), ground) > 12, "its text");
    for (const code of ["31", "32", "33", "35", "36", "2", "38;5;141", "38;5;208"]) {
      const c = contrast(rgbOf(m.dress(`${E}${code}mx`)), ground);
      assert.ok(c >= 4.5, `${light ? "light" : "dark"}, ${name}: ${code} can be read (${c.toFixed(2)})`);
    }
  }
wear({ light: false, paint: false });
assert.equal(dress(frame), frame, "and back");
console.log("ok - terminal theme: its looks and colors");

// ── what the terminal says ──
assert.equal(groundIn("rgb:ffff/ffff/ffff"), "light");
assert.equal(groundIn("rgb:1a1a/1b1b/2626"), "dark");
assert.equal(groundIn("rgb:fd/f6/e3"), "light", "two digits each");
assert.equal(groundIn("rgba:0000/0000/0000/ffff"), "dark");
assert.equal(groundIn("#eff1f5"), "light");
assert.equal(groundIn("?"), null);
for (const [v, want] of [["0;15", "light"], ["15;0", "dark"], ["15;default;0", "dark"], ["0;7", "light"], ["7;8", "dark"], ["15;default", null], ["", null], ["0;99", null]]) assert.equal(groundOf(v, "xterm"), want, `COLORFGBG=${v}`);
assert.equal(groundOf("", "linux"), "dark", "Linux's console is black");

const none = { keys: "", done: false, turned: false, part: "" };
assert.deepEqual(answers("q"), { ...none, keys: "q" });
assert.deepEqual(answers("\x1b[A\x1b[<0;5;6M"), { ...none, keys: "\x1b[A\x1b[<0;5;6M" }, "keys and the mouse stay");
const said = "\x1b]11;rgb:ffff/ffff/ffff\x1b\\", what = "\x1b[?62;4;22c";
assert.deepEqual(answers(said + what), { ...none, own: "light", done: true });
assert.deepEqual(answers("\x1b]11;rgb:0000/0000/0000\x07"), { ...none, own: "dark" }, "ended with a bell");
assert.deepEqual(answers(what), { ...none, done: true }, "one that doesn't know its background");
assert.deepEqual(answers(`j${said}k${what}\x1b[B`), { ...none, own: "light", done: true, keys: "jk\x1b[B" }, "between keys");
assert.deepEqual(answers("\x1b[?997;2n"), { ...none, own: "light", turned: true }, "its look changed");
assert.deepEqual(answers("\x1b[?997;1n" + said), { ...none, own: "light", turned: true }, "its color goes before what it says of it");
// cut in two anywhere (tui.ts: a lone Esc waits, and a beginning): nothing of it is left for the keys
for (const all of [`${said}${what}`, `\x1b]11;rgb:ffff/ffff/ffff\x07${what}`])
  for (let i = 1; i < all.length; i++) {
    const first = all.slice(0, i) === "\x1b" ? { ...none, part: "\x1b" } : answers(all.slice(0, i));
    if (first.keys === "\x1b") (first.keys = ""), (first.part = "\x1b"); // the second one's Esc, alone
    assert.equal(first.keys, "", `cut at ${i}`);
    const rest = answers(first.part + all.slice(i));
    assert.equal(rest.keys, "", `cut at ${i}: the rest`);
    assert.ok((first.own ?? rest.own) === "light" && (first.done || rest.done), `cut at ${i}: heard`);
  }
console.log("ok - terminal theme: what the terminal says");
