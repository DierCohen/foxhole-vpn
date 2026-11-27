// The phone's Node (nodejs-mobile) is built without ICU: it has no Intl. The Controller's state comes all the same, in
// each sort and language, or the phone's screens never get one: on 2026-11-27 sortLocations' Intl.Collator threw in
// each state(), and the Android app stayed on its backdrop.
import assert from "node:assert";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

process.env.HOME = mkdtempSync(join(tmpdir(), "foxhole-gui-nointl-")); // userHome()
delete globalThis.Intl;
const { Controller } = await import("./controller.js");
const c = new Controller({ copy: () => {}, updates: { state: () => ({}), on() {} } });
for (const lang of ["en", "fa", "ru"]) {
  await c.setLang(lang);
  for (const sort of ["free", "name", "speed"]) {
    await c.setSort(sort);
    const s = c.state();
    assert.ok(Array.isArray(s.countries), `${lang}, ${sort}: a state, its locations listed`);
  }
}
console.log("ok - no Intl (Android's Node): the state comes, in each sort and language");
process.exit(0);
