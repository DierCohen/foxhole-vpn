// node test/hub.test.mjs: the hub (hub.ts): hub.json's proxies, only what its key signed as the hub's and sealed with
// the hub's key (nothing of it in the clear, nor changed), as Foxhole reads them (the provider's entries as they're
// pasted: the HTTPS ones, each address a proxy, a login as it should be, where it is); the repo's hub.json, sealed; from
// a mirror (a stand-in here) to ~/.config in a throwaway HOME, told of; none in a build without the key; then a hub proxy
// in use (proxy.ts), a stand-in HTTPS proxy that wants its login: each CONNECT signed in with that (HTTP Basic), no pass
// of Mozilla's asked for, the internet checked through it, a tunnel while the VPN's off, UDP refused, and a wrong login
// or a silent proxy said as the hub's. The proxies and logins here are made up.
process.env.NODE_TLS_REJECT_UNAUTHORIZED = "0"; // the stand-ins' self-signed localhost certificate

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { mkdtempSync, readFileSync } from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";

const home = mkdtempSync(path.join(os.tmpdir(), "foxhole-hub-"));
process.env.HOME = process.env.USERPROFILE = home; // the kept hub.json, and the data counts, go here, not in ~/.config
delete process.env.FOXHOLE_HUB;
const { HUB_MIRRORS, SIGNED_AS, hub, hubProxies, keyOf, onHub, openHub, parseHub, refreshHub, sealHub, trustForTest } = await import("../dist/hub.js");
const { HUB_KEY } = await import("../dist/hubkey.js");
const { withHub } = await import("../dist/serverlist.js");
const { VpnCheckError, checkVpn, startProxy, vpnTunnel } = await import("../dist/proxy.js");

setTimeout(() => {
  console.error("FAIL - test timed out");
  process.exit(1);
}, 40000).unref();

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const aes = randomBytes(32); // the hub's key, this test's
trustForTest(publicKey, aes);
const signed = (data, { key = privateKey, as = SIGNED_AS } = {}) => JSON.stringify({ data, sig: sign(null, Buffer.from(as + JSON.stringify(data)), key).toString("base64") });
const sealed = (data, opts) => sealHub(signed(data, opts), aes);

// ── only what the key signed, as the hub's; each entry as its provider lists it
const ENTRY = { username: "test-user-0123", password: "test-pass-4567", region: "fr-prs", regionName: "Paris", regionDescription: "France, Paris", type: 0, protocol: "https", port: 40478, rpz_port: 0, addresses: ["alpha-fr.proxy.example"], config: "" };
const data = { issued: "2026-12-05T10:00:00.000Z", proxies: [ENTRY, { ...ENTRY, port: 52476, rpz_port: 0, addresses: ["beta-fr.proxy.example"] }] };
const login = { username: ENTRY.username, password: ENTRY.password, place: "France, Paris", country: "FR" };
const both = { issued: data.issued, proxies: [{ host: "alpha-fr.proxy.example", port: 40478, ...login }, { host: "beta-fr.proxy.example", port: 52476, ...login }] };
assert.deepEqual(parseHub(sealed(data), publicKey), both);
assert.equal(parseHub(sealed(data, { as: "" }), publicKey), null, "signed as hot.json is: not taken for the hub's");
assert.equal(parseHub(sealed(data, { as: "foxhole-news\n" }), publicKey), null, "signed as the news: not the hub's");
const forged = JSON.parse(signed(data));
forged.data.proxies[0].addresses = ["evil.example"];
assert.equal(parseHub(sealHub(JSON.stringify(forged), aes), publicKey), null, "a proxy changed after signing (and sealed again: the hub's key can't sign)");
assert.equal(parseHub(sealed(data, { key: generateKeyPairSync("ed25519").privateKey }), publicKey), null, "another key");
assert.equal(parseHub(sealed(data)), null, "not the key Foxhole trusts");
for (const bad of [null, "", "{}", "[1]", "null", JSON.stringify({ data }), JSON.stringify({ data, sig: "AAAA" })]) assert.equal(parseHub(bad, publicKey), null, String(bad));
for (const bad of [{}, { data }, { data, sig: "AAAA" }]) assert.equal(parseHub(sealHub(JSON.stringify(bad), aes), publicKey), null, `sealed: ${JSON.stringify(bad)}`);
assert.equal(parseHub(sealed({ proxies: [] }), publicKey), null, "no issued");
assert.equal(parseHub(sealed({ issued: "soon", proxies: [] }), publicKey), null);
assert.equal(parseHub(sealed({ ...data, expires: "never" }), publicKey), null);
assert.equal(parseHub(sealed({ issued: data.issued, proxies: ENTRY }), publicKey), null, "proxies that aren't a list");
assert.deepEqual(parseHub(sealed({ issued: data.issued, proxies: [] }), publicKey), { issued: data.issued, proxies: [] }, "an empty list: none");
assert.equal(parseHub(sealed({ ...data, expires: "2027-01-01T00:00:00.000Z" }), publicKey).expires, "2027-01-01T00:00:00.000Z");

