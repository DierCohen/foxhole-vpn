// Foxhole's core on Android: the desktop app's Controller (gui/controller.js) in the Node the app starts (Core.kt), its
// screens native (ui/, Compose). One socket to the app carries lines of JSON both ways: the screens' actions and their
// answers, the state and the log out; and what only the phone does (its VPN, clipboard, sign-in page), asked of the app.
import net from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { Controller } from "./controller.js";
import { Updater } from "./updater.js";
import { publicIp } from "./dist/netinfo.js";
import { caPem, loadCa } from "./dist/mitm.js";
import { useFastlyFallback } from "./dist/dns.js";
import { currentSplit, appOf } from "./dist/split.js";
import { PageSignIn } from "./dist/fxalogin.js";
import { log } from "./dist/log.js";
import "./fa.js"; // foxholeCountry, foxholeWords: for Settings → Language (prepare.mjs copies them from gui/renderer)
import "./ru.js";

const FASTEST = "FASTEST"; // "Fastest here" (servercheck.ts FASTEST_CODE): whichever answers here quickest, picked as it connects

net.setDefaultAutoSelectFamilyAttemptTimeout(3000); // as cli.ts: far VPN servers take 600-900 ms to answer
useFastlyFallback(); // where the network drops Fastly's addresses Mozilla's hosts get (dns.ts)

// What the screens may ask for: what the desktop window may (gui/main.js), less the desktop's own (relaunch, an update
// to install by hand, the mode: Android has no Proxy only, see whole())
const ACTIONS = new Set([
  "update", "restartToUpdate",
  "state", "power", "connect", "disconnect", "retryOffline", "cancelOffline", "connectAnyway",
  "setShare", "setLang", "setPort", "setLogin", "setRelay", "setRelays", "setRelayOn", "checkRelay", "setBridge", "bridgeCode", "bridgeSetup", "bridgeFinish", "setupStep", "checkBridges", "closeRelayTest", "relaySetup", "openSettings", "openSplit", "appIcons", "traffic", "hideSite", "setCounting", "motionEnv", "setReduceMotion", "motionNoticeSeen", "setTheme", "setReports", "opened", "noticeSeen", "setSplitDefault", "setSmart", "setPush", "checkSite", "shareOpen", "importCheck", "importSettings", "newsShown", "posts", "postImages", "postSeen", "postQr", "badgesSeen", "badgeClicked", "setNetRule", "addRule", "toggleRule", "removeRule",
  "setBlockList", "addBlockRule", "toggleBlockRule", "removeBlockRule", "setYoutubeAds",
  "logs", "copy", "copyLogs", "reloadList", "checkServers", "checkServersAgain", "setSort",
  "addAccount", "useAccount", "removeAccount", "refreshAccounts", "avatars", "dismissLow", "retrySignIn", "hideSignIn", "showSignIn", "connectRelay", "connectHub", "checkEntitled", "tvWait", "tvFind", "tvSend", "showWifiName",
  "trustCa", "untrustCa", "dismissTrust",
  "disguise", // the phone's own: Look like a calculator
]);

const app = new net.Socket({ fd: Number(process.argv[2]), readable: true, writable: true });
const send = (msg) => app.write(`${JSON.stringify(msg)}\n`);

let seq = 0;
const asked = new Map(); // id → { resolve, reject }
/** Asks the app for what only the phone does; resolves with its answer. `limit`: given up on after that many ms (its answer, if it comes after all, unheeded). */
const ask = (cmd, args = {}, limit = 0) =>
  new Promise((resolve, reject) => {
    const id = ++seq;
    asked.set(id, { resolve, reject });
    send({ t: "ask", id, cmd, args });
    if (limit) setTimeout(() => asked.delete(id) && reject(new Error(`Android didn't answer within ${limit / 1000} s`)), limit);
  });
