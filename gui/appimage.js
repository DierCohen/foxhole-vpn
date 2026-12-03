// Foxhole run from an AppImage: its files are a mount (/tmp/.mount_Foxhol…) that the AppImage's own process serves
// while Foxhole runs. Kept to Foxhole itself, not passed on to what it starts; and dead ones that a Foxhole killed
// left behind (their server gone with it: "Transport endpoint is not connected") taken away.
import { execFile } from "node:child_process";
import { closeSync, constants, openSync, readFileSync, readdirSync, readlinkSync, rmdirSync } from "node:fs";
import { basename } from "node:path";
import { promisify } from "node:util";
import { log } from "./dist/log.js";

const exec = promisify(execFile);
const O_CLOEXEC = 0o2000000;

/** An fd's flags as /proc/self/fdinfo has them (close-on-exec included), or null. */
const fdFlags = (fd) => {
  try {
    return parseInt(/^flags:\s*([0-7]+)/m.exec(readFileSync(`/proc/self/fdinfo/${fd}`, "utf8"))[1], 8);
  } catch {
    return null;
  }
};
const target = (fd) => {
  try {
    return readlinkSync(`/proc/self/fd/${fd}`);
  } catch {
    return null;
  }
};

/**
 * The AppImage's runtime hands Foxhole two things without close-on-exec: the read end of a pipe (fd 3) whose other
 * end the mount's server watches, unmounting and going once nothing holds it, and the mount's folder (fd 1023). So
 * whatever Foxhole started had them too, and kept the mount and its server running as long as it ran: Firefox, and
 * the new Foxhole a restart or an update starts (a mount for each restart). Each is opened again here, with
 * close-on-exec, and the old number closed: the same pipe and folder for Foxhole, none for what it starts. The pipe is
 * any read end held here alone (an older Foxhole's restart could put its own pipe at fd 3 and this one's further
 * on): Chromium's pipes have both ends here. Linux, from an AppImage; the fds it changed.
 */
export function keepMountToSelf({ appDir = process.env.APPDIR } = {}) {
  if (process.platform !== "linux" || !appDir) return [];
  let fds;
  try {
    fds = readdirSync("/proc/self/fd").map(Number).filter((fd) => fd > 2);
  } catch {
    return [];
  }
  const open = fds.map((fd) => ({ fd, to: target(fd), flags: fdFlags(fd) })).filter((f) => f.to && f.flags !== null);
  const writers = new Set(open.filter((f) => (f.flags & 3) !== constants.O_RDONLY).map((f) => f.to));
  const passed = open.filter(
    (f) => !(f.flags & O_CLOEXEC) && ((f.to === appDir && f.fd === 1023) || (/^pipe:\[\d+\]$/.test(f.to) && (f.flags & 3) === constants.O_RDONLY && !writers.has(f.to))),
  );
  const done = [];
  for (const f of passed) {
    try {
      // Node opens with close-on-exec; a pipe's read end opens at once, its writer there or not
      openSync(`/proc/self/fd/${f.fd}`, constants.O_RDONLY | (f.to === appDir ? constants.O_DIRECTORY : constants.O_NONBLOCK));
      closeSync(f.fd);
      done.push(f.fd);
    } catch {
      // left as it was: passed on, as before
    }
  }
  return done;
}

/** /proc/mounts' escapes (a space is \040). */
const unescape = (s) => s.replace(/\\([0-7]{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)));

/**
 * Foxhole's AppImage mounts in `mounts` (/proc/self/mounts): this user's, an AppImage's (in a .mount_… folder, a
 * fuse type named after its file), and Foxhole's (that name says so, or it's this AppImage's), other than `appDir`
 * (this one's own). Whether each is dead is found out apart (deadMounts).
 */
export function foxholeMounts(mounts, { uid = process.getuid?.(), appImage = process.env.APPIMAGE, appDir = process.env.APPDIR } = {}) {
  const own = appImage ? `fuse.${basename(appImage)}` : null;
  return mounts
    .split("\n")
    .map((line) => line.split(" ").map(unescape))
    .filter(([, dir, type, opts]) => dir && type?.startsWith("fuse.") && basename(dir).startsWith(".mount_") && dir !== appDir
      && opts?.split(",").includes(`user_id=${uid}`) && (/foxhole/i.test(type) || type === own))
    .map(([, dir, type]) => ({ dir, type }));
}

/** Whether a mount's server is gone: listing it says so. Asked of `ls`, a while at most: a server that's there but stuck can't hold Foxhole up. */
async function dead(dir) {
  try {
    await exec("ls", ["-A", dir], { env: { ...process.env, LC_ALL: "C" }, timeout: 3000, killSignal: "SIGKILL" });
    return false;
  } catch (err) {
    return /Transport endpoint is not connected/.test(err.stderr ?? "");
  }
}

/** Unmounts (lazily: a program may still hold one of its files) with the system's fusermount, 3 or 2. */
async function unmount(dir) {
  for (const prog of ["fusermount3", "fusermount"]) {
    try {
      await exec(prog, ["-u", "-z", dir], { timeout: 10_000 });
      return;
    } catch (err) {
      if (err.code !== "ENOENT") throw err;
    }
  }
  throw new Error("no fusermount");
}

/**
 * Takes away Foxhole's dead AppImage mounts, and their emptied folders: what a Foxhole killed (or one whose server
 * was) left. A mount whose server is there, another Foxhole's running, is left as it is. What it did goes to the log.
 */
export async function clearDeadMounts({ mounts = "/proc/self/mounts", say = log, ...opts } = {}) {
  if (process.platform !== "linux") return;
  let found;
  try {
    found = foxholeMounts(readFileSync(mounts, "utf8"), opts);
  } catch {
    return;
  }
  for (const { dir } of found) {
    if (!(await dead(dir))) continue;
    try {
      await unmount(dir);
      try {
        rmdirSync(dir);
      } catch {
        // not empty, or not ours to take: the folder stays
      }
      say(`took away a dead AppImage mount: ${dir}`);
    } catch (err) {
      say(`a dead AppImage mount stays (${dir}): ${err.message}`);
    }
  }
}
