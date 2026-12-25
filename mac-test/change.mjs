// node change.mjs DIST: what `route change`, `delete` and `add` do on a Mac for one address with no route of its own, with
// a tunnel's two halves of the internet in (no session of Foxhole's: tun2socks's utun123 alone)
import { spawn } from "node:child_process"; import { execFile } from "node:child_process"; import { out, routes, sleep, uplink } from "./link.mjs";
const { ensureTun2socks } = await import(`${process.argv[2]}/global.js`), path = await ensureTun2socks(); let bad = 0;
const run = (...args) => new Promise((r) => { const t = performance.now(); execFile("sudo", ["-n", ...args], (e, o, err) => r({ code: e?.code ?? 0, ms: Math.round(performance.now() - t), said: `${o}${err}`.trim().replace(/\s*\n\s*/g, " / ") })); });
const check = (ok, what) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${what}`); };
const t2s = spawn("sudo", ["-n", path, "--device", "utun123", "--proxy", "socks5://127.0.0.1:9"], { stdio: "ignore" });
for (let i = 0; i < 100 && !(await out("ifconfig", "utun123")); i++) await sleep(50);
await run("ifconfig", "utun123", "198.18.0.1", "198.18.0.1", "up"); const HALVES = ["0.0.0.0/1", "128.0.0.0/1"]; for (const h of HALVES) await run("route", "-n", "add", "-net", h, "198.18.0.1");
const gw = uplink(await routes()), halves = async () => (await routes()).split("\n").filter((l) => /^(0\/1|128\.0\/1)\s/.test(l)).map((l) => { const [d, g] = l.trim().split(/\s+/); return `${d} ${g === "198.18.0.1" ? "tunnel" : `AROUND by ${g}`}`; }).join(", ");
const own = async (ip) => (await routes()).split("\n").find((l) => l.startsWith(`${ip} `))?.trim().split(/\s+/).slice(1, 4).join(" ") ?? "none";
const step = async (what, ...args) => { const r = await run(...args); console.log(`  ${what.padEnd(34)} exit ${r.code}, ${r.ms} ms, "${r.said}" | halves: ${await halves()} | its own route: ${await own(args[args.indexOf("-host") + 1])}`); return r; };
console.log(`uplink ${gw}, halves: ${await halves()}`);
for (const [ip, half] of [["203.0.113.77", "128.0.0.0/1"], ["100.128.0.77", "0.0.0.0/1"]]) {
  console.log(`== ${ip}`);
  await step("add", "route", "-n", "add", "-host", ip, gw); await step("add, it's there", "route", "-n", "add", "-host", ip, gw); await step("change, it's there", "route", "-n", "change", "-host", ip, "-interface", "en0");
  await step("delete", "route", "-n", "delete", "-host", ip); await step("delete, it isn't there", "route", "-n", "delete", "-host", ip); check(!/AROUND/.test(await halves()), "delete and add leave the tunnel's halves alone");
  await step("change, it isn't there", "route", "-n", "change", "-host", ip, gw); const h = await halves(); check(!/AROUND/.test(h), `change of a route that isn't there leaves them alone too${/AROUND/.test(h) ? `: no, ${h}` : ""}`);
  await run("route", "-n", "delete", "-net", half); await run("route", "-n", "add", "-net", half, "198.18.0.1"); await run("route", "-n", "delete", "-host", ip); console.log(`  put right: ${await halves()}`);
}
await run("pkill", "-f", "utun12[3]"); await sleep(500); console.log(`after: halves ${(await halves()) || "none"}, ${bad} not as hoped`);
