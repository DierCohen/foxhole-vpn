#!/usr/bin/env node
// Signs worker.json, the bridge's Worker's code (assets/bridge/worker.js) for every Foxhole that's out, with no release
// (src/worker.ts): each has the new code to copy then, and says where a user's Worker is an older one. Nobody's Worker
// changes by itself: it's on their own Cloudflare account, and they paste the code there.
//
// A new Worker: change assets/bridge/worker.js, raise its VERSION and src/bridge.ts's BRIDGE_VERSION by one (the same
// number), run npm test, try it on a spare Cloudflare account, then
//   npm run build && node sign-worker.mjs                 signs it: Settings say "its Worker is an older one"
//   npm run build && node sign-worker.mjs --urgent        and a dialog asks for the update on each start, till it's done
//   npm run build && node sign-worker.mjs --stop          and Foxhole doesn't connect through an older one at all. Only
//                                                         for a Worker that's unsafe to use: it may be all that gets
//                                                         someone through, and a Worker Cloudflare stopped is dead anyway
//   … --why "…" --why-fa "…" --why-ru "…"                 why, for the dialog (400 letters at most; its own words if none)
//   … --calm                                              no more --urgent, --stop nor --why (they're kept otherwise)
// It checks the code (it runs, answers a check with its VERSION, refuses another key), and writes worker.json: commit
// and push it. jsDelivr can keep the old one up to 12 hours: https://purge.jsdelivr.net/gh/DierCohen/foxhole-vpn@main/worker.json
// clears it. Apps look at each start, and every 6 hours.
//   FOXHOLE_WORKER="$PWD/worker.json" foxhole             Foxhole with this file in place of GitHub's: a look before it's pushed
//   node sign-worker.mjs --check                          only says what worker.json holds now
//
// The day bridges stop working: first ask your own Worker (foxhole bridge): what it says tells a Worker that's blocked
// from a network that blocks it. Tell everyone at once, with no bridge needed: hot.json's "notice" (sign-hot.mjs), "the
// bridge is down, use Fox Knocks Hub". Then the new Worker as above, if code mends it, and a post of the news that
// opens Settings → Bridge (news/README.md). An account Cloudflare suspended needs a new account, not new code.
//
// Its key isn't hot.json's, as this is code (src/worker.ts): ~/.foxhole-release/worker-ed25519.pem, or $FOXHOLE_WORKER_KEY.
//   node sign-worker.mjs --new-key    makes it, once. Back it up with the others
//   node sign-worker.mjs --lock       puts a passphrase on it, or changes it: asked for at each signing (or $FOXHOLE_WORKER_PASS)
import { createPrivateKey, createPublicKey, generateKeyPairSync, sign } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const here = (p) => fileURLToPath(new URL(p, import.meta.url));
const keyFile = process.env.FOXHOLE_WORKER_KEY || `${homedir()}/.foxhole-release/worker-ed25519.pem`;
const publicOf = (k) => createPublicKey(k).export({ type: "spki", format: "der" }).toString("base64");

/** A passphrase typed at the terminal, not shown. */
function ask(what) {
  if (!process.stdin.isTTY) throw new Error(`${what}: run this at a terminal, or set FOXHOLE_WORKER_PASS`);
  process.stderr.write(`${what}: `);
  return new Promise((resolve) => {
    let typed = "";
    process.stdin.setRawMode(true).setEncoding("utf8").resume();
    process.stdin.on("data", function heard(s) {
      for (const c of s) {
        if (c === "\x03") process.exit(130);
        if (c === "\r" || c === "\n") {
          process.stdin.off("data", heard).setRawMode(false).pause();
          process.stderr.write("\n");
          return resolve(typed);
        }
        typed = c === "\x7f" || c === "\b" ? typed.slice(0, -1) : typed + c;
      }
    });
  });
}

