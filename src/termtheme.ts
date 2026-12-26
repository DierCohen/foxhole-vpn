// The terminal UI's theme (its Settings → Theme; settings.json's terminalTheme): Dark, Light, or as the terminal is.
//
// Its screens are written in a dark terminal's colors, and each frame is dressed for the look it's in just before it's
// drawn (ui.ts draw): dress() puts other colors in place of the ones ui.ts has. On a dark terminal nothing changes: a
// frame goes out as it's written, in the terminal's own colors. On a light one the accents and the greys are darker
// ones, as the window's light theme has them, since a terminal's own green, yellow and faint are often too pale there.
// Where the theme isn't what the terminal is (Dark, Foxhole's first, on a light one), or it hasn't said, the screens
// paint their ground too.
//
// What the terminal is, it's asked (ASK): its background's color, OSC 11. One that doesn't know the question says
// nothing: the DA1 after it, which every terminal answers, says no more is coming. Then $COLORFGBG, which some set.
import type { Theme } from "./theme.js";

/** What a terminal's background is, or a screen's. */
export type Ground = "dark" | "light";

/** How the screens are drawn: for a light ground, or a dark one; and whether they paint it, the terminal's own being another. */
export interface Look {
  light: boolean;
  paint: boolean;
}

/** The look a theme gives on a terminal whose background is `own` (null: it hasn't said, so System is dark, as most are). Pure. */
export const lookOf = (theme: Theme, own: Ground | null): Look =>
  theme === "system" ? { light: own === "light", paint: false } : { light: theme === "light", paint: own !== theme };

// ── The colors ──────────────────────────────────────────────────────────────

/** The terminal shows any color, not only the 256: most do and say so; Windows Terminal does and doesn't. */
const ANY = /truecolor|24bit/i.test(process.env.COLORTERM ?? "") || !!process.env.WT_SESSION;

/** A color as a code sets it (`38`: the text's, `48`: the ground's): "rrggbb", or the nearest of the 256 that reads as well. */
const rgb = (what: 38 | 48, hex: string, n: number): string =>
  ANY ? `${what};2;${[0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(";")}` : `${what};5;${n}`;
const ink = (hex: string, n: number) => rgb(38, hex, n);
const ground = (hex: string, n: number) => rgb(48, hex, n);

/** A look's colors: `base`, its text and ground, where it's painted; `line`, a box's lines; and what each of ui.ts's codes is in it. */
interface Palette {
  base: string;
  line: string;
  codes: Record<string, string>;
}

/** The codes of ui.ts's colors, each as `of` gives it: the switch that's on is a color reversed, so its words are in the ground's. */
const codes = (of: { red: string; green: string; yellow: string; magenta: string; cyan: string; purple: string; orange: string; dim: string; faded: string; unlit: string; sos: string; code: string }): Record<string, string> => ({
  "31": of.red,
  "32": of.green,
  "33": of.yellow,
  "35": of.magenta,
  "36": of.cyan,
  "38;5;141": of.purple,
  "38;5;208": of.orange,
  "2": of.dim,
  "0;2": of.faded,
  "1;7;32": `1;7;${of.green}`,
  "1;7;38;5;141": `1;7;${of.purple}`,
  "48;5;237;38;5;245": of.unlit,
  "1;38;5;222;48;5;94": of.sos,
  "48;5;236;38;5;255": of.code,
});

/** By day: the window's own, its words' (style.css :root[data-theme="light"], the -ink ones). */
const LIGHT: Palette = {
  base: `${ink("1d1631", 235)};${ground("f6f3fc", 231)}`,
  line: ink("c3bad6", 250),
  codes: codes({
    red: ink("c01f3f", 161),
    green: ink("05724f", 29),
    yellow: ink("8a5200", 94),
    magenta: ink("a81e84", 127),
    cyan: ink("0b62b8", 25),
    purple: ink("7a2fd0", 92),
    orange: ink("a34f00", 130),
    dim: ink("665f78", 242),
    faded: ink("bab1cc", 250),
    unlit: `${ground("e2dbf0", 254)};${ink("5f5871", 241)}`,
    sos: `1;${ink("7a4700", 94)};${ground("ffe3b5", 223)}`,
    code: `${ground("e9e3f5", 254)};${ink("1d1631", 235)}`,
  }),
};

