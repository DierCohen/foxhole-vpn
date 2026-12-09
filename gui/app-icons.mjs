// Foxhole's icons, drawn from its logo (renderer/index.html's #fox): the app's (build/icon.png, and Linux's,
// build/linux-icons), the tray's (build/tray), and Android's launcher's (its one-color ones are vectors:
// mobile/scripts/vectors.mjs). After changing it, with rsvg-convert at hand: node gui/app-icons.mjs
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const here = (path) => fileURLToPath(new URL(path, import.meta.url));
const html = readFileSync(here("renderer/index.html"), "utf8");
const found = (re, what) => {
  const m = re.exec(html);
  if (!m) throw new Error(`renderer/index.html has no ${what}`);
  return m[0];
};
const gradient = (id) => found(new RegExp(`<linearGradient id="${id}"[\\s\\S]*?</linearGradient>`), `#${id}`).replace(/>\s+</g, "><");
const DEFS = ["g-fox", "g-cheek", "g-eye"].map(gradient).join("");
// the logo's parts, as #fox draws them, one a line: cheeks, fur, muzzle, eyes, their glints, nose
const PARTS = found(/<symbol id="fox"[\s\S]*?<\/symbol>/, "#fox").split("\n").slice(1, -1).map((l) => l.trim());
if (PARTS.length !== 6) throw new Error("renderer/index.html's #fox has changed: update gui/app-icons.mjs");
const [CHEEKS, FUR, MUZZLE, EYES, , NOSE] = PARTS;

const svg = (box, body, defs = DEFS) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${box} ${box}"><defs>${defs}</defs>\n${body}\n</svg>\n`;
const png = (size, drawing, file) =>
  writeFileSync(here(file), execFileSync("rsvg-convert", ["-w", String(size), "-h", String(size)], { input: drawing, maxBuffer: 1 << 26 }));

/** A part bigger, about a point of its own (x, y): what an icon's size would lose. */
const bigger = (part, k, x, y) => `<g transform="translate(${x} ${y}) scale(${k}) translate(${-x} ${-y})">${part}</g>`;
/** Both eyes bigger, each about its own middle. */
const eyes = (k, part = EYES) => {
  const [left, right] = /d="([^"]*)"/.exec(part)[1].split(/(?<=Z)/);
  const one = (d) => part.replace(/d="[^"]*"/, `d="${d}"`);
  return bigger(one(left), k, 23.88, 35.2) + bigger(one(right), k, 40.12, 35.2);
};
const nose = (part) => bigger(part, 1.25, 32, 42.5);
const painted = (part, fill) => part.replace(/fill="[^"]*"/, `fill="${fill}"`);

const FACE = PARTS.join("\n");
/** The face in a few pixels: its eyes and nose bigger, no glints. */
const SMALL = [CHEEKS, FUR, MUZZLE, eyes(1.3), nose(NOSE)].join("\n");
// and in the tray's 16 px, four units to each (and 3 up): eyes of 2 × 2 whole pixels, a nose of 2 × 1
const PIXEL_EYES = '<path d="M20 33a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v6h-8ZM36 33a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v6h-8Z" fill="#2a0f5c"/>';
const PIXEL_NOSE = NOSE.replace(/cx=.*\/>/, 'cx="32" cy="45" rx="4" ry="2"/>');
const TINY = [CHEEKS, FUR, MUZZLE, PIXEL_EYES, PIXEL_NOSE].join("\n");

// ── The app's: the face on a dark tile, lit from behind (1024 px, the tile 824 of them, as macOS has it) ─────────
const TILE = `${DEFS}
  <linearGradient id="tile" x1="0" y1="0" x2=".75" y2="1"><stop offset="0" stop-color="#3d2066"/><stop offset=".5" stop-color="#1a0f2b"/><stop offset="1" stop-color="#0c0814"/></linearGradient>
  <linearGradient id="rim" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".22"/><stop offset=".5" stop-color="#fff" stop-opacity=".06"/><stop offset="1" stop-color="#fff" stop-opacity=".1"/></linearGradient>
  <radialGradient id="glow"><stop offset="0" stop-color="#ff7a1a" stop-opacity=".55"/><stop offset="1" stop-color="#ff3d5a" stop-opacity="0"/></radialGradient>
  <clipPath id="edge"><rect x="100" y="100" width="824" height="824" rx="186"/></clipPath>
  <filter id="soft" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="16"/></filter>`;
