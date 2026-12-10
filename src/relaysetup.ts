// The relay setup wizard's content, shared by the TUI (relaywizard.ts), the desktop app and phones (through the Controller):
// the steps' wording, the Apps Script to paste (assets/relay/Code.gs, with the user's key put in), its highlighting,
// and reading a Deployment ID out of what the user pastes. See httprelay.ts for what the relay does.
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

/** assets/relay/<name>, copied next to this file by the build (dist/assets/relay). */
export const relayAsset = (name: string) => fileURLToPath(new URL(`./assets/relay/${name}`, import.meta.url));


/** Code.gs's AUTH_KEY value, replaced by the user's key. */
export const KEY_PLACEHOLDER = "YOUR_AUTH_KEY";

let template: string | undefined;
export const relayTemplate = () => (template ??= readFileSync(relayAsset("Code.gs"), "utf8"));

/** The script to paste, with this key in it. */
export const relayScript = (key: string) => relayTemplate().replace(KEY_PLACEHOLDER, key);

/** A strong random key: 32 URL-safe characters, nothing to escape in a JS string. */
export const newAuthKey = () => randomBytes(24).toString("base64url");

/** A key the user typed is kept to these characters, so it stays a plain JS string in the script. */
export const KEY_CHARS = /^[\w-]$/;
export const keyOk = (key: string) => /^[\w-]{16,}$/.test(key);

/** The Deployment ID in a pasted ID or web app URL (…/macros/s/<id>/exec); null if it isn't one. */
export function deploymentId(text: string): string | null {
  const id = text.trim().match(/\/macros\/s\/([\w-]+)/)?.[1] ?? text.trim();
  return /^[\w-]{20,}$/.test(id) ? id : null;
}

/**
 * What the relay's setup says on its first step, in the window and the TUI: on its own, without Firefox VPN, Relay
 * doesn't open everything. Its box (`check`) is ticked before Next goes on, once while Foxhole runs. The bridge's
 * setup (bridgesetup.ts) doesn't show it: with Firefox VPN through the bridge, sites see Firefox VPN.
 */
export const LIMITS = {
  title: "Most sites, not all",
  text: "Without Firefox VPN, Relay opens more than 80% of sites and services. Some that check for bots won't open through it.",
  check: "I understand that some sites won't open",
};

/**
 * The steps. **…** marks what to look for on screen (bold); each UI adds its own buttons and keys. `shots` are the
 * step's screenshots in assets/relay (a missing one is simply not shown): one for the step, or one a line for a step
 * of several clicks, shown in turn as Next goes through its lines. `phone`: its lines as a phone has them (onPhone).
 */
export const STEPS = [
  {
    title: "Open Google Apps Script",
    short: "Open",
    lines: [
      "Google Apps Script runs small scripts for free on your own Google account. Your relay will run there.",
      "Open **script.google.com** and sign in with your Google account.",
      "Click **New project** at the top left.",
    ],
    phone: [
      "Google Apps Script runs small scripts for free on your own Google account. Your relay will run there.",
      "Open **script.google.com** and sign in with your Google account.",
      "Tap **New project** at the top.",
    ],
    shots: ["step-1.png"],
  },
  {
    title: "Paste the relay code",
    short: "Paste",
    lines: [
      "In the editor, select all of the sample code (**Ctrl+A**, on a Mac **Cmd+A**) and delete it.",
      "Copy the code below and paste it in. Your secret key is already in it.",
      "Click the **Save** icon above the code.",
    ],
    phone: [
      "In the editor, delete **all of the sample code**.",
      "**Copy the code**, then press and hold in the empty editor and tap **Paste**. Your secret key is already in it.",
      "Tap the **Save** icon above the code.",
    ],
    shots: ["step-2.png"],
  },
  {
    title: "Deploy it",
    short: "Deploy",
    lines: [
      "Click **Deploy** → **New deployment** at the top right.",
      "Click the gear next to Select type and pick **Web app**.",
      "Set Execute as to **Me** and Who has access to **Anyone**, then click **Deploy**.",
    ],
    phone: [
      "Tap **Deploy** → **New deployment** at the top right.",
      "Tap the gear next to Select type and pick **Web app**.",
      "Set Execute as to **Me** and Who has access to **Anyone**, then tap **Deploy**.",
    ],
    shots: ["step-3.png"],
  },
  {
    title: "Allow it to run",
    short: "Allow",
    lines: [
      "Google asks for access the first time: click **Authorize access**.",
      "Google warns that it hasn't checked this app. It's your own script, so it's safe: click **Advanced**.",
      "Then click **Go to Untitled project (unsafe)**.",
      "Click **Continue**.",
    ],
    phone: [
      "Google asks for access the first time: tap **Authorize access**.",
      "Google warns that it hasn't checked this app. It's your own script, so it's safe: tap **Advanced**.",
      "Then tap **Go to Untitled project (unsafe)**.",
      "Tap **Continue**.",
    ],
    shots: ["step-4-1.png", "step-4-2.png", "step-4-3.png", "step-4-4.png"],
  },
  {
    title: "Paste the Deployment ID",
    short: "Finish",
    lines: [
      "Google now shows a **Deployment ID** and a web app URL. Click **Copy** under either one.",
      "Paste it below. Foxhole keeps it and your key, and uses the relay only when Mozilla can't be reached directly.",
    ],
    phone: [
      "Google now shows a **Deployment ID** and a web app URL. Tap **Copy** under either one.",
      "Paste it below. Foxhole keeps it and your key, and uses the relay only when Mozilla can't be reached directly.",
    ],
    shots: ["step-5.png"],
  },
];

/** A setup's step, the relay's or the bridge's. */
export interface SetupStep { title: string; short: string; lines: string[]; phone?: string[]; shots: string[] }

/** A setup's steps as a phone shows them: its own lines where it has them. */
export const onPhone = (steps: SetupStep[]): SetupStep[] => steps.map(({ phone, ...st }) => ({ ...st, lines: phone ?? st.lines }));

// ── Highlighting ─────────────────────────────────────────────────────────────────────────────

/** "" plain, c comment, s string, re regex, n number, kw keyword, fn a called name. */
export type Token = [kind: "" | "c" | "s" | "re" | "n" | "kw" | "fn", text: string];

// A regex literal only where a value starts (after = ( , : ! & | ?), so a division isn't taken for one.
const TOKEN = new RegExp(
  [
    /(\/\/[^\n]*|\/\*[\s\S]*?\*\/)/.source,
    /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)/.source,
    /((?<=[=(,:!&|?]\s*)\/(?![/*])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n])+\/[a-z]*)/.source,
    /\b(\d+(?:\.\d+)?)\b/.source,
    /\b(const|var|let|function|return|if|else|for|in|of|while|try|catch|throw|new|typeof|instanceof|continue|break|true|false|null|undefined)\b/.source,
    /([A-Za-z_$][\w$]*)(?=\s*\()/.source,
  ].join("|"),
  "g",
);
const KINDS = ["c", "s", "re", "n", "kw", "fn"] as const;

/** JavaScript as tokens; joined back they give the code unchanged. */
export function highlightJs(code: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  for (const m of code.matchAll(TOKEN)) {
    if (m.index > at) out.push(["", code.slice(at, m.index)]);
    out.push([KINDS[m.slice(1).findIndex((g) => g !== undefined)], m[0]]);
    at = m.index + m[0].length;
  }
  if (at < code.length) out.push(["", code.slice(at)]);
  return out;
}
