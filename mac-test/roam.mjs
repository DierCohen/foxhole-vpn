// Whole-system mode with the network cut for a while: Foxhole's own proxy, helper, DNS relay and tun2socks, all the real
// ones; only the VPN's server and the sites are inet.mjs's. Programs go on opening sites all along. When does everything
// work again, from the moment there's a network?
// node roam.mjs DIST same|other|link SECONDS (link.mjs)   ROAM: a roam.js to ask addresses of; KS=1: with the kill switch;
// WATCH: how many seconds to look on; STRICT=1: the fix's own promises too
import { fork, spawn } from "node:child_process"; import { readFileSync } from "node:fs"; import os from "node:os"; import { monitorEventLoopDelay } from "node:perf_hooks"; import dgram from "node:dgram"; import net from "node:net"; import { fileURLToPath } from "node:url";
import { monitor } from "./monitor.mjs"; import { DEV, MAC, SERVICE, backAgain, exec, has, here, link, out, routes, sleep, uplink } from "./link.mjs";
const [dist, kind, gap] = process.argv.slice(2), { ROAM } = process.env, KS = process.env.KS === "1", WATCH = Number(process.env.WATCH ?? 17);
const VPN = "203.0.113.1", DIRECT = "203.0.113.77";
const { GlobalSession, directPriv, ensureTun2socks } = await import(`${dist}/global.js`), { helperFor } = await import(`${dist}/helper.js`);
const { startProxy, onProxyWarning } = await import(`${dist}/proxy.js`), { useSplit } = await import(`${dist}/split.js`), { logLines } = await import(`${dist}/log.js`);
const { addressTo } = await import(ROAM);
onProxyWarning(() => {});
const conn = { server: { hostname: "one.one.one.one", at: VPN, port: 443 }, passInHand: { token: "pass" }, currentPass: async () => ({ token: "pass", notBefore: 0, expires: 2 ** 31 }) };
useSplit(() => ({ default: "vpn", rules: [{ match: "direct.example", via: "direct" }] }));
const proxy = await startProxy(conn, "127.0.0.1", 0);
const h = process.getuid() === 0 ? { priv: directPriv(true), tun2socksPath: await ensureTun2socks() } : await helperFor("", () => ensureTun2socks());
const s = new GlobalSession({ ...h, server: conn.server, proxyHost: "127.0.0.1", proxyPort: proxy.port, force: false, killSwitch: KS });
let up = 0, bad = 0; const events = []; s.onNetworkChange((e, d) => events.push([performance.now(), e, d]));
const check = (ok, what, more = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${more ? `  ${more}` : ""}`); };
const sec = (t) => (Number.isFinite(t) ? `${((t - up) / 1000).toFixed(1)} s` : "never");
await s.start(); const exit = await s.verifyExitIp();
if (exit !== "203.0.113.9") { console.log(`FAIL not up: ${exit}\n${logLines.slice(-20).join("\n")}\n${await routes()}`); await s.stop(); process.exit(1); }

// Programs (programs.mjs), an open connection that asks something every second, and a call, a datagram each 100 ms
const gets = []; let around = null; const here0 = (clock) => clock - performance.timeOrigin; // their clock, as this process has it
const programs = fork(fileURLToPath(new URL("programs.mjs", import.meta.url)), { execArgv: [], env: { ...process.env, UV_THREADPOOL_SIZE: "256" } }); let stopped; const quiet = new Promise((r) => (stopped = r));
const still = []; programs.on("message", (m) => { if (m.stopped) return stopped(); if (m.still) return still.push([here0(m.t), `the programs stood still for ${m.still} ms`]); const g = (gets[m.g] ??= {}); for (const k of ["t", "found", "connected", "end"]) if (m[k]) m[k] = here0(m[k]); Object.assign(g, m); if (!m.end) return; g.ok = g.by === "vpn" || (g.what === "direct" && g.by === "straight");
  if (g.by === "straight" && g.what !== "direct" && !around) around = { t: g.end }, void (async () => Object.assign(around, { table: await routes(), tun: await out("ifconfig", "utun123"), get: await out("route", "-n", "get", "198.51.100.9") }))(); });
const APP = "198.51.100.250", app = net.connect(80, APP); let appClosed = 0; const heard = [], said = [];
app.on("error", () => {}).on("close", () => (appClosed = performance.now())).on("data", () => heard.push(performance.now()));
const talk = setInterval(() => app.destroyed || app.write("GET / HTTP/1.1\r\nHost: chat.example\r\n\r\n"), 1000);
const call = dgram.createSocket("udp4").on("message", () => said.push(performance.now())).on("error", () => {});
const speak = setInterval(() => call.send("x", 3478, "198.51.100.9", () => {}), 100);
// What the system does about it, every 100 ms, told as it changes; and how many connections there are
const seen = [], toProxy = new RegExp(`127\\.0\\.0\\.1[.:]${proxy.port}\\s+127\\.0\\.0\\.1[.:]\\d+\\s`); let last = "", most = 0, look = true; // open connections to Foxhole's proxy, its end of each
const tops = [], ways = []; let way; // the busiest processes each 2 s or so; and the address connections to the VPN's server leave from, as Foxhole asks it (routed()), as it changes
const wayEye = setInterval(async () => { const a = await addressTo(VPN); if (a !== way) ways.push([performance.now(), `to the VPN's server from ${(way = a)}`]); }, 40);
const sampler = (async () => { let tun = "", t2s = ""; for (let i = 0; look; i++) { if (i % 5 === 0) [tun, t2s] = await Promise.all([MAC ? out("ifconfig", "utun123") : "", MAC ? out("pgrep", "-f", "tun2socks --device") : ""]); const [table, from] = await Promise.all([routes(), addressTo(VPN)]), now = `${MAC ? `tunnel ${/<([^>]*)>/.exec(tun)?.[1] ?? "GONE"}, tun2socks ${t2s.trim() ? "runs" : "GONE"}, its halves ${["0/1", "128.0/1"].map((x) => { const g = new RegExp(`^${x.replace(".", "\\.")}\\s+(\\S+)`, "m").exec(table)?.[1]; return g === "198.18.0.1" || /^link/.test(g ?? "") ? "in" : g ? `${x} AROUND by ${g}` : `${x} GONE`; }).join(" ")}; ` : ""}default ${uplink(table) ?? "none"}, ${DEV} ${here() ?? "no address"}, routes around the tunnel: server ${has(table, VPN) ? "in" : "gone"}, direct site ${has(table, DIRECT) ? "in" : "gone"}; to the server from ${from}`; if (now !== last) seen.push([performance.now(), (last = now)]);
  if (MAC && i % 10 === 9) tops.push([performance.now(), `the busiest: ${(await out("ps", "-Aro", "pcpu=,comm=")).split("\n").slice(0, 6).map((l) => l.trim().replace(/ \S*\/([^/]+)$/, "% $1")).join(", ")}`]);
  if (i % 5 === 0) most = Math.max(most, (MAC ? await out("netstat", "-an", "-p", "tcp") : await out("ss", "-tan")).split("\n").filter((l) => /ESTAB/.test(l) && toProxy.test(l)).length); await sleep(200); } })();
const work = [], lag = monitorEventLoopDelay({ resolution: 10 }); lag.enable(); let cpus = os.cpus();
const busy = setInterval(() => { const now = os.cpus(), sum = (k) => now.reduce((n, c, i) => n + c.times[k] - cpus[i].times[k], 0), idle = sum("idle"), all = idle + sum("user") + sum("sys") + sum("nice") + sum("irq"); work.push([performance.now(), Math.round((1 - idle / all) * 100), Math.round(lag.max / 1e6)]); cpus = now; lag.reset(); }, 1000);
const mon = MAC ? monitor() : null; await sleep(3000);
const usual = gets.filter((g) => g.end).map((g) => g.end - g.t).sort((a, b) => a - b), median = usual[Math.floor(usual.length / 2)];
const before = here(), lost = performance.now(); let cut = 0; const eye = setInterval(() => here() || (cut ||= performance.now()), 20); // when it really went: the command takes a while
await link[kind][0](); clearInterval(eye); cut ||= performance.now(); await sleep(Math.max(0, Number(gap) * 1000 - (performance.now() - lost)));
const top = MAC ? (await out("ps", "-Aro", "pcpu=,comm=")).split("\n").slice(0, 7).map((l) => l.trim().replace(/ \S*\/([^/]+)$/, "% $1")).join(", ") : "";
const asked = performance.now(); await link[kind][1]();
if (!(await backAgain())) check(false, "a network again", `none after 30 s\n${await routes()}`);
up = performance.now(); const back = here();
if (MAC) spawn(fileURLToPath(new URL("keep-runner.sh", import.meta.url)), ["again"], { stdio: "ignore" });
await sleep(WATCH * 1000); look = false; clearInterval(wayEye); clearInterval(talk); clearInterval(speak); clearInterval(busy); programs.send("stop"); await Promise.race([quiet, sleep(3000)]); await sampler; const over = performance.now();

const late = gets.filter((g) => g.t > up && g.t < over - 2000), rows = {};
for (const k of ["new", "same", "address", "direct"]) {
  const x = late.filter((g) => g.what === k), slow = x.filter((g) => !g.end || !g.ok || g.end - g.t > 1500);
  rows[k] = { first: Math.min(...x.filter((g) => g.ok).map((g) => g.end)), clear: slow.length ? Math.max(...slow.map((g) => g.end ?? Infinity)) : up, failed: x.filter((g) => g.end && !g.ok).length, of: x.length };
}
if (process.env.WHY) { // what the build with time stamps noted (why.py)
  const wall = Date.now() - performance.now(), at = (ms) => `${((ms - wall - up) / 1000).toFixed(2).padStart(7)} s`;
  console.log("-- lookups"); for (const l of readFileSync("/tmp/fx-why.log", "utf8").split("\n")) { const [, ms, pid, what] = /^(\d+) (\d+) (.*)/.exec(l) ?? []; const t = (Number(ms) - wall - up) / 1000; if (what && t > -((up - lost) / 1000) - 1.5 && t < 12) console.log(`  ${at(Number(ms))}  ${pid === String(process.pid) ? "app  " : "relay"} ${what}`); }
}
// a Mac may lose its address once more by itself, some 10 s after its interface comes up: "again", the last way back
const rerouted = kind === "none" ? up : events.find(([, e]) => e === "restored")?.[0], again = kind === "none" ? up : events.findLast(([, e]) => e === "restored")?.[0], clear = Math.max(...["new", "same", "address"].map((k) => rows[k].clear));
const straight = gets.filter((g) => g.what !== "direct" && g.by === "straight"), open = gets.filter((g) => !g.end && g.t < over - 2000), waiting = open.filter((g) => g.t > cut), flying = gets.filter((g) => g.t <= cut && !(g.end < cut)), callBack = said.find((t) => t > up + 100 && t > lost + 1000);
console.log(`net ${kind} ${gap}s${KS ? " ks" : ""} | rerouted ${sec(rerouted)} | new site first ${sec(rows.new.first)} | all usual ${sec(clear)} | direct first ${sec(rows.direct.first)}, usual ${sec(rows.direct.clear)} | call ${sec(callBack)} | open connection ${appClosed > lost ? `closed ${sec(appClosed)}` : heard.some((t) => t > up) ? `went on ${sec(heard.find((t) => t > up))}` : "hanging"} | open at the proxy at most ${most} | waiting at the end ${waiting.length}`);
console.log(`  a site opened in ${Math.round(median)} ms before; the network was asked back ${((asked - lost) / 1000).toFixed(1)} s after it went, there ${((up - asked) / 1000).toFixed(1)} s later; ${DEV}: ${before}, then ${back}`);
for (const k in rows) console.log(`  ${k.padEnd(7)} first ${sec(rows[k].first).padStart(7)}  usual ${sec(rows[k].clear).padStart(7)}  failed ${rows[k].failed} of ${rows[k].of}${k === "direct" ? `, around the VPN ${late.filter((g) => g.what === k && g.by === "straight").length}` : ""}`);
for (const [t, what] of seen) console.log(`  ${sec(t).padStart(7)}  ${what}`);
for (const [t, e, d] of events) console.log(`  ${sec(t).padStart(7)}  ${e}: ${d}`);
const inet = readFileSync(`${process.env.STANDIN}/inet.log`, "utf8").split("\n").map((l) => /^(\d+) (.*)/.exec(l)).filter(Boolean).map(([, ms, what]) => [here0(Number(ms)), what]);
const its = inet.findLast(([, w]) => w.endsWith(` to ${APP}:80`))?.[1].split(" ")[1], farEnd = its && inet.find(([, w]) => new RegExp(`^tunnel ${its} (lost|over)`).test(w));
console.log(`  under way as the network went: ${flying.length}, still waiting: ${flying.filter((g) => !g.end).length}${flying.map((g) => ` ${g.what}${g.end ? "" : " (waiting)"}`).join(",")}; the stand-in's end of the open connection: ${farEnd ? `${farEnd[1]} at ${sec(farEnd[0])}` : "open"}; the stand-in's ends lost while away: ${inet.filter(([t, w]) => /lost/.test(w) && t > lost && t < up).length}`);
console.log(`  busy (all processors, and this process's longest stop): ${work.filter(([t]) => t > lost - 2000).map(([t, b, l]) => `${((t - up) / 1000).toFixed(0)} s ${b}% ${l} ms`).join(", ")}`);
// How many connections tun2socks took each second, and those to the VPN's own server: Foxhole's, come back round
const round = new Map(); for (const l of logLines) { const m = /^(\d\d:\d\d:\d\d) .*\[TCP\] \S+ <-> ([\d.]+):/.exec(l); if (m) { const c = round.get(m[1]) ?? [0, 0]; c[0]++; if (m[2] === VPN) c[1]++; round.set(m[1], c); } }
if (top) console.log(`  the busiest while it's away: ${top}`);
console.log(`  connections in the tunnel by second (and those to the VPN's own server): ${[...round].map(([t, [n, own]]) => `${t.slice(3)} ${n}${own ? ` (${own})` : ""}`).join(", ")}`);
console.log(logLines.filter((l) => /network: changed/.test(l)).map((l) => `  log ${l}`).join("\n") || "  log -");
check(!straight.length, "nothing went around the VPN but the direct site", straight.length ? `${straight.length}: ${straight.slice(0, 4).map((g) => `${g.what} ${sec(g.t)}`).join(", ")}` : "");
if (MAC) check(!seen.some(([, w]) => /AROUND|GONE/.test(w)), "the tunnel keeps both halves of the internet, all along");
check(rerouted && Number.isFinite(rows.new.first) && Number.isFinite(clear), "it all works again");
if (process.env.STRICT) { // the fix's own promises
  check(clear - again < 6000 && rows.new.first - rerouted < 5000, "soon after the way's back", `new site ${((rows.new.first - rerouted) / 1000).toFixed(1)} s, all ${((clear - again) / 1000).toFixed(1)} s after${again === rerouted ? "" : " the second time"}`);
  check(callBack && callBack - rerouted < 3000, "the call too");
  const own = [...round.values()].reduce((n, c) => n + c[1], 0); check(own <= 20, "offline, Foxhole's own connections to the VPN's server don't come back round", `${own}`);
  if (kind === "other" || back !== before) check(appClosed > lost && appClosed - rerouted < 1500, "a program's open connection is closed: its address was left");
  else { // Foxhole leaves it alone; but in the gap before the reroute its next packet is refused by the tunnel, or this Mac's own stand-in loses its end
    const before2 = appClosed > lost && (appClosed < rerouted || farEnd?.[0] < appClosed); check(heard.some((t) => t > up) || before2, "Foxhole leaves a program's open connection alone", before2 ? `closed at ${sec(appClosed)}: ${farEnd?.[0] < appClosed ? "the stand-in's end was lost first" : "its packet came before the way was back"}` : ""); }
  check(!waiting.length && most < 400, "nothing left hanging, and no loop", waiting.slice(0, 6).map((g) => `${g.what} asked ${sec(g.t)}`).join(", "));
}
if (mon) { mon.stop(); const at = (t) => sec(t).padStart(7), m = await mon.lines(at, (x) => x.t > lost - 300 && x.t < up + 4000 && !/HOST/.test(x.flags) || /utun123/.test(x.addrs) && !/HOST/.test(x.flags)); console.log(`-- routes (not single hosts') as they changed: ${m.length}\n${m.slice(0, 90).join("\n")}`); }
if (around) console.log(`-- the first that went around the VPN, ${sec(around.t)}\n${around.table}\n${around.tun}\n${around.get}`);
const step = (g) => `${g.found ? `found after ${Math.round(g.found - g.t)} ms (${g.address}), ` : g.address === undefined && !/\d+\.\d+\.\d+\.\d+/.test(g.url) ? "not found yet, " : ""}${g.connected ? `connected after ${Math.round(g.connected - g.t)} from ${g.from}, ` : "not connected, "}${g.end ? `over after ${Math.round(g.end - g.t)}${g.note ? `: ${g.note}` : ""}` : "still waiting"}`;
const slow = gets.filter((g) => g.t > lost && (g.end ?? Infinity) > up + 200 && (g.end ?? Infinity) - g.t > 1500 || g.end && !g.ok && g.t > up); if (slow.length) console.log(`-- slow or failed: ${slow.length}`);
for (const g of [...slow.slice(0, 24), ...slow.slice(24).slice(-24)]) console.log(`  ${sec(g.t).padStart(7)}  ${g.what.padEnd(7)} ${new URL(g.url).hostname.padEnd(15)} ${step(g)}`);
// Slow again long after it all worked: whose doing? The direct site's go straight to the stand-in, Foxhole not in between
const hiccup = gets.filter((g) => again && g.t > again + 2500 && g.t < over - 2000 && !((g.end ?? Infinity) - g.t < 1000));
if (hiccup.length) {
  const long = (g) => (g.end ?? over) - g.t, worst = hiccup.reduce((x, y) => (long(y) > long(x) ? y : x)), a = worst.t - 1800, b = Math.min(a + 7000, over), day = (t) => new Date(performance.timeOrigin + t).toTimeString().slice(0, 8);
  const its = [...gets.filter((g) => g.t).map((g) => [g.t, `asked: ${g.what.padEnd(7)} ${step(g)}`]), ...inet.map(([t, w]) => [t, `stand-in: ${w}`]), ...still, ...ways, ...tops, ...seen, ...events.map(([t, e, d]) => [t, `${e}: ${d}`]), ...work.map(([t, c, l]) => [t, `all processors ${c}% busy; Foxhole's process stood still for ${l} ms at most in the second before`])].filter(([t]) => t > a && t < b).sort((x, y) => x[0] - y[0]);
  console.log(`-- slow long after, ${sec(Math.min(...hiccup.map((g) => g.t)))} to ${sec(Math.max(...hiccup.map((g) => g.t)))}: ${hiccup.length}, the worst asked ${sec(worst.t)}. All around then (${its.length}):`); const lines = []; for (const [t, w] of its) { const l = lines.at(-1); if (l && l.w === w) l.n++; else lines.push({ t, w, n: 1 }); }
  for (const { t, w, n } of lines.slice(0, 400)) console.log(`  ${((t - up) / 1000).toFixed(2).padStart(7)} s  ${w}${n > 1 ? `, ${n} times` : ""}`);
  if (mon) console.log((await mon.lines((t) => `${((t - up) / 1000).toFixed(2)} s`, (x) => x.t > a && x.t < b)).slice(0, 80).join("\n"));
  console.log(logLines.filter((l) => l.slice(0, 8) >= day(a) && l.slice(0, 8) <= day(b)).slice(0, 90).map((l) => `  | ${l.slice(0, 160)}`).join("\n"));
}
if (!MAC && waiting.length) console.log(`-- sockets\n${await out("ss", "-tanpo", "state", "syn-sent")}\n${await out("ss", "-tano", "dst", "198.51.100.96")}\n${await out("ip", "route", "get", "198.51.100.96")}`);
if (MAC && waiting.length) console.log(`-- pf\n${(await out("sudo", "-n", "pfctl", "-si")).split("\n").filter((l) => /current entries|inserts|removals|memory|limit|mismatch|insert/.test(l)).join("\n")}\n${await out("sudo", "-n", "pfctl", "-sm")}`);
programs.kill(); app.destroy(); call.close(); await s.stop(); await proxy.close();
if (MAC) { const left = (await routes()).split("\n").filter((l) => /^(0\/1|128\.0\/1|203\.0\.113\.\S+|10|10\/8|172\.16\/12|100\.64\/10)\s/.test(l)), dns = (await out("networksetup", "-getdnsservers", SERVICE)).trim(), tun = await out("ifconfig", "utun123"); check(!left.length && dns !== "127.0.0.1" && !tun, "stopped: its routes, DNS and tunnel are gone", [...left, `DNS: ${dns}`, tun && "utun123's there"].filter(Boolean).join(" | ")); }
if (bad && MAC) console.log(`-- Foxhole's log\n${logLines.slice(-45).map((l) => `  | ${l.slice(0, 220)}`).join("\n")}`);
process.exit(bad ? 1 : 0);