// Android's VPN up or down: a moment (the tunnel's start, Phone.kt); not answered by then, given up on (and the
// connection with it), or whole-system mode said "Working…" for ever. Its question (vpnAllow) isn't timed: the user's reading it. Tests: less.
const VPN_MS = Number(process.env.FOXHOLE_VPN_MS) || 20_000;

/**
 * Android Auto (Phone.kt ANDROID_AUTO). Android keeps an app that's in a VPN off every other network, the car's Wi-Fi
 * too, so the car's screen can't connect: it stays out of the VPN by itself, unless it's listed for the VPN.
 */
const ANDROID_AUTO = "com.google.android.projection.gearhead";

/**
 * Split tunneling's apps, as Android's VPN takes them (its packages): `skip` stay out of it, Android Auto among them;
 * `only`, when any, are the only ones in it (everything else direct, some apps via VPN). With everything direct and no
 * such apps, all are in it (the proxy sends them direct) but `skip`. Pure.
 */
function vpnApps(split) {
  const apps = (via) => split.rules.filter((r) => r.via === via && appOf(r.match) !== null).map((r) => appOf(r.match));
  const auto = apps("vpn").includes(ANDROID_AUTO) ? [] : [ANDROID_AUTO];
  return split.default === "vpn" ? { skip: [...new Set([...apps("direct"), ...auto])], only: [] } : { skip: auto, only: apps("vpn") };
}

let vpn = null; // whole-system mode's session while Android's VPN is up: told when Android stops it
/** Android's VPN for whole-system mode, as GlobalSession: it sends all apps' connections to the proxy (but this app's own, split tunneling's direct apps, and Android Auto). */
function globalSession({ proxyPort }) {
  let exited = () => {};
  let apps = "";
  const up = async () => {
    apps = JSON.stringify(vpnApps(currentSplit()));
    await ask("vpnAllow"); // Android's question, the first time: answered however it ends (Phone.kt vpnAllow)
    // given up on, the controller's stop (vpnStop) keeps it from coming up after (FoxholeService tunnelOn)
    await ask("vpnStart", { port: proxyPort, ...JSON.parse(apps) }, VPN_MS);
  };
  const session = {
    async start() {
      await up();
      vpn = session;
    },
    async stop() {
      if (vpn === session) vpn = null;
      await ask("vpnStop", {}, VPN_MS);
    },
    onExit: (cb) => (exited = cb),
    onNetworkChange() {}, // Android moves the VPN to the new network itself
    async addServer() {}, // the proxy's own connections are outside the VPN: nothing to pin
    // direct sites go direct from the proxy, outside the VPN; a change of apps needs Android's VPN made again
    splitChanged() {
      if (vpn === session && JSON.stringify(vpnApps(currentSplit())) !== apps) void up().catch((err) => log(`apps: ${err.message}`));
    },
    // through the proxy: this app's own connections don't go through its VPN
    verifyExitIp: (relay) => publicIp({ host: "127.0.0.1", port: proxyPort }, 3, relay),
    exit(why) {
      vpn = null;
      exited(why);
    },
  };
  return session;
}

// a new version on GitHub: the APK, downloaded here, checked and installed by the app (Phone.kt); not where this runs on
// a computer (main.test.mjs)
const apk = process.platform === "android" && {
  kind: "apk",
  check: (file, version) => ask("apkCheck", { path: file, version }),
  open: (file) => ask("apkInstall", { path: file }),
};
// The app's sign-in page (ui/SignIn.kt): what it hands over, kept till Mozilla has confirmed it (fxalogin.ts PageSignIn),
// then added to the accounts and in use. From then on Foxhole's part in the page (gui/signinpage.js) covers Mozilla's,
// saying the user's part is over ("signInPage"), and once it's signed in with, the page is put away.
let page = null;
let pageUp = false; // the app has its sign-in page up, as far as it's been told or has said
function newPage() {
  const made = new PageSignIn((account) => {
    if (page === made && pageUp) send({ t: "signInPage", state: "done" }); // its own page says so (not one opened since)
    controller.signedIn(account);
  });
  return made;
}
function openSignIn() {
  if (page?.given && pageUp) return; // up, and saying it's signed in: it goes once it is (push)
  void page?.closed(); // one opened before, its page lost unclosed (the app's screen made anew): looked at once more
  page = newPage();
  pageUp = true;
  send({ t: "signIn" });
}
/** Puts the app's sign-in page away, if it's up. */
function closeSignIn() {
  if (!pageUp) return;
  pageUp = false;
  send({ t: "signIn", open: false });
}

