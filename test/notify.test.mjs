// node test/notify.test.mjs: a notification from the terminal (src/notify.ts): each system's command, its words never
// read as code; the terminal's own where there's none, and over SSH; and what's said of a bridge whose requests run out.
import assert from "node:assert/strict";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";

process.env.HOME = process.env.USERPROFILE = mkdtempSync(join(tmpdir(), "foxhole-notify-")); // userHome()
for (const k of ["FOXHOLE_BRIDGE", "SSH_CONNECTION"]) delete process.env[k];
const { bridgeNeeds, bridgeOut, notify, notifyCommand } = await import("../dist/notify.js");
const { bridgeSpent, bridgeWay } = await import("../dist/bridge.js");

// ── the commands
assert.deepEqual(notifyCommand("T", "-b", "linux"), { cmd: "notify-send", args: ["--app-name=Foxhole", "--", "T", "-b"] });
const mac = notifyCommand("T", 'a "quoted" body', "darwin");
assert.equal(mac.cmd, "osascript");
assert.deepEqual(mac.args.slice(-2), ["T", 'a "quoted" body'], "its words are arguments, not part of the script");
const win = notifyCommand("T", "'; calc; '", "win32");
assert.equal(win.cmd, "powershell.exe");
assert.ok(!win.args.join(" ").includes("calc") && !win.args.join(" ").includes('"'), "nor on Windows: in the environment");
assert.deepEqual(win.env, { FOXHOLE_NOTE_TITLE: "T", FOXHOLE_NOTE_BODY: "'; calc; '" });

// ── shown: by this system's command (a stand-in, first on PATH), else by the terminal
if (process.platform === "linux") {
  const bin = mkdtempSync(join(tmpdir(), "foxhole-notify-bin-"));
  const at = join(bin, "said");
  const stub = (code) => (writeFileSync(join(bin, "notify-send"), `#!/bin/sh\nprintf '%s\\n' "$@" > "${at}"\nexit ${code}\n`), chmodSync(join(bin, "notify-send"), 0o755));
  const path = process.env.PATH;
  process.env.PATH = `${bin}${delimiter}${path}`;
  const until = async (ok) => {
    for (const end = Date.now() + 5000; !ok() && Date.now() < end; ) await new Promise((r) => setTimeout(r, 20));
    assert.ok(ok());
  };
  const wrote = [];
  const real = process.stdout.write;
  const tty = process.stdout.isTTY;
  process.stdout.isTTY = true;
  process.stdout.write = (s, ...rest) => (String(s).includes("\x1b]9;") ? (wrote.push(s), true) : real.call(process.stdout, s, ...rest));
  stub(0);
  notify("Title", "The body");
  await until(() => existsSync(at) && readFileSync(at, "utf8").split("\n").length > 4);
  assert.equal(readFileSync(at, "utf8"), "--app-name=Foxhole\n--\nTitle\nThe body\n");
  await new Promise((r) => setTimeout(r, 100));
  assert.deepEqual(wrote, [], "the system showed it: not the terminal too");
  stub(1); // no desktop to show it on
  notify("Title", "The\x1b]body");
  await until(() => wrote.length === 1);
  assert.equal(wrote[0], "\x07\x1b]9;Title: The ]body\x07", "the terminal's, nothing in it taken as its codes");
  process.env.PATH = join(bin, "none"); // no notify-send here
  notify("Title", "b");
  await until(() => wrote.length === 2);
  process.env.PATH = `${bin}${delimiter}${path}`;
  rmSync(at, { force: true });
  stub(0);
  process.env.SSH_CONNECTION = "1.2.3.4 5 6.7.8.9 22";
  notify("Title", "b"); // over SSH: the terminal's, at the user's end
  assert.equal(wrote.length, 3);
  assert.ok(!existsSync(at));
  delete process.env.SSH_CONNECTION;
  process.stdout.isTTY = false;
  process.env.PATH = join(bin, "none");
  notify("Title", "b"); // into a file or a log: nothing
  await new Promise((r) => setTimeout(r, 200));
  assert.equal(wrote.length, 3);
  Object.assign(process.stdout, { write: real, isTTY: tty });
  process.env.PATH = path;
}

// ── a bridge's requests run out: the next that goes on, else when they're back
const A = "https://a.one.workers.dev/the-key-0123456789", B = "https://b.two.workers.dev/the-key-0123456789";
const dir = join(process.env.HOME, ".config", "foxhole-vpn");
mkdirSync(dir, { recursive: true });
const keep = (s) => writeFileSync(join(dir, "settings.json"), JSON.stringify(s));
keep({ bridge: A, moreBridges: [B] });
assert.equal(bridgeOut("gs:a-script"), null, "a relay's isn't a bridge's");
assert.equal(bridgeOut("cf:c.three.workers.dev"), null, "nor one that isn't kept");
bridgeSpent(A);
assert.deepEqual(bridgeOut(bridgeWay(A)), { title: "Cloudflare bridge ran out", body: "Your bridge a.one.workers.dev has spent its 100,000 requests for today: Foxhole goes on through b.two.workers.dev.", left: true });
bridgeSpent(B);
assert.deepEqual(bridgeOut(bridgeWay(B)), { title: "Cloudflare bridge ran out", body: "Your bridges have spent their requests for today: they work again after midnight UTC (03:30 in Tehran).", left: false });
keep({ bridge: A });
assert.equal(bridgeOut(bridgeWay(A)).body, "Your bridge a.one.workers.dev has spent its 100,000 requests for today: it works again after midnight UTC (03:30 in Tehran).");
process.env.FOXHOLE_BRIDGE = "https://env.three.workers.dev/the-key-0123456789"; // used alone, whatever's kept
assert.match(bridgeOut("cf:env.three.workers.dev").body, /^Your bridge env\.three\.workers\.dev has spent .* it works again/);

// ── bridges whose Workers must be updated: the one, or which, where there are several
assert.equal(bridgeNeeds([A]), "Your bridge a.one.workers.dev needs new code in its Worker to keep working.");
assert.equal(bridgeNeeds([A, B]), "Your bridges need new code in their Workers to keep working. Bridges to update: a.one.workers.dev, b.two.workers.dev.");

console.log("ok - a notification from the terminal: each system's command, the terminal's own where there's none; a bridge's requests run out, said with what goes on");
