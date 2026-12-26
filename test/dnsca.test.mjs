// The DoH client's trust with Foxhole's own CA (relay mode's) on disk: that CA, and what Node trusts by itself as well,
// here a CA of the user's network by NODE_EXTRA_CA_CERTS; a certificate from neither is still refused. Node reads
// NODE_EXTRA_CA_CERTS as it starts, so this file runs itself again with it, and a home of its own for the relay CA.
import assert from "node:assert";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

if (!process.env.FOXHOLE_DNSCA_DIR) {
  const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-vpn-dnsca-"));
  const ssl = (...args) => execFileSync("openssl", args, { cwd: dir, stdio: "ignore" });
  writeFileSync(path.join(dir, "ext"), "subjectAltName=DNS:cloudflare-dns.com\n");
  // each a CA, and a certificate from it for the DoH server's name
  for (const ca of ["network", "relay", "stranger"]) {
    ssl("req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", `${ca}-ca.key`, "-out", `${ca}-ca.pem`, "-days", "1", "-subj", `/CN=${ca} CA`);
    ssl("req", "-newkey", "rsa:2048", "-nodes", "-keyout", `${ca}.key`, "-out", `${ca}.csr`, "-subj", "/CN=cloudflare-dns.com");
    ssl("x509", "-req", "-in", `${ca}.csr`, "-CA", `${ca}-ca.pem`, "-CAkey", `${ca}-ca.key`, "-CAcreateserial", "-out", `${ca}.pem`, "-days", "1", "-extfile", "ext");
  }
  mkdirSync(path.join(dir, ".config", "foxhole-vpn"), { recursive: true });
  writeFileSync(path.join(dir, ".config", "foxhole-vpn", "relay-ca.pem"), readFileSync(path.join(dir, "relay-ca.pem")));
  const env = { ...process.env, HOME: dir, NODE_EXTRA_CA_CERTS: path.join(dir, "network-ca.pem"), FOXHOLE_DNSCA_DIR: dir };
  delete env.NODE_TLS_REJECT_UNAUTHORIZED;
  delete env.SUDO_USER; // userHome() would take that user's home
  process.exit(spawnSync(process.execPath, [fileURLToPath(import.meta.url)], { env, stdio: "inherit" }).status ?? 1);
}

const dir = process.env.FOXHOLE_DNSCA_DIR;
const { DohClient } = await import("../dist/dns.js");
setTimeout(() => {
  console.error("FAIL - timed out");
  process.exit(1);
}, 15000).unref();

const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));
const QUERY = Buffer.from([0xab, 0xcd, 0x01, 0x00, 0, 1, 0, 0, 0, 0, 0, 0]);
const ANSWER = Buffer.from([0xab, 0xcd, 0x81, 0x80, 0, 1, 0, 1, 0, 0, 0, 0]);

// A DoH server with the certificate from `ca`, answering each POST
const doh = (ca) =>
  listen(
    tls.createServer({ key: readFileSync(path.join(dir, `${ca}.key`)), cert: readFileSync(path.join(dir, `${ca}.pem`)) }, (s) => {
      let buf = Buffer.alloc(0);
      s.on("error", () => {});
      s.on("data", (d) => {
        buf = Buffer.concat([buf, d]);
        const i = buf.indexOf("\r\n\r\n");
        if (i < 0) return;
        const len = Number(/content-length:\s*(\d+)/i.exec(buf.toString("latin1", 0, i))[1]);
        if (buf.length < i + 4 + len) return;
        const q = buf.subarray(i + 4, i + 4 + len);
        buf = buf.subarray(i + 4 + len);
        s.write(`HTTP/1.1 200 OK\r\nContent-Type: application/dns-message\r\nContent-Length: ${ANSWER.length}\r\nConnection: keep-alive\r\n\r\n`);
        s.write(Buffer.concat([q.subarray(0, 2), ANSWER.subarray(2)]));
      });
    }),
  );

// A SOCKS5 proxy (no auth) that takes every CONNECT to `port`
const socks = (port) =>
  listen(
    net.createServer((c) => {
      let stage = 0;
      c.on("error", () => {});
      const onData = () => {
        if (stage++ === 0) return void c.write(Buffer.from([0x05, 0x00]));
        c.removeListener("data", onData);
        c.write(Buffer.from([0x05, 0x00, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
        const up = net.connect(port, "127.0.0.1", () => (c.pipe(up), up.pipe(c)));
        up.on("error", () => c.destroy());
      };
      c.on("data", onData);
    }),
  );

const ask = async (ca) => {
  const client = new DohClient("127.0.0.1", await socks(await doh(ca)), "cloudflare-dns.com");
  try {
    return await client.query(QUERY);
  } finally {
    client.close();
  }
};

assert.deepEqual(await ask("network"), ANSWER, "a certificate from the network's CA (NODE_EXTRA_CA_CERTS) is trusted with the relay CA on disk");
assert.deepEqual(await ask("relay"), ANSWER, "one from the relay CA too (relay mode's own DoH)");
await assert.rejects(ask("stranger"), (err) => /certificate|issuer/i.test(`${err.code} ${err.message}`), "one from a CA of nobody's is refused");

console.log(`ok - DoH trusts the relay CA and Node's own, NODE_EXTRA_CA_CERTS' among them (Node ${process.versions.node}${process.versions.electron ? `, Electron ${process.versions.electron}` : ""})`);
process.exit(0);
