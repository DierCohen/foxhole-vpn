// node test/hubcli.test.mjs: foxhole proxy --country hub with no account, the hub's proxies through the user's bridge,
// run as it is: a proxy that carries nothing as it's picked is passed over; the one in use stopping is left for another
// (hubkeep.ts), said here and by a notification (a stand-in notify-send); none that works is said too. The bridge, the
// hub's proxies and the pages are stand-ins.
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

if (process.platform !== "linux") {
  console.log("# SKIP foxhole proxy's hub: its stand-in notify-send is Linux's");
  process.exit(0);
}
const home = mkdtempSync(join(tmpdir(), "foxhole-hubcli-"));
process.env.HOME = home;
let child = null;
const end = (code) => (child?.kill("SIGKILL"), process.exit(code));
setTimeout(() => (console.error("FAIL - test timed out"), end(1)), 90_000).unref();
process.on("uncaughtException", (err) => (console.error(err), end(1)));
process.on("unhandledRejection", (err) => (console.error(err), end(1)));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (ok, ms = 20_000) => {
  for (const stop = Date.now() + ms; !ok() && Date.now() < stop; ) await sleep(25);
  return ok();
};
const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(server.address().port)));
const { acceptOf } = await import("../dist/bridge.js");
const { SIGNED_AS, sealHub } = await import("../dist/hub.js");
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", join(home, "k.pem"), "-out", join(home, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const keys = { key: readFileSync(join(home, "k.pem")), cert: readFileSync(join(home, "c.pem")) };

// the hub's proxies: each carries to a page, or Google, till it's `down`: every connection through it refused
const page = await listen(http.createServer((_, res) => res.end("ip=203.0.113.7\nloc=NL\n")));
const google = await listen(https.createServer(keys, (_, res) => res.end("in")));
const down = new Set(["hub-2"]);
const ports = {};
for (const name of ["hub-1", "hub-2"])
  ports[`${name}.proxy.example`] = await listen(
    tls.createServer(keys, (s) => {
      s.on("error", () => {});
      s.once("data", (d) => {
        const host = /^CONNECT (\S+?):\d+ /.exec(String(d))[1];
        if (down.has(name)) return void s.end("HTTP/1.1 503 Service Unavailable\r\n\r\n");
        const t = net.connect(host === "analytics.google.com" ? google : page, "127.0.0.1", () => (s.write("HTTP/1.1 200 OK\r\n\r\n"), s.pipe(t).pipe(s)));
        s.on("close", () => t.destroy());
        t.on("error", () => s.destroy());
      });
    }),
  );
