// A VPN server and a few sites on this computer itself, for whole-system mode tried with the network cut: standin.sh has
// what leaves by the uplink for 203.0.113.0/24 and 198.51.100.0/24 (kept for examples, nobody's) come here. Such a
// connection still needs the network: a route out by the uplink, and its address to leave from.
// node inet.mjs DIR RESOLVER: DIR has the certificate (ca.sh); names that aren't the test's are asked of RESOLVER.
// 8443 is the VPN's server (203.0.113.1:443); 8081 and 8444 answer what came through it ("vpn"), 8080 what went around
// it ("straight"). LAG: a round trip's ms.
import dgram from "node:dgram"; import http from "node:http"; import http2 from "node:http2"; import https from "node:https"; import net from "node:net";
import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs"; import { monitorEventLoopDelay } from "node:perf_hooks";
const [dir, resolver] = process.argv.slice(2), LAG = Number(process.env.LAG ?? 0);
const later = (ms, fn) => (ms > 0 ? setTimeout(fn, ms) : fn());
writeFileSync(`${dir}/inet.log`, "");
const say = (s) => appendFileSync(`${dir}/inet.log`, `${Date.now()} ${s}\n`);
const still = monitorEventLoopDelay({ resolution: 10 }); still.enable(); setInterval(() => { const ms = Math.round(still.max / 1e6); if (ms > 100) say(`stood still for ${ms} ms`); still.reset(); }, 500).unref();
const tlsOf = { key: readFileSync(`${dir}/srv.key`), cert: readFileSync(`${dir}/srv.pem`) };
const IPS = { "direct.example": "203.0.113.77", "api.ipify.org": "198.51.100.201", "www.cloudflare.com": "198.51.100.202" };
const kept = existsSync(`${dir}/kept.json`) ? JSON.parse(readFileSync(`${dir}/kept.json`, "utf8")) : {}; // the runner's own, looked up before

const nameOf = (q) => { let off = 12; const labels = []; while (q[off]) { labels.push(q.subarray(off + 1, off + 1 + q[off]).toString()); off += 1 + q[off]; } return [labels.join(".").toLowerCase(), q.readUInt16BE(off + 1), off + 5]; };
const reply = (q, end, ip, code = 0) => { const head = Buffer.alloc(12); q.copy(head, 0, 0, 2); head.writeUInt16BE(0x8180 | code, 2); head.writeUInt16BE(1, 4); head.writeUInt16BE(ip ? 1 : 0, 6);
  return Buffer.concat([head, q.subarray(12, end), ...(ip ? [Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...ip.split(".").map(Number)])] : [])]); };
const heard = new Map(); // RESOLVER's answers, by question
async function answer(q) {
  const [name, type, end] = nameOf(q);
  if (type !== 1) return reply(q, end); // no IPv6
  if (IPS[name] || kept[name]) return reply(q, end, IPS[name] ?? kept[name]);
  if (name.endsWith(".example")) return reply(q, end, `198.51.100.${2 + [...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 190, 1)}`);
  // Anything else: RESOLVER's answer if it's there within 150 ms, as a real server's would be, or it'll do for the next time
  const key = q.toString("latin1", 2); if (heard.has(key)) return Buffer.concat([q.subarray(0, 2), heard.get(key).subarray(2)]);
  return new Promise((r) => { const s = dgram.createSocket("udp4"), none = () => r(reply(q, end, null, 2)); setTimeout(none, 150); setTimeout(() => s.close(), 4000); s.on("error", none).on("message", (a) => (heard.set(key, a), r(a))).send(q, 53, resolver, () => {}); });
}
const page = (how) => (req, res) => {
  const host = (req.headers.host ?? "").split(":")[0];
  if (req.url === "/dns-query") { const parts = []; return void req.on("data", (d) => parts.push(d)).on("end", async () => { const a = await answer(Buffer.concat(parts)); if (!res.destroyed) res.writeHead(200, { "content-type": "application/dns-message", "content-length": a.length }).end(a); }); }
  say(`${how} ${host}`);
  const ip = how === "vpn" ? "203.0.113.9" : "192.0.2.55", body = req.url === "/big" ? how[0].repeat(300_000) : req.url === "/cdn-cgi/trace" ? `ip=${ip}\nloc=NL\n` : host === "api.ipify.org" ? ip : `${how}\n`;
  res.writeHead(200, { "content-length": Buffer.byteLength(body), "content-type": "text/plain", ...(req.url === "/bye" ? { connection: "close" } : {}) }).end(body);
};
const up = []; const at = (server, port) => (server.keepAliveTimeout = 300_000, up.push(new Promise((r) => server.listen(port, "127.0.0.1", r)))); // Node hangs up on an open connection after 5 quiet seconds otherwise
at(http.createServer(page("straight")), 8080); at(http.createServer(page("vpn")), 8081); at(https.createServer(tlsOf, page("vpn")), 8444);

// The VPN's server: a CONNECT with a pass opens a tunnel. A new connection's is answered after three round trips (its own,
// TCP's and TLS's), one's made ahead after one; what comes back through a tunnel takes one more
const vpn = http2.createSecureServer({ ...tlsOf, allowHTTP1: true, settings: { enableConnectProtocol: true } }, (req, res) => req.httpVersion !== "2.0" && res.writeHead(400).end());
vpn.on("connection", () => say("a connection")).on("secureConnection", (s) => ((s.madeAt = Date.now()), say("its TLS done")));
let tunnels = 0, flows = 0;
vpn.on("connect", (req, s, head) => {
  if (req.httpVersion === "2.0") return; // a UDP flow: "stream", below
  const n = ++tunnels; s.on("error", (e) => say(`tunnel ${n} lost ${e.code}`)).on("close", () => say(`tunnel ${n} over`));
  if (!/^Bearer ./.test(req.headers["proxy-authorization"] ?? "")) return void s.end("HTTP/1.1 407 No\r\n\r\n");
  say(`tunnel ${n} to ${req.url}`);
  const far = net.connect(Number(req.url.split(":").pop()) === 443 ? 8444 : 8081, "127.0.0.1", () => later(Math.max(LAG, (s.madeAt ?? 0) + 3 * LAG - Date.now()), () => { s.write("HTTP/1.1 200 OK\r\n\r\n"); if (head.length) far.write(head); s.pipe(far); far.on("data", (d) => later(LAG, () => s.writable && s.write(d))).on("end", () => later(LAG, () => s.end())); }));
  far.on("error", () => s.destroy()); s.on("close", () => far.destroy()); far.on("close", () => later(LAG + 50, () => s.destroy()));
});
vpn.on("stream", (st, h) => {
  if (h[":protocol"] !== "connect-udp") return void st.respond({ ":status": 400 }, { endStream: true });
  st.on("error", () => {}); say(`udp flow ${++flows} to ${h[":path"]}`);
  st.respond({ ":status": 200, "capsule-protocol": "?1" }); st.on("data", (d) => later(LAG, () => !st.destroyed && st.write(d))); // small datagrams, each capsule whole: sent back as it came
});
vpn.on("sessionError", () => {}).on("tlsClientError", () => {});
at(vpn, 8443);
await Promise.all(up); console.log("up"); say("up");
