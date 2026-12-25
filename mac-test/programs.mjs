// The programs, for roam.mjs: each 300 ms a new site, one looked up again and again, one by its address and a direct one
// are opened, each by a connection of its own and the system's own lookup, as a program would. All in one process, which
// takes far less of the Mac than a curl each. They hang up first, and on Linux
// each has a port no other had: tun2socks takes no new connection between the same two ports for a minute after it closed one,
// and Linux soon picks a port again (macOS takes them in turn). Each is told as it goes, with the computer's clock: asked, found, connected, over.
import http from "node:http"; import { monitorEventLoopDelay } from "node:perf_hooks";
const clock = () => performance.timeOrigin + performance.now(), tell = (m) => process.connected && process.send(m, () => {}); let id = 0, n = 0;
function get(what, url) {
  const g = id++, u = new URL(url); let done = false; tell({ g, what, url, t: clock() });
  const over = (by, note = "") => { if (done) return; done = true; clearTimeout(late); req.destroy(); tell({ g, end: clock(), by, note }); };
  const req = http.get({ host: u.hostname, path: u.pathname, family: 4, agent: false, ...(process.platform === "linux" ? { localPort: 10_001 + g } : {}), headers: { connection: "keep-alive" } }, (res) => { let size = 0, first = ""; res.on("data", (d) => { first ||= d.toString("latin1", 0, 9).trim(); size += d.length; }).on("end", () => over(size > 99 ? { s: "straight", v: "vpn" }[first[0]] : first)).on("error", (e) => over(null, `cut short: ${e.code ?? e.message}`)); });
  req.on("error", (e) => over(null, e.code ?? e.message)).on("socket", (s) => s.on("lookup", (e, a) => tell({ g, found: clock(), address: e?.code ?? a })).on("connect", () => tell({ g, connected: clock(), from: s.localAddress })));
  const late = setTimeout(() => over(null, "nothing in 30 s"), 30_000);
}
const load = setInterval(() => { get("new", `http://n${++n}.example/`); get("same", "http://mail.example/"); get("address", `http://198.51.100.${2 + (n % 190)}/`); get("direct", "http://direct.example/big"); }, 300);
const still = monitorEventLoopDelay({ resolution: 10 }); still.enable(); setInterval(() => { const ms = Math.round(still.max / 1e6); if (ms > 100) tell({ still: ms, t: clock() }); still.reset(); }, 500).unref();
process.on("message", (m) => { if (m === "stop") { clearInterval(load); tell({ stopped: true }); } }).on("disconnect", () => process.exit(0));