const one = (e) => parseHub(sealed({ issued: data.issued, proxies: [e] }), publicKey).proxies;
assert.deepEqual(one({ ...ENTRY, protocol: "http" }), [], "plain HTTP (a login and CONNECT in the clear): not taken");
assert.deepEqual(one({ ...ENTRY, protocol: "socks5" }), [], "a kind Foxhole doesn't speak");
assert.equal(one({ ...ENTRY, protocol: "HTTPS" }).length, 1, "its case aside");
for (const port of [0, 70000, "443", 1.5, undefined]) assert.deepEqual(one({ ...ENTRY, port }), [], `port ${port}`);
assert.deepEqual(one({ ...ENTRY, addresses: ["a.example", "bad host", "", 5, "-x.example", "1.2.3.4", "2001:db8::1", "a.example"] }).map((p) => p.host), ["a.example", "1.2.3.4", "2001:db8::1"], "each address a proxy, once; what's no name or address, dropped");
assert.deepEqual(one({ ...ENTRY, addresses: "a.example" }), [], "addresses that aren't a list");
assert.deepEqual(one({ ...ENTRY, username: "a:b" }), [], "a colon in the user: Basic's user:password can't say it");
assert.deepEqual(one({ ...ENTRY, password: "with space" }), [], "a login with a space or a line break: not one to send");
assert.deepEqual(one({ ...ENTRY, password: "a\r\nX-Evil: 1" }), []);
assert.deepEqual(one({ ...ENTRY, username: 5 }), []);
assert.deepEqual(one({ ...ENTRY, username: undefined, password: undefined }), [{ host: "alpha-fr.proxy.example", port: 40478, username: "", password: "", place: "France, Paris", country: "FR" }], "no login: none sent");
assert.equal(one({ ...ENTRY, password: "p:w~!" })[0].password, "p:w~!", "a colon in the password: it's after the first");
assert.equal(one({ ...ENTRY, regionDescription: undefined })[0].place, "Paris", "where it is: its region's name, else its code");
assert.equal(one({ ...ENTRY, regionDescription: "", regionName: undefined })[0].place, "fr-prs");
assert.equal("place" in one({ ...ENTRY, regionDescription: undefined, regionName: undefined, region: undefined })[0], false);
assert.equal(one({ ...ENTRY, regionDescription: "x\u0007" })[0].place, "Paris", "a place with a control character: not taken");
// its country, where Cloudflare's trace doesn't say where it comes out: its region's start, as ISO 3166 writes it
assert.equal(one({ ...ENTRY, region: "nl" })[0].country, "NL");
assert.equal(one({ ...ENTRY, region: "uk-lon" })[0].country, "GB", "the UK's is GB");
assert.equal(one({ ...ENTRY, region: "us_nyc" })[0].country, "US");
for (const region of [undefined, "", "paris", "f", 5, "fr1"]) assert.equal("country" in one({ ...ENTRY, region })[0], false, `region ${region}: no country`);
const twice = parseHub(sealed({ issued: data.issued, proxies: [ENTRY, { ...ENTRY, username: "other" }] }), publicKey).proxies;
assert.deepEqual(twice.map((p) => p.username), [ENTRY.username], "the same address and port twice: the first");
assert.equal(parseHub(sealed({ issued: data.issued, proxies: Array.from({ length: 450 }, (_, i) => ({ ...ENTRY, port: 1000 + i })) }), publicKey).proxies.length, 400, "no more than 400");

