// The stand-in core (NATIVE-UI.md): in place of gui/controller.js in a test build (gradlew -Pstandin, debug only),
// fixed states for the native screens and the window to be checked side by side. Never shipped.
//
// The states are switched from the computer, over a local port:
//   adb forward tcp:7787 tcp:7787
//   node standin/switch.mjs connected low fa
// Each word is a state below, laid over the ones before it (signed out, connecting, connected, …, and the languages);
// a JSON object is laid over them too, as it is. The actions answer as a core would, roughly: the power button
// connects and disconnects, the mode switches, a location's picked.
import { EventEmitter } from "node:events";
import net from "node:net";

const PORT = 7787;
const COUNTRIES = [
  ["US", "United States"], ["GB", "United Kingdom"], ["DE", "Germany"], ["NL", "Netherlands"], ["FR", "France"],
  ["SE", "Sweden"], ["CH", "Switzerland"], ["CA", "Canada"], ["JP", "Japan"], ["AU", "Australia"], ["SG", "Singapore"],
  ["ES", "Spain"], ["IT", "Italy"], ["BR", "Brazil"], ["MX", "Mexico"], ["FI", "Finland"], ["NO", "Norway"], ["DK", "Denmark"],
  ["IE", "Ireland"], ["AT", "Austria"], ["BE", "Belgium"], ["BG", "Bulgaria"], ["PT", "Portugal"], ["NZ", "New Zealand"],
  ["KR", "South Korea"], ["MY", "Malaysia"], ["TH", "Thailand"], ["PH", "Philippines"], ["ZA", "South Africa"],
  ["AR", "Argentina"], ["CL", "Chile"], ["CO", "Colombia"], ["PE", "Peru"], ["GH", "Ghana"],
].map(([code, name], i) => ({ code, name, locked: false, available: i !== 6 }));
const RELAY_ROW = { code: "RELAY", name: "Relay", locked: false, available: true };

const usage = (left, max, fraction, runsOut = null) => ({ left, max, reset: "Dec 1", fraction, runsOut });
const ACCOUNT = "fox.tester@example.com";

/** Signed in, off: what every state is laid over. */
function base() {
  return {
    version: "9.9.9",
    news: null,
    netRules: {},
    update: null,
    platform: "android",
    auth: { stage: "ready" },
    email: ACCOUNT,
    countries: COUNTRIES,
    listError: null,
    selected: "DE",
    active: null,
    global: null,
    globalOn: false,
    busy: false,
    connecting: null,
    offline: null,
    lost: null,
    message: null,
    usage: usage("34.2 GB", "50 GB", 0.684),
    accounts: [
      { id: "a1", current: true, firefox: false, send: true, email: ACCOUNT, usage: usage("34.2 GB", "50 GB", 0.684), error: null },
      { id: "a2", current: false, firefox: false, send: true, email: "second.fox@example.com", usage: usage("50 GB", "50 GB", 1), error: null },
    ],
    avatars: 0,
    firefoxEmail: null,
    low: null,
    notice: null,
    entitled: true,
    unentitledAsk: 0,
    switched: 0,
    tv: false,
    tvWait: null,
    share: null,
    net: "Home Wi-Fi",
    netChecking: false,
    ip: "203.0.113.42",
    ipChecking: false,
    proxy: null,
    splitSummary: null, // state(): from the split, as src/split.ts says it
    helper: null,
    wantGlobal: true,
    settings: { share: false, port: 1080, username: "fox", password: "hunter22", relay: null, lang: "en" },
    lanIp: "192.168.1.23",
    shareTg: null,
    smartDns: null,
    smartRouter: null,
    fwHint: null,
    settingsNote: null,
    split: {
      default: "vpn", defaultHits: 0, smart: true, probe: false, smartHits: 0,
      rules: [
        { match: "bank.example.ir", via: "direct", hits: 12, app: null },
        { match: "*.example.com", via: "vpn", hits: 3, app: null },
      ],
      recent: ["news.example.org", "video.example.net", "shop.example.ir"],
      apps: [{ id: "org.telegram.messenger", name: "Telegram" }, { id: "com.android.chrome", name: "Chrome" }],
      appsLoading: false,
      canTypeApp: false,
      icons: 0,
    },
    splitNote: null,
    shield: {
      lists: ["malware", "ads", "social", "porn", "gambling", "clickbait", "vpns", "crypto"].map((id, i) =>
        i < 2 ? { id, on: true, state: "ready", count: 120345 - i * 40000 } : { id, on: false }),
      rules: [{ match: "tracker.example.com", via: "block" }],
      youtube: false,
    },
    shieldNote: null,
    pw: null,
    relayOn: false,
    relayStats: null,
    caOk: null,
    trustAsk: false,
    restoring: false,
    blocked: 0,
    blockedRegion: false,
    blockedHost: "vpn.mozilla.org",
    relayGot: 0,
    relayTest: null,
    relayOld: false,
  };
}

const proxy = { addr: "127.0.0.1:1080", shared: false };