// what this device is: a TV (Android TV) signs in from another device (tvpair.ts); its name is shown on both. And where
// it is, for the news (where.ts): its time zone and its mobile network's country (Phone.kt), asked again each time the
// app comes back to the screen, as the phone may be in another country by then
const device = {};
const askDevice = () => (process.platform === "android" ? ask("device").then((d) => (Object.assign(device, d), controller.emit("change")), () => {}) : Promise.resolve());
const deviceKnown = askDevice();
// the Update button's download by a proxy first: the bridge, the relay, Firefox VPN (opened for it while it's off), directly last
const updater = new Updater({ dir: join(homedir(), "update"), downloads: join(homedir(), "apk"), target: apk || null, ways: () => controller.updateWays(), downloadWays: () => controller.downloadWays(), changed: () => controller.emit("change") });
const controller = new Controller({
  copy: (text) => void ask("copy", { text }).catch(() => {}),
  updates: updater,
  words: (lang) => foxholeWords(lang), // Share Foxhole's page, in the phone's Settings → Language
  android: { // the phone's part, and a TV's
    get tv() {
      return !!device.tv;
    },
    get name() {
      return typeof device.name === "string" ? device.name : "";
    },
    get place() { // where the phone says it is (where.ts whereHere): Node has no time zone here, built without ICU
      return { zone: typeof device.zone === "string" ? device.zone : "", network: typeof device.network === "string" ? device.network : "" };
    },
    get version() { // Android's, for usage reports
      return typeof device.release === "string" ? device.release : "";
    },
    crashes: (since) => ask("crashes", { since }), // the app's since then, as Android has them (Phone.kt)
    openSignIn, // its session comes back as "signedIn"
    globalSession,
    apps: () => ask("apps"), // split tunneling's: [{ id: its package, name }] (Phone.kt)
    network: () => ask("network").catch(() => null),
    // Settings → On this network (controller.js #joined): paused there as the notification's Pause does, so Foxhole
    // keeps running to see the phone leave it
    netPaused: () => !!paused?.net,
    pause: (net) => pause(net),
    resume: () => resume(),
    connect: () => connect(),
    // a connect the core asks for itself (controller.js connectRelay, connectHub: Relay or Fox Knocks Hub from the sign-in screen or the
    // offline dialog), made as the screens' are: the whole system, or a Resume while paused
    connectTo: (code) => (paused ? resume(code) : connect(code)),
    wifiAccess: () => ask("wifiAccess"), // Android's question for the Wi-Fi's name (Phone.kt)
    caTrusted: () => (caPem() ? ask("caTrusted", { pem: caPem() }).catch(() => false) : Promise.resolve(false)),
    setCaTrust: (add) => ask(add ? "caInstall" : "caRemove", { pem: add ? loadCa().pem : caPem() }),
  },
});

// The state to the screens at most every 50 ms, and each second while they're on screen (split tunneling's counts climb);
// the notification that keeps Foxhole running while connected (or paused, to resume from it) follows it.
let shown = true; // the app is on screen
let timer = null;
let kept = "";
let told = ""; // the tile's and the widget's status, as last sent (Status.kt)
let paused = null; // paused from the notification: { code, net? }, what its Resume connects to again (net: by that network's rule)
const SEEN_MS = 1000; // "Disconnecting…" and "Pausing…" stay at least this long, to be read: it may be over in a blink
const seen = (since) => new Promise((r) => setTimeout(r, since + SEEN_MS - Date.now()));
let leaving = null; // on the way off, said by the notification, the tile and the widget till it's over: { how: "pause" or "off", code }