/** The key, its passphrase asked for where it has one. */
async function privateKey() {
  if (!existsSync(keyFile)) throw new Error(`no key at ${keyFile}: node sign-worker.mjs --new-key makes one`);
  const pem = readFileSync(keyFile, "utf8");
  if (!pem.includes("ENCRYPTED")) return createPrivateKey(pem);
  return createPrivateKey({ key: pem, passphrase: process.env.FOXHOLE_WORKER_PASS ?? (await ask(`${keyFile}'s passphrase`)) });
}

/**
 * What worker.json's data becomes: `code` in it, with what `was` there (its data, or null) says of older Workers kept
 * unless `opts` change it ({ urgent, stop, calm, why }). Throws where the code can't be given: a VERSION that went back,
 * or stayed though the code changed. Pure.
 */
export function workerData(code, version, was, opts = {}, issued = new Date().toISOString()) {
  if (was && version < was.version) throw new Error(`worker.js is version ${version}, and worker.json has ${was.version} already`);
  if (was && version === was.version && code !== was.code) throw new Error(`worker.js changed, and is still version ${version}: raise its VERSION and src/bridge.ts's BRIDGE_VERSION to ${version + 1}, or nobody is told of it`);
  const kept = opts.calm ? {} : { urgent: was?.urgent, stop: was?.stop, why: was?.why };
  const stop = opts.stop ? version : kept.stop;
  const urgent = opts.urgent || opts.stop ? version : kept.urgent;
  const why = opts.why && Object.keys(opts.why).length ? opts.why : kept.why;
  return { issued, version, code, ...(urgent && { urgent }), ...(stop && { stop }), ...(why && { why }) };
}

/** The Worker's code run here, with a stand-in for Cloudflare's connect(): it answers its check, and another key's not. */
export async function tryWorker(code, version, keyLine) {
  const importLine = 'import { connect } from "cloudflare:sockets";';
  if (!code.includes(importLine)) throw new Error("worker.js doesn't import connect() as it did: this check needs a look");
  const key = "a-key-to-try-it-with";
  const runs = code.replace(importLine, "const connect = () => { throw new Error('not here'); };").replace(keyLine, `const KEY = "${key}";`);
  const worker = (await import(`data:text/javascript,${encodeURIComponent(runs)}`)).default;
  const says = async (k) => {
    const res = await worker.fetch({ url: `https://a.b.workers.dev/${k}`, headers: new Headers() });
    return `${res.status} ${(await res.text()).trim()}`;
  };
  const [own, other, unset] = [await says(key), await says("another-key-000"), await says("YOUR_KEY")];
  if (own !== `200 foxhole bridge ${version}`) throw new Error(`worker.js answers its check "${own}"`);
  if (!other.startsWith("404") || !unset.startsWith("404")) throw new Error("worker.js answers a key that isn't its own");
}

