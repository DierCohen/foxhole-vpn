// Linux, an AppImage: Foxhole in the apps menu, as the .deb's is. An AppImage is a file that runs, put in no menu, so
// as it starts it puts its own entry in (~/.local/share/applications/foxhole-desktop.desktop: package.json's
// desktopName, its window's name, so the dock puts the window under it) with its icons from inside it, and keeps the
// entry on its file: moved, the entry follows it at the next start; gone, TryExec has the menu leave the entry out. An
// update goes over the same file (updater.js), so the entry stays right through it.
// Left as they are: the system's Foxhole (the .deb's, a distribution's), whose copy takes an entry of ours out as it
// starts, as an AppImage's does then; AppImageLauncher's, Gear Lever's or appimaged's entry for this file (ours goes);
// an entry by that name the user wrote; one on another AppImage of Foxhole's, while that's there; and ours, once the
// user took it out. A copy of the AppImage's own entry (X-AppImage-Version, put in by hand or by a tool) on this file
// becomes ours, with what it lacked: the icons GTK finds, the window's name.
import { accessSync, constants, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { execArg } from "./autostart.js";
import { log } from "./dist/log.js";

export const DESKTOP_FILE = "foxhole-desktop.desktop";
const ICON = "foxhole-desktop.png";
const OURS = "X-Foxhole-AppImage=true";

const read = (file) => {
  try {
    return readFileSync(file);
  } catch {
    return null;
  }
};
/** A string of a .desktop file, escaped (the Desktop Entry spec's value types). */
const str = (s) => s.replace(/\\/g, "\\\\").replace(/\n/g, "\\n").replace(/\r/g, "\\r").replace(/\t/g, "\\t");

/** The menu entry for the AppImage `file`, started with `args`. */
export const menuEntry = (file, args = []) => `[Desktop Entry]
Type=Application
Name=Foxhole
Comment=Foxhole VPN's desktop app: Firefox's free VPN for your whole system (unofficial)
Exec=${[file, ...args].map(execArg).join(" ")}
TryExec=${str(file)}
Icon=foxhole-desktop
Terminal=false
Categories=Network;
Keywords=VPN;Proxy;Firefox;Mozilla;
StartupWMClass=foxhole-desktop
${OURS}
`;

/** The program an entry starts: Exec's first argument, its string escapes and then its quoting undone. */
export function program(entry) {
  const exec = /^Exec=(.*)$/m.exec(entry)?.[1];
  if (!exec) return null;
  const s = exec.replace(/\\([\\snrt])/g, (_, c) => ({ s: " ", n: "\n", r: "\r", t: "\t" })[c] ?? c);
  let arg = "";
  if (s[0] !== '"') arg = s.split(" ")[0];
  else {
    let i = 1;
    for (; i < s.length && s[i] !== '"'; i++) arg += s[i] === "\\" ? s[++i] : s[i];
    if (i >= s.length) return null; // no closing quote
  }
  return arg.replace(/%%/g, "%") || null;
}

const runnable = (file) => {
  try {
    accessSync(file, constants.X_OK);
    return statSync(file).isFile();
  } catch {
    return false;
  }
};

/** Writes `data` to `file` if it holds anything else, whole at once (the menu reads the folder as it changes). */
function put(file, data) {
  const now = read(file);
  if (now && now.equals(Buffer.from(data))) return false;
  mkdirSync(dirname(file), { recursive: true });
  const part = `${file}.${process.pid}.part`;
  writeFileSync(part, data);
  renameSync(part, file);
  return true;
}

/**
 * Puts Foxhole's menu entry right as a packaged copy starts on Linux. `appImage`: the AppImage's file (null for any
 * other copy); `appDir`: where it's mounted, with the icons; `args`: what the entry starts it with too, as it was
 * (--no-sandbox); `state`: a file kept while the entry's ours, with the icons put in for it. What it did, or null.
 */
export function syncAppMenu({ appImage = null, appDir = null, args = [], state, env = process.env }) {
  const dataHome = env.XDG_DATA_HOME || join(homedir(), ".local/share");
  const apps = join(dataHome, "applications");
  const file = join(apps, DESKTOP_FILE);
  const entry = read(file)?.toString();
  const kind = entry == null ? "none" : entry.split("\n").includes(OURS) ? "ours" : /^X-AppImage-Version=/m.test(entry) ? "copy" : "user's";
  const takeOut = (why) => {
    if (kind === "ours") rmSync(file, { force: true });
    let icons = [];
    try {
      icons = JSON.parse(read(state)).icons ?? [];
    } catch {}
    for (const icon of icons) rmSync(icon, { force: true });
    rmSync(state, { force: true });
    return `menu entry taken out: ${why}`;
  };

  const system = (env.XDG_DATA_DIRS || "/usr/local/share:/usr/share").split(":").filter((d) => d && d !== dataHome);
  if (system.some((d) => existsSync(join(d, "applications", DESKTOP_FILE)))) return kind === "ours" ? takeOut("the system's Foxhole is in the menu") : null;
  if (!appImage || kind === "user's") return null;
  let others = [];
  try {
    others = readdirSync(apps).filter((n) => n.endsWith(".desktop") && n !== DESKTOP_FILE);
  } catch {}
  if (others.some((n) => read(join(apps, n))?.toString().includes(appImage))) return kind === "ours" ? takeOut("another entry starts this AppImage") : null;
  if (kind === "none" && existsSync(state)) return null; // the user took it out
  const on = kind === "none" ? null : program(entry);
  if (on && on !== appImage && runnable(on)) return null; // on another AppImage of Foxhole's, still there

  // the icons first: the menu shows the entry as soon as it's there
  const icons = [];
  const from = appDir && join(appDir, "usr/share/icons/hicolor");
  for (const size of from && existsSync(from) ? readdirSync(from) : []) {
    const png = read(join(from, size, "apps", ICON));
    if (!png) continue;
    const to = join(dataHome, "icons/hicolor", size, "apps", ICON);
    put(to, png);
    icons.push(to);
  }
  const wrote = put(file, menuEntry(appImage, args));
  put(state, JSON.stringify({ icons }));
  return wrote ? `menu entry ${kind === "none" ? "put in" : "updated"}: ${appImage}` : null;
}

/** syncAppMenu, logged; it never stops the app from starting. */
export function appMenu(options) {
  try {
    const did = syncAppMenu(options);
    if (did) log(did);
  } catch (err) {
    log(`menu entry: ${err.message}`);
  }
}
