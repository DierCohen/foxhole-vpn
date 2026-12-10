// The AppImage's mount (appimage.js): its pipe and folder kept to Foxhole, not passed to what it starts; and which
// mounts are Foxhole's to clear. Stand-ins: a Python writer watching the pipe as the AppImage's server does, bash
// handing the pipe and a folder to a Node child, as the AppImage's runtime does. Linux.
import assert from "node:assert";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { clearDeadMounts, foxholeMounts } from "./appimage.js";
if (process.platform !== "linux") console.log("ok - the AppImage's mount # SKIP: Linux only (/proc)"), process.exit(0);

const root = mkdtempSync(join(tmpdir(), "appimage-"));
const appDir = join(root, ".mount_FoxholTest01");
mkdirSync(appDir);
const module = fileURLToPath(new URL("./appimage.js", import.meta.url));

// The child: Foxhole's main process, with the writer's pipe at fd 40 and the folder at 1023 (the runtime has the pipe
// at 3, but Node, not Electron, makes 3 to 19 close-on-exec as it starts), and a pipe pair of its own at 41 and 42
// (as Chromium's are). It starts a program that runs on past it (as the restart's new Foxhole or Firefox do), says
// what it has and what that program got, and goes.
const child = join(root, "child.mjs");
writeFileSync(child, `
import { spawn, spawnSync } from "node:child_process";
import { readFileSync, readdirSync, readlinkSync } from "node:fs";
const { keepMountToSelf } = await import(${JSON.stringify(module)});
const pipe = readlinkSync("/proc/self/fd/40");
const done = process.env.KEEP === "1" ? keepMountToSelf() : [];
const own = Object.fromEntries(readdirSync("/proc/self/fd").map((fd) => {
  try {
    const flags = parseInt(/^flags:\\s*([0-7]+)/m.exec(readFileSync(\`/proc/self/fdinfo/\${fd}\`, "utf8"))[1], 8);
    return [fd, { to: readlinkSync(\`/proc/self/fd/\${fd}\`), cloexec: !!(flags & 0o2000000) }];
  } catch { return [fd, null]; }
}));
const started = spawnSync("sh", ["-c", 'for f in /proc/$$/fd/*; do readlink "$f"; done'], { encoding: "utf8" }).stdout.trim().split("\\n");
spawn("sleep", ["3"], { detached: true, stdio: "ignore" }).unref();
console.log(JSON.stringify({ pipe, done, own, started }));
`);
const watcher = `import select, sys, time
p = select.poll(); p.register(1, select.POLLERR)
t = time.time(); p.poll()
open(sys.argv[1], "w").write(str(time.time() - t))`;
const readable = (f) => {
  try {
    return readFileSync(f, "utf8").length > 0;
  } catch {
    return false;
  }
};
// how long the writer was held: till the child went, or till what it started did too
const run = (keep) => {
  const out = join(root, `released-${keep}`);
  const r = spawnSync("bash", ["-c", `python3 -I -c "$1" "$2" | { exec 40<&0 0</dev/null; exec 41< <(:); exec 42>/proc/self/fd/41 1023<"$3"; exec "$4" "$5"; }`,
    "-", watcher, out, appDir, process.execPath, child], { encoding: "utf8", env: { ...process.env, APPDIR: appDir, KEEP: keep ? "1" : "0" } });
  assert.equal(r.status, 0, r.stderr);
  for (const start = Date.now(); !readable(out) && Date.now() - start < 8000; ) spawnSync("sleep", ["0.1"]);
  return { ...JSON.parse(r.stdout), released: Number(readFileSync(out, "utf8")) };
};
const at = (fds, to) => Object.entries(fds).filter(([, f]) => f?.to === to);

// as it was: the program started holds the pipe and the folder, and the writer (the AppImage's server) stays as long as it runs
const before = run(false);
assert.match(before.pipe, /^pipe:\[\d+\]$/);
assert.ok(before.started.includes(before.pipe) && before.started.includes(appDir), `the stand-in passes them on, as the AppImage's runtime has it: ${before.started}`);
assert.ok(before.released > 2.3, `held on by the program started: ${before.released} s`);

