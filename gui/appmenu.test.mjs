// Foxhole in Linux's apps menu for an AppImage (appmenu.js): the entry, its icons, and what it leaves alone. No network.
import assert from "node:assert";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

if (process.platform === "win32") console.log("ok - Linux's apps menu # SKIP: an AppImage's"), process.exit(0);

const root = mkdtempSync(join(tmpdir(), "foxhole-appmenu-"));
process.env.HOME = process.env.USERPROFILE = join(root, "home");
const { DESKTOP_FILE, menuEntry, program, syncAppMenu } = await import("./appmenu.js");

const data = join(root, "data"); // XDG_DATA_HOME
const system = join(root, "system"); // XDG_DATA_DIRS
const env = { XDG_DATA_HOME: data, XDG_DATA_DIRS: system };
const state = join(root, "config/Foxhole/app-menu.json");
const entryFile = join(data, "applications", DESKTOP_FILE);
const icon = (size) => join(data, "icons/hicolor", size, "apps/foxhole-desktop.png");
const write = (file, text, mode) => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
  if (mode) chmodSync(file, mode);
  return file;
};
// an AppImage, and where it's mounted with its icons
const appImage = write(join(root, "Apps/Fox hole $1 100%.AppImage"), "#!/bin/sh\n", 0o755);
const appDir = join(root, "mount");
for (const size of ["16x16", "512x512"]) write(join(appDir, "usr/share/icons/hicolor", size, "apps/foxhole-desktop.png"), `png ${size}`);
write(join(appDir, "usr/share/icons/hicolor/scalable/apps/other.svg"), "<svg/>"); // not Foxhole's: not copied
const sync = (o = {}) => syncAppMenu({ appImage, appDir, args: ["--no-sandbox"], state, env, ...o });
const entry = () => readFileSync(entryFile, "utf8");

// the entry starts the AppImage as it was started, and Exec's quoting comes back to its path
const e = menuEntry(appImage, ["--no-sandbox"]);
assert.equal(program(e), appImage, e);
assert.equal(program(menuEntry("/a/b\\c\"d`e.AppImage")), "/a/b\\c\"d`e.AppImage");
assert.equal(program("[Desktop Entry]\nExec=/home/me/Applications/Foxhole-0.9.0.AppImage --no-sandbox %U\n"), "/home/me/Applications/Foxhole-0.9.0.AppImage");
assert.equal(program("Exec=\"/no/end\n"), null);
assert.ok(e.includes(`\nTryExec=${appImage}\n`) && e.includes("\nStartupWMClass=foxhole-desktop\n") && e.includes("\nIcon=foxhole-desktop\n"), e);

// first start: the icons, then the entry
assert.match(sync(), /^menu entry put in: /);
assert.equal(entry(), e);
assert.equal(readFileSync(icon("16x16"), "utf8"), "png 16x16");
assert.equal(readFileSync(icon("512x512"), "utf8"), "png 512x512");
assert.ok(!existsSync(join(data, "icons/hicolor/scalable")), "only Foxhole's icon");
// again: nothing changes, nothing's written
const mtime = statSync(entryFile).mtimeMs;
assert.equal(sync(), null);
assert.equal(statSync(entryFile).mtimeMs, mtime);

// the AppImage moved: the entry follows it
const moved = join(root, "Applications/Foxhole.AppImage");
mkdirSync(dirname(moved), { recursive: true });
renameSync(appImage, moved);
assert.match(sync({ appImage: moved }), /^menu entry updated: /);
assert.equal(program(entry()), moved);
// another AppImage of Foxhole's runs (one in Downloads) while the entry's is there: the entry stays on it
const other = write(join(root, "Downloads/Foxhole-2.1.0.AppImage"), "#!/bin/sh\n", 0o755);
assert.equal(sync({ appImage: other }), null);
assert.equal(program(entry()), moved);
renameSync(moved, appImage);

// a copy of the AppImage's own entry, put in by hand (X-AppImage-Version), on this AppImage: becomes ours
const copy = `[Desktop Entry]\nName=Foxhole\n${e.match(/^Exec=.*$/m)[0]} %U\nIcon=foxhole-desktop\nStartupWMClass=Foxhole\nX-AppImage-Version=0.9.0\n`;
assert.equal(program(copy), appImage);
write(entryFile, copy);
rmSync(state);
assert.match(sync(), /^menu entry updated: /);
assert.equal(entry(), e);

// one the user wrote by that name: theirs
write(entryFile, "[Desktop Entry]\nName=My Fox\nExec=/somewhere/else\n");
assert.equal(sync(), null);
assert.equal(entry(), "[Desktop Entry]\nName=My Fox\nExec=/somewhere/else\n");
rmSync(entryFile);
rmSync(state);

// the user took ours out: it stays out
assert.match(sync(), /put in/);
rmSync(entryFile);
assert.equal(sync(), null);
assert.ok(!existsSync(entryFile));
rmSync(state);

// AppImageLauncher's entry for this file: ours goes, with its icons
assert.match(sync(), /put in/);
const launcher = write(join(data, "applications/appimagekit_0123-Foxhole.desktop"), `[Desktop Entry]\nExec=${appImage} --no-sandbox %U\n`);
assert.equal(sync(), "menu entry taken out: another entry starts this AppImage");
assert.ok(!existsSync(entryFile) && !existsSync(icon("16x16")) && !existsSync(state));
assert.equal(sync(), null, "and isn't put back");
rmSync(launcher);

// the system's Foxhole (the .deb): it's the menu's; ours goes as either copy starts
assert.match(sync(), /put in/);
const deb = write(join(system, "applications", DESKTOP_FILE), "[Desktop Entry]\nExec=/opt/Foxhole/foxhole-desktop %U\n");
assert.equal(sync({ appImage: null, appDir: null, args: [] }), "menu entry taken out: the system's Foxhole is in the menu");
assert.ok(!existsSync(entryFile) && !existsSync(icon("512x512")) && !existsSync(state));
assert.equal(sync(), null, "the AppImage doesn't put it back");
write(entryFile, copy);
assert.equal(sync(), null, "a copy put in by hand stays");
assert.equal(entry(), copy);
rmSync(entryFile);
rmSync(deb);
// any other copy (not an AppImage) with no system entry: nothing
assert.equal(sync({ appImage: null }), null);
assert.ok(!existsSync(entryFile));

// XDG_DATA_HOME unset: ~/.local/share
assert.match(syncAppMenu({ appImage, appDir, state: join(root, "state2.json"), env: { XDG_DATA_DIRS: system } }), /put in/);
assert.ok(readFileSync(join(process.env.HOME, ".local/share/applications", DESKTOP_FILE), "utf8").includes(`\nExec=${menuEntry(appImage).match(/^Exec=(.*)$/m)[1]}\n`));

rmSync(root, { recursive: true });
console.log("ok - appmenu");
