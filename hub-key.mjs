#!/usr/bin/env node
// The build's last step (package.json "build", after tsc): puts the key hub.json is sealed with (src/hub.ts) into
// dist/hubkey.js, the one place it's ever written, so the apps built from here can open the hub's list. The key is
// $FOXHOLE_HUB_KEY (release.yml: the repository's secret), else ~/.foxhole-release/hub.key (sign-hub.mjs --new-key
// makes it); with neither, this build's apps have no hub, and it says so. Never into src/ or another file git keeps:
// the repo is public. dist/ isn't kept (.gitignore), and its copies aren't either (gui/dist, the Android app's assets).
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("./dist/hubkey.js", import.meta.url));
if (!existsSync(out)) throw new Error("dist/hubkey.js isn't there: the core isn't compiled (tsc) yet");
const file = `${homedir()}/.foxhole-release/hub.key`;
const key = process.env.FOXHOLE_HUB_KEY?.trim() || (existsSync(file) ? readFileSync(file, "utf8").trim() : "");
if (!key) {
  console.log("hub key: none ($FOXHOLE_HUB_KEY, ~/.foxhole-release/hub.key), so this build's apps have no hub");
} else {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(key)) throw new Error("the hub key isn't 32 bytes in base64 (sign-hub.mjs --new-key makes one)");
  writeFileSync(out, `export const HUB_KEY = ${JSON.stringify(key)};\n`);
}
