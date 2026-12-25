// What becomes of a Mac's routes, and who does it: every message of `route -n monitor`, with its time and its process
import { execFile, spawn } from "node:child_process"; import { createInterface } from "node:readline"; import { promisify } from "node:util";
const exec = promisify(execFile);
export function monitor() {
  const said = [], names = new Map(); let m = null;
  const p = spawn("route", ["-n", "monitor"], { stdio: ["ignore", "pipe", "ignore"] }); p.on("error", () => {});
  createInterface(p.stdout).on("line", (l) => {
    const r = /^(RTM_\w+): .*?(?:pid: (\d+))?(?:,.*?errno (\d+))?(?:, flags:<([^>]*)>)?\s*$/.exec(l);
    if (r) { m = { t: performance.now(), what: r[1], pid: r[2], errno: r[3], flags: r[4] ?? "", addrs: "" }; said.push(m); if (m.pid && m.pid !== "0" && !names.has(m.pid)) names.set(m.pid, exec("ps", ["-o", "ppid=,args=", "-p", m.pid]).then((x) => x.stdout.trim().slice(0, 90), () => "(gone)")); }
    else if (m && /^ \S/.test(l)) m.addrs += l;
  });
  return { stop: () => p.kill(), /** One line for each message `keep` lets through */ async lines(at, keep) { const out = []; for (const x of said.filter(keep)) out.push(`  ${at(x.t)}  ${x.what} ${x.addrs.trim()}  <${x.flags}>${x.errno && x.errno !== "0" ? ` errno ${x.errno}` : ""}  by ${x.pid && x.pid !== "0" ? `${x.pid} ${await names.get(x.pid)}` : "the kernel"}`); return out; } };
}
