// A whole internet of its own, in the container's second network: every address answers on 80, 443 and 53, and each
// connection is written to /tmp/inet.log with how it came: through the VPN (to its server's address) or straight.
import http from "node:http"; import http2 from "node:http2"; import dgram from "node:dgram"; import net from "node:net";
import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
const SERVER = "1.1.1.1", EXIT = "203.0.113.9", OWN = "192.0.2.55";
writeFileSync("/tmp/inet.log", "", { mode: 0o666 });
const say = (s) => appendFileSync("/tmp/inet.log", `${s}\n`);
const IPS = { "vpn.mozilla.org": "151.101.1.91", "www.cloudflare.com": "104.16.123.96", "api.ipify.org": "104.26.12.205", "one.one.one.one": SERVER, "cloudflare-dns.com": "104.16.249.249", "low.example": "9.9.9.9", "high.example": "200.1.1.1" };
export function answer(q, how) {
  let off = 12; const labels = [];
  while (q[off]) { labels.push(q.subarray(off + 1, off + 1 + q[off]).toString()); off += 1 + q[off]; }
  const name = labels.join(".").toLowerCase(), type = q.readUInt16BE(off + 1), question = q.subarray(12, off + 5);
  if (!/_|in-addr|^$/.test(name)) say(`dns ${how} ${name}`);
  if (name.startsWith("hang.")) return null;
  const none = name.endsWith(".invalid"), ip = type === 1 && !none ? (IPS[name] ?? `93.184.${name.length % 250}.${[...name].reduce((n, c) => (n * 31 + c.charCodeAt(0)) % 250, 1)}`) : null;
  const head = Buffer.alloc(12); q.copy(head, 0, 0, 2); head.writeUInt16BE(0x8180 | (none ? 3 : 0), 2); head.writeUInt16BE(1, 4); head.writeUInt16BE(ip ? 1 : 0, 6);
  return Buffer.concat([head, question, ...(ip ? [Buffer.from([0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...ip.split(".").map(Number)])] : [])]);
}
const via = (s) => (s.localAddress.replace("::ffff:", "") === SERVER ? "vpn" : "straight");
const page = (req, res) => {
  const how = via(req.socket), host = (req.headers.host ?? "").split(":")[0], ip = how === "vpn" ? EXIT : OWN;
  if (req.url === "/dns-query") {
    const parts = []; req.on("data", (d) => parts.push(d));
    return void req.on("end", () => { const a = answer(Buffer.concat(parts), `doh-${how}`); if (a) res.writeHead(200, { "content-type": "application/dns-message", "content-length": a.length }).end(a); });
  }
  say(`${how} ${host || "?"} at ${req.socket.localAddress.replace("::ffff:", "")}:${req.socket.localPort} from ${req.socket.remoteAddress.replace("::ffff:", "")}`);
  const body = req.url === "/cdn-cgi/trace" ? `ip=${ip}\nloc=NL\n` : host === "api.ipify.org" ? ip : `${how}\n`;
  res.writeHead(200, { "content-length": Buffer.byteLength(body), "content-type": "text/plain" }).end(body);
};
http.createServer(page).listen(80, "0.0.0.0");
// The VPN's server too: a CONNECT with a pass opens a tunnel, whose far end comes in at the server's address ("vpn")
const secure = http2.createSecureServer({ allowHTTP1: true, settings: { enableConnectProtocol: true }, key: readFileSync("/tmp/ca/srv.key"), cert: readFileSync("/tmp/ca/srv.pem") }, (req, res) => req.httpVersion !== "2.0" && page(req, res)).listen(443, "0.0.0.0");
let flows = 0;
secure.on("stream", (st, h) => {
  if (h[":protocol"] !== "connect-udp") return void st.respond({ ":status": 400 }, { endStream: true });
  st.on("error", () => {}); say(`udp flow ${++flows} to ${h[":path"]}`);
  st.respond({ ":status": 200, "capsule-protocol": "?1" }); st.on("data", (d) => later(LAG, () => !st.destroyed && st.write(d))); // small datagrams, each capsule whole: sent back as it came
});
let tunnels = 0;
// LAG: a round trip's ms. A new connection's CONNECT is answered after three (its own, TCP's and TLS's), one made ahead's after one, and what comes back through a tunnel after one
const LAG = Number(process.env.LAG ?? 0), later = (ms, fn) => (ms > 0 ? setTimeout(fn, ms) : fn());
secure.on("secureConnection", (s) => (s.madeAt = Date.now()));
secure.on("connect", (req, s, head) => {
  if (req.httpVersion === "2.0") return; // a UDP flow: "stream", above
  s.on("error", () => {});
  if (via(s) !== "vpn" || !/^Bearer ./.test(req.headers["proxy-authorization"] ?? "")) return void s.end("HTTP/1.1 407 No\r\n\r\n");
  const port = Number(req.url.split(":").pop()), far = net.connect(port, SERVER, () => later(Math.max(LAG, (s.madeAt ?? 0) + 3 * LAG - Date.now()), () => { s.write("HTTP/1.1 200 OK\r\n\r\n"); if (head.length) far.write(head); s.pipe(far); far.on("data", (d) => later(LAG, () => s.writable && s.write(d))).on("end", () => later(LAG, () => s.end())); }));
  say(`tunnel ${++tunnels} to ${req.url} from ${s.remoteAddress.replace("::ffff:", "")}`);
  far.on("error", () => s.destroy()); s.on("close", () => far.destroy()); far.on("close", () => later(LAG + 50, () => s.destroy()));
});
for (const at of (process.argv[2] ?? "192.168.9.1").split(",")) {
  const u = dgram.createSocket("udp4"); u.on("message", (m, r) => { const a = answer(m, "router"); if (a) u.send(a, r.port, r.address); }); u.bind(53, at);
  net.createServer((c) => { c.on("error", () => {}); c.on("data", (d) => { const a = answer(d.subarray(2), "router-tcp"); if (a) c.write(Buffer.concat([Buffer.from([a.length >> 8, a.length & 255]), a])); }); }).listen(53, at);
}
say("up");