/** The states, by name: each laid over what's before it. */
const STATES = {
  off: {},
  signedout: { auth: { stage: "choose", firefox: null }, email: null, usage: null, accounts: [], active: null },
  checking: { auth: { stage: "checking" }, email: null, usage: null, accounts: [] },
  signin: { auth: { stage: "signin", error: null }, email: null, usage: null, accounts: [] },
  expired: { auth: { stage: "expired", email: ACCOUNT, id: "a1" }, usage: null },
  connecting: { busy: true, connecting: "DE", selected: "DE" },
  connected: { active: "DE", selected: "DE", proxy },
  global: { active: "DE", selected: "DE", global: "DE", globalOn: true, proxy },
  proxyonly: { wantGlobal: false },
  relay: {
    countries: [RELAY_ROW, ...COUNTRIES], active: "RELAY", selected: "RELAY", global: "RELAY", globalOn: true, proxy,
    relayOn: true, relayStats: { relayed: 1234, fronted: 5678 }, caOk: true,
    settings: { share: false, port: 1080, username: "fox", password: "hunter22", relay: { deploymentId: "AKfycbx-stand-in-deployment", set: true }, lang: "en" },
  },
  offline: { offline: { code: "DE", why: "offline", tries: 2, quiet: false, id: 1, checking: false } },
  cut: { offline: { code: "DE", why: "cut", tries: 1, quiet: false, id: 2, checking: false } },
  lost: { active: "DE", global: "DE", globalOn: true, proxy, lost: "offline" },
  low: { usage: usage("0.4 GB", "50 GB", 0.008, "Nov 24"), low: { email: ACCOUNT, left: "0.4 GB" } },
  unlimited: { usage: { unlimited: true } },
  unentitled: { entitled: false, unentitledAsk: 1 },
  update: { update: { version: "10.0.0", auto: true, kind: "apk", phase: null, progress: null, via: null, ready: true, error: null, file: null, notes: null } },
  downloading: { update: { version: "10.0.0", auto: true, kind: "apk", phase: "downloading", progress: 42, via: "direct", ready: false, error: null, file: null, notes: null } },
  // an error too long for the toast's two lines: a tap on it opens the Logs at its line (#switch logs it, as the core does)
  message: {
    message: {
      tone: "error", id: 7, line: true,
      text: "Couldn't connect to Germany: the VPN server refused the connection on port 51820 twice in a row, so Foxhole will try another of its servers next time",
    },
  },
  notice: { notice: { title: "Signed in on another device", text: "This account is now also in use on a TV.", kind: "info", id: 3 } },
  blocked: { blocked: 2, blockedHost: "vpn.mozilla.org" },
  tv: { tv: true, wantGlobal: true },
  tvwait: {
    tv: true, auth: { stage: "choose", firefox: null }, email: null, usage: null, accounts: [],
    tvWait: { code: "K7Q2-9XPM", host: "192.168.1.40:7799", qr: { size: 25, path: "M0 0h7v7h-7zM18 0h7v7h-7zM0 18h7v7h-7zM9 9h7v7h-7z" }, want: "signin", fw: null },
  },
  en: { settings: { lang: "en" } },
  fa: { settings: { lang: "fa" } },
  ru: { settings: { lang: "ru" } },
};

/** `over` laid over `s`: objects merged a level down (settings, split, shield), the rest replaced. */
function lay(s, over) {
  for (const [k, v] of Object.entries(over)) {
    const was = s[k];
    s[k] = v && typeof v === "object" && !Array.isArray(v) && was && typeof was === "object" && !Array.isArray(was) && ["settings", "split", "shield"].includes(k) ? { ...was, ...v } : v;
  }
  return s;
}

/** The log, as src/log.ts keeps it: "HH:MM:SS  text", its last 1000 lines. */
const logLines = [];
function stamp(msg) {
  logLines.push(`${new Date().toTimeString().slice(0, 8)}  ${msg}`);
  if (logLines.length > 1000) logLines.splice(0, logLines.length - 1000);
  return logLines[logLines.length - 1];
}

/** src/split.ts splitSummary: "3 sites direct", "Iranian sites direct, 1 site direct", or null when nothing is split. */
function splitSummary(sp) {
  const off = sp.rules.filter((r) => r.via !== sp.default);
  const apps = off.filter((r) => r.app).length;
  const count = (n, what) => (n ? `${n} ${what}${n === 1 ? "" : "s"}` : "");
  const sites = [count(off.length - apps, "site"), count(apps, "app")].filter(Boolean).join(", ");
  if (sp.smart) return [sp.probe ? "smart, saving data" : "Iranian sites direct", sites && `${sites} direct`].filter(Boolean).join(", ");
  if (sp.default === "vpn") return sites ? `${sites} direct` : null;
  return sites ? `only ${sites} via VPN` : "all direct";
}

export class Controller extends EventEmitter {
  #s = base();
  #names = ["off"];

