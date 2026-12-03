// macOS's DNS relay (relay.ts) undoes the session it was told of ("guard"), as stop() would, when Foxhole goes without
// stopping it (stdin's end without "stop", a SIGTERM as the Mac shuts down), and leaves it be when the session's stop
// ended it ("stop", then stdin's end). Its commands go to a recorder in place of the network helper.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { macGuardPlan } from "../dist/global-darwin.js";

const dir = mkdtempSync(join(tmpdir(), "foxhole-relayguard-"));
const relayJs = JSON.stringify(new URL("../dist/relay.js", import.meta.url).href);
// the network helper's stand-in: each command a JSON line in $REC
const recorder = [process.execPath, "-e", "require('fs').appendFileSync(process.env.REC, JSON.stringify(process.argv.slice(1)) + '\\n')"];
const plan = macGuardPlan({ service: "Wi-Fi", servers: ["192.168.1.1"] }, [["route", "-n", "delete", "-host", "1.2.3.4"], ["route", "-n", "delete", "-net", "0.0.0.0/1"]]);

/** A relay as global-darwin.ts starts one (its forwarder on a port of its own), told `lines`, then ended by `end`; its commands. */
async function relay(name, lines, end) {
  const rec = join(dir, name);
  const opts = JSON.stringify({
    dns: { socksHost: "127.0.0.1", socksPort: 9, dohHost: "cloudflare-dns.com", host: "127.0.0.1", port: 0 },
    split: { default: "vpn", rules: [] },
    via: ["192.168.1.1"],
    prefix: recorder,
  });
  const p = spawn(process.execPath, ["--input-type=module", "-e", `import { relayMain } from ${relayJs}; await relayMain(${opts});`], {
    stdio: ["pipe", "ignore", "inherit"],
    env: { ...process.env, REC: rec },
  });
  const exited = new Promise((r) => p.once("exit", (code, signal) => r({ code, signal })));
  await new Promise((r) => setTimeout(r, 800)); // its forwarder up
  for (const line of lines) p.stdin.write(`${line}\n`);
  await new Promise((r) => setTimeout(r, 200));
  if (end === "stdin") p.stdin.end();
  else p.kill(end);
  const timer = setTimeout(() => p.kill("SIGKILL"), 15_000);
  const how = await exited;
  clearTimeout(timer);
  assert.equal(how.code, 0, `${name}: the relay exits as it's done (${JSON.stringify(how)})`);
  return existsSync(rec) ? readFileSync(rec, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
}

const guard = `guard ${JSON.stringify(plan)}`;
assert.deepEqual(await relay("killed", [guard], "stdin"), plan, "Foxhole gone (stdin's end): the session undone, in the plan's order");
assert.deepEqual(await relay("shutdown", [guard], "SIGTERM"), plan, "the Mac shutting down (SIGTERM): the same");
assert.deepEqual(await relay("stopped", [guard, "stop"], "stdin"), [], "stopped by the session: nothing of the guard's runs");
assert.deepEqual(await relay("stopped-term", [guard, "stop"], "SIGTERM"), [], "stopped, then a SIGTERM (stopProcess): nothing either");
assert.deepEqual(await relay("no-guard", [], "stdin"), [], "told of nothing: nothing to undo");
const newer = macGuardPlan({ service: "Ethernet", servers: ["Empty"] }, []);
assert.deepEqual(await relay("moved", [guard, `guard ${JSON.stringify(newer)}`], "stdin"), newer, "the last guard it was told of counts (the service moved)");

rmSync(dir, { recursive: true });
console.log("ok - macOS's DNS relay undoes a session Foxhole didn't stop");