/** By night, on a light terminal: its own accents are a light one's, too dark here. */
const DARK: Palette = {
  base: `${ink("eeebf5", 255)};${ground("0f0c17", 233)}`,
  line: ink("4a4460", 240),
  codes: codes({
    red: ink("ff6b84", 204),
    green: ink("2ee6a8", 43),
    yellow: ink("ffc247", 221),
    magenta: ink("ff6bd6", 213),
    cyan: ink("5cc8ff", 81),
    purple: "38;5;141",
    orange: "38;5;208",
    dim: ink("948da8", 246),
    faded: ink("524b69", 240),
    unlit: "48;5;237;38;5;245",
    sos: "1;38;5;222;48;5;94",
    code: "48;5;236;38;5;255",
  }),
};

let look: Look = { light: false, paint: false };

/** The look the screens are drawn in from now on. */
export const wear = (l: Look): void => void (look = l);
export const worn = (): Look => look;

/**
 * What's about to be drawn, in the look worn: its color codes put into the look's, and its resets, where the ground is
 * painted, back to the look's text and ground (a code of its own: some terminals read 16 numbers of one, no more). A
 * code that isn't ui.ts's (the fox's, a QR code's, a picture's) stays.
 */
export function dress(text: string): string {
  if (!look.light && !look.paint) return text;
  const p = look.light ? LIGHT : DARK;
  const reset = look.paint ? `\x1b[0;${p.base}m` : "\x1b[0m";
  // a faint run that starts with a box's line is one: paler than words are
  return text.replace(/\x1b\[([\d;]*)m([─-╿]?)/g, (_, code: string, next: string) => {
    const own = p.codes[code];
    if (code === "2" && next) return `\x1b[${p.line}m${next}`;
    if (code === "" || code === "0") return reset + next;
    if (code.startsWith("0;")) return `${reset}\x1b[${own ?? code.slice(2)}m${next}`;
    return `\x1b[${own ?? code}m${next}`;
  });
}

// ── What the terminal is ────────────────────────────────────────────────────

/** What's asked: its background's color, then what it is, which all answer. Not of Linux's console, which is black and may print the question. */
export const ASK = process.env.TERM === "linux" || process.env.TERM === "dumb" ? "" : "\x1b]11;?\x1b\\\x1b[c";
/** Has the terminal say so when its look changes (dark by night, light by day), where it can; and no more. */
export const WATCH = "\x1b[?2031h";
export const UNWATCH = "\x1b[?2031l";

/** What's known of the background with nothing asked: Linux's console is black, and $COLORFGBG's last number is one of the terminal's 16 colors. Null: nothing. Pure. */
export function groundOf(colorfgbg = process.env.COLORFGBG, term = process.env.TERM): Ground | null {
  if (term === "linux") return "dark";
  const bg = /(?:^|;)(\d{1,2})$/.exec(colorfgbg ?? "")?.[1];
  return bg === undefined || Number(bg) > 15 ? null : [7, 9, 10, 11, 12, 13, 14, 15].includes(Number(bg)) ? "light" : "dark";
}

/** A color as a terminal says it: rgb:ffff/ffff/ffff (1 to 4 digits each), rgba:…, or #ffffff; light or dark by how bright it looks. Pure. */
export function groundIn(color: string): Ground | null {
  const parts = /^rgba?:([\da-f]{1,4})\/([\da-f]{1,4})\/([\da-f]{1,4})/i.exec(color) ?? /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(color);
  if (!parts) return null;
  const [r, g, b] = parts.slice(1).map((d) => parseInt(d, 16) / (16 ** d.length - 1));
  return 0.299 * r + 0.587 * g + 0.114 * b > 0.5 ? "light" : "dark";
}

/** What came from the terminal, its answers taken out of the keys. */
export interface Answers {
  /** The rest of it: the keys pressed, the mouse. */
  keys: string;
  /** Its background, if it said. */
  own?: Ground;
  /** It answered all it was asked (ASK). */
  done: boolean;
  /** Its look changed (WATCH): its colors are to be asked again. */
  turned: boolean;
  /** An answer's beginning, at the end of what came (or an arrow key's, cut as short): the rest of it is on its way. */
  part: string;
}

/** The terminal's answers (ASK, WATCH) in what it sent. Pure. */
export function answers(typed: string): Answers {
  const a: Answers = { keys: "", done: false, turned: false, part: "" };
  a.keys = typed
    .replace(/\x1b\]11;([^\x07\x1b]*)(?:\x07|\x1b\\)/g, (_, color: string) => ((a.own = groundIn(color) ?? a.own), ""))
    .replace(/\x1b\[\?[\d;]*c/g, () => ((a.done = true), ""))
    .replace(/\x1b\[\?997;([12])n/g, (_, to: string) => ((a.turned = true), (a.own ??= to === "2" ? "light" : "dark"), ""))
    .replace(/\x1b(?:\][^\x07\x1b]*\x1b?|\[(?:\?[\d;]*)?)$/, (rest) => ((a.part = rest), ""));
  return a;
}