/**
 * Android has no Proxy only, on a phone as on a TV: connected, it goes on to whole-system mode (Android's VPN), and if
 * that doesn't come up (Android's VPN refused), the connection goes too (controller.js #enableGlobal says why). The
 * proxy stays on beside it, for what's set to use it (other devices, with Settings' sharing).
 */
async function whole() {
  if (controller.state().active && !controller.state().globalOn) await controller.toggleGlobal();
  if (controller.state().active && !controller.state().globalOn) await controller.disconnect();
}

/** The power button or a country picked while off: connects, the whole system. With no internet it waits for it, then connects (controller.js #wait). */
async function connect(code) {
  await controller.connect(code, { again: () => connect(code) });
  await whole();
}

/**
 * Disconnect: the notification's, the tile's, the app's. Said at once ("Disconnecting…"), till it's over. The controller
 * turns nothing off while whole-system mode is on its way up (busy): that's waited for, so the tap isn't lost. `bye`: the
 * notification ends on "Disconnected", for a moment (the app's own screen says it itself).
 */
async function off(bye) {
  if (leaving?.how === "off") return;
  const was = controller.state();
  paused = null;
  if (!was.active) { // connecting, or waiting for the internet (a Cancel), or paused: nothing to say, it just goes
    controller.emit("change");
    await controller.disconnect();
    if (!controller.state().active) return; // it hadn't connected just then
  }
  leaving = { how: "off", code: controller.state().active };
  const since = Date.now();
  push();
  try {
    await controller.disconnect();
    while (controller.state().active && controller.state().busy) {
      await new Promise((r) => setTimeout(r, 100));
      await controller.disconnect();
    }
    if (bye) await seen(since);
  } finally {
    leaving = null;
    push(bye && !controller.state().active);
  }
}

/** The state, with the notification's pause in it (the screens say so). */
function view() {
  const s = controller.state();
  if (s.active) paused = null; // connected again: by Resume, or in the app
  return { ...s, paused, disguise: device.disguise ?? null };
}

/** Settings → Look like a calculator (Disguise.kt): disguised, opened with `code`; or null, Foxhole again. */
async function disguise(code) {
  await ask("disguise", { code: code ?? null });
  device.disguise = code ?? null;
  controller.emit("change");
  return true;
}

