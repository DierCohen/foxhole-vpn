// The relay setup wizard's shared parts: the script with the key in it, its highlighting, reading a pasted
// Deployment ID, and the PNG decoder that draws the step screenshots in the terminal.
import assert from "node:assert";
import { deflateSync } from "node:zlib";
import { relayTemplate, relayScript, KEY_PLACEHOLDER, newAuthKey, keyOk, deploymentId, highlightJs, relayAsset, STEPS, LIMITS, onPhone } from "../dist/relaysetup.js";
import { decodePng, halfBlocks, wrap, sixel, RelayWizard, LIMITS_FIRST } from "../dist/relaywizard.js";
import { BridgeWizard } from "../dist/bridgewizard.js";
import { BRIDGE_STEPS } from "../dist/bridgesetup.js";

// The script: the placeholder is there once, and the key replaces it
assert.equal(relayTemplate().split(KEY_PLACEHOLDER).length, 2, "Code.gs has the key placeholder once");
const key = newAuthKey();
assert.ok(keyOk(key) && key.length === 32, "a generated key is valid");
assert.ok(!keyOk("short") && !keyOk('has"quote-and-long-enough'), "short or quoting keys are refused");
assert.ok(relayScript(key).startsWith(`const AUTH_KEY = "${key}";`), "the key goes into AUTH_KEY");

// Highlighting: lossless, and the parts a reader sees colored
const tokens = highlightJs(relayTemplate());
assert.equal(tokens.map((t) => t[1]).join(""), relayTemplate(), "tokens join back to the code");
const kind = (text) => tokens.find((t) => t[1] === text)?.[0];
assert.equal(kind("function"), "kw");
assert.equal(kind(`"${KEY_PLACEHOLDER}"`), "s");
assert.equal(kind("/^https?:\\/\\/script\\.google\\.com\\/macros\\//i"), "re", "a regex literal");
assert.equal(kind("doPost"), "fn");
assert.ok(tokens.some(([k, t]) => k === "c" && t.startsWith("// Keep browser")), "a comment");
assert.deepEqual(highlightJs('a / b; x = "//not a comment"'), [["", "a / b; x = "], ["s", '"//not a comment"']], "division isn't a regex, // in a string isn't a comment");

// A pasted Deployment ID: alone, inside the web app URL, or not one at all
const id = "AKfycbx" + "a".repeat(60);
assert.equal(deploymentId(` ${id}\n`), id);
assert.equal(deploymentId(`https://script.google.com/macros/s/${id}/exec`), id);
assert.equal(deploymentId("https://example.com"), null);
assert.equal(deploymentId(""), null);

// Wrapping keeps **bold** across a line break and indents the following lines
const w = wrap("1. Click **Deploy then New deployment** now", 20, 3).map((l) => l.replace(/\x1b\[[0-9;]*m/g, ""));
assert.deepEqual(w, ["1. Click Deploy then", "   New deployment", "   now"]);

// PNG: a 2×2 RGBA image with each filter type, and the shipped screenshots
const png = (w, h, type, rows) => {
  const chunk = (name, data) => {
    const b = Buffer.alloc(12 + data.length);
    b.writeUInt32BE(data.length, 0);
    b.write(name, 4, "latin1");
    data.copy(b, 8);
    return b; // the CRC isn't checked
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0), ihdr.writeUInt32BE(h, 4), (ihdr[8] = 8), (ihdr[9] = type);
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(Buffer.from(rows.flat()))), chunk("IEND", Buffer.alloc(0))]);
};
// row 0, filter None: red, green; row 1, filter Up (adds the row above): + (0,0,255) → magenta, cyan
const img = decodePng(png(2, 2, 2, [[0, 255, 0, 0, 0, 255, 0], [2, 0, 0, 255, 0, 0, 255]]));
assert.deepEqual([img.px(0, 0), img.px(1, 0), img.px(0, 1), img.px(1, 1)], [[255, 0, 0], [0, 255, 0], [255, 0, 255], [0, 255, 255]]);
// filter Sub (adds the pixel to the left, mod 256): the second pixel's alpha 255 + 1 wraps to 0, transparent over black
const rgba = decodePng(png(2, 1, 6, [[1, 10, 20, 30, 255, 5, 5, 5, 1]]));
assert.deepEqual([rgba.px(0, 0), rgba.px(1, 0)], [[10, 20, 30], [0, 0, 0]]);
assert.equal(decodePng(Buffer.from("not a png")), null);
// a phone's lines: as many as the computer's, so each still has its picture, and none of a computer's keys or clicks
for (const steps of [STEPS, BRIDGE_STEPS]) {
  onPhone(steps).forEach((st, i) => {
    assert.equal(st.lines.length, steps[i].lines.length, `${st.short}: a phone's lines, as many`);
    assert.deepEqual([st.title, st.short, st.shots], [steps[i].title, steps[i].short, steps[i].shots]);
    assert.ok(!("phone" in st), "only its lines");
    for (const l of st.lines) assert.ok(!/\bclick\b|Ctrl\+|Cmd\+/i.test(l), `${st.short}: not a phone's: ${l}`);
  });
}
for (const st of STEPS) {
  // a step of several clicks has a screenshot a line
  assert.ok(st.shots.length === 1 || st.shots.length === st.lines.length, `${st.short}: one screenshot, or one a line`);
  for (const name of st.shots) {
    const shot = decodePng((await import("node:fs")).readFileSync(relayAsset(name)));
    assert.ok(shot && shot.w > 0, `${name} decodes`);
    const lines = halfBlocks(relayAsset(name), 30, 9);
    if (lines) assert.ok(lines.length <= 9 && lines.some((l) => l.includes("▀")), `${name} draws in half blocks`);
  }
}

