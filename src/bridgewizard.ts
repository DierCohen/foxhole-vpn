// The TUI's step-by-step setup of the bridge (bridge.ts), a popup over Settings, as relaywizard.ts is the relay's: the
// wording, the Worker's code and the screenshots are bridgesetup.ts's, shared with the desktop app, and the screenshots
// are drawn as relaywizard.ts draws them. Its key is its own, as the relay's: shown in the code (r a new one, e to type
// one), in the code it copies, and after the Worker's address as that's pasted at the end.
import type readline from "node:readline";
import { existsSync } from "node:fs";
import { bridgeWorker, newBridgeKey } from "./bridge.js";
import { BRIDGE_STEPS, BRIDGE_PLACEHOLDER, bridgeAsset, bridgeTemplate } from "./bridgesetup.js";
import { highlightJs, keyOk, KEY_CHARS } from "./relaysetup.js";
import { canDraw, colorLines, halfBlocks, limitsAt, limitsLines, wrap, IMG_H, IMG_W, LIMITS_FIRST, PIC_H, PIC_W, type Picture } from "./relaywizard.js";
import { bold, box, cyan, dim, fit, green, magenta, openUrl, pad, red, yellow } from "./ui.js";

/** What the wizard says under its step: its words, and their color. */
type Said = { text: string; paint: (s: string) => string };

/** What a key did: close the wizard, ask for (and keep) the bridge at this address with this key, or nothing to tell (redraw). */
export type BridgeWizardResult = "close" | { address: string; key: string } | undefined;

/** The step with the key and the Worker's code. */
const CODE_STEP = 2;
/** What the last step's address looks like, shown in its input while it's empty (the window's placeholder too). */
const EXAMPLE = "https://photo-notes.your-account.workers.dev/YOUR_KEY";

export class BridgeWizard {
  #step = 0;
  #shot = 0; // in a step with a screenshot a line: the line, and its screenshot, being shown
  #address = ""; // the last step's input
  #scroll = 0; // the code's first line shown
  #codeRows = 6; // how many the last render showed
  #note: Said | null = null;
  #busy = false; // the bridge being asked: keys wait
  #key: string; // the Worker's key: in its code, and its link's last part
  #editKey = false; // the key is being typed
  #understood: boolean; // the first step's box (relaywizard.ts limitsLines) ticked
  picture: Picture | null = null; // the last render's: the TUI draws it there (pictureAt) after the text
  readonly #redraw: () => void;
  readonly #copy: (code: string) => Promise<{ ok: boolean; text: string }>;

  /**
   * `copy`: the Worker's code on the clipboard (not ok: where to copy it from, or why not), said. `key`: the one to
   * start with (the TUI keeps the last wizard's, so one closed and opened again still fits a Worker deployed with it).
   * `understood`: the first step's box, ticked already (kept for both setups, the relay's too, while the TUI runs).
   */
  constructor(redraw: () => void, copy: (code: string) => Promise<{ ok: boolean; text: string }>, key: string, understood = false) {
    this.#redraw = redraw;
    this.#copy = copy;
    this.#key = key;
    this.#understood = understood;
  }

  /** The key now: its code's, as it's shown. */
  get secret(): string {
    return this.#key;
  }

  /** The first step's box: ticked. */
  get understood(): boolean {
    return this.#understood;
  }

  /** The address is being asked: "Checking the bridge…", keys waiting. */
  asking(): void {
    this.#busy = true;
    this.#note = { text: "Checking the bridge…", paint: dim };
  }

  /** It was asked, and isn't kept: why, shown here (kept, the TUI closes the wizard). */
  refused(why: string): void {
    this.#busy = false;
    this.#note = { text: why, paint: red };
  }