/** `bye`: the notification, going, says "Disconnected" first (off). */
function push(bye = false) {
  clearTimeout(timer);
  timer = null;
  const s = view();
  if (shown) send({ t: "state", s });
  if (page?.settled(s.auth?.stage)) {
    page = null; // signed in with what the sign-in page handed over (or it can't be for now, which the screens say): it's done
    closeSignIn();
  }
  const t = foxholeWords(s.settings?.lang);
  // in the language Settings has (no Intl here for country names: fa.js and ru.js have them); the relay's row is "Relay"
  const place = (code) =>
    code === FASTEST ? t`Fastest here` : foxholeCountry(s.settings?.lang, code) || (s.countries.find((c) => c.code === code)?.name ?? "");
  // what's on, and Fox Knocks Hub's with where it comes out while it's connected (controller.js #hubExitView): the
  // tray's words (tray.js withExit), for the notification, the tile and the widget
  const placeOn = (code) => {
    const exit = s.countries?.find((c) => c.code === code)?.exit;
    return exit?.now ? t`${place(code)}: ${place(exit.code) || exit.name}, for now!` : place(code);
  };
  // the location in use got blocked here (controller.js #serverTrouble): said, and the notification's button switches
  // to the one its message offers
  const a = s.message?.act;
  const moved = s.active && a?.kind === "connect" && a.from === s.active && a.code !== s.active ? a.code : null;
  // with no internet: connected, it carries on by itself once it's back (s.lost); a connect waits for it (s.offline),
  // kept running meanwhile, its Resume a Try again and its Disconnect a Cancel
  // `step`: something's under way, which the notification shows moving (FoxholeService): "on" connecting, "off" on the
  // way off, or to Paused. `next`: what each of its buttons makes it say, which it does as it's tapped, before this hears
  const still = !!s.motion?.reduced && { still: true }; // Settings → Reduce Motion: said without the moving parts
  const going = (how, code) => ({ title: `${how === "pause" ? t`Pausing…` : t`Disconnecting…`} · ${place(code)}`, text: t`Turning the VPN off`, step: "off", ...still });
  const coming = (code, more) => ({ title: `${t`Connecting…`} · ${place(code)}`, text: "", step: "on", ...still, ...more });
  const say = leaving
    ? going(leaving.how, leaving.code)
    // to another location (the notification's Switch to…, or the app's), or Android's VPN on its way (its question up, maybe)
    : s.active && (s.connecting || (s.busy && !s.globalOn))
    ? coming(s.connecting ?? s.active, { next: { disconnect: going("off", s.active) } })
    : s.active
    ? {
        // what's on: Android's VPN, or, for a moment on the way off, the proxy
        title: `${s.globalOn ? t`Whole system` : t`Proxy`} · ${s.busy ? place(s.global ?? s.active) : placeOn(s.global ?? s.active)}`,
        text: s.lost === "cut" ? t`International internet cut off · reconnects by itself once it's back` : s.lost ? t`Offline · reconnects by itself once you're back online`
          : moved ? t`Blocked on this network · ${place(moved)} works here` : s.proxy ? `${s.proxy.addr} · SOCKS5 + HTTP` : "",
        ...(moved && { switchTo: moved, switchLabel: t`Switch to ${place(moved)}` }),
        next: { pause: going("pause", s.active), disconnect: going("off", s.active), ...(moved && { switch: coming(moved) }) },
      }
    : s.offline
    ? {
        title: s.offline.code ? `${t`Waiting for the internet`} · ${place(s.offline.code)}` : t`Waiting for the internet`,
        text: s.offline.why === "cut" ? t`International internet cut off · connects by itself once it's back` : t`Offline · connects by itself once you're back online`,
        paused: true,
      }
    : paused && s.connecting
    ? coming(paused.code, { paused: true })
    : paused
    ? {
        title: `${t`Paused`} · ${place(paused.code)}`,
        text: paused.net ? t`On ${paused.net}: back on when you leave it` : t`Apps go direct until you resume`,
        paused: true,
        next: { resume: coming(paused.code, { paused: true }) },
      }
    : null;
  const note = say ? JSON.stringify(say) : "";
  if (process.platform === "android") {
    const u = s.usage;
    const status = JSON.stringify({
      on: !!s.active,
      busy: !!s.connecting || !!s.offline, // waiting for the internet to connect: a tap cancels it
      paused: !!paused,
      leaving: leaving?.how ?? "",
      where: s.active ? placeOn(s.global ?? s.active) : place(s.connecting ?? s.offline?.code ?? paused?.code),
      left: !u ? "" : u.unlimited ? t`Unlimited` : t`${u.left} left`,
      fraction: !u ? -1 : u.unlimited ? 1 : u.fraction,
      signedIn: s.auth?.stage === "ready",
      lang: s.settings?.lang ?? "en", // the tile's, widget's and notification buttons' own words (Status.kt words)
    });
    if (status !== told) {
      told = status;
      void ask("status", JSON.parse(status)).catch((err) => log(`status: ${err.message}`));
    }
  }
  // after the status: the notification's buttons are in its language
  if (note !== kept) {
    kept = note;
    void ask("keepAlive", note ? JSON.parse(note) : { off: true, ...(bye && { title: t`Disconnected`, text: t`Apps go direct now`, ...still }) }).catch((err) => log(`notification: ${err.message}`));
  }
}

/** What the notification says, said again though it's the same: a button of its, tapped, had it say what comes next (`next`), which didn't come to be. */
function sayAgain() {
  kept = null;
  push();
}

