#!/usr/bin/env node
// The build's last step (package.json "build", after hub-key.mjs): puts the address usage reports go to (src/reports.ts),
// the developer's Cloudflare Worker (reports/worker.js), into dist/reportsurl.js. It's $FOXHOLE_REPORTS_URL
// (release.yml: the repository's variable), else ~/.foxhole-release/reports.url; with neither, this build's apps have no
// usage reports, and it says so. No secret, as any app has it: kept out of src/ so that a Foxhole built by someone else
// doesn't report to the developer.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { fileURLToPath } from "node:url";

const out = fileURLToPath(new URL("./dist/reportsurl.js", import.meta.url));
if (!existsSync(out)) throw new Error("dist/reportsurl.js isn't there: the core isn't compiled (tsc) yet");
const file = `${homedir()}/.foxhole-release/reports.url`;
const text = process.env.FOXHOLE_REPORTS_URL?.trim() || (existsSync(file) ? readFileSync(file, "utf8").trim() : "");
if (!text) {
  console.log("usage reports: none ($FOXHOLE_REPORTS_URL, ~/.foxhole-release/reports.url), so this build's apps don't offer them");
} else {
  const u = URL.canParse(text) ? new URL(text) : null;
  if (u?.protocol !== "https:" || u.port || u.username || u.search || u.hash) throw new Error("the usage reports' address isn't an https:// one, like https://name.account.workers.dev");
  writeFileSync(out, `export const REPORTS_URL = ${JSON.stringify(`${u.origin}/report`)};\n`);
}
