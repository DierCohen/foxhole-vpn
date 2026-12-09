#!/usr/bin/env node
// Signs and seals hub.json, the hub's HTTPS proxies (src/hub.ts): "Fox Knocks Hub"'s last servers, which a Foxhole uses
// only where none of Firefox VPN's gateways answer. Each proxy is as its provider lists it, pasted as it is:
//   { "username", "password", "region", "regionName", "regionDescription", "type", "protocol", "port", "rpz_port",
//     "addresses": ["name.example.com"], "config" }
// Foxhole reads its login, its protocol ("https": TLS to the proxy; any other is left out), its port, its addresses
// (each one a proxy) and where it is (regionDescription, for the log).
//
// hub.json is the list signed, as sign-hot.mjs signs hot.json and with the same key (~/.foxhole-release/hot-ed25519.pem,
// or $FOXHOLE_HOT_KEY) but as the hub's (src/hub.ts SIGNED_AS), then sealed: encrypted with the hub's key,
// ~/.foxhole-release/hub.key (or $FOXHOLE_HUB_KEY), which no file in the repo has. The apps get it as they're built
// (hub-key.mjs; release.yml has it as the repository's secret FOXHOLE_HUB_KEY), so GitHub and its mirrors show no proxy
// and no login. It keeps the list out of plain sight, not from a censor who takes an app apart for its key.
//   node sign-hub.mjs --new-key                  makes the hub's key, once. Back it up with hot-ed25519.pem, and give it
//                                                to GitHub's builds: gh secret set FOXHOLE_HUB_KEY < ~/.foxhole-release/hub.key
//   npm run build && node sign-hub.mjs list.json …   its proxies become those of the lists given, in their order: each
//                                                the provider's answer as it is (an array of them, or { "proxies": [...] }),
//                                                kept outside the repo (one in it could be pushed as it is)
//   npm run build && node sign-hub.mjs           signs and seals hub.json's own proxies again (a new "issued": still good)
//   npm run build && node sign-hub.mjs --show    prints what hub.json holds, opened
// Each proxy is tried first, as Foxhole tries one (TLS to it, its certificate by its name, a CONNECT on its login, and
// a page through it, which says where it exits), and how that went is said. One that fails is signed all the same (it
// may answer on other networks than this one), unless --working is given: then it's left out. --no-check tries none.
// It sets data.issued to now (a Foxhole takes only a list issued after the one it has), keeps the rest of data
// ("expires": "<ISO>", from when the whole list is ignored), and writes hub.json: commit and push it.
// jsDelivr can keep the old one up to 12 hours: https://purge.jsdelivr.net/gh/DierCohen/foxhole-vpn@main/hub.json clears it.
//   FOXHOLE_HUB="$PWD/hub.json" foxhole     (or the app, from gui/: npm start) Foxhole with this file's proxies in place
//                                           of GitHub's: a look at a list before it's pushed (in a build with the key)
import { createPrivateKey, createPublicKey, randomBytes, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { isIP } from "node:net";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import tls from "node:tls";
import { fileURLToPath } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith("--")));
const unknown = [...flags].filter((f) => !["--working", "--no-check", "--new-key", "--show"].includes(f));
if (unknown.length) throw new Error(`no such option: ${unknown.join(" ")} (there are --working, --no-check, --new-key and --show)`);
const lists = args.filter((a) => !a.startsWith("--"));
if (flags.has("--working") && flags.has("--no-check")) throw new Error("--working needs the check that --no-check skips");

// the hub's key: made once, never in the repo
const keyFile = `${homedir()}/.foxhole-release/hub.key`;
if (flags.has("--new-key")) {
  if (existsSync(keyFile)) throw new Error(`${keyFile} is there already: another would leave the apps built with this one unable to open the next hub.json`);
  mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 });
  writeFileSync(keyFile, `${randomBytes(32).toString("base64")}\n`, { mode: 0o600, flag: "wx" });
  console.log(`made ${keyFile}: back it up with hot-ed25519.pem (lost, the apps already out can't open a list sealed with a new one)`);
  console.log(`GitHub's builds need it too: gh secret set FOXHOLE_HUB_KEY < ${keyFile}`);
  console.log("Then npm run build (it goes into dist/hubkey.js) and node sign-hub.mjs");
  process.exit(0);
}

if (!existsSync(here("./dist/hub.js"))) throw new Error("the core isn't built: npm run build first");
const { SIGNED_AS, keyOf, openHub, parseHub, proxiesOf, sealHub } = await import("./dist/hub.js");
const sealKey = keyOf(process.env.FOXHOLE_HUB_KEY || (existsSync(keyFile) ? readFileSync(keyFile, "utf8") : ""));
if (!sealKey) throw new Error(`no hub key ($FOXHOLE_HUB_KEY, or ${keyFile}): node sign-hub.mjs --new-key makes one`);

const file = here("./hub.json");
const opened = existsSync(file) ? openHub(readFileSync(file, "utf8"), sealKey) : null;
if (existsSync(file) && !opened && !lists.length) throw new Error("hub.json doesn't open with this key (sealed with another, or not sealed): give the lists to sign");
const data = opened ? (JSON.parse(opened).data ?? {}) : {};
if (flags.has("--show")) {
  console.log(JSON.stringify(data, null, 2));
  process.exit(0);
}

const key = createPrivateKey(readFileSync(process.env.FOXHOLE_HOT_KEY ?? `${homedir()}/.foxhole-release/hot-ed25519.pem`));
const pub = createPublicKey(key).export({ type: "spki", format: "der" }).toString("base64");
if (!readFileSync(here("./src/hot.ts"), "utf8").includes(pub)) throw new Error("this isn't the key src/hot.ts trusts");

