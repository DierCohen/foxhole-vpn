#!/bin/bash
# cpu.sh NAME SECS: each process's share of one core in the container NAME, by half seconds (from /proc, inside it)
docker exec $1 node -e '
const fs = require("fs"); const hz = 100; let last = new Map(), t0 = performance.now();
const look = () => { const now = new Map(); for (const p of fs.readdirSync("/proc")) if (/^\d+$/.test(p)) try { const s = fs.readFileSync(`/proc/${p}/stat`, "latin1"); const f = s.slice(s.lastIndexOf(")") + 2).split(" "); const cmd = fs.readFileSync(`/proc/${p}/cmdline`, "latin1").split("\0").map((a) => a.split("/").pop()).filter((a) => a && !a.startsWith("--")).slice(0, 2).join(" "); now.set(p, [(+f[11] + +f[12]) * 1000 / hz, cmd]); } catch {} return now; };
last = look(); let n = 0; const T = setInterval(() => { const now = look(), t = performance.now(), dt = t - t0; t0 = t; const by = {}; for (const [p, [ms, cmd]] of now) { const d = ms - (last.get(p)?.[0] ?? 0); if (d > 0) by[cmd] = (by[cmd] ?? 0) + d; } last = now;
  console.log(new Date().toISOString().slice(17, 21), Object.entries(by).map(([c, ms]) => [c, Math.round(ms / dt * 100)]).filter(([, x]) => x >= 5).sort((a, b) => b[1] - a[1]).map(([c, x]) => `${c} ${x}%`).join(", ")); if (++n >= Number(process.argv[1]) * 2) { clearInterval(T); } }, 500);' $2