/** The notification's Pause (or a network's rule, `net`): disconnects, remembering how for its Resume, the notification (and its icon) kept. */
async function pause(net) {
  const s = controller.state();
  if (!s.active || s.busy) return;
  // through "Fastest here": its Resume picks anew, as the network may block its pick by then
  const was = { code: s.selected === FASTEST ? FASTEST : s.active, ...(net && { net }) };
  const mine = (leaving = { how: "pause", code: s.active });
  const since = Date.now();
  push(); // "Pausing…", till it's over
  try {
    await controller.disconnect();
    if (leaving === mine && !controller.state().active) paused = was; // not after a Disconnect meanwhile (the tile's)
    controller.emit("change"); // the screens say so at once
    await seen(since);
  } finally {
    if (leaving === mine) leaving = null;
    controller.emit("change");
  }
}

/** The notification's Resume, and the screens' connect while paused (to `code`): connected as before, the whole system. */
async function resume(code) {
  const was = paused;
  if (!was) return;
  await controller.connect(code ?? was.code, { again: () => resume(code) });
  await whole();
}
controller.on("change", () => (timer ??= setTimeout(push, 50)));
// a bridge's requests run out for the day (controller.js #usageSaid): a notification of its own
controller.on("bridgeOut", (note) => void ask("bridgeOut", note).catch((err) => log(`notification: ${err.message}`)));
// and one whose Worker must be updated now (#tellBridges): the same one's, with no time it's over by itself
controller.on("bridgeNeeds", (note) => void ask("bridgeOut", note).catch((err) => log(`notification: ${err.message}`)));
// Fox Knocks Hub on another of the hub's proxies now, or on none that works (#tellHub): one of its own too
controller.on("hubNote", (note) => void ask("hubNote", note).catch((err) => log(`notification: ${err.message}`)));
setInterval(() => shown && controller.emit("change"), 1000);
let lines = [];
controller.on("log", (line) => {
  if (lines.push(line) > 1) return; // a batch is already on its way
  setTimeout(() => {
    send({ t: "log", lines });
    lines = [];
  }, 150);
});