// a provider's list kept in the repo could be committed and pushed as it is: what the seal is there to prevent
const repo = here("./");
for (const path of lists) if (resolve(path).startsWith(repo)) throw new Error(`${path} is in the repo: keep the lists outside it (~/.foxhole-release/, say), as anything in it can end up on GitHub`);
/** A list file's proxies: an array of them, or an object with "proxies". */
const entriesIn = (path) => {
  const got = JSON.parse(readFileSync(path, "utf8"));
  const list = Array.isArray(got) ? got : got?.proxies;
  if (!Array.isArray(list)) throw new Error(`${path}: no list of proxies in it (an array, or { "proxies": [...] })`);
  return list;
};
const entries = lists.length ? lists.flatMap(entriesIn) : (data.proxies ?? []);

// what Foxhole will read of each: none, and it's left out
const taken = [];
for (const [i, e] of entries.entries()) {
  const proxies = proxiesOf(e);
  if (proxies.length) taken.push({ entry: e, proxies });
  else console.log(`left out: entry ${i + 1} (${JSON.stringify(e?.addresses ?? e)?.slice(0, 80)}): not an HTTPS proxy Foxhole can use (protocol, port, addresses or login)`);
}

/**
 * `p` tried as Foxhole tries a hub proxy: TLS to it (its certificate checked against its name), a CONNECT on its login to
 * Cloudflare's port 80, and its trace page through that (proxy.ts checkVpn asks the same page). Where it exits, and how
 * long it took; or why it failed.
 */
function tryProxy(p, ms = 15_000) {
  return new Promise((resolve) => {
    const start = Date.now();
    const s = tls.connect({ host: p.host, port: p.port, ...(!isIP(p.host) && { servername: p.host }), ALPNProtocols: ["http/1.1"] });
    let got = Buffer.alloc(0);
    let through = false;
    const done = (r) => {
      clearTimeout(timer);
      s.destroy();
      resolve({ ...r, ms: Date.now() - start });
    };
    const timer = setTimeout(() => done({ ok: false, why: through ? "nothing came back through it" : "no answer" }), ms);
    s.on("error", (e) => done({ ok: false, why: e.code ?? e.message }));
    s.once("secureConnect", () => {
      const login = p.username || p.password ? `Proxy-Authorization: Basic ${Buffer.from(`${p.username}:${p.password}`).toString("base64")}\r\n` : "";
      s.write(`CONNECT www.cloudflare.com:80 HTTP/1.1\r\nHost: www.cloudflare.com:80\r\n${login}\r\n`);
    });
    s.on("data", (d) => {
      got = Buffer.concat([got, d]);
      const end = got.indexOf("\r\n\r\n");
      if (end < 0) return;
      if (!through) {
        const status = got.toString("latin1", 0, got.indexOf("\r\n"));
        if (!/^HTTP\/1\.[01] 200\b/.test(status)) return done({ ok: false, why: status.trim() || "a bad answer" });
        through = true;
        got = got.subarray(end + 4);
        s.write("GET /cdn-cgi/trace HTTP/1.1\r\nHost: www.cloudflare.com\r\nUser-Agent: foxhole\r\nConnection: close\r\n\r\n");
        return;
      }
      const text = got.toString("utf8");
      const ip = /^ip=(.+)$/m.exec(text)?.[1], loc = /^loc=(.+)$/m.exec(text)?.[1];
      if (ip && loc) done({ ok: true, ip: ip.trim(), loc: loc.trim() });
    });
  });
}

let failed = 0;
if (!flags.has("--no-check")) {
  const all = taken.flatMap((t) => t.proxies.map((p) => ({ t, p })));
  console.log(`trying ${all.length} prox${all.length === 1 ? "y" : "ies"}…`);
  const queue = [...all];
  await Promise.all(
    Array.from({ length: Math.min(8, queue.length) }, async () => {
      for (let job; (job = queue.shift()); ) {
        const r = await tryProxy(job.p);
        job.ok = r.ok;
        if (!r.ok) failed++;
        const name = `${job.p.host}:${job.p.port}`;
        console.log(r.ok ? `  ✓ ${name}  exits in ${r.loc} as ${r.ip}  (${r.ms} ms)${job.p.place ? `  · ${job.p.place}` : ""}` : `  ✗ ${name}  ${r.why}`);
      }
    }),
  );
  if (flags.has("--working")) {
    // only the addresses that answered: an entry none of whose did is left out
    for (const t of taken) {
      const good = new Set(all.filter((j) => j.t === t && j.ok).map((j) => j.p.host));
      t.entry = { ...t.entry, addresses: (t.entry.addresses ?? []).filter((a) => good.has(a)) };
    }
  }
}

if (data.expires && Date.parse(data.expires) <= Date.now()) console.log(`note: its "expires" (${data.expires}) is past: every Foxhole ignores this list`);
const proxies = taken.map((t) => t.entry).filter((e) => proxiesOf(e).length);
if (!proxies.length) throw new Error("no proxy to sign: hub.json is left as it was");
const signed = { ...data, issued: new Date().toISOString(), proxies };
const sig = sign(null, Buffer.from(SIGNED_AS + JSON.stringify(signed)), key).toString("base64");
const text = sealHub(JSON.stringify({ data: signed, sig }), sealKey);
const back = parseHub(text, undefined, sealKey); // as a Foxhole built with the key reads it, signed with the key it trusts
if (!back) throw new Error("the sealed file doesn't read back: nothing written");
writeFileSync(file, text);
const n = back.proxies.length;
console.log(`hub.json signed and sealed, issued ${signed.issued}: ${n} prox${n === 1 ? "y" : "ies"}${failed ? ` (${failed} didn't answer here${flags.has("--working") ? ": left out" : ""})` : ""}`);
