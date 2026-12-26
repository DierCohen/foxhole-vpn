// Settings → Theme: through the Controller (setTheme), kept in settings.json; and the page's part (renderer/theme.js),
// which draws it as <html data-theme>: from its own copy at once, following the system's look with System.
import assert from "node:assert";
import { existsSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";

const home = (process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-gui-theme-"))); // userHome()
const { Controller } = await import("./controller.js");
const make = () => new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
const settingsFile = join(home, ".config", "foxhole-vpn", "settings.json");
const settings = () => (existsSync(settingsFile) ? JSON.parse(readFileSync(settingsFile, "utf8")) : {});

let c = make();
assert.equal(c.state().settings.theme, "dark", "none picked: dark, as before there was a choice");
assert.ok(!("theme" in settings()), "and not kept, so a later default reaches it");
for (const no of ["blue", "", null, undefined, 1, {}]) assert.equal(await c.setTheme(no), false, "only a theme there is");
assert.ok(!("theme" in settings()));
for (const t of ["light", "system", "dark"]) {
  assert.equal(await c.setTheme(t), true);
  assert.equal(c.state().settings.theme, t);
  assert.equal(settings().theme, t, "kept, the default too once it's picked");
  c = make(); // started again
  assert.equal(c.state().settings.theme, t, "kept between starts");
}

/** renderer/theme.js in a page whose storage has `kept` and whose system is light or not; `blocked`: with no storage; `platform`: the app's, or none (a website's page). */
function page(kept, light, { blocked = false, platform, lastLook } = {}) {
  const store = new Map([...(kept === undefined ? [] : [["theme", kept]]), ...(lastLook ? [["theme-look", lastLook]] : [])]);
  const system = { matches: light, listeners: [], addEventListener: (_, f) => system.listeners.push(f) };
  const root = { dataset: {} };
  const timers = [];
  const no = () => {
    throw new Error("storage's blocked");
  };
  const window = platform ? { foxhole: { platform } } : {};
  vm.runInNewContext(readFileSync(new URL("./renderer/theme.js", import.meta.url), "utf8"), {
    window, document: { documentElement: root, hidden: false }, matchMedia: () => system, setTimeout: (f) => timers.push(f),
    localStorage: blocked ? { getItem: no, setItem: no } : { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) },
  });
  const turn = (to) => ((system.matches = to), system.listeners.forEach((f) => f()));
  return { theme: window.theme, look: () => root.dataset.theme, store, turn, later: () => timers.splice(0).forEach((f) => f()) };
}
assert.equal(page(undefined, true).look(), "dark", "none picked: dark, a light system too");
assert.equal(page("light", false).look(), "light");
assert.equal(page("system", true).look(), "light");
assert.equal(page("system", false).look(), "dark");
assert.equal(page("blue", true).look(), "dark", "nothing there is: as none");
const p = page("system", false);
p.turn(true);
assert.equal(p.look(), "light", "the system's look, live");
p.theme.pick("dark");
assert.deepEqual([p.look(), p.store.get("theme"), p.theme.picked], ["dark", "dark", "dark"]);
p.turn(false), p.turn(true);
assert.equal(p.look(), "dark", "no longer the system's");
p.theme.pick("blue");
assert.equal(p.theme.picked, "dark");
const b = page(undefined, false, { blocked: true });
b.theme.pick("light");
assert.equal(b.look(), "light", "with no storage, for as long as the page is there");
// Linux says light till its look has come over D-Bus, a moment after the start: as the window last was till then
const dark = page("system", true, { platform: "linux", lastLook: "dark" });
assert.equal(dark.look(), "dark", "no light flash on a dark desktop");
dark.turn(false); // it's come: dark
dark.later();
assert.equal(dark.look(), "dark");
dark.turn(true);
assert.deepEqual([dark.look(), dark.store.get("theme-look")], ["light", "light"], "and its later changes, kept for the next start");
const turned = page("system", true, { platform: "linux", lastLook: "dark" }); // light by now, and nothing comes to say so
turned.later();
assert.equal(turned.look(), "light", "a second on: as the system says");
assert.equal(page("system", true, { platform: "linux" }).look(), "light", "nothing kept yet: as it says");
assert.equal(page("system", true, { platform: "win32", lastLook: "dark" }).look(), "light", "Windows and macOS say it from the start");
assert.equal(page("light", false, { platform: "linux", lastLook: "dark" }).look(), "light", "only with System");
console.log("ok - Theme: dark till one's picked, kept, drawn from the page's copy, the system's live");
process.exit(0);
