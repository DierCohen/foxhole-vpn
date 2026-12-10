// The bridge's setup wizard's content, shared by the TUI (bridgewizard.ts), the desktop app and phones (through the Controller):
// the steps' wording, their screenshots (assets/bridge), and the Worker's code to show (worker.ts: the newest), the
// place of its key marked. Each wizard makes its key (bridge.ts newBridgeKey), shows it in the code and puts it in the
// code it copies, as the relay's does; at the end it goes after the Worker's address (bridgeFromAddress) for the link.
// Settings' own Copy (controller.js bridgeCode, tui.ts #copyBridgeCode) makes one too. See bridge.ts for the bridge.
import { fileURLToPath } from "node:url";
import { KEY_LINE } from "./bridge.js";
import { workerCode } from "./worker.js";

/** assets/bridge/<name>, copied next to this file by the build (dist/assets/bridge). */
export const bridgeAsset = (name: string) => fileURLToPath(new URL(`./assets/bridge/${name}`, import.meta.url));

/** Where the key goes in the code as it's shown (the key's own place only: worker.js has YOUR_KEY twice). */
export const BRIDGE_PLACEHOLDER = "@KEY@";

/** The Worker's code as it's shown, its key's place marked by BRIDGE_PLACEHOLDER. */
export const bridgeTemplate = () => workerCode().replace(KEY_LINE, `const KEY = "${BRIDGE_PLACEHOLDER}";`);

/**
 * The steps. **…** marks what to look for on screen (bold); each UI adds its own buttons and keys. `shots` are the
 * step's screenshots in assets/bridge (a missing one is simply not shown): one for the step, or one a line for a step
 * of several clicks, shown in turn as Next goes through its lines. Each is named here for what it shows: the user
 * takes them at dash.cloudflare.com (the files there now are placeholders that say the same). `phone`: its lines as a
 * phone has them, as many (relaysetup.ts onPhone): taps, a site's menu folded away, no Ctrl+A.
 */
export const BRIDGE_STEPS = [
  {
    title: "Open Cloudflare",
    short: "Open",
    lines: [
      "Cloudflare runs small programs, Workers, for free on its network. Your bridge will be one, on your own Cloudflare account.",
      "Open **dash.cloudflare.com** and sign up for free, or log in. Cloudflare may ask you to confirm your email first.",
      "If it doesn't open on this network, connect Foxhole to a location first.",
    ],
    shots: ["step-1.png"], // Cloudflare's sign-up page
  },
  {
    title: "Make a Worker",
    short: "Create",
    lines: [
      "In the menu on the left, open **Workers & Pages**.",
      "Click **Create application**, then **Start with Hello World!**.",
      "Give it a plain name, as the network sees it (e.g. **photo-notes**, not one with “vpn” in it), and click **Deploy**.",
    ],
    phone: [
      "Open the menu at the top (**☰**), then **Compute** and **Workers & Pages**.",
      "Tap **Create application**, then **Start with Hello World!**.",
      "Give it a plain name, as the network sees it (e.g. **photo-notes**, not one with “vpn” in it), and tap **Deploy**.",
    ],
    shots: [
      "step-2-1.png", // the dashboard, Workers & Pages in its menu
      "step-2-2.png", // Create application, and Start with Hello World!
      "step-2-3.png", // the Worker's name, and Deploy
    ],
  },
  {
    title: "Paste the bridge's code",
    short: "Paste",
    lines: [
      "Click **Edit code**.",
      "In the editor, select all of the code (**Ctrl+A**, on a Mac **Cmd+A**) and delete it. Then copy the code below and paste it in. Your secret key is already in it.",
      "Click **Deploy** at the top right.",
    ],
    phone: [
      "Tap **Edit code**.",
      "**Copy the code**. In the editor, delete all of the code there, then press and hold and tap **Paste**. Your secret key is already in it.",
      "Tap **Deploy** at the top right.",
    ],
    shots: [
      "step-3-1.png", // the Worker deployed, and Edit code
      "step-3-2.png", // the editor, its code selected
      "step-3-3.png", // the editor's Deploy
    ],
  },
  {
    title: "Paste its address",
    short: "Finish",
    lines: [
      "Copy the Worker's address, the one ending in **.workers.dev**: Cloudflare shows it above the code, and on the Worker's page.",
      "Paste it below. Foxhole puts your key after it, checks that the bridge answers, and keeps it: the locations this network blocks are then tried through it.",
    ],
    shots: ["step-4.png"], // the Worker's .workers.dev address
  },
];

/**
 * The bridge's link from the Worker's address pasted at the end, with `key` after it (the code's, as it was copied);
 * a link with its key already in it is kept as it is. Null for neither. Pure.
 */
export function bridgeFromAddress(text: string, key: string | null): string | null {
  const typed = text.trim();
  if (!typed || /\s/.test(typed)) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(typed) ? typed : `https://${typed}`);
    if (u.protocol !== "https:" || u.search || u.hash) return null;
    const path = u.pathname.replace(/^\/+|\/+$/g, "");
    if (path) return /^[A-Za-z0-9_-]{8,128}$/.test(path) ? `https://${u.host}/${path}` : null;
    return key ? `https://${u.host}/${key}` : null;
  } catch {
    return null;
  }
}
