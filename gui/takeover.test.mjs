// A development copy taking the running Foxhole's place (takeover.js): the lock read, only a Foxhole asked to quit,
// waited for. Stand-in processes, no Electron. Linux (/proc).
import assert from "node:assert";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { hostname, tmpdir } from "node:os";
import { join } from "node:path";
import { isFoxhole, lockHolder, takeOver } from "./takeover.js";
if (process.platform !== "linux") console.log("ok - a development copy taking the running Foxhole's place # SKIP: Linux only (/proc)"), process.exit(0);

const root = mkdtempSync(join(tmpdir(), "takeover-"));
const userData = join(root, "config/Foxhole");
mkdirSync(userData, { recursive: true });
const lock = (target) => {
  rmSync(join(userData, "SingletonLock"), { force: true });
  symlinkSync(target, join(userData, "SingletonLock"));
};
// a stand-in for a running Foxhole: in a folder named so, quitting `after` ms after a SIGTERM (never, if null)
const fox = join(root, "Foxhole.AppImage-mount");
mkdirSync(fox);
const other = join(root, "elsewhere");
mkdirSync(other);
const running = (cwd, after) =>
  new Promise((ready) => {
    const code = after == null ? "process.on('SIGTERM', () => {})" : `process.on('SIGTERM', () => setTimeout(() => process.exit(0), ${after}))`;
    const c = spawn(process.execPath, ["-e", `${code}; setInterval(() => {}, 1000); console.log("up")`], { cwd, stdio: ["ignore", "pipe", "ignore"] });
    c.stdout.once("data", () => ready(c));
  });
const gone = (c) => new Promise((done) => (c.exitCode !== null || c.signalCode !== null ? done() : c.once("exit", done)));

// the lock: this computer's, by its host name
lock(`${hostname()}-4242`);
assert.equal(lockHolder(userData), 4242);
lock("another-computer-4242");
assert.equal(lockHolder(userData), null, "another computer's (a shared home)");
rmSync(join(userData, "SingletonLock"));
assert.equal(lockHolder(userData), null);
assert.equal(await takeOver(userData, { say: () => assert.fail("nothing to say") }), true, "none running");

// a Foxhole running: asked to quit, waited for
const said = [];
const a = await running(fox, 300);
assert.ok(isFoxhole(a.pid));
lock(`${hostname()}-${a.pid}`);
assert.equal(await takeOver(userData, { say: (l) => said.push(l) }), true);
await gone(a);
assert.match(said[0], new RegExp(`^Foxhole is running \\(pid ${a.pid}\\): asking it to quit`));

// one that doesn't quit: said, after the wait
said.length = 0;
const b = await running(fox, null);
lock(`${hostname()}-${b.pid}`);
assert.equal(await takeOver(userData, { say: (l) => said.push(l), ms: 600 }), false);
assert.match(said.at(-1), /still running: quit it from its tray, or with Ctrl\+Q/);
b.kill("SIGKILL");
await gone(b);

// the lock's pid, now another program's: left alone
const c = await running(other, 0);
assert.equal(isFoxhole(c.pid), false);
lock(`${hostname()}-${c.pid}`);
assert.equal(await takeOver(userData, { say: () => assert.fail("not a Foxhole") }), true);
assert.equal(c.exitCode, null, "still running");
c.kill("SIGKILL");
await gone(c);
// its own lock (a development copy started again in it): nothing
lock(`${hostname()}-${process.pid}`);
assert.equal(await takeOver(userData, { say: () => assert.fail("itself") }), true);

rmSync(root, { recursive: true });
console.log("ok - takeover");
