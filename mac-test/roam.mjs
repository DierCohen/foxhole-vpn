// Whole-system mode with the network cut for a while: Foxhole's own proxy, helper, DNS relay and tun2socks, all the real
// ones; only the VPN's server and the sites are inet.mjs's. Programs go on opening sites all along. When does everything
// work again, from the moment there's a network?
// node roam.mjs DIST same|other|link SECONDS (link.mjs)   ROAM: a roam.js to ask addresses of; KS=1: with the kill switch;
// WATCH: how many seconds to look on; STRICT=1: the fix's own promises too
import { spawn } from "node:child_process"; import dgram from "node:dgram"; import net from "node:net"; import { fileURLToPath } from "node:url";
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

// Programs: each 300 ms a new site, one looked up again and again, one by its address, and a direct one; an open connection
// that asks something every second; and a call, a datagram each 100 ms
const gets = []; let n = 0, on = true, around = null;
const get = async (what, url) => { const g = { what, url, t: performance.now() }; gets.push(g); const c = exec("curl", ["-4", "-s", "-v", "-w", "%{stderr}TIMES lookup %{time_namelookup} connect %{time_connect} all %{time_total}\n", "-m", "30", url]); c.child.stderr.on("data", (d) => (g.log = (g.log ?? "") + d)); const r = await c.catch(() => null); g.end = performance.now(); const page = r?.stdout.trim(); g.by = page?.length > 99 ? { s: "straight", v: "vpn" }[page[0]] : page; if (g.by === "straight" && what !== "direct" && !around) (around = {}), (around = { t: g.end, table: await routes(), tun: await out("ifconfig", "utun123"), get: await out("route", "-n", "get", "198.51.100.9") }); g.ok = g.by === "vpn" || (what === "direct" && g.by === "straight"); };
const load = (async () => { while (on) { get("new", `http://n${++n}.example/`); get("same", "http://mail.example/"); get("address", `http://198.51.100.${2 + (n % 190)}/`); get("direct", "http://direct.example/big"); /* more than what's sent before a first answer to it: one cut off midway shows */ await sleep(300); } })();
const app = net.connect(80, "198.51.100.9"); let appClosed = 0; const heard = [], said = [];
app.on("error", () => {}).on("close", () => (appClosed = performance.now())).on("data", () => heard.push(performance.now()));
const talk = setInterval(() => app.destroyed || app.write("GET / HTTP/1.1\r\nHost: chat.example\r\n\r\n"), 1000);
const call = dgram.createSocket("udp4").on("message", () => said.push(performance.now())).on("error", () => {});
const speak = setInterval(() => call.send("x", 3478, "198.51.100.9", () => {}), 100);
// What the system does about it, every 100 ms, told as it changes; and how many connections there are
const seen = [], toProxy = new RegExp(`127\\.0\\.0\\.1[.:]${proxy.port}\\s+127\\.0\\.0\\.1[.:]\\d+\\s`); let last = "", most = 0, look = true; // open connections to Foxhole's proxy, its end of each
const sampler = (async () => { for (let i = 0; look; i++) { const [table, from, tun, t2s] = await Promise.all([routes(), addressTo(VPN), MAC ? out("ifconfig", "utun123") : "", MAC ? out("pgrep", "-f", "tun2socks --device") : ""]), now = `${MAC ? `tunnel ${/<([^>]*)>/.exec(tun)?.[1] ?? "GONE"}, tun2socks ${t2s.trim() ? "runs" : "GONE"}, its halves ${["0/1", "128.0/1"].map((x) => { const g = new RegExp(`^${x.replace(".", "\\.")}\\s+(\\S+)`, "m").exec(table)?.[1]; return g === "198.18.0.1" || /^link/.test(g ?? "") ? "in" : g ? `${x} AROUND by ${g}` : `${x} GONE`; }).join(" ")}; ` : ""}default ${uplink(table) ?? "none"}, ${DEV} ${here() ?? "no address"}, routes around the tunnel: server ${has(table, VPN) ? "in" : "gone"}, direct site ${has(table, DIRECT) ? "in" : "gone"}; to the server from ${from}`; if (now !== last) seen.push([performance.now(), (last = now)]);
  if (i % 5 === 0) most = Math.max(most, (MAC ? await out("netstat", "-an", "-p", "tcp") : await out("ss", "-tan")).split("\n").filter((l) => /ESTAB/.test(l) && toProxy.test(l)).length); await sleep(100); } })();