  key(s: string, key: readline.Key): BridgeWizardResult {
    const n = key.name;
    if (this.#busy) return n === "escape" ? "close" : undefined;
    this.#note = null;
    if (this.#editKey) {
      if (n === "return" || n === "escape") {
        this.#editKey = false;
        if (!keyOk(this.#key)) this.#note = { text: "A key needs at least 16 letters, digits, - or _.", paint: red };
      } else if (n === "backspace") this.#key = this.#key.slice(0, -1);
      else if (s && KEY_CHARS.test(s) && this.#key.length < 128) this.#key += s;
      return;
    }
    if (n === "escape") return "close";
    if (n === "left") {
      if (this.#shot > 0) return void (this.#shot -= 1);
      this.#step = Math.max(0, this.#step - 1);
      return void (this.#shot = Math.max(0, BRIDGE_STEPS[this.#step].shots.length - 1)); // back onto its last line
    }
    const last = this.#step === BRIDGE_STEPS.length - 1;
    if (n === "right" || n === "return") {
      if (this.#shot < BRIDGE_STEPS[this.#step].shots.length - 1) return void (this.#shot += 1);
      if (!last) {
        if (this.#step === 0 && !this.#understood) return void (this.#note = { text: LIMITS_FIRST, paint: red });
        if (this.#step === CODE_STEP && !keyOk(this.#key)) return void (this.#note = { text: "Make a key first: press r.", paint: red });
        return void ((this.#step += 1), (this.#shot = 0), (this.#scroll = 0));
      }
      if (n === "right") return;
      if (!this.#address.trim()) return void (this.#note = { text: "Paste the Worker's address first.", paint: red });
      return { address: this.#address.trim(), key: this.#key };
    }
    if (last) {
      // the input: typed or pasted (a paste arrives as keypresses, one a character)
      if (n === "backspace") this.#address = this.#address.slice(0, -1);
      else if (s && s.length === 1 && s > " " && !key.ctrl && !key.meta && this.#address.length < 300) this.#address += s;
      return;
    }
    if (n === "o") return void openUrl(this.#image());
    if (this.#step === 0 && n === "b") return void openUrl("https://dash.cloudflare.com/");
    if (this.#step === 0 && n === "space") return void (this.#understood = !this.#understood);
    if (this.#step !== CODE_STEP) return;
    const lines = bridgeTemplate().split("\n").length;
    const page = Math.max(1, this.#codeRows - 1);
    if (n === "up" || n === "k") this.#scroll -= 1;
    else if (n === "down" || n === "j") this.#scroll += 1;
    else if (n === "pageup") this.#scroll -= page;
    else if (n === "pagedown" || n === "space") this.#scroll += page;
    else if (n === "c") void this.#copy(bridgeWorker(this.#key)).then(({ ok, text }) => ((this.#note = { text, paint: ok ? green : yellow }), this.#redraw()));
    else if (n === "r") this.#key = newBridgeKey();
    else if (n === "e") this.#editKey = true;
    this.#scroll = Math.max(0, Math.min(this.#scroll, lines - this.#codeRows));
  }

  /** The screenshot shown now. */
  #image = () => bridgeAsset(BRIDGE_STEPS[this.#step].shots[this.#shot]);

  /** The popup, at most `cols` wide and `rows` tall. */
  render(cols: number, rows: number): string[] {
    const inner = Math.max(56, Math.min(96, cols - 6));
    const st = BRIDGE_STEPS[this.#step];
    const last = this.#step === BRIDGE_STEPS.length - 1;
    const stepper = BRIDGE_STEPS.map((x, i) =>
      i === this.#step ? bold(magenta(`● ${i + 1} ${x.short}`)) : i < this.#step ? magenta(`✓ ${i + 1} ${x.short}`) : dim(`○ ${i + 1} ${x.short}`),
    ).join(dim("  ──  "));
    const keys = [
      this.#step > 0 && !this.#busy ? "← back" : "",
      last ? (this.#busy ? "" : "⏎ check and keep") : "⏎ next",
      ...(this.#step === 0 ? ["b open dash.cloudflare.com", this.#understood ? "space untick" : "space tick the box"] : []),
      ...(this.#step === CODE_STEP ? (this.#editKey ? ["type the key · ⏎ done"] : ["c copy code", "↑↓ scroll", "r new key", "e edit key"]) : []),
      "esc close",
    ].filter(Boolean);
    const many = st.shots.length > 1;
    const head = ["", stepper, "", bold(`${this.#step + 1}. ${st.title}`) + (many ? dim(` · ${this.#shot + 1} of ${st.shots.length}`) : ""), ""];
    // the keys on as few lines as fit the width
    const keyLines = keys.reduce<string[]>((ls, k) => (ls.length && ls[ls.length - 1].length + 3 + k.length <= inner ? (ls[ls.length - 1] += " · " + k) : ls.push(k), ls), []);
    const foot = [...(this.#note ? wrap(this.#note.text, inner).map(this.#note.paint) : [""]), ...keyLines.map(dim)];
    const room = rows - 2 - head.length - foot.length; // inside the border

    // the first step's Cloudflare's terms, the third's code, the last's input: below the text
    const terms = this.#step === 0
      ? ["", ...wrap("Each connection is one of the Worker's 100,000 free requests a day. Cloudflare's terms don't allow a VPN or proxy on its services: the account is yours, and so is the call.", inner).map(yellow)]
      : [];
    // the last's: the key and the link open the web through the Worker to whoever has them
    const secret = last
      ? ["", ...wrap("Anyone who has your key, or this bridge's link, can browse any site through your Worker, on your Cloudflare account: keep both to yourself, and send the bridge only to devices you trust.", inner).map(yellow)]
      : [];
    // and below those, the first step's note, its box to tick
    const limits = this.#step === 0 ? limitsLines(inner, this.#understood) : [];
    const extra = this.#step === CODE_STEP ? 2 + 1 + 5 : last ? 2 + secret.length : terms.length + limits.length; // the key, the code's heading and 5 of its lines; the input
    const real = canDraw(this.#image());
    const [iw, ih] = real ? [PIC_W, PIC_H] : [IMG_W, IMG_H];
    const img = inner >= 64 ? (real ? Array<string>(ih).fill("") : halfBlocks(this.#image(), iw, ih)) : null; // a real one's room is left blank
    const textW = img ? inner - iw - 3 : inner;
    // a step of several clicks: ▸ at the line its screenshot shows, the lines done dim
    const text = (w: number) => st.lines.flatMap((l, i) => {
      if (!many) return wrap(`${i + 1}. ${l}`, w, 3);
      const ls = wrap(`${i + 1}. ${l}`, w - 2, 3).map((x, j) => (j || i !== this.#shot ? "  " : magenta("▸ ")) + x);
      return i < this.#shot ? ls.map((x) => dim(x.replace(/\x1b\[[0-9;]*m/g, ""))) : ls;
    });
    const beside = text(textW);
    // under the picture, the key that opens it full size (the last step's typing takes every key)
    if (img && !last && !this.#editKey && existsSync(this.#image())) img[ih] = " ".repeat(Math.floor((iw - 19) / 2)) + dim("o → full screenshot");
    const h = Math.max(beside.length, img?.length ?? 0);
    const fits = img && h + extra <= room;
    const body = fits ? Array.from({ length: h }, (_, i) => pad(beside[i] ?? "", textW) + "   " + (img[i] ?? "")) : text(inner);
    // below the top border and the head, after the left border and its space, the text and the gap
    this.picture = fits && real ? { file: this.#image(), row: 1 + head.length, col: 2 + textW + 3, cols: iw, rows: ih } : null;

    if (this.#step === 0) body.push(...terms);
    else if (this.#step === CODE_STEP) {
      const k = this.#editKey ? this.#key + cyan("▏") : this.#key ? bold(yellow(this.#key)) : dim("none");
      body.push("", `${dim("Your secret key")}  ${k}`);
      this.#codeRows = Math.max(2, room - body.length - 1); // the code's own heading takes a row
      body.push(...this.#code(inner, this.#codeRows));
    } else if (last) {
      const a = this.#address.length > inner - 24 ? "…" + this.#address.slice(-(inner - 25)) : this.#address;
      body.push("", `${dim("Worker's address")}  ${a}${this.#busy ? "" : cyan("▏")}${this.#address ? "" : dim(inner >= 20 + EXAMPLE.length ? " " + EXAMPLE : " paste it here")}`, ...secret);
    }
    return box([...head, ...limitsAt(body, limits, room), ...foot], { title: bold(magenta("Set up your bridge")), right: dim(`step ${this.#step + 1} of ${BRIDGE_STEPS.length}`), width: inner });
  }

  /** `rows` of the Worker's code from the scroll position under a heading: highlighted, numbered, cut to the width, a scrollbar on the right. */
  #code(width: number, rows: number): string[] {
    const lines = colorLines(highlightJs(bridgeTemplate()), this.#key, BRIDGE_PLACEHOLDER);
    this.#scroll = Math.max(0, Math.min(this.#scroll, lines.length - rows));
    const thumb = Math.round((this.#scroll / Math.max(1, lines.length - rows)) * (rows - 1));
    const out = [dim(`╶ worker.js · lines ${this.#scroll + 1}–${Math.min(lines.length, this.#scroll + rows)} of ${lines.length} `.padEnd(width, "─"))];
    for (let i = 0; i < rows; i++) {
      const n = this.#scroll + i;
      const l = lines[n] ?? "";
      out.push(dim(String(n + 1).padStart(4) + " │ ") + pad(fit(l, width - 9), width - 9) + " " + (i === thumb ? magenta("┃") : dim("│")));
    }
    return out;
  }
}
