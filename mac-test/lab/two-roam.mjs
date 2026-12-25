// node roam.mjs DIST [GAP s] [METRIC]: whole-system mode with Foxhole's own proxy on two-boot.sh's internet, moved to another
// network after GAP seconds with none, while programs go on opening sites. When does it all work again, from the moment
// the new network's up?
import net from "node:net"; import { execFile } from "node:child_process"; import { promisify } from "node:util"; import { writeFileSync, readFileSync } from "node:fs";
import { sh } from "./lib.mjs";
const [dist, gap = "5", metric = "600"] = process.argv.slice(2), run = promisify(execFile), T2S = "/usr/local/bin/tun2socks";
const { GlobalSession } = await import(`${dist}/global.js`), { helperFor, helperReady, installScript } = await import(`${dist}/helper.js`), { startProxy, onProxyWarning } = await import(`${dist}/proxy.js`);
onProxyWarning(() => {});
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
if (!(await helperReady())) { writeFileSync("/tmp/install.sh", installScript(1000, T2S)); sh("sudo -n /bench/root.sh"); }
const server = { hostname: "one.one.one.one", at: "1.1.1.1", port: 443 };
const conn = { server, passInHand: { token: "pass" }, currentPass: async () => ({ token: "pass", notBefore: 0, expires: 2 ** 31 }) };
if (process.env.DIRECT) (await import(`${dist}/split.js`)).useSplit(() => ({ default: "vpn", rules: [{ match: "direct.example", via: "direct" }] }));
const proxy = await startProxy(conn, "127.0.0.1", 0);
const s = new GlobalSession({ ...(await helperFor("", async () => T2S)), server, proxyHost: "127.0.0.1", proxyPort: proxy.port, force: false, killSwitch: process.env.KS === "1" });
let up = 0; const events = []; const at = () => (performance.now() - up) / 1000;
s.onNetworkChange((e, d) => events.push([e, performance.now(), d]));
await s.start(); const ip = await s.verifyExitIp(); if (ip !== "203.0.113.9") throw new Error(`not up: ${ip}`);
// programs: a new site every 300 ms, one looked up again and again, one by address, and a connection kept open
let n = 0, on = true; const gets = [];
const get = async (kind, url) => { const g = { kind, t: performance.now() }; gets.push(g); const r = await run("curl", ["-s", "-m", "30", "-w", " %{time_namelookup}", url]).catch(() => null); g.end = performance.now(); g.ok = !!r && r.stdout.startsWith(kind === "direct" && !g.vpnToo ? "straight" : "vpn"); if (kind === "direct" && r?.stdout.startsWith("vpn")) (g.ok = true), (g.held = true); g.straight = !!r && r.stdout.startsWith("straight"); };
const load = (async () => { while (on) { void get("new", `http://n${++n}.example/`); void get("same", "http://mail.example/"); void get("address", `http://9.9.${n % 250}.9/`); if (process.env.DIRECT) void get("direct", "http://direct.example/"); await sleep(300); } })();
const app = net.connect(80, "9.9.9.9"); let appClosed = 0, appLast = 0; app.on("error", () => {}); app.on("close", () => (appClosed = performance.now())); app.on("data", () => (appLast = performance.now()));
// a call: a datagram each 100 ms, and what comes back
const call = (await import("node:dgram")).createSocket("udp4"), said = []; call.on("message", () => said.push(performance.now())).on("error", () => {});
const speak = setInterval(() => call.send("x", 3478, "9.9.9.9", () => {}), 100);
const talk = setInterval(() => app.destroyed || app.write("GET / HTTP/1.1\r\nHost: chat.example\r\n\r\n"), 1000);
await sleep(3000);
const before = gets.filter((g) => g.end).map((g) => g.end - g.t); const usual = before.sort((a, b) => a - b)[Math.floor(before.length / 2)];
const NMC = !!process.env.NMCLI, BLIP = !!process.env.BLIP;
const lost = performance.now();
if (NMC) sh("nmcli device disconnect eth0"); // as a person does in their desktop's network menu
else if (BLIP) sh("sudo -n /usr/sbin/ip route del default dev eth0"); // only its default route goes: the pins stay
else sh("sudo -n /usr/sbin/ip addr flush dev eth0; sudo -n /usr/sbin/ip link set eth0 down"); /* its address gone too, as a network manager does */ await sleep(Number(gap) * 1000);
const heard = appLast;
if (NMC) console.log(sh(`nmcli connection up ${process.env.SAME ? "one" : "two"} 2>&1`).trim().slice(0, 160));
else if (BLIP) sh(`sudo -n /usr/sbin/ip route add default via 192.168.9.1 dev eth0 proto dhcp metric ${metric}`);
else if (process.env.SAME) sh(`sudo -n /usr/sbin/ip addr add 192.168.9.2/24 dev eth0; sudo -n /usr/sbin/ip link set eth0 up; sudo -n /usr/sbin/ip route add default via 192.168.9.1 dev eth0 proto dhcp metric ${metric}`); // the same network once more
else sh(`sudo -n /usr/local/bin/switch ${metric}`);
up = performance.now();
await sleep(Number(process.env.WATCH ?? 24) * 1000); on = false; clearInterval(talk); clearInterval(speak); await load;
const over = performance.now(), late = gets.filter((g) => g.t > up && g.t < over - 2000), by = (k) => late.filter((g) => g.kind === k);
const sec = (t) => (t === undefined || t === Infinity ? "never" : `${((t - up) / 1000).toFixed(1)} s`);
const row = (k) => { const x = by(k), firstOk = Math.min(...x.filter((g) => g.ok).map((g) => g.end)), slow = x.filter((g) => !g.end || !g.ok || g.end - g.t > 1500), lastSlow = slow.length ? Math.max(...slow.map((g) => g.end ?? Infinity)) : up; return { first: firstOk, clear: lastSlow, failed: x.filter((g) => g.end && !g.ok).length, of: x.length }; };
const out = { rerouted: events.filter(([e]) => e === "restored").map(([, t]) => (t - up) / 1000)[0], usualMs: Math.round(usual), straight: gets.filter((g) => g.straight && g.kind !== "direct").length, appTold: appClosed ? (appClosed - up) / 1000 : null };
for (const k of ["new", "same", "address"]) { const r = row(k); out[k] = { first: (r.first - up) / 1000, clear: (r.clear - up) / 1000, failed: r.failed, of: r.of }; }
console.log(JSON.stringify(out));
console.log(`rerouted ${sec(events.find(([e]) => e === "restored")?.[1])} after the network came up; a site opens in ${out.usualMs} ms before`);
if (process.env.DIRECT) { const d = by("direct"); out.direct = { first: (row("direct").first - up) / 1000, clear: (row("direct").clear - up) / 1000, failed: row("direct").failed, of: row("direct").of }; console.log(`  the direct site: straight ${d.filter((g) => g.ok && !g.held).length}, through the VPN meanwhile ${d.filter((g) => g.held).length}; straight again from ${sec(Math.min(...d.filter((g) => g.ok && !g.held).map((g) => g.t)))}`); }
{ const back = said.filter((t) => t > up)[0]; console.log(`  a call: ${said.length ? `heard till ${sec(Math.max(...said.filter((t) => t < up)))}, again from ${sec(back)}` : "nothing heard at all"}`); }
for (const [k, label] of [["new", "a new site by name "], ["same", "the same name again"], ["address", "by address         "], ...(process.env.DIRECT ? [["direct", "a direct site      "]] : [])]) console.log(`  ${label}: first opens after ${out[k].first.toFixed(1)} s; all at the usual speed after ${Number.isFinite(out[k].clear) ? out[k].clear.toFixed(1) + " s" : "more than the test"}; ${out[k].failed} of ${out[k].of} failed`);
console.log(`  a program's open connection: ${appClosed ? `told it's gone after ${sec(appClosed)}` : appLast > heard && appLast > up ? `went on, first heard again after ${sec(appLast - (Math.ceil((appLast - up) / 1000) - 1) * 1000)} or sooner` : `left hanging (${sec(performance.now())} and counting)`}`);
{ const away = gets.filter((g) => g.t > lost && g.t < up), unended = gets.filter((g) => !g.end && g.t < over - 2000); console.log(`  asked while it was away: ${away.length}, of which ${away.filter((g) => g.end && !g.ok).length} failed (${["new", "same", "address", "direct"].map((k) => `${k} ${away.filter((g) => g.kind === k && g.end && !g.ok).length}`).join(", ")}); still waiting at the end: ${unended.length} (${unended.map((g) => `${g.kind} asked ${((g.t - up) / 1000).toFixed(1)} s`).slice(0, 6).join(", ")})`); }
if (process.env.TIMES) console.log(`  the direct site, each request's ms: ${gets.filter((g) => g.kind === "direct" && g.t > up).map((g) => `${((g.t - up) / 1000).toFixed(1)}s:${Math.round(g.end - g.t)}${g.held ? "v" : ""}`).join(" ")}`);
if (process.env.SLOW) for (const g of gets.filter((g) => g.end > up && (g.end - g.t > 1500 || !g.ok))) console.log(`  slow: ${g.kind.padEnd(7)} asked ${((g.t - up) / 1000).toFixed(2)} s, ${g.ok ? "opened" : "FAILED"} ${((g.end - up) / 1000).toFixed(2)} s`);
if (process.env.V) { console.log(events.map(([e, t, d]) => `  ${sec(t)} ${e}: ${d}`).join("\n")); console.log(readFileSync("/tmp/inet.log", "utf8").split("\n").filter((l) => /tunnel/.test(l)).slice(-25).join("\n")); }
{ const seen = readFileSync("/tmp/inet.log", "utf8").split("\n").filter((l) => /^dns doh-vpn /.test(l)), names = new Map(); for (const l of seen) names.set(l, (names.get(l) ?? 0) + 1); const again = [...names].filter(([l, n]) => n > 2 && !/ip|cloudflare/.test(l)).sort((x, y) => y[1] - x[1]); console.log(`  lookups made: ${seen.length}, of ${names.size} names; asked more than an A and an AAAA: ${again.length} names, ${again.reduce((t, [, n]) => t + n - 2, 0)} lookups too many (${again.slice(0, 3).map(([l, n]) => `${l.split(" ")[2]} ${n}`).join(", ")})`); }
app.destroy(); call.close(); await s.stop(); await proxy.close(); process.exit(0);
