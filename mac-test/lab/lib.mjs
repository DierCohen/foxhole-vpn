import net from "node:net";
import { execFileSync, spawn } from "node:child_process";
import { networkInterfaces } from "node:os";
export const sh = (c) => { try { return execFileSync("sh", ["-c", c], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }); } catch (e) { return e.stdout ?? ""; } };
export const uplinkIp = networkInterfaces().eth0.find((a) => a.family === "IPv4").address;
// Foxhole's proxy's stand-in: SOCKS5, dialling out from the uplink's address; DoH's host by its address, never looked up here
export const seen = [];
export async function socks() {
  const srv = net.createServer((c) => {
    c.on("error", () => {});
    c.once("data", () => {
      c.write(Buffer.from([5, 0]));
      c.once("data", (req) => {
        const t = req[3];
        if (req[1] !== 1 || (t !== 1 && t !== 3)) return c.end(Buffer.from([5, 8, 0, 1, 0, 0, 0, 0, 0, 0]));
        const [host, at] = t === 1 ? [[...req.subarray(4, 8)].join("."), 8] : [req.subarray(5, 5 + req[4]).toString(), 5 + req[4]];
        const port = req.readUInt16BE(at);
        seen.push([Math.round(performance.now()), `${host}:${port}`]);
        const up = net.connect({ host: host === "cloudflare-dns.com" || process.env.KS === "1" ? (process.env.KS === "1" ? "104.16.249.249" : "1.1.1.1") : host, port, localAddress: uplinkIp, family: 4 }, () => {
          c.write(Buffer.from([5, 0, 0, 1, 0, 0, 0, 0, 0, 0]));
          c.pipe(up).pipe(c);
        });
        up.on("error", () => c.destroy());
        c.on("close", () => up.destroy());
      });
    });
  });
  await new Promise((r) => srv.listen(0, "127.0.0.1", r));
  return srv;
}
// Everything whole-system mode changes, as text; the forwarder's port and ids that differ each time taken out
export const state = () => [
  "== route", sh("ip route"), "== rule", sh("ip rule"), "== table 1080", sh("ip route show table 1080"), "== route6", sh("ip -6 route"),
  "== addr", sh("ip -br addr show dev foxhole0 2>/dev/null"), "== dns", sh("resolvectl dns foxhole0 2>/dev/null; resolvectl domain foxhole0 2>/dev/null; resolvectl dns eth0; resolvectl domain eth0"),
  "== iptables", sh("sudo -n /usr/sbin/iptables -S"), sh("sudo -n /usr/sbin/ip6tables -S"), "== procs", sh("ps -eo args | grep -E 'tun2socks|net guard' | grep -v -E 'grep|sudo' | sort"),
].join("\n").replace(/198\.18\.0\.1:\d+/g, "198.18.0.1:PORT").replace(/Link \d+/g, "Link N").replace(/127\.0\.0\.1:\d+/g, "127.0.0.1:PORT").replace(/fe80::[0-9a-f:]+/g, "fe80::X").replace(/[ \t]+$/gm, "");
// The kernel's own account of a start: routes, rules, links and addresses as they go in, each with its time
export function monitor() {
  const p = spawn("ip", ["-ts", "monitor", "route", "rule", "link", "address"], { stdio: ["ignore", "pipe", "ignore"] });
  let out = "";
  p.stdout.on("data", (d) => (out += d));
  return async () => { await new Promise((r) => setTimeout(r, 150)); p.kill(); return out; };
}