// Sixels: the 2×2 image above (red, green / magenta, cyan) fit into 8×4 pixels keeps its shape, 4×4. Each color's
// columns of six: red's top two rows set is 63 + 0b000011 = "B", magenta's bottom two 63 + 0b001100 = "K"
assert.equal(sixel(img, 8, 4), '\x1bP0;1;0q"1;1;4;4#180;2;100;0;0#30;2;0;100;0#185;2;100;0;100#35;2;0;100;100#180BB??$#30??BB$#185KK??$#35??KK-\x1b\\');

// The relay setup's first step: not every site opens through Relay (LIMITS), its box ticked (space) before
// Next goes on; ticked already when the TUI opens it again; the box and its line never the rows a short terminal cuts.
// The bridge's has no such note: Enter goes on at once
const plain = (lines) => lines.map((l) => l.replace(/\x1b\[[0-9;]*m/g, "")).join("\n");
const flat = (text) => text.replace(/[\s│]+/g, " ");
const press = (wz, name) => wz.key(name === "space" ? " " : "", { name });
const stepOf = (wz) => +/step (\d+) of/.exec(plain(wz.render(120, 46)))[1]; // the popup's border says it
for (const [what, make] of [["relay", (ticked) => new RelayWizard(() => {}, ticked)]]) {
  const wz = make(false);
  let shown = plain(wz.render(120, 46));
  assert.ok(shown.includes(LIMITS.title) && flat(shown).includes(LIMITS.text) && shown.includes(`[ ] ${LIMITS.check}`), `${what}: the note, its box not ticked`);
  assert.ok(shown.includes("space tick the box"), `${what}: the key that ticks it`);
  assert.equal(press(wz, "return"), undefined);
  shown = plain(wz.render(120, 46));
  assert.ok(shown.includes(LIMITS_FIRST), `${what}: Enter says to tick it`);
  assert.equal(stepOf(wz), 1, `${what}: and stays on step 1`);
  press(wz, "right");
  assert.equal(stepOf(wz), 1, `${what}: → doesn't go on either`);
  press(wz, "space");
  assert.equal(wz.understood, true);
  shown = plain(wz.render(120, 46));
  assert.ok(shown.includes(`[✓] ${LIMITS.check}`) && shown.includes("space untick") && !shown.includes(LIMITS_FIRST), `${what}: ticked`);
  press(wz, "return");
  assert.equal(stepOf(wz), 2, `${what}: on to step 2`);
  assert.ok(!plain(wz.render(120, 46)).includes(LIMITS.check), `${what}: the note's the first step's only`);
  press(wz, "left");
  assert.equal(stepOf(wz), 1);
  assert.ok(plain(wz.render(120, 46)).includes(`[✓] ${LIMITS.check}`), `${what}: back on step 1, still ticked`);
  press(wz, "space");
  assert.equal(wz.understood, false, `${what}: space unticks it`);
  const again = make(true);
  press(again, "return");
  assert.equal(stepOf(again), 2, `${what}: ticked before, the TUI opens it again ticked`);
  for (const [cols, rows] of [[80, 24], [60, 20]]) {
    const small = plain(make(false).render(cols, rows));
    assert.ok(small.includes(`[ ] ${LIMITS.check}`) && small.includes(LIMITS.title), `${what}: at ${cols}×${rows}, the box still shows`);
    assert.ok(small.split("\n").length <= rows, `${what}: at ${cols}×${rows}, the popup fits`);
  }
}
{
  const wz = new BridgeWizard(() => {}, async () => ({ ok: true, text: "" }), newAuthKey());
  const shown = plain(wz.render(120, 46));
  assert.ok(!shown.includes(LIMITS.title) && !shown.includes(LIMITS.check) && !shown.includes("tick the box"), "bridge: no note, no box");
  assert.equal(press(wz, "return"), undefined);
  assert.equal(stepOf(wz), 2, "bridge: Enter goes on to step 2");
  for (const [cols, rows] of [[80, 24], [60, 20]]) assert.ok(plain(new BridgeWizard(() => {}, async () => ({ ok: true, text: "" }), newAuthKey()).render(cols, rows)).split("\n").length <= rows, `bridge: at ${cols}×${rows}, the popup fits`);
}

console.log("relaysetup: ok");