/** The tile, with the face `wide` px across on it; `plain`: no shadow or rim, too small for them to show. */
const tile = (face, wide, plain = false) =>
  svg(
    1024,
    `${plain ? "" : '<rect x="100" y="114" width="824" height="824" rx="186" opacity=".45" filter="url(#soft)"/>'}
<rect x="100" y="100" width="824" height="824" rx="186" fill="url(#tile)"/>
<ellipse cx="512" cy="530" rx="440" ry="390" fill="url(#glow)" clip-path="url(#edge)"/>
${plain ? "" : '<rect x="102" y="102" width="820" height="820" rx="184" fill="none" stroke="url(#rim)" stroke-width="4"/>'}
<g transform="translate(512 512) scale(${wide / 62}) translate(-32 -32)">${face}</g>`,
    TILE,
  );
png(1024, tile(FACE, 630), "build/icon.png");
for (const size of [16, 24, 32, 48, 64, 128, 256, 512])
  png(size, size <= 32 ? tile(SMALL, 740, true) : tile(FACE, size <= 64 ? 680 : 630), `build/linux-icons/${size}x${size}.png`);

// ── Android's launcher's: the face alone, lit from behind, on the launcher's own shape of res/drawable/
// ic_launcher_background.xml. 108 dp, of which the middle 72 show and a circle of 66 always does ──────────────────
const LAUNCHER = svg(108, `<ellipse cx="54" cy="55" rx="46" ry="41" fill="url(#glow)"/>
<g transform="translate(54 54) scale(${58 / 62}) translate(-32 -32)">${FACE}</g>`, TILE);
for (const [density, scale] of [["m", 1], ["h", 1.5], ["xh", 2], ["xxh", 3], ["xxxh", 4]])
  png(108 * scale, LAUNCHER, `../mobile/android/app/src/main/res/mipmap-${density}dpi/ic_launcher_foreground.png`);

// ── The tray's: the face, with a dot in the state's color (macOS's: one color, a dot for whole-system mode alone) ──
const DOT = { x: 51.4, y: 50.8, r: 9.6, gap: 2.6 }; // at the face's lower right, cut clear of it
const CUT = `<mask id="cut" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64"><rect width="64" height="64" fill="#fff"/><circle cx="${DOT.x}" cy="${DOT.y}" r="${DOT.r + DOT.gap}"/></mask>`;
const trayIcon = (face, dot, defs) =>
  svg(64, `<g${dot ? ' mask="url(#cut)"' : ""}><g transform="translate(0 -3)">${face}</g></g>${dot ? `<circle cx="${DOT.x}" cy="${DOT.y}" r="${DOT.r}" fill="${dot}"/>` : ""}`, defs + CUT);
/** Colors as greys, a little violet: the face's when off. */
const greys = (s) =>
  s.replace(/#([0-9a-f]{6})/g, (_, c) => {
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
    const v = Math.round(0.3 * r + 0.59 * g + 0.11 * b);
    return "#" + [v, v - 3, v + 12].map((x) => Math.max(0, Math.min(255, x)).toString(16).padStart(2, "0")).join("");
  });
// macOS's: the fur and nose solid, the cheeks and muzzle lighter, the eyes holes
const shape = (tiny) => `<mask id="face" maskUnits="userSpaceOnUse" x="0" y="0" width="64" height="64">${painted(CHEEKS, "#8c8c8c")}${painted(FUR, "#fff")}${painted(MUZZLE, "#8c8c8c")}${tiny ? painted(PIXEL_EYES, "#000") : eyes(1.3, painted(EYES, "#000"))}${tiny ? painted(PIXEL_NOSE, "#fff") : nose(painted(NOSE, "#fff"))}</mask>`;
const template = (alpha) => `<rect width="64" height="64" mask="url(#face)" opacity="${alpha}"/>`;

const COLORS = { on: "#2df1af", global: "#fe4c7c", relay: "#b76bff", relayGlobal: "#d35cff", off: null }; // badge.js's
for (const [name, dot] of Object.entries(COLORS))
  for (const [size, suffix] of [[16, ""], [32, "@2x"]]) {
    const face = size === 16 ? TINY : SMALL;
    png(size, dot ? trayIcon(face, dot, DEFS) : trayIcon(greys(face), null, greys(DEFS)), `build/tray/${name}${suffix}.png`);
    png(size, trayIcon(template(dot ? 1 : 0.45), /global/i.test(name) ? "#000" : null, shape(size === 16)), `build/tray/${name}Template${suffix}.png`);
  }
console.log("build/icon.png, build/linux-icons, build/tray, and Android's launcher icon");
