import { useColor } from "./ui.js";
// The TUI's fox: the app icon's, in half-block pixels (a cell is a top and a bottom pixel: ▀ in two
// colors), with a mood for each state of the connection. Each frame comes from the time passed in.

/** off: disconnected · waiting: connecting, or anything else in progress · proxy: connected · global: TUN on */
export type Mood = "off" | "waiting" | "proxy" | "global";

// 31×24 pixels: t the ears' tips, o fur, w cheeks, v their lower edge, m muzzle, k nose. The eyes are drawn over it,
// as they change, and the dot below its chin.
const ART = [
  ".........tt.........tt.........",
  "........tttt.......tttt........",
  "........ttttt.....ttttt........",
  ".......tttttt.....tttttt.......",
  ".......ooooooo...ooooooo.......",
  ".......ooooooo...ooooooo.......",
  "......ooooooooooooooooooo......",
  "......ooooooooooooooooooo......",
  "......ooooooooooooooooooo......",
  "......ooooooooooooooooooo......",
  ".....ooooooooooooooooooooo.....",
  "....ooooooooooooooooooooooo....",
  "..ooooooooooooooooooooooooooo..",
  ".ooooooooooooooooooooooooooooo.",
  "wwwwoooooooooommmoooooooooowwww",
  "wwwwwwooooooomkkkmooooooowwwwww",
  ".wwwwwwwoooommkkkmmoooowwwwwww.",
  ".wwwwwwwwwwmmmmmmmmmwwwwwwwwww.",
  "...wwwwwwwwmmmmmmmmmwwwwwwww...",
  "......vwwwwmmmmmmmmmwwwwv......",
  "........vvvwmmmmmmmwvvv........",
  "..........vvvvmmmvvvv..........",
  "...............................",
  "...............................",
];
const M = 6; // columns beside the art on each side, for the z's, sparkles and the dot
export const FOX_W = ART[0].length + 2 * M;
export const FOX_H = ART.length / 2;

// 256-color palettes: the icon's orange and gold, and grey for asleep (as the tray's fox when off)
const FUR: Record<string, number> = { t: 202, o: 208, w: 220, v: 214, m: 221, k: 234 };
const ASH: Record<string, number> = { t: 243, o: 245, w: 250, v: 248, m: 252, k: 237 };
const ASH_DAY: Record<string, number> = { t: 241, o: 244, w: 248, v: 246, m: 251, k: 236 }; // on a light ground: as far from it
const LIGHTER: Record<number, number> = { 202: 208, 208: 214, 214: 221, 220: 228, 221: 229 }; // the shimmer

// The left eye, open and shut; the right one's as far from the middle
const OPEN = [[10, 11], [11, 11], [12, 11], [10, 12], [11, 12], [12, 12], [10, 13], [11, 13], [12, 13]];
const SHUT = [[9, 12], [10, 13], [11, 13], [12, 13], [13, 12]];
const RIGHT = 8; // how far right of it the right eye is
const GLINT = [12, 11]; // in each eye, at its top right, as on the icon
const [PUPIL, LID, SHINE] = [17, 54, 231]; // the open eye's navy, the purple along its top, the glint
// In global mode they're wide open and sparkle: the glint swells to a star, then a spot of light low in the eye (gold;
// relay's, lilac) brightens, by turns. Where each pixel of that is, and its colors, from its darkest to its brightest
const WIDE = [[10, 10], [11, 10], [12, 10], ...OPEN];
const STAR: [number, number, number[]][] = [
  [12, 10, [LID, 97, 140, 183, 189]],
  [11, 11, [PUPIL, 61, 105, 147, 189]],
  [12, 12, [PUPIL, 61, 105, 147, 189]],
  [13, 11, [FUR.o, 214, 221, 228, 230]],
];
const SPOT: [number, number, number[], number[]] = [11, 12, [220, 221, 222, 229, 230], [141, 147, 183, 189, 231]];
// A round dot by the chin, as on the tray's icon: its color is the state's
const DOT = [[1, 0], [2, 0], [0, 1], [1, 1], [2, 1], [3, 1], [0, 2], [1, 2], [2, 2], [3, 2], [1, 3], [2, 3]];
// Asleep, z's rise by the ear: [column, row] in cells
const ZZZ: [number, number, string][] = [[37, 4, "z"], [39, 2, "z"], [41, 0, "Z"]];
// In global mode, stars twinkle around: [x, y] in pixels, and each frame's pixels around it
const SPARKS = [[21, 2], [3, 8], [39, 5], [5, 19], [37, 14]];
const TWINKLE = [[[0, 0]], [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]], [[0, 0]], [], [], [], []];