// kept to itself: the same pipe and folder at new numbers, close-on-exec; its own pair as it was; none passed on
const after = run(true);
assert.deepEqual(after.done.sort((a, b) => a - b), [40, 1023]);
const [pipe] = at(after.own, after.pipe);
assert.ok(pipe && at(after.own, after.pipe).length === 1 && pipe[0] !== "40" && pipe[1].cloexec, "the pipe, held again");
const [dir] = at(after.own, appDir);
assert.ok(dir && at(after.own, appDir).length === 1 && dir[0] !== "1023" && dir[1].cloexec, "the folder, held again");
assert.ok(after.own["41"].to === after.own["42"].to && !after.own["41"].cloexec && !after.own["42"].cloexec, "its own pair, as it was");
assert.ok(!after.started.includes(after.pipe) && !after.started.includes(appDir), `not passed on: ${after.started}`);
assert.ok(after.released < 1.5, `the writer let go once the child went: ${after.released} s`);
// not from an AppImage: nothing
assert.deepEqual(spawnSync(process.execPath, ["--input-type=module", "-e", `import(${JSON.stringify(module)}).then((m) => console.log(JSON.stringify(m.keepMountToSelf({ appDir: undefined }))))`], { encoding: "utf8" }).stdout.trim(), "[]");

// which mounts are Foxhole's: this user's, an AppImage's, Foxhole's by name or this AppImage's; not this one's own
const mounts = [
  "Foxhole-0.9.0.AppImage /tmp/.mount_FoxholAbc123 fuse.Foxhole-0.9.0.AppImage ro,nosuid,nodev,relatime,user_id=1000,group_id=1000 0 0",
  "Foxhole-2.0.0.AppImage /tmp/.mount_FoxholOwn000 fuse.Foxhole-2.0.0.AppImage ro,nosuid,nodev,relatime,user_id=1000,group_id=1000 0 0",
  "vpn.AppImage /home/me/my\\040tmp/.mount_vpn.ApXyz789 fuse.vpn.AppImage ro,nosuid,nodev,relatime,user_id=1000,group_id=1000 0 0",
  "Krita.AppImage /tmp/.mount_Krita.Qwe456 fuse.Krita.AppImage ro,nosuid,nodev,relatime,user_id=1000,group_id=1000 0 0",
  "Foxhole-0.9.0.AppImage /tmp/.mount_FoxholOther1 fuse.Foxhole-0.9.0.AppImage ro,nosuid,nodev,relatime,user_id=1001,group_id=1001 0 0",
  "foxhole /home/me/foxhole-data fuse.foxhole rw,user_id=1000,group_id=1000 0 0",
  "tmpfs /tmp tmpfs rw,nosuid,nodev 0 0",
].join("\n");
assert.deepEqual(foxholeMounts(mounts, { uid: 1000, appImage: "/home/me/vpn.AppImage", appDir: "/tmp/.mount_FoxholOwn000" }), [
  { dir: "/tmp/.mount_FoxholAbc123", type: "fuse.Foxhole-0.9.0.AppImage" },
  { dir: "/home/me/my tmp/.mount_vpn.ApXyz789", type: "fuse.vpn.AppImage" },
]);
assert.deepEqual(foxholeMounts(mounts, { uid: 1000, appImage: undefined, appDir: undefined }).map((m) => m.dir), ["/tmp/.mount_FoxholAbc123", "/tmp/.mount_FoxholOwn000"]);

// one that isn't dead (one that's there, one that isn't at all) is left, and nothing's said
const listed = join(root, "mounts");
writeFileSync(listed, [join(root, ".mount_FoxholGone00"), appDir].map((d) => `Foxhole.AppImage ${d} fuse.Foxhole.AppImage ro,user_id=${process.getuid()} 0 0`).join("\n"));
await clearDeadMounts({ mounts: listed, say: (l) => assert.fail(l), appDir: "/nowhere" });

rmSync(root, { recursive: true });
console.log("ok - appimage");