const KEY = "the-key-0123456789";
const bridge = https.createServer(keys, (req, res) => (req.url === `/${KEY}` ? res.end("foxhole bridge 3\n") : res.writeHead(404).end()));
bridge.on("upgrade", (req, socket) => {
  socket.on("error", () => {});
  const to = /^(.+):\d+$/.exec(decodeURIComponent(req.url.split("/")[2] ?? ""))?.[1];
  if (!ports[to]) return void socket.end("HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n");
  const tcp = net.connect(ports[to], "127.0.0.1");
  tcp.on("error", () => socket.destroy());
  socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${acceptOf(req.headers["sec-websocket-key"])}\r\n\r\n`);
  let buf = Buffer.alloc(0);
  socket.on("data", (d) => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 4) return;
      let len = buf[1] & 0x7f, at = 2;
      if (len === 126) (len = buf.readUInt16BE(2)), (at = 4);
      if (buf.length < at + 4 + len) return;
      const mask = buf.subarray(at, at + 4);
      const data = Buffer.from(buf.subarray(at + 4, at + 4 + len)).map((x, i) => x ^ mask[i & 3]);
      const op = buf[0] & 0x0f;
      buf = buf.subarray(at + 4 + len);
      if (op === 2) tcp.write(data);
      else if (op === 8) return void (socket.destroy(), tcp.destroy());
    }
  });
  tcp.on("data", (d) => socket.write(Buffer.concat([d.length < 126 ? Buffer.from([0x82, d.length]) : Buffer.from([0x82, 126, d.length >> 8, d.length & 255]), d])));
  tcp.on("close", () => socket.destroy());
  socket.on("close", () => tcp.destroy());
});
const LINK = `https://127.0.0.1:${await listen(bridge)}/${KEY}`;

// the hub's list, signed and sealed with keys of this test's own, which the command is given as it starts; the network up
const pair = generateKeyPairSync("ed25519");
const aes = randomBytes(32);
const data = { issued: "2026-12-06T00:00:00.000Z", proxies: [["hub-1", "de", "Germany"], ["hub-2", "nl", "Netherlands"]].map(([name, region, regionDescription]) => ({ username: "u", password: "p", protocol: "https", port: 49120, addresses: [`${name}.proxy.example`], region, regionDescription })) };
writeFileSync(join(home, "hub.json"), sealHub(JSON.stringify({ data, sig: sign(null, Buffer.from(SIGNED_AS + JSON.stringify(data)), pair.privateKey).toString("base64") }), aes));
const door = await listen(net.createServer((s) => s.destroy()));
const dist = new URL("../dist/", import.meta.url).href;
writeFileSync(
  join(home, "stub.mjs"),
  `import { createPublicKey } from "node:crypto";
import net from "node:net";
const real = net.connect;
net.connect = (o, ...rest) => {
  if (typeof o !== "object" || !/cloudflare\\.com|microsoft|digikala|aparat|^ya\\.ru$|^vk\\.com$/.test(o.host ?? "")) return real(o, ...rest);
  const { lookup: _, ...to } = o;
  return real({ ...to, host: "127.0.0.1", port: ${door} }, ...rest);
};
globalThis.fetch = async () => new Response("not here", { status: 503 });
(await import(${JSON.stringify(`${dist}hub.js`)})).trustForTest(createPublicKey(${JSON.stringify(pair.publicKey.export({ type: "spki", format: "pem" }))}), Buffer.from("${aes.toString("hex")}", "hex"));
`,
);
// the system's notifications: what's asked of notify-send, a line each; nothing opens a browser
mkdirSync(join(home, "bin"));
writeFileSync(join(home, "bin", "notify-send"), `#!/bin/sh\nprintf '%s\\n' "$*" >> "${home}/notes"\n`, { mode: 0o755 });
writeFileSync(join(home, "bin", "xdg-open"), "#!/bin/sh\n", { mode: 0o755 });
const notes = () => (existsSync(join(home, "notes")) ? readFileSync(join(home, "notes"), "utf8").trim().split("\n") : []);
mkdirSync(join(home, ".config", "foxhole-vpn"), { recursive: true });
writeFileSync(join(home, ".config", "foxhole-vpn", "accounts.json"), JSON.stringify({ current: null, firefox: false, own: [], lowSeen: {} }));
const free = net.createServer();
const PORT = await listen(free);
await new Promise((r) => free.close(r));
const { SSH_CONNECTION: _, FOXHOLE_TOKEN: __, ...env } = process.env;
child = spawn(process.execPath, ["--import", `file://${join(home, "stub.mjs")}`, fileURLToPath(new URL("../dist/cli.js", import.meta.url)), "proxy", "--country", "hub", "--port", String(PORT)], {
  env: { ...env, HOME: home, USERPROFILE: home, PATH: `${join(home, "bin")}:${process.env.PATH}`, FOXHOLE_BRIDGE: LINK, FOXHOLE_HUB: join(home, "hub.json"), NODE_TLS_REJECT_UNAUTHORIZED: "0", NO_COLOR: "1" },
  stdio: ["ignore", "pipe", "pipe"],
});
let out = "";
child.stdout.on("data", (d) => (out += d));
child.stderr.on("data", (d) => (out += d));
/** A page through it: whether it came. */
const load = () =>
  new Promise((resolve) => {
    const req = http.get({ host: "127.0.0.1", port: PORT, path: "http://site.example/", headers: { Host: "site.example" }, agent: false, timeout: 8000 }, (res) => (res.resume(), resolve(res.statusCode === 200)));
    req.on("error", () => resolve(false)).on("timeout", () => (req.destroy(), resolve(false)));
  });

assert.ok(await until(() => /Connected\./.test(out)), `it starts: ${out}`);
assert.match(out, /upstream hub-1\.proxy\.example:49120/, "through the one that carries");
assert.equal(await load(), true);
assert.deepEqual(notes(), []);

// it stops: the other, said
down.delete("hub-2");
down.add("hub-1");
for (let i = 0; i < 3; i++) assert.equal(await load(), false);
assert.ok(await until(() => /moved to another proxy/.test(out)), out);
assert.match(out, /Fox Knocks Hub moved to another proxy \(Netherlands\)/);
assert.ok(await until(() => notes().length));
assert.deepEqual(notes(), ["--app-name=Foxhole -- Fox Knocks Hub moved to another proxy The last one stopped working. Your new location: Netherlands."]);
assert.equal(await load(), true, "pages come again");

console.log("ok - foxhole proxy through Fox Knocks Hub: a proxy that stops is left for another, said, and by a notification");
end(0);
