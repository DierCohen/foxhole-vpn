// A development copy (electron .) takes the place of the Foxhole running, which only ever brought that one up (its
// single-instance lock): trying a change no longer needs it quit first, from a tray that may not be there. The one
// running is asked to quit as its tray's Quit does (SIGTERM: main.js puts whole-system mode back first, as 2.0.0
// does too), and this one starts once it's gone. A packaged copy still only brings up the one running (main.js).
// Linux, where /proc says whose the lock's process is; elsewhere a development copy brings the one running up, as before.
import { readFileSync, readlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";

/** The process holding Electron's single-instance lock in `userData` (its SingletonLock: host-pid), on this computer. */
export function lockHolder(userData, host = hostname()) {
  try {
    const m = /^(.*)-(\d+)$/.exec(readlinkSync(join(userData, "SingletonLock")));
    return m && m[1] === host ? Number(m[2]) : null;
  } catch {
    return null;
  }
}

/** Whether `pid` is one of Foxhole's (its command line, program or folder says so): a pid a lock left may be another's now. */
export function isFoxhole(pid) {
  const read = (file, link) => {
    try {
      return link ? readlinkSync(file) : readFileSync(file, "utf8");
    } catch {
      return "";
    }
  };
  return /foxhole/i.test([read(`/proc/${pid}/cmdline`), read(`/proc/${pid}/exe`, true), read(`/proc/${pid}/cwd`, true)].join("\n"));
}

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
};

/**
 * Asks the Foxhole holding the lock to quit, and waits `ms` at most for it to go. True once none holds it (or the
 * holder isn't a Foxhole: Electron's lock takes that as stale); false while one's still there, said in `say`.
 */
export async function takeOver(userData, { say = console.log, ms = 30_000 } = {}) {
  const pid = lockHolder(userData);
  if (!pid || pid === process.pid || !alive(pid) || !isFoxhole(pid)) return true;
  say(`Foxhole is running (pid ${pid}): asking it to quit, to start this copy instead.`);
  try {
    process.kill(pid, "SIGTERM");
  } catch (err) {
    say(`Couldn't ask it (${err.code}): quit it from its tray, or with Ctrl+Q in its window.`);
    return false;
  }
  for (const end = Date.now() + ms; Date.now() < end; ) {
    await new Promise((r) => setTimeout(r, 200));
    if (!alive(pid)) return true;
  }
  say("It's still running: quit it from its tray, or with Ctrl+Q in its window, then start this one again.");
  return false;
}