// ── sealed with the hub's key (AES-256-GCM): nothing of the list in the clear, opened with that key alone, not changed
const text = sealed(data);
const file = JSON.parse(text);
assert.deepEqual(Object.keys(file).sort(), ["iv", "k", "sealed", "v"], "a sealed list: its format, which key, its IV and the sealed bytes, nothing else");
// none of the list in the sealed bytes, nor a field of it beside them (a name in quotes: base64 has none), looked for
// in the bytes (the base64 text, being random, may spell out a short word by chance)
const bytes = Buffer.from(file.sealed, "base64");
for (const clear of ["alpha-fr", "proxy.example", ENTRY.username, ENTRY.password, "https", "Paris", "issued", "proxies", "regionDescription"]) assert.ok(!bytes.includes(clear) && !text.includes(`"${clear}`), `${clear}: not in it in the clear`);
assert.ok(!text.includes('"sig"') && !text.includes('"data"'), "nor the signed file's fields");
assert.equal(parseHub(signed(data), publicKey), null, "signed but not sealed: not taken");
assert.equal(parseHub(text, publicKey, randomBytes(32)), null, "another key: it doesn't open");
assert.equal(parseHub(text, publicKey, null), null, "a build with no key: no list");
assert.equal(openHub(text, aes).trimEnd(), signed(data), "opened: the signed list, padded with spaces");
const changed = (field, at) => {
  const f = JSON.parse(text);
  const b = Buffer.from(f[field], "base64");
  b[at < 0 ? b.length + at : at] ^= 1;
  return JSON.stringify({ ...f, [field]: b.toString("base64") });
};
assert.equal(parseHub(changed("sealed", 0), publicKey), null, "a bit of it changed");
assert.equal(parseHub(changed("sealed", -1), publicKey), null, "its tag changed");
assert.equal(parseHub(changed("iv", 0), publicKey), null, "its IV changed");
assert.equal(parseHub(JSON.stringify({ ...file, sealed: Buffer.from(file.sealed, "base64").subarray(0, -16).toString("base64") }), publicKey), null, "its tag cut off");
assert.equal(parseHub(JSON.stringify({ ...file, v: 2 }), publicKey), null, "a format this Foxhole doesn't know");
assert.equal(parseHub(JSON.stringify({ ...file, k: "0".repeat(16) }), publicKey), null, "said to be another key's");
const again = sealed(data);
assert.notEqual(JSON.parse(again).iv, file.iv, "a new IV each time it's sealed");
assert.deepEqual(parseHub(again, publicKey), both);
assert.equal(sealed({ issued: data.issued, proxies: [ENTRY] }).length, text.length, "one proxy or two: the same size, padded");
assert.equal(sealed({ issued: data.issued, proxies: Array.from({ length: 100 }, (_, i) => ({ ...ENTRY, port: 1000 + i })) }).length > text.length, true, "a hundred: the next size up");
assert.throws(() => sealHub("x".repeat(262_145), aes), /at most 262144/, "more than a hub.json holds");
assert.ok(keyOf(aes.toString("base64")).equals(aes) && keyOf(`${aes.toString("base64")}\n`).equals(aes), "a key as it's written (and a line break after it)");
for (const bad of [null, undefined, "", "short", randomBytes(16).toString("base64")]) assert.equal(keyOf(bad), null, `not a key: ${bad}`);

// ── the repo's hub.json: sealed, nothing of it in the clear; opened, where this build has the key, and signed by the
// developer's as the hub's, each of its proxies one Foxhole can use
const repo = readFileSync(new URL("../hub.json", import.meta.url), "utf8");
assert.deepEqual(Object.keys(JSON.parse(repo)).sort(), ["iv", "k", "sealed", "v"], "the repo's hub.json is sealed");
assert.ok(!/"(username|password|addresses|protocol|proxies|data|sig)"/.test(repo), "no login, address or anything else of the list in the clear");
if (HUB_KEY) {
  const repoHub = parseHub(repo, undefined, keyOf(HUB_KEY));
  assert.ok(repoHub && repoHub.proxies.length >= 1, "it opens with this build's key, and the key src/hot.ts trusts signed it as the hub's");
  // one proxy per host and port (parseHub): the list can name one twice, with two logins
  const listed = JSON.parse(openHub(repo, keyOf(HUB_KEY))).data.proxies.flatMap((e) => e.addresses.map((a) => `${a}:${e.port}`));
  assert.equal(repoHub.proxies.length, new Set(listed).size, "each address of each entry read, once");
} else console.log("# SKIP the repo's hub.json opened: this build has no hub key (hub-key.mjs)");