function handle(msg) {
  switch (msg.t) {
    case "act": // the screens', through the app
      if (!ACTIONS.has(msg.name)) return send({ t: "reply", id: msg.id, error: `no such action: ${msg.name}` });
      return void Promise.resolve()
        .then(() => {
          const args = Array.isArray(msg.args) ? msg.args : [];
          if (msg.name === "state") return view();
          // the orb's Cancel while connecting (a resume's too: it stays paused)
          if (msg.name === "power" && controller.state().connecting) return controller.cancelConnect();
          if (msg.name === "update") return updater.update(); // resolves once it's ready (true) or the try failed
          if (msg.name === "restartToUpdate") return void updater.install();
          // paused from the notification: the power button, or a country picked, resumes as its Resume does
          if (paused && (msg.name === "power" || msg.name === "connect")) return resume(args[0]);
          if (msg.name === "disguise") return disguise(args[0]);
          if ((msg.name === "power" || msg.name === "connect") && !controller.state().active) return connect(args[0]);
          if (msg.name === "power" || msg.name === "disconnect") return off();
          return controller[msg.name](...args);
        })
        .then((v) => (controller.did(msg.name, Array.isArray(msg.args) ? msg.args : [], v), v)) // counted, with usage reports on (src/reports.ts)
        .then((v) => send({ t: "reply", id: msg.id, v: v ?? null }), (err) => send({ t: "reply", id: msg.id, error: err.message }));
    case "answer": {
      const a = asked.get(msg.id);
      asked.delete(msg.id);
      return msg.error ? a?.reject(new Error(msg.error)) : a?.resolve(msg.v);
    }
    case "signedIn": // the app's sign-in page's session (ui/SignIn.kt), confirmed or with a code from the email to type
      pageUp = true;
      return (page ??= newPage()).login(msg.account);
    case "signInDone": // the page's last step: the sign-in's confirmed. Given, the page stays till it's signed in with (push); with no session to give, there's nothing to wait for
      if (!page) return; // put away already: its word came as it went
      page.confirmed();
      return void (page.given || closeSignIn());
    case "signInWait": { // the page has heard from Mozilla that the user's part is over, and covers itself ("One moment…"): Mozilla's asked at once
      const asked = page, n = Number.isSafeInteger(msg.n) ? msg.n : 0;
      const no = () => send({ t: "signInPage", state: "none", n }); // not confirmed: Mozilla's page is shown again
      if (!asked) return no();
      return void asked.look().then((yes) => yes === false && asked === page && no()); // confirmed, it's given, and the page told (newPage)
    }
    case "signInClosed": { // closed first: Mozilla's asked once more
      pageUp = false;
      const closing = page;
      return void closing?.closed().finally(() => page === closing && !closing.given && (page = null));
    }
    case "vpnStopped": // Android took the VPN down: the user, or another VPN app
      return vpn?.exit("another VPN app, or Settings");
    // the notification's buttons (FoxholeService)
    case "pause":
      return void pause().catch((err) => log(`pause: ${err.message}`)).finally(sayAgain);
    case "resume": // waiting for the internet: a look at once
      return void (controller.state().offline ? controller.retryOffline() : resume().catch((err) => log(`resume: ${err.message}`)).finally(sayAgain));
    case "tile": // Quick Settings' tile (FoxholeTile.kt), maybe as it started the core: once it's ready, as the power button
      return void started
        .then(() => (paused ? resume() : connect()))
        .catch((err) => log(`tile: ${err.message}`))
        .finally(() => ((told = ""), push())); // the tile shows "Connecting…" till it hears
    // Android started Foxhole for its Always-on VPN (FoxholeService): as the phone starts, or as it's turned on. Connects as
    // the power button does, unless it's on or on its way; the app's told once that's over, the notification before it
    case "alwaysOn":
      return void started
        .catch(() => {}) // said already (below)
        .then(() => {
          const s = controller.state();
          if (s.active || s.connecting || s.busy || s.offline) return;
          return paused ? resume() : connect();
        })
        .catch((err) => log(`always-on: ${err.message}`))
        .finally(() => (push(), ask("alwaysOnDone")))
        .catch((err) => log(`always-on: ${err.message}`));
    case "switch": // the notification's Switch to…: the location in use got blocked here, and this one works
      return void (typeof msg.code === "string" && connect(msg.code).catch((err) => log(`switch: ${err.message}`)).finally(sayAgain));
    case "disconnect":
      return void off(true).catch((err) => log(`disconnect: ${err.message}`));
    case "ui": // the app came to the screen or left it
      shown = !!msg.on;
      controller.onScreen(shown);
      if (shown) void askDevice(); // where it is now, for the news
      if (shown) controller.openSettings(); // e.g. back from Settings, where the certificate was installed
      if (shown) controller.backInView(); // or from Firefox, where the VPN's turned on for the account
      return;
  }
}

let buf = "";
app.setEncoding("utf8");
app.on("data", (chunk) => {
  buf += chunk;
  for (let i; (i = buf.indexOf("\n")) >= 0; ) {
    const line = buf.slice(0, i);
    buf = buf.slice(i + 1);
    try {
      if (line) handle(JSON.parse(line));
    } catch (err) {
      log(`app: ${err.message}`);
    }
  }
});
app.on("error", (err) => log(`app: ${err.message}`));

// Node's own exit would end the whole app (and its VPN): a stray error is logged instead
process.on("uncaughtException", (err) => log(`error: ${err.stack ?? err.message}`));
process.on("unhandledRejection", (err) => log(`error: ${err?.stack ?? err}`));

controller.onScreen(shown); // before the app's first word of it
const started = deviceKnown.then(() => controller.start()); // signed in, and the locations listed
started.catch((err) => log(`couldn't start: ${err.stack ?? err.message}`));
updater.start();
