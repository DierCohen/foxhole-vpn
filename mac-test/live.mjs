// Whole-system mode on a real Mac, without a VPN: socks.py stands in for Foxhole's proxy, all else is the real thing
// (the helper, sudo, tun2socks, route, networksetup, pf). node live.mjs DIST SCENARIO [ARG]
import { execFileSync, fork, spawn } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

const [dist, what, arg] = process.argv.slice(2);
const { GlobalSession, directPriv, ensureTun2socks } = await import(`${dist}/global.js`);
const { helperFor, helperReady } = await import(`${dist}/helper.js`);
const { parseRouteGet, serviceForDevice } = await import(`${dist}/global-darwin.js`);
const { logLines } = await import(`${dist}/log.js`);
const root = process.getuid() === 0;
const KS = process.env.KS === "1"; // with the kill switch
const SERVER = "104.16.249.249"; // in the VPN server's place: one of Cloudflare's, which has its DoH, its trace and ipify behind it
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const settle = (p) => p.then(() => null, (e) => e);
const sh = (c) => { try { return execFileSync("sh", ["-c", c], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch (e) { return e.stdout ?? ""; } };
const uplink = parseRouteGet(sh("route -n get default"));
const service = serviceForDevice(sh("networksetup -listnetworkserviceorder"), uplink.dev);

const seen = []; // what was asked of the stand-in
let port = Number(process.env.PORT);
if (what !== "child") {
  const p = spawn("python3", [fileURLToPath(new URL("socks.py", import.meta.url)), SERVER], { stdio: ["pipe", "pipe", "inherit"] });
  port = await new Promise((r) => { let first = true; createInterface(p.stdout).on("line", (l) => (first ? ((first = false), r(Number(l))) : seen.push(l))); });
}
const through = () => seen.some((x) => !x.startsWith("cloudflare-dns.com")); // more than DNS came through the tunnel
const make = async (o = {}, wrap = (p) => p) => {
  const h = root ? { priv: directPriv(true), tun2socksPath: await ensureTun2socks() } : await helperFor("", () => ensureTun2socks());
  if (!h) throw new Error("the helper didn't go in");
  return new GlobalSession({ tun2socksPath: h.tun2socksPath, priv: wrap(h.priv), server: { hostname: "one.one.one.one", at: SERVER }, proxyHost: "127.0.0.1", proxyPort: port, force: false, killSwitch: KS, ...o });
};

const kept = `${process.env.HOME}/.config/foxhole-vpn/dns-before.json`;
// the routes someone put in (S), not those macOS clones and drops by itself
const table = (fam) => sh(`netstat -rn -f ${fam}`).split("\n").map((l) => l.trim().split(/\s+/)).filter((f) => /^U\w*S/.test(f[2] ?? "")).map((f) => `${f[0]} ${f[1]} ${f[3]}`).sort().join("\n");
// pf's rules, with what's in a table in place of the name pf made up for it as it loaded them
const pf = () => sh("sudo -n pfctl -s info 2>/dev/null | sed -n 's/^\\(Status: [A-Za-z]*\\).*/\\1/p'; sudo -n pfctl -a com.apple/foxhole -s rules 2>/dev/null")
  .replace(/<(__automatic_\w+)>/g, (_, t) => `{ ${sh(`sudo -n pfctl -a com.apple/foxhole -t ${t} -T show 2>/dev/null`).split("\n").map((l) => l.trim()).filter(Boolean).sort().join(" ") || "UNREAD"} }`);
const state = () => [
  "== routes", table("inet"), "== IPv6 routes", table("inet6"), "== utun", sh("ifconfig utun123 2>/dev/null | grep -E 'flags|inet '"),
  "== DNS set", sh(`networksetup -getdnsservers "${service}"`), "== DNS in use", sh("scutil --dns | awk '/^resolver #1/{f=1} f&&/nameserver/{print} /^resolver #2/{exit}'"),
  "== DNS kept", existsSync(kept) ? readFileSync(kept, "utf8") : "none",
  "== pf", pf(),
  "== processes", sh("ps -axo args | grep -E '[t]un2socks --device|[f]oxhole-dns' | grep -v '^sudo' | cut -c1-40 | sort"),
].join("\n").replace(/[ \t]+$/gm, "");
const diff = (a, b) => { const A = a.split("\n"), B = b.split("\n"); return [...A.filter((l) => !B.includes(l)).map((l) => `  - ${l}`), ...B.filter((l) => !A.includes(l)).map((l) => `  + ${l}`)].join("\n"); };
let bad = 0;
// what there is to go by when the internet doesn't open, while the session's on
const diagnose = () => console.log(["", "-- asked of the stand-in", seen.slice(-12).join("  "), "-- Foxhole's log", logLines.slice(-25).join("\n"),
  "-- the way to 1.0.0.1", sh("route -n get 1.0.0.1 2>&1 | head -9"), "-- routes", sh("netstat -rn -f inet | head -34"), "-- utun123", sh("ifconfig utun123 2>&1"),
  "-- resolvers", sh("scutil --dns | head -16"), "-- port 53", sh("sudo -n lsof -nP -i :53 2>&1 | head -6"), "-- asked of the relay", sh("dig +time=4 +tries=1 @127.0.0.1 www.wikipedia.org A 2>&1 | grep -vE '^$' | head -12"),
  "-- through the stand-in itself", sh(`curl -sv -m 8 --socks5-hostname 127.0.0.1:${port} -o /dev/null http://www.cloudflare.com/cdn-cgi/trace 2>&1 | grep -vE '^[{}] ' | head -14`),
  "-- by address, through the tunnel", sh("curl -sv -m 8 -o /dev/null http://1.0.0.1/ 2>&1 | grep -vE '^[{}] ' | head -12"), "-- processes", sh("ps -axo user,args | grep -E '[t]un2socks|[f]oxhole-dns|[s]ocks.py' | cut -c1-150"), ""].join("\n"));
const check = (ok, name, more = "") => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${more ? `  ${more}` : ""}`); };
const first = what === "child" ? "" : state();
const pristine = async (name) => { let now = state(); for (let i = 0; i < 30 && now !== first; i++) { await sleep(100); now = state(); } check(now === first, name, now === first ? "" : `left:\n${diff(first, now)}`); };

if (what === "child") { const s = await make(); await s.start(); process.send("up"); await sleep(1e9); }

if (what === "time") {
  if (!root) await helperReady();
  await make(); // the helper in, tun2socks got
  await sleep(300);
  const t = performance.now();
  if (!root && !(await helperReady())) throw new Error("no helper");
  const s = await make();
  const { dns } = await s.start();
  const t1 = performance.now();
  seen.length = 0;
  const ip = await s.verifyExitIp();
  const t2 = performance.now();
  const pause = Number(arg ?? 50);
  await sleep(pause);
  const ok = !!ip && through();
  await s.stop();
  console.log(`routes ${(t1 - t).toFixed(0).padStart(5)}  verify ${(t2 - t1).toFixed(0).padStart(5)}  total ${(t2 - t).toFixed(0).padStart(5)}  stop ${(performance.now() - t2 - pause).toFixed(0).padStart(5)}  ${ok ? "ip ok" : "NO IP"}  ${dns.startsWith("tunnelled") ? "dns ok" : `DNS ${dns}`}`);
  if (!ok || !dns.startsWith("tunnelled")) bad++;
}

if (what === "dns") {
  // Which way the Mac's lookups go as it comes on: to the relay (lo0), or around it (the uplink, or into the tunnel).
  // ASK=1: another program looks a new name up every 40 ms meanwhile
  const asked = [], raw = [];
  const cap = spawn("sudo", ["-n", "tcpdump", "-i", "pktap,all", "-k", "I", "-n", "-l", "--immediate-mode", "-tt", "dst port 53"], { stdio: ["ignore", "pipe", "pipe"] });
  createInterface(cap.stdout).on("line", (l) => { raw.push(l); const m = l.match(/^(\d+\.\d+) \((\w+)[^)]*\) .*?\? (\S+)/); if (m) asked.push([m[1] * 1000, m[2], m[3]]); });
  await new Promise((r, j) => { createInterface(cap.stderr).on("line", (l) => /listening on/.test(l) && r()); cap.once("exit", (c) => j(new Error(`tcpdump: ${c}`))); });
  let set = 0, hup = 0;
  const s = await make({}, (priv) => ({ ...priv, run: async (argv, quiet) => { try { return await priv.run(argv, quiet); } finally { if (argv[1] === "-setdnsservers") set ||= Date.now(); if (argv[0] === "killall") hup ||= Date.now(); } } }));
  const other = process.env.ASK === "1" && spawn(process.execPath, ["-e", `const d=require("dns");let i=0;setInterval(()=>d.lookup("p"+i+++"-${Date.now()}.example.com",()=>{}),40)`], { env: { ...process.env, UV_THREADPOOL_SIZE: "64" }, stdio: "ignore" });
  if (other) await sleep(400);
  const t0 = Date.now();
  await s.start();
  const on = Date.now();
  const ip = await s.verifyExitIp();
  const told = Date.now();
  await sleep(1500);
  const end = Date.now();
  if (other) other.kill();
  await s.stop();
  await sleep(200);
  sh("sudo -n pkill -x tcpdump");
  const relay = asked.find(([at, dev]) => at > set && dev === "lo0");
  const around = asked.filter(([at, dev]) => at > on && at < end && dev !== "lo0");
  const last = around.at(-1);
  console.log(`start ${String(on - t0).padStart(5)}  verify ${String(told - on).padStart(5)}${ip ? "" : " NO IP"}  | from the DNS set: flushed +${hup - set}, on +${on - set}, first lookup at the relay ${relay ? `+${Math.round(relay[0] - set)}` : "never"} | around the relay once on: ${around.length}${last ? `, the last ${Math.round(last[0] - on)} ms after (${[...new Set(around.map((a) => a[1]))].join(" ")}: ${[...new Set(around.map((a) => a[2]))].slice(0, 4).join(" ")})` : ""}`);
  if (!asked.length) { bad++; console.log("FAIL no lookup seen at all; tcpdump said:", raw.slice(0, 5).join("\n")); }
  if (process.env.SHOW) console.log(raw.slice(0, 6).join("\n"));
}

if (what === "order") {
  const log = [];
  let t0;
  const logged = (priv) => ({
    ...priv,
    run: async (argv, quiet) => { const e = { cmd: argv.join(" "), at: performance.now() - t0 }; log.push(e); try { return await priv.run(argv, quiet); } finally { e.end = performance.now() - t0; } },
    spawn: (argv, lifeline) => (log.push({ cmd: `(start) ${argv.join(" ").slice(0, 60)}`, at: performance.now() - t0, end: performance.now() - t0 }), priv.spawn(argv, lifeline)),
  });
  const s = await make({}, logged);
  t0 = performance.now();
  const { dns } = await s.start();
  console.log(`up in ${Math.round(performance.now() - t0)} ms, DNS ${dns}`);
  for (const e of log) console.log(`    ${e.at.toFixed(0).padStart(5)} +${(e.end - e.at).toFixed(0).padStart(4)}  ${e.cmd}`);
  const of = (re) => log.filter((e) => re.test(e.cmd)), done = (re) => Math.max(...of(re).map((e) => e.end)), began = (re) => Math.min(...of(re).map((e) => e.at));
  const into = began(/^route -n add -net (0\.0\.0\.0|128\.0\.0\.0)\/1 /);
  for (const [name, re] of Object.entries({ "the server's pin": /^route -n add -host 104\.16\.249\.249 /, "Guardian's pin": /^route -n add -host 151\.101/, "the private ranges": /^route -n add -net (10|172|192|100)\./, "the utun up": /^ifconfig utun123 198/, "the DNS set": /^networksetup -setdnsservers/ }))
    check(of(re).length > 0 && done(re) <= into, `${name}, then the tunnel's routes`, `${(into - done(re)).toFixed(0)} ms before`);
  check(/^tunnelled/.test(dns), "DNS through the tunnel", dns);
  const on = state();
  seen.length = 0;
  const code = sh(`curl -s -m 15 -o /dev/null -w '%{http_code}' http://www.cloudflare.com/cdn-cgi/trace`);
  await sleep(100);
  if (code === "000" || !through()) diagnose();
  check(code !== "000" && through(), "a page opens for another program, through the tunnel", `${code} ${seen.filter((x) => !x.startsWith("cloudflare-dns.com")).slice(0, 3).join(" ")}`);
  const t1 = performance.now();
  check(!!(await s.verifyExitIp()), "and Foxhole's own check", `${Math.round(performance.now() - t1)} ms`);
  check(existsSync(kept), "the DNS from before kept, for a session that never stops", existsSync(kept) ? readFileSync(kept, "utf8") : "");
  if (KS) check(!s.killSwitchError && on.includes("Status: Enabled") && on.includes("block return out quick all") && !on.includes("UNREAD"), "the kill switch is on", s.killSwitchError ?? on.match(/\{ [\d.\/ ]+ \}/)?.[0]);
  if (arg) writeFileSync(arg, [...log.map((e) => e.cmd).filter((c) => !c.startsWith("(start)")).sort(), "-----", on].join("\n"));
  await s.stop();
  await pristine("restored");
}

if (what === "killed") {
  const child = fork(process.argv[1], [dist, "child"], { env: { ...process.env, PORT: port } });
  await new Promise((r, j) => (child.once("message", r), child.once("exit", (c) => j(new Error(`the session's process ended: ${c}`)))));
  const on = state();
  child.kill("SIGKILL");
  check(on !== first && on.includes("0/1 198.18.0.1"), "a session on, then Foxhole killed");
  // the DNS kept from before is the next start's to forget (dnsback.ts)
  const forgot = (s) => s.replace(/== DNS kept\n.*\n/, "");
  let now;
  for (let i = 0; i < 60; i++) { await sleep(100); now = state(); if (forgot(now) === forgot(first)) break; }
  check(forgot(now) === forgot(first), "the relay puts everything back", forgot(now) === forgot(first) ? "" : `left:\n${diff(first, now)}`);
  const { strandedDns } = await import(`${dist}/dnsback.js`); // as the next start does
  check((await strandedDns()) === null, "the next start has nothing to put back");
  now = state();
  check(now === first, "and forgets the DNS kept: all as it was", now === first ? "" : `left:\n${diff(first, now)}`);
}

if (what === "stopped") {
  const n = Number(arg);
  let left = 0, worst = 0;
  const details = new Map(); // each difference → when
  const whole = await make();
  const t0 = performance.now();
  await whole.start();
  const spread = 1.15 * (performance.now() - t0); // all of a start, and a bit after it
  await whole.stop();
  for (let j = 0; j < 30 && state() !== first; j++) await sleep(100);
  for (let i = 0; i < n; i++) {
    const s = await make();
    const up = settle(s.start());
    const after = (i / n) * spread;
    await sleep(after);
    const t = performance.now();
    await s.stop();
    worst = Math.max(worst, performance.now() - t);
    await Promise.race([up, sleep(6000)]);
    let now = state();
    for (let j = 0; j < 15 && now !== first; j++) { await sleep(100); now = state(); }
    if (now !== first) { left++; const d = diff(first, now); details.set(d, [...(details.get(d) ?? []), Math.round(after)]); }
  }
  check(!left, `stopped at ${n} moments of its first ${Math.round(spread)} ms${KS ? ", with the kill switch" : ""}: ${left} left something; stop() at most ${Math.round(worst)} ms`, [...details].map(([d, at]) => `\n  stopped after ${at.join(", ")} ms:\n${d}`).join(""));
}

if (what === "badname" || what === "deadtun") {
  const s = await make(what === "badname" ? { server: { hostname: "no-such-host.invalid" } } : { tun2socksPath: "/usr/bin/false" });
  const t = performance.now();
  const err = await settle(s.start());
  check(!!err, what === "badname" ? "a name not found: start() says so" : "tun2socks dead at once: start() says so", `${err?.message} (${Math.round(performance.now() - t)} ms)`);
  await s.stop();
  await pristine("restored");
}
process.exit(bad ? 1 : 0);
