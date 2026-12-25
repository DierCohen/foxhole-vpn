// node facts.mjs KIND…: what this computer does with its address and its routes as the network goes and comes back, with
// nothing of Foxhole's on: is a route put in by hand (as Foxhole's pins are) still there after?
import { DEV, MAC, SERVICE, backAgain, exec, has, here, link, routes, sleep, uplink } from "./link.mjs";
const PROBE = "203.0.113.250", add = async () => exec("sudo", MAC ? ["route", "-n", "add", "-host", PROBE, uplink(await routes())] : ["ip", "route", "replace", PROBE, "via", uplink(await routes())]).catch((e) => console.log(e.stderr));
console.log(`service ${SERVICE}, ${DEV} ${here()}`);
for (const kind of process.argv.slice(2)) {
  await add(); const t0 = performance.now(); let last = "", look = true;
  const watch = (async () => { while (look) { const t = await routes(), now = `default ${uplink(t) ?? "none"}, ${DEV} ${here() ?? "no address"}, the route put in by hand ${has(t, PROBE) ? "in" : "gone"}`; if (now !== last) console.log(`  ${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  ${(last = now)}`); await sleep(50); } })();
  console.log(`== ${kind}`); await sleep(300); await link[kind][0](); await sleep(4000); console.log(`  ${((performance.now() - t0) / 1000).toFixed(1).padStart(5)} s  asked back`);
  await link[kind][1](); const ok = await backAgain(); await sleep(2500); look = false; await watch; if (!ok) console.log("FAIL no network");
}
await exec("sudo", MAC ? ["route", "-n", "delete", "-host", PROBE] : ["ip", "route", "del", PROBE]).catch(() => {});