  constructor() {
    super();
    net.createServer((sock) => {
      let buf = "";
      sock.setEncoding("utf8");
      sock.on("data", (d) => {
        buf += d;
        for (let i; (i = buf.indexOf("\n")) >= 0; ) {
          const line = buf.slice(0, i).trim();
          buf = buf.slice(i + 1);
          if (line) sock.write(`${this.#switch(line)}\n`);
        }
      });
      sock.on("error", () => {});
    }).listen(PORT, "127.0.0.1");
  }

  /** "connected low fa {…}": the states named, laid over signed in and off, in turn. */
  #switch(line) {
    const s = base();
    const names = [];
    const json = line.indexOf("{");
    for (const name of (json < 0 ? line : line.slice(0, json)).split(/\s+/).filter(Boolean)) {
      if (!STATES[name]) return `no such state: ${name} (${Object.keys(STATES).join(", ")})`;
      lay(s, STATES[name]);
      names.push(name);
    }
    if (json >= 0) {
      try {
        lay(s, JSON.parse(line.slice(json)));
      } catch (err) {
        return `that's not JSON: ${err.message}`;
      }
    }
    this.#s = s;
    this.#names = names;
    this.#log(`stand-in: ${line}`);
    // a warning's or error's line is its own text, logged (gui/controller.js)
    if (s.message?.line === true) s.message.line = this.#log(s.message.text);
    this.emit("change");
    return `now: ${names.join(" ")}${json >= 0 ? " +json" : ""}`;
  }

  /** Logs a line, timestamped, and says it as the core does; its line, as logged. */
  #log(msg) {
    const line = stamp(msg);
    this.emit("log", line);
    return line;
  }

  #set(over) {
    lay(this.#s, over);
    this.emit("change");
  }

  state() {
    const s = structuredClone(this.#s);
    s.splitSummary = splitSummary(s.split);
    return s;
  }

  async start() {
    this.#log("stand-in: started, its states on port 7787");
    this.emit("change");
  }

  updateWays() {
    return [];
  }

  // ── the actions, as a core would answer them ──
  async connect(code = this.#s.selected) {
    this.#set({ busy: true, connecting: code, selected: code });
    await new Promise((r) => setTimeout(r, 1200));
    this.#set({ busy: false, connecting: null, active: code, proxy });
  }
  async power() {
    return this.#s.active ? this.disconnect() : this.connect();
  }
  async disconnect() {
    this.#set({ busy: true });
    await new Promise((r) => setTimeout(r, 400));
    this.#set({ busy: false, active: null, global: null, globalOn: false, proxy: null, relayOn: false, lost: null });
  }
  async toggleGlobal() {
    const on = !this.#s.globalOn;
    this.#set({ globalOn: on, global: on ? this.#s.active : null });
  }
  async retryOffline() {
    this.#set({ offline: { ...this.#s.offline, checking: true } });
  }
  async cancelOffline() {
    this.#set({ offline: null });
  }
  async setLang(lang) {
    this.#set({ settings: { lang } });
  }
  async setPort(port) {
    this.#set({ settings: { port } });
  }
  async setShare(share) {
    this.#set({ settings: { share }, shareTg: share ? { link: "tg://socks?server=192.168.1.23&port=1080&user=fox&pass=hunter22", qr: null } : null });
  }
  async setLogin(username, password) {
    this.#set({ settings: { username, password } });
  }
  async setSplitDefault(v) {
    this.#set({ split: { default: v } });
  }
  async setSmart(on) {
    this.#set({ split: { smart: on } });
  }
  async setYoutubeAds(on) {
    this.#set({ shield: { youtube: on } });
  }
  async setBlockList(id, on) {
    this.#set({ shield: { lists: this.#s.shield.lists.map((l) => (l.id === id ? (on ? { id, on, state: "ready", count: 1000 } : { id, on }) : l)) } });
  }
  async dismissLow() {
    this.#set({ low: null });
  }
  async newsShown() {
    this.#set({ news: null });
  }
  async logs() {
    return logLines.slice();
  }
  async avatars() {
    return {};
  }
  async appIcons() {
    return {};
  }
  async traffic() {
    return { up: 0, down: 0 };
  }
  async openSettings() {}
  async openSplit() {}
  async refreshAccounts() {}
  async checkEntitled() {}
  async reloadList() {}
  async copy() {}
  async copyLogs() {
    return logLines.length > 0; // the core's: copied, or nothing to copy yet
  }
}

// what the window asks for that isn't above: answered with nothing, as a core that did it would
for (const name of [
  "setRelay", "checkRelay", "closeRelayTest", "relaySetup", "hideSite", "checkSite", "shareOpen", "importCheck", "importSettings",
  "setNetRule", "addRule", "toggleRule", "removeRule", "addBlockRule", "toggleBlockRule", "removeBlockRule", "addAccount",
  "useAccount", "removeAccount", "retrySignIn", "tvWait", "tvFind", "tvSend", "showWifiName", "trustCa", "untrustCa",
  "dismissTrust", "connectAnyway",
])
  Controller.prototype[name] ??= async function () {
    this.emit("log", stamp(`stand-in: ${name}`));
    return null;
  };
