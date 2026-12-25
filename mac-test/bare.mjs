// node bare.mjs DIST KIND…: a tunnel's routes on a Mac, with no session of Foxhole's: tun2socks's utun123 and the two halves
// of the internet into it, the network cut and brought back (link.mjs). Are they still there, and who took them?
import { spawn } from "node:child_process"; import { monitor } from "./monitor.mjs"; import { backAgain, exec, has, here, link, out, routes, sleep, uplink } from "./link.mjs";
const [dist, ...kinds] = process.argv.slice(2), { ensureTun2socks } = await import(`${dist}/global.js`), t2sPath = await ensureTun2socks();
const sudo = (...args) => exec("sudo", ["-n", ...args]).catch((e) => console.log(`FAIL ${args.join(" ")}: ${(e.stderr || e.message).trim()}`));
for (const kind of kinds) for (const traffic of [false, true]) {
  const t2s = spawn("sudo", ["-n", t2sPath, "--device", "utun123", "--proxy", "socks5://127.0.0.1:9"], { stdio: "ignore" });
  for (let i = 0; i < 100 && !(await out("ifconfig", "utun123")); i++) await sleep(50);
  await sudo("ifconfig", "utun123", "198.18.0.1", "198.18.0.1", "up"); for (const half of ["0.0.0.0/1", "128.0.0.0/1"]) await sudo("route", "-n", "add", "-net", half, "198.18.0.1");
  await sleep(500); const mon = monitor(), t0 = performance.now(), at = (t) => `${((t - t0) / 1000).toFixed(1).padStart(5)} s`; let last = "", look = true, i = 0;
  console.log(`== ${kind}${traffic ? ", with programs opening sites" : ""}`);
  const watch = (async () => { while (look) { const [t, tun, get] = await Promise.all([routes(), out("ifconfig", "utun123"), out("route", "-n", "get", "198.51.100.9")]), now = `halves ${["0/1", "128.0/1"].filter((x) => has(t, x)).join(" ") || "GONE"}, utun123 ${/<([^>]*)>/.exec(tun)?.[1] ?? "GONE"}, to 198.51.100.9 by ${/interface: (\S+)/.exec(get)?.[1] ?? "no way"}, default ${uplink(t) ?? "none"}, en0 ${here() ?? "no address"}`; if (now !== last) console.log(`  ${at(performance.now())}  ${(last = now)}`); await sleep(60); } })();
  const sites = traffic && setInterval(() => void exec("curl", ["-4", "-s", "-m", "3", `http://198.51.100.${2 + (i++ % 190)}/`]).catch(() => {}), 100);
  await sleep(500); await link[kind][0](); await sleep(4000); console.log(`  ${at(performance.now())}  asked back`); await link[kind][1](); await backAgain(); const back = performance.now(); await sleep(3500); look = false; await watch; clearInterval(sites);
  const t = await routes(), kept = ["0/1", "128.0/1"].every((x) => has(t, x)); console.log(`${kept ? "ok  " : "FAIL"} the tunnel's routes ${kept ? "are still in" : "are gone"} (${kind}${traffic ? ", with programs" : ""})`);
  mon.stop(); const m = await mon.lines(at, (x) => x.t < back + 3000 && !/HOST/.test(x.flags)); console.log(m.slice(0, 60).join("\n"));
  await sudo("pkill", "-f", "utun12[3]"); await sleep(800);
}