/**
 * The fox in a mood at time t (ms): FOX_H lines, each FOX_W columns wide. plain: its shape alone, no colors (always,
 * with NO_COLOR). relay: relay mode's purple where Firefox VPN's green and pink go. day: on a light ground (termtheme.ts).
 */
export function fox(mood: Mood, t: number, plain = false, relay = false, day = false): string[] {
  plain ||= !useColor;
  const pal = mood !== "off" ? FUR : day ? ASH_DAY : ASH;
  const px = ART.map((row) => Array.from({ length: FOX_W }, (_, x) => pal[row[x - M]] ?? null));
  if (mood === "waiting") {
    // a band of light sweeping across, again and again
    const at = (t / 25) % 90;
    for (const [y, row] of px.entries())
      for (const [x, c] of row.entries()) if (c !== null && LIGHTER[c] && Math.abs(x + y - at) < 2.5) row[x] = LIGHTER[c];
  }

  const blink = t % 4000 >= 3850; // not at 0, where it's held still
  const glance = mood === "waiting" ? [0, -1, 0, 1][Math.floor(t / 600) % 4] : 0; // looking around
  const eye = mood === "off" || blink ? SHUT : mood === "global" ? WIDE : OPEN;
  for (const [x, y] of eye)
    for (const at of [x, x + RIGHT]) px[y][M + at + glance] = eye === SHUT || plain ? pal.k : x === GLINT[0] && y === GLINT[1] ? SHINE : y === eye[0][1] ? LID : PUPIL;
  if (eye === WIDE && !plain)
    for (const [at, late] of [[M, 0], [M + RIGHT, 140]]) {
      const step = (turn: number) => Math.round(4 * Math.sin(Math.PI * ((t - late) / 3200 + turn)) ** 4); // up and back down, every 3.2 s
      for (const [x, y, colors] of STAR) px[y][at + x] = colors[step(0.5)];
      const [x, y, gold, lilac] = SPOT;
      px[y][at + x] = (relay ? lilac : gold)[step(0)];
    }

  const dot = { off: null, waiting: t % 800 < 400 ? 220 : null, proxy: relay ? [141, 135, 99, 135] : [49, 43, 37, 43], global: relay ? [177, 171, 135, 171] : [204, 198, 162, 198] }[mood];
  const dotColor = Array.isArray(dot) ? dot[Math.floor(t / 400) % 4] : dot;
  if (dotColor !== null) for (const [x, y] of DOT) px[20 + y][M + 25 + x] = dotColor;
  if (mood === "global")
    for (const [i, [x, y]] of SPARKS.entries())
      for (const [dx, dy] of TWINKLE[(Math.floor(t / 180) + i * 3) % TWINKLE.length]) px[y + dy][x + dx] = i % 2 ? (day ? 214 : 222) : relay ? (day ? 134 : 183) : day ? 205 : 213;

  const text = new Map<string, [number, string]>();
  if (mood === "off") for (const [x, y, z] of ZZZ.slice(0, Math.floor(t / 700) % 4)) text.set(`${x},${y}`, [z === "Z" ? (day ? 240 : 252) : day ? 244 : 248, z]);
  return cells(px, text, plain ? pal.k : null);
}

/** Pixel rows in pairs, as lines of cells; `text` puts a character in a cell. Plain (no colors) when given the dark color: its pixels are holes. */
function cells(px: (number | null)[][], text: Map<string, [number, string]>, dark: number | null): string[] {
  const lines: string[] = [];
  for (let y = 0; y < px.length; y += 2) {
    let line = "";
    let style = "";
    for (let x = 0; x < FOX_W; x++) {
      let [top, bottom] = [px[y][x], px[y + 1][x]];
      if (dark !== null) [top, bottom] = [top, bottom].map((c) => (c === null || c === dark ? null : 0)); // a cell's two halves alike: █
      const tx = text.get(`${x},${y / 2}`);
      const [fg, bg, ch] = tx
        ? [tx[0], null, tx[1]]
        : top === null
          ? [bottom, null, bottom === null ? " " : "▄"]
          : [top, bottom === top ? null : bottom, bottom === top ? "█" : "▀"];
      const next = dark === null ? [fg === null ? "" : `38;5;${fg}`, bg === null ? "" : `48;5;${bg}`].filter(Boolean).join(";") : "";
      if (next !== style) line += `\x1b[0${next && ";"}${next}m`;
      style = next;
      line += ch;
    }
    lines.push(style ? line + "\x1b[0m" : line);
  }
  return lines;
}