// ── from a mirror to ~/.config, as it came (sealed); told of; none in a build without the key
const dir = mkdtempSync(path.join(os.tmpdir(), "foxhole-hub-tls-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(dir, "k.pem"), "-out", path.join(dir, "c.pem"), "-days", "1", "-subj", "/CN=localhost"], { stdio: "ignore" });
const KEYS = { key: readFileSync(path.join(dir, "k.pem")), cert: readFileSync(path.join(dir, "c.pem")) };
let published = sealed(data);
const mirror = https.createServer(KEYS, (req, res) => (req.url === "/hub.json" ? res.end(published) : res.writeHead(404).end()));
await new Promise((r) => mirror.listen(0, "127.0.0.1", r));
const at = `https://127.0.0.1:${mirror.address().port}`;
HUB_MIRRORS.splice(0, HUB_MIRRORS.length, `${at}/hub.json`, `${at}/gone.json`);
assert.equal(hub(), null, "none yet");
assert.deepEqual(hubProxies(), []);
let told = 0;
onHub(() => told++);
await Promise.all([refreshHub(), refreshHub()]); // one asked for while another's under way: that one
assert.equal(told, 1, "a new one is told of, once");
assert.deepEqual(hub(), parseHub(published, publicKey));
const kept = readFileSync(path.join(home, ".config", "foxhole-vpn", "hub.json"), "utf8");
assert.equal(kept, published, "kept as it came: sealed on this disk too");
assert.ok(!kept.includes("alpha-fr"));
const list = [{ code: "HUB", name: "Fox Knocks Hub", locked: false, available: true, servers: [{ hostname: "p.m1.fastly-masque.net", port: 2499, quarantined: false }] }];
assert.deepEqual(withHub(list)[0].servers.slice(1).map((s) => `${s.hostname}:${s.port}`).sort(), ["alpha-fr.proxy.example:40478", "beta-fr.proxy.example:52476"], "the location's last servers: the kept list's");
trustForTest(publicKey, null);
assert.equal(hub(), null, "a build without the key (one the developer didn't make): no hub");
assert.deepEqual(withHub(list)[0].servers.length, 1, "Fox Knocks Hub: Firefox VPN's own alone");
trustForTest(publicKey, aes);
mirror.close();

// ── a hub proxy in use: a stand-in HTTPS proxy, which wants its login, and carries each CONNECT to a stand-in site
const echo = net.createServer((s) => s.pipe(s));
const echoPort = await new Promise((r) => echo.listen(0, "127.0.0.1", () => r(echo.address().port)));
const site = http.createServer((req, res) => res.end("ip=203.0.113.7\nloc=NL\n")); // ipify's and Cloudflare's trace, as checkVpn asks them
const sitePort = await new Promise((r) => site.listen(0, "127.0.0.1", () => r(site.address().port)));
const heads = [];
const GOOD = `Basic ${Buffer.from("u:p:w").toString("base64")}`;
const proxy = tls.createServer(KEYS, (s) => {
  s.on("error", () => {});
  let buf = Buffer.alloc(0);
  const onData = (d) => {
    buf = Buffer.concat([buf, d]);
    const end = buf.indexOf("\r\n\r\n");
    if (end < 0) return;
    s.removeListener("data", onData);
    const head = buf.toString("latin1", 0, end);
    heads.push(head);
    const auth = /^Proxy-Authorization: (.*)$/im.exec(head)?.[1];
    if (auth !== GOOD) return s.end("HTTP/1.1 407 Proxy Authentication Required\r\nProxy-Authenticate: Basic realm=\"hub\"\r\n\r\n");
    const [host, port] = /^CONNECT (\S+):(\d+) /.exec(head).slice(1);
    const t = net.connect(host === "127.0.0.1" ? Number(port) : sitePort, "127.0.0.1", () => {
      s.write("HTTP/1.1 200 Connection established\r\n\r\n");
      const rest = buf.subarray(end + 4);
      if (rest.length) t.write(rest);
      s.pipe(t).pipe(s);
    });
    t.on("error", () => s.destroy());
  };
  s.on("data", onData);
});
const proxyPort = await new Promise((r) => proxy.listen(0, "127.0.0.1", () => r(proxy.address().port)));
let passAsked = 0;
const hubConn = (password = "p:w", port = proxyPort) => {
  // by its name: a pinned address (global mode's) that's the site's too would be taken for the loop through the tun
  const server = { hostname: "localhost", port, quarantined: false, hub: { username: "u", password, place: "Netherlands, Haarlem" } };
  return {
    server,
    anyServer: server,
    async currentPass() {
      passAsked++;
      throw new Error("Mozilla isn't reached here"); // a hub proxy mustn't need it
    },
  };
};
const read = (sock) => new Promise((r) => sock.once("data", r));
const write = (sock, buf) => new Promise((r) => sock.write(buf, r));

// through the local proxy, as an app's connection goes: SOCKS5 and HTTP CONNECT
const conn = hubConn();
const handle = await startProxy(conn, "127.0.0.1", 0);
const c = net.connect(handle.port, "127.0.0.1");
c.on("error", () => {});
await write(c, Buffer.from([0x05, 0x01, 0x00]));
assert.deepEqual([...(await read(c)).subarray(0, 2)], [0x05, 0x00]);
await write(c, Buffer.from([0x05, 0x01, 0x00, 0x01, 127, 0, 0, 1, echoPort >> 8, echoPort & 0xff]));
assert.equal((await read(c))[1], 0x00, "SOCKS5 CONNECT through the hub's proxy");
await write(c, "ping through the hub");
assert.equal((await read(c)).toString(), "ping through the hub", "and data round-trips");
c.destroy();
const h = net.connect(handle.port, "127.0.0.1");
h.on("error", () => {});
await write(h, `CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\nHost: 127.0.0.1:${echoPort}\r\n\r\n`);
assert.match((await read(h)).toString(), /^HTTP\/1\.1 200 /, "HTTP CONNECT through it too");
h.destroy();
const sent = heads.filter((x) => x.startsWith(`CONNECT 127.0.0.1:${echoPort} `));
assert.ok(sent.length >= 2 && sent.every((x) => x.includes(`Proxy-Authorization: ${GOOD}`)), "each CONNECT signed in with its own login, HTTP Basic");
assert.ok(!heads.some((x) => /Bearer/.test(x)), "no pass of Mozilla's sent to it");
assert.equal(passAsked, 0, "no pass asked for");
// UDP: a hub proxy carries TCP alone, so an app's UDP finds no way (as with the relay) and falls back
const u = net.connect(handle.port, "127.0.0.1");
u.on("error", () => {});
await write(u, Buffer.from([0x05, 0x01, 0x00]));
await read(u);
await write(u, Buffer.from([0x05, 0x03, 0x00, 0x01, 0, 0, 0, 0, 0, 0]));
assert.equal((await read(u))[1], 0x07, "SOCKS5 UDP ASSOCIATE: command not supported");
u.destroy();
await handle.close();

// the internet checked through it before it's in use (a connect's checkVpn), and a tunnel while the VPN's off (an update)
await checkVpn(conn, conn.server, 5000);
assert.equal(passAsked, 0, "its check asks no pass either");
const t = await vpnTunnel(conn, { host: "127.0.0.1", port: echoPort });
t.write("an update's download");
assert.equal((await read(t)).toString(), "an update's download", "a tunnel through it while the VPN's off");
t.destroy();
assert.equal(passAsked, 0);

// a wrong login: refused, said as the hub's; the connection fails, nothing retried on a pass
const wrong = hubConn("nope");
await assert.rejects(checkVpn(wrong, wrong.server, 5000), (err) => err instanceof VpnCheckError && err.answered && /^the hub's proxy refused it: HTTP\/1\.1 407 /.test(err.message));
const handle2 = await startProxy(wrong, "127.0.0.1", 0);
const w = net.connect(handle2.port, "127.0.0.1");
w.on("error", () => {});
await write(w, `CONNECT 127.0.0.1:${echoPort} HTTP/1.1\r\n\r\n`);
assert.match((await read(w)).toString(), /^HTTP\/1\.1 502 /, "through the local proxy: the connection fails");
w.destroy();
await handle2.close();
assert.equal(passAsked, 0, "and no pass is asked for then either");
// a proxy that isn't there: said blocked here, as the hub's
const gone = net.createServer();
const gonePort = await new Promise((r) => gone.listen(0, "127.0.0.1", () => r(gone.address().port)));
await new Promise((r) => gone.close(r));
const nobody = hubConn("p:w", gonePort);
await assert.rejects(checkVpn(nobody, nobody.server, 3000), (err) => err instanceof VpnCheckError && !err.answered && /^the hub's proxy doesn't answer on this network \(ECONNREFUSED\): it seems blocked here$/.test(err.message));
await assert.rejects(vpnTunnel(nobody, { host: "127.0.0.1", port: echoPort }), /^Error: the hub's proxy: /);

proxy.close();
site.close();
echo.close();
console.log("ok - hub: signed as the hub's and sealed, its entries as Foxhole reads them, the repo's sealed, from a mirror, none without the key, and a hub proxy in use on its own login, no pass, no UDP");
process.exit(0);