const mon = MAC ? monitor() : null; await sleep(3000);
const usual = gets.filter((g) => g.end).map((g) => g.end - g.t).sort((a, b) => a - b), median = usual[Math.floor(usual.length / 2)];
const before = here(), lost = performance.now();
await link[kind][0](); await sleep(Math.max(0, Number(gap) * 1000 - (performance.now() - lost)));
const asked = performance.now(); await link[kind][1]();
if (!(await backAgain())) check(false, "a network again", `none after 30 s\n${await routes()}`);
up = performance.now(); const back = here();
if (MAC) spawn(fileURLToPath(new URL("keep-runner.sh", import.meta.url)), ["again"], { stdio: "ignore" });
await sleep(WATCH * 1000); on = false; look = false; clearInterval(talk); clearInterval(speak); await load; await sampler; const over = performance.now();

const late = gets.filter((g) => g.t > up && g.t < over - 2000), rows = {};
for (const k of ["new", "same", "address", "direct"]) {
  const x = late.filter((g) => g.what === k), slow = x.filter((g) => !g.end || !g.ok || g.end - g.t > 1500);
  rows[k] = { first: Math.min(...x.filter((g) => g.ok).map((g) => g.end)), clear: slow.length ? Math.max(...slow.map((g) => g.end ?? Infinity)) : up, failed: x.filter((g) => g.end && !g.ok).length, of: x.length };
}
if (process.env.WHY) { // each slow one, and what the build with time stamps noted (why.py)
  const { readFileSync } = await import("node:fs"), wall = Date.now() - performance.now(), at = (ms) => `${((ms - wall - up) / 1000).toFixed(2).padStart(7)} s`;
  console.log("-- slow ones"); for (const g of gets.filter((g) => (g.end ?? Infinity) > up && (g.end ?? Infinity) - g.t > 1000)) console.log(`  ${sec(g.t).padStart(7)}  ${g.what.padEnd(7)} ${(/http:..([^/]+)/.exec(g.url)?.[1] ?? "").padEnd(16)} done ${sec(g.end).padStart(6)}  ${/TIMES (.*)/.exec(g.log ?? "")?.[1] ?? "-"}`);
  console.log("-- lookups"); for (const l of readFileSync("/tmp/fx-why.log", "utf8").split("\n")) { const [, ms, pid, what] = /^(\d+) (\d+) (.*)/.exec(l) ?? []; const t = (Number(ms) - wall - up) / 1000; if (what && t > -((up - lost) / 1000) - 1.5 && t < 12) console.log(`  ${at(Number(ms))}  ${pid === String(process.pid) ? "app  " : "relay"} ${what}`); }
}
// a Mac may lose its address once more by itself, some 10 s after its interface comes up: "again", the last way back
const rerouted = events.find(([, e]) => e === "restored")?.[0], again = events.findLast(([, e]) => e === "restored")?.[0], clear = Math.max(...["new", "same", "address"].map((k) => rows[k].clear));
const straight = gets.filter((g) => g.what !== "direct" && g.by === "straight"), waiting = gets.filter((g) => !g.end && g.t < over - 2000), callBack = said.find((t) => t > up + 100 && t > lost + 1000);
console.log(`net ${kind} ${gap}s${KS ? " ks" : ""} | rerouted ${sec(rerouted)} | new site first ${sec(rows.new.first)} | all usual ${sec(clear)} | direct first ${sec(rows.direct.first)}, usual ${sec(rows.direct.clear)} | call ${sec(callBack)} | open connection ${appClosed > lost ? `closed ${sec(appClosed)}` : heard.some((t) => t > up) ? `went on ${sec(heard.find((t) => t > up))}` : "hanging"} | open at the proxy at most ${most} | waiting at the end ${waiting.length}`);
console.log(`  a site opened in ${Math.round(median)} ms before; the network was asked back ${((asked - lost) / 1000).toFixed(1)} s after it went, there ${((up - asked) / 1000).toFixed(1)} s later; ${DEV}: ${before}, then ${back}`);
for (const k in rows) console.log(`  ${k.padEnd(7)} first ${sec(rows[k].first).padStart(7)}  usual ${sec(rows[k].clear).padStart(7)}  failed ${rows[k].failed} of ${rows[k].of}${k === "direct" ? `, around the VPN ${late.filter((g) => g.what === k && g.by === "straight").length}` : ""}`);
for (const [t, what] of seen) console.log(`  ${sec(t).padStart(7)}  ${what}`);
for (const [t, e, d] of events) console.log(`  ${sec(t).padStart(7)}  ${e}: ${d}`);
console.log(logLines.filter((l) => /network: changed/.test(l)).map((l) => `  log ${l}`).join("\n") || "  log -");
check(!straight.length, "nothing went around the VPN but the direct site", straight.length ? `${straight.length}: ${straight.slice(0, 4).map((g) => `${g.what} ${sec(g.t)}`).join(", ")}` : "");
if (MAC) check(!seen.some(([, w]) => /AROUND|GONE/.test(w)), "the tunnel keeps both halves of the internet, all along");
check(rerouted && Number.isFinite(rows.new.first) && Number.isFinite(clear), "it all works again");
if (process.env.STRICT) { // the fix's own promises
  check(clear - again < 6000 && rows.new.first - rerouted < 5000, "soon after the way's back", `new site ${((rows.new.first - rerouted) / 1000).toFixed(1)} s, all ${((clear - again) / 1000).toFixed(1)} s after${again === rerouted ? "" : " the second time"}`);
  check(callBack && callBack - rerouted < 3000, "the call too");
  check(kind === "other" || back !== before ? appClosed > lost && appClosed - rerouted < 1500 : heard.some((t) => t > up), kind === "other" ? "a program's open connection is closed: its address was left" : "a program's open connection goes on");
  check(!waiting.length && most < 400, "nothing left hanging, and no loop", waiting.slice(0, 6).map((g) => `${g.what} asked ${sec(g.t)}`).join(", "));
}
if (mon) { mon.stop(); const at = (t) => sec(t).padStart(7), m = await mon.lines(at, (x) => x.t > lost - 300 && x.t < up + 4000 && !/HOST/.test(x.flags) || /utun123/.test(x.addrs) && !/HOST/.test(x.flags)); console.log(`-- routes (not single hosts') as they changed: ${m.length}\n${m.slice(0, 90).join("\n")}`); }
if (around) console.log(`-- the first that went around the VPN, ${sec(around.t)}\n${around.table}\n${around.tun}\n${around.get}`);
for (const g of waiting.slice(0, 4)) console.log(`-- waiting still: ${g.what} asked ${sec(g.t)}\n${(g.log ?? "nothing said").trim().split("\n").slice(0, 12).map((l) => `  | ${l.trim()}`).join("\n")}`);
app.destroy(); call.close(); await s.stop(); await proxy.close();
if (MAC) { const left = (await routes()).split("\n").filter((l) => /^(0\/1|128\.0\/1|203\.0\.113\.\S+|10|10\/8|172\.16\/12|100\.64\/10)\s/.test(l)), dns = (await out("networksetup", "-getdnsservers", SERVICE)).trim(), tun = await out("ifconfig", "utun123"); check(!left.length && dns !== "127.0.0.1" && !tun, "stopped: its routes, DNS and tunnel are gone", [...left, `DNS: ${dns}`, tun && "utun123's there"].filter(Boolean).join(" | ")); }
if (bad && MAC) console.log(`-- Foxhole's log\n${logLines.slice(-45).map((l) => `  | ${l.slice(0, 220)}`).join("\n")}`);
process.exit(bad ? 1 : 0);
