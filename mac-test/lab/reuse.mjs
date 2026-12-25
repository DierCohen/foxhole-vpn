// In whole-system mode: a connection to a site, then another from the same port to the same address, as a system does now
// and then. FIRST: who closed the one before: "site" (its page says Connection: close) or "app".
import net from "node:net";
const [dist] = process.argv.slice(2), VPN = "203.0.113.1", out = console.log;
const { GlobalSession, directPriv, ensureTun2socks } = await import(`${dist}/global.js`), { startProxy, onProxyWarning } = await import(`${dist}/proxy.js`), { logLines } = await import(`${dist}/log.js`);
onProxyWarning(() => {});
const conn = { server: { hostname: "one.one.one.one", at: VPN, port: 443 }, passInHand: { token: "pass" }, currentPass: async () => ({ token: "pass", notBefore: 0, expires: 2 ** 31 }) };
const proxy = await startProxy(conn, "127.0.0.1", 0);
const s = new GlobalSession({ priv: directPriv(true), tun2socksPath: await ensureTun2socks(), server: conn.server, proxyHost: "127.0.0.1", proxyPort: proxy.port, force: false, killSwitch: false });
await s.start();
const ask = (localPort, host, first, ms = 6000) => new Promise((resolve) => {
  const t = performance.now(), c = net.connect({ host, port: 80, localPort }); let got = "", at = null;
  const end = (how) => { clearTimeout(timer); c.destroy(); resolve(`${at === null ? "never connected" : `connected in ${Math.round(at)} ms`}, ${how}, ${Math.round(performance.now() - t)} ms`); };
  const timer = setTimeout(() => end("nothing"), ms);
  c.on("connect", () => { at = performance.now() - t; c.write(`GET / HTTP/1.1\r\nHost: x.example\r\nConnection: ${first === "site" ? "close" : "keep-alive"}\r\n\r\n`); });
  c.on("data", (d) => { got += d; if (first === "app" && /vpn\n$/.test(got)) end("answered, closed by the app"); }).on("end", () => end(`${/vpn\n$/.test(got) ? "answered" : "no answer"}, closed by the site`)).on("error", (e) => end(e.code));
});
for (const first of ["site", "app"]) {
  const host = first === "site" ? "198.51.100.70" : "198.51.100.71", port = first === "site" ? 45001 : 45003;
  out(`closed first by the ${first}`);
  out(`  1st: ${await ask(port, host, first)}`); await new Promise((r) => setTimeout(r, 300));
  out(`  the same ports again: ${await ask(port, host, first)}`);
  out(`  another port: ${await ask(port + 100, host, first)}`);
}
for (const wait of [25, 35]) { await new Promise((r) => setTimeout(r, 1000 * (wait === 25 ? 12 : 10))); out(`  the site's, the same ports again ~${wait} s after: ${await ask(45001, "198.51.100.70", "site", 1500)}`); }
await s.stop(); process.exit(0);