async function main(args) {
  const value = { "--why": "en", "--why-fa": "fa", "--why-ru": "ru" };
  const flags = new Set();
  const why = {};
  for (let i = 0; i < args.length; i++) {
    if (value[args[i]]) {
      if (args[i + 1] === undefined || args[i + 1].startsWith("--")) throw new Error(`${args[i]} needs its words after it`);
      why[value[args[i]]] = args[++i];
    } else if (["--urgent", "--stop", "--calm", "--check", "--new-key", "--lock"].includes(args[i])) flags.add(args[i]);
    else throw new Error(`no such option: ${args[i]} (there are --urgent, --stop, --calm, --why, --why-fa, --why-ru, --check, --new-key and --lock)`);
  }

  if (flags.has("--new-key")) {
    if (existsSync(keyFile)) throw new Error(`${keyFile} is there already: another would leave the apps that trust this one without new Workers`);
    mkdirSync(dirname(keyFile), { recursive: true, mode: 0o700 });
    const { privateKey: k } = generateKeyPairSync("ed25519");
    writeFileSync(keyFile, k.export({ type: "pkcs8", format: "pem" }), { mode: 0o600, flag: "wx" });
    console.log(`made ${keyFile}: back it up (lost, the apps already out can't get a new Worker's code without a release)`);
    console.log(`Its public half, src/worker.ts's WORKER_KEY: ${publicOf(k)}`);
    console.log("Put a passphrase on it: node sign-worker.mjs --lock");
    return;
  }
  if (flags.has("--lock")) {
    const k = await privateKey();
    const pass = await ask("New passphrase");
    if (pass.length < 8) throw new Error("a passphrase of 8 letters or more");
    if ((await ask("Again")) !== pass) throw new Error("they aren't the same: nothing changed");
    writeFileSync(`${keyFile}.new`, k.export({ type: "pkcs8", format: "pem", cipher: "aes-256-cbc", passphrase: pass }), { mode: 0o600 });
    if (publicOf(createPrivateKey({ key: readFileSync(`${keyFile}.new`, "utf8"), passphrase: pass })) !== publicOf(k)) throw new Error(`${keyFile}.new isn't the same key: nothing changed`);
    renameSync(`${keyFile}.new`, keyFile);
    console.log(`${keyFile} has its passphrase. Keep it apart from the file: neither signs without the other`);
    return;
  }

  if (!existsSync(here("./dist/worker.js"))) throw new Error("the core isn't built: npm run build first");
  const { SIGNED_AS, WORKER_KEY, parseWorker, versionOf, workerFile } = await import("./dist/worker.js");
  const { BRIDGE_VERSION, KEY_LINE } = await import("./dist/bridge.js");
  const file = here("./worker.json");
  const was = existsSync(file) ? parseWorker(readFileSync(file, "utf8")) : null;
  if (existsSync(file) && !was) throw new Error("worker.json isn't one src/worker.ts takes: look at it, and remove it to start anew");
  const says = (d) => `version ${d.version}${d.stop ? `, older than ${d.stop} not used` : ""}${d.urgent ? `, older than ${d.urgent} asked to update at each start` : ""}${d.why ? `, because: ${d.why.en ?? Object.values(d.why)[0]}` : ""}`;
  if (flags.has("--check")) return console.log(was ? `worker.json: ${says(was)} (issued ${was.issued})` : "no worker.json: every Foxhole has the code it came with");

  const code = readFileSync(here("./assets/bridge/worker.js"), "utf8");
  const version = versionOf(code);
  if (version === null) throw new Error("worker.js has no one line that says const VERSION = <number>;");
  if (version !== BRIDGE_VERSION) throw new Error(`worker.js is version ${version}, and src/bridge.ts's BRIDGE_VERSION ${BRIDGE_VERSION}: make them the same, and build`);
  await tryWorker(code, version, KEY_LINE);
  const data = workerData(code, version, was, { urgent: flags.has("--urgent"), stop: flags.has("--stop"), calm: flags.has("--calm"), why });
  const taken = workerFile(data);
  if (!taken) throw new Error("the apps wouldn't take this worker.json (src/worker.ts workerFile)");
  for (const l of Object.keys(data.why ?? {})) if (!taken.why?.[l]) throw new Error(`the reason in "${l}" is empty, or longer than 400 letters`);
  const k = await privateKey();
  if (publicOf(k) !== WORKER_KEY) throw new Error("this isn't the key src/worker.ts trusts");
  const sig = sign(null, Buffer.from(SIGNED_AS + JSON.stringify(data)), k).toString("base64");
  const text = `${JSON.stringify({ data, sig }, null, 2)}\n`;
  if (!parseWorker(text)) throw new Error("the signature doesn't verify");
  writeFileSync(file, text);
  console.log(`worker.json signed: ${says(data)} (issued ${data.issued})`);
  console.log("Commit and push it, then open https://purge.jsdelivr.net/gh/DierCohen/foxhole-vpn@main/worker.json");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  main(process.argv.slice(2)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
