// The desktop app's state and actions, on the same modules as the TUI (src/tui.ts, which this
// follows step by step): the main process owns them, the window shows state() and asks for actions.
import { EventEmitter } from "node:events";
import { hostname } from "node:os";
import { readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { findAccount, openBrowser, macApp } from "./dist/profile.js";
import { fetchServerList, keptServerList, useBridge, withBridge, withHub, hubAlone, hubNeeds, bridgeInUse, HUB_CODE } from "./dist/serverlist.js";
import { askBridge, bridgeAccount, bridgeHost, bridgeKey, bridgeWay, newBridgeKey, parseBridge, sameAccounts, spareBridges, BRIDGE_DAY, SPENT } from "./dist/bridge.js";
import { BridgeWatch } from "./dist/bridgewatch.js";
import { Connection, RELAY_CODE, CONNECT_LIMIT_MS, timeUp, unlessStopped } from "./dist/connection.js";
import { FirefoxAuth, FxaError, StaticAuth, destroyToken, fetchAvatar } from "./dist/auth.js";
import { askAgain, askTv, findTvs, parseTvLink, sendToTv, waitForSignIn, TV_PORT } from "./dist/tvpair.js";
import { qrSvgPath } from "./dist/qr.js";
import { SHARE_PORT, serveShare, shareData, shareLink, parseShared, sharedWhat, importPlan } from "./dist/share.js";
import { newNotice, noticeShown, onHot, refreshHot } from "./dist/hot.js";
import { onHub, refreshHub } from "./dist/hub.js";
import { onWorker, refreshWorker, workerFor, workerWhy } from "./dist/worker.js";
import { newsLink, newsState, onNews, postImages, postList, postSeen, refreshNews } from "./dist/news.js";
import { whereHere } from "./dist/where.js";
import { badgeClicked, badges, badgesSeen } from "./dist/badges.js";
import { AlreadySignedIn, FIREFOX, LOW_DATA, authFor, loadAccounts, peekFirefox, saveAccounts, signOut, takeSent, withFirefox, withOwn, withSent, without } from "./dist/accounts.js";
import { fetchEntitlement, fetchUsage } from "./dist/guardian.js";
import { GuardianError, GuardianBlocked, GUARDIAN_HOST, useRelay } from "./dist/guardian.js";
import { loadRelay, relayEnabled, relayUrl, relayWay, RELAY_DAY } from "./dist/httprelay.js";
import { onUsage, spentUntil, used, usedData } from "./dist/usage.js";
import { spareOf } from "./dist/balance.js";
import { STEPS, LIMITS, KEY_PLACEHOLDER, relayTemplate, highlightJs, deploymentId, keyOk, onPhone } from "./dist/relaysetup.js";
import { BRIDGE_STEPS, BRIDGE_PLACEHOLDER, bridgeFromAddress, bridgeTemplate } from "./dist/bridgesetup.js";
import { FIREFOX_STEPS } from "./dist/firefoxsetup.js";
import { network, publicExit, publicIp, lanIp, firewallHint } from "./dist/netinfo.js";
import { firewallPriv, helperFor, helperInstalled, helperReady } from "./dist/helper.js";
import { Firewall, leftOn, rulesLeft } from "./dist/firewall.js";
import { setLetOut, useLetOut } from "./dist/dns.js";
import { strandedDns, quietPriv, putDnsBack } from "./dist/dnsback.js";
import { loadSettings, saveSettings, parseKillSwitch, proxyHost, validPort, loginFor, telegramLink, onJoin, ruleable, withNetRule, withHidden, bridgesOf, bridgesPatch, relaysOf, relaysPatch } from "./dist/settings.js";
import { startTokenReceiver, loadSavedToken, saveToken, forgetToken, tokenProblem } from "./dist/tokenserver.js";
import { startProxy, onProxyWarning, onServerTrouble, checkSite, checkVpn, VpnCheckError, netState, onNetState, reach, watchReach, setBlockedHere, NET_CUT } from "./dist/proxy.js";
import { Internet } from "./dist/internet.js";
import { ServerCheck, sortLocations, FASTEST_CODE } from "./dist/servercheck.js";
import { startSmartDns, smartDnsHost, smartDnsProblem } from "./dist/smartdns.js";
import { startGateway } from "./dist/gateway.js";
import { log, logLines, onLog } from "./dist/log.js";
import { useSplit, splitSummary, parseRule, parseSite, appOf, wayOf, hits, recentSites, countryOf, withCountry, smartHits } from "./dist/split.js";
import { useBlocker, blockerOf, refreshBlocker, onBlockerChange, listState, LIST_IDS, blocked, recentBlocks, blockedSites } from "./dist/blocker.js";
import { useYoutube, onYoutubeNotice, forgetRefusers } from "./dist/youtube.js";
import { traffic, runsOut, sizeOf, setCounting, forget as forgetTraffic } from "./dist/traffic.js";
import { knownBlocked, sanctioned, verdictOf, verdictText, tryText, wantOf } from "./dist/smart.js";
import { listApps } from "./dist/apps.js";
import { GlobalSession, sudoPriv, adminPriv, isPrivileged, validateSudo, sudoUsesTouchId, touchIdSudo, ensureTun2socks, dialHost, otherVpn } from "./dist/global.js";
import { VERSION } from "./dist/update.js";
import { countryName, gb, shortDate } from "./dist/ui.js";
import { order, loadLastCountry, saveLastCountry } from "./dist/tui.js";
import { HubKeeper, HubTries, GoogleRefuses, hubNote } from "./dist/hubkeep.js";
import { relayCheck, relayTest, relayStats, onRelayNotice, onRelaySplit } from "./dist/relaymode.js";
import { downloadWays, updateWays } from "./dist/ways.js";
import { caTrusted, setCaTrust, envLines } from "./dist/catrust.js";
import { loadCa } from "./dist/mitm.js";
import { motionView, withEnv, withChoice, withNoticeSeen, systemWas } from "./dist/motion.js";
import { FIRST_THEME, parseTheme } from "./dist/theme.js";
import { Reports, reasonOf, wayOf as wayOfServer, wayTo } from "./dist/reports.js";

const SYNC = "about:preferences#sync"; // Firefox's own sign-in: the VPN needs the browser signed in, not a website
/** The session Firefox's profile has (as auth.ts FirefoxAuth reads it), to tell a new sign-in from one that's ended; null if none's read. */
const firefoxSession = (account) => {
  try {
    return JSON.parse(readFileSync(join(account.profileDir, "signedInUser.json"), "utf8"))?.accountData?.sessionToken ?? null;
  } catch {
    return null;
  }
};
const flip = (v) => (v === "vpn" ? "direct" : "vpn");
const label = (c) => countryName(c.code, c.name);
/** The Relay "location", first in the list once a relay is set up: the web through the user's own Apps Script (relaymode.ts). */
const RELAY_ROW = { code: RELAY_CODE, name: "Relay", locked: false, available: true, servers: [] };
/**
 * "Fastest here", under the relay: whichever location answers here quickest, picked as it connects (servercheck.ts
 * quickest), and again by itself if that one's blocked here later (#serverTrouble).
 */
const FASTEST_ROW = { code: FASTEST_CODE, name: "Fastest here", locked: false, available: true, servers: [] };
/** A connect to "Fastest here" whose pick is blocked here tries the next quickest, this many in all. */
const FASTEST_TRIES = 3;
/** Whether the account's turned on Firefox's VPN since, asked as the window's come back to (backInView): this far apart at least. */
const ENTITLED_GAP_MS = 15_000;
// Mozilla's list of the locations is waited for this long, all the ways to it together, and one that didn't come, with
// the internet there, is asked for again this long after
const LIST_MS = 45_000;
const LIST_AGAIN_MS = 20_000;
// Smart DNS (smartdns.ts) needs ports 53, 443 and 80, which a phone's apps can't have
const SMART_DNS = ["darwin", "win32", "linux"].includes(process.platform);
// ponytail: a Mac's until it's proven on a phone. Linux needs net.ipv4.ip_forward and FORWARD rules (ufw, Docker), Windows netsh forwarding and WIN_ALLOWED.
const GATEWAY = process.platform === "darwin";

/** Data left, as the window shows it. */
const usageView = (u) =>
  !u ? null
    : u.unlimited ? { unlimited: true }
    : { left: gb(u.remaining), max: gb(u.max), reset: u.reset ? shortDate(u.reset) : null, fraction: u.max ? Number((u.remaining * 1000n) / u.max) / 1000 : 0, runsOut: runsOutView(u) };

/** When the data left runs out at this month's rate, if before it resets (traffic.ts runsOut); else null. */
const runsOutView = (u) => {
  const d = runsOut(u.max, u.remaining, u.reset);
  return d ? shortDate(d) : null;
};

/**
 * The Connection's account before there's one to sign in with (none yet, or the last one signed out of): Relay
 * goes on it, as it needs none (relaymode.ts: no pass); Firefox VPN's locations don't (connect asks for the sign-in).
 */
const NO_ACCOUNT = {
  getAccessToken: async () => {
    throw new Error("not signed in to a Mozilla account");
  },
};

/** Two accounts' emails are the same one (Mozilla's are case-insensitive); an unknown one matches none. */
const sameEmail = (a, b) => !!a && !!b && a.toLowerCase() === b.toLowerCase();

/** A Settings box's lines (a bridge or relay each), as typed: each with its number in the box, blank ones left out. Pure. */
const boxLines = (text) =>
  String(text ?? "")
    .split(/\r?\n/)
    .map((l, i) => ({ text: l.trim(), n: i + 1 }))
    .filter((l) => l.text);

const plain = (strings, ...vals) => String.raw({ raw: strings }, ...vals); // a t`…` in English, as it's written

export class Controller extends EventEmitter {
  #copy; // puts text on the clipboard
  #bridgeKey = null; // the key in the Worker's code last copied (bridgeCode): that Worker's address, typed next, is its link
  #newBridgeKey = null; // the key made for a new Worker, the same this session (bridgeCode)
  #watch = new BridgeWatch(() => bridgesOf(this.#settings), () => this.#changed()); // the bridges: whose Worker needs newer code, which doesn't work
  #updating = null; // the bridges the window's "Update your bridge" is open for (#tellBridges), by their links; closed: null
  #usageAt = 0; // when Settings' counts were last sent on (#usageSaid)
  #usageTimer = null;
  #settings = loadSettings();
  #host = proxyHost(this.#settings);
  #port = this.#settings.port;
  #conn = new Connection(NO_ACCOUNT); // on the account in use once it's signed in with (#signIn); Relay needs none
  // The sign-in screen, closed (hideSignIn): the window's there, with Relay, and Firefox VPN's locations held
  // back. It's up again when a connect needs the sign-in, when it's asked for, or as an account's added, switched to or
  // signed out of. A start with no account and Relay set up begins with it closed (start).
  #signInClosed = false;
  #signInAsked = 0; // counts the connects that brought it up: the desktop's main process brings the window up for each
  #afterSignIn = null; // that connect, made once the sign-in's done, unless the screen's closed first or another connect's asked
  #countries = [];
  #servers = new ServerCheck(() => this.#changed()); // which of the countries' servers answer on this network (servercheck.ts)
  #newsFailed = false; // the news couldn't be told (#news): said once in the log
  #serversWhere; // the network they were looked at on: its name and this device's address on it
  #blocked = 0; // connects to Firefox VPN, signed in, that found Mozilla's VPN service blocked here: the window says so as it goes up
  #blockedRegion = false; // the last time, it answered 451: Mozilla refuses this country
  #blockedHost = GUARDIAN_HOST; // the last time's: vpn.mozilla.org, or another of Mozilla's (its account server, the server list)
  #listError = null;
  #listBlocked = null; // ...as Mozilla's server for it is blocked here: a connect that needs the locations says so (#connect)
  #listing = null; // the locations being loaded: one load at a time
  #listNet = false; // ...they didn't come as there's no internet: loaded again once it's back (#followNet)
  #listAgain; // ...or though it's there: the timer that loads them again (#listLater)
  #selected = loadLastCountry(); // where the power button connects
  #proxy = null;
  #proxyAt = ""; // the address the running proxy was started on
  #proxyStale = false; // the running proxy still has the old address (changed during global mode)
  #active = null;
  #global = null;
  #leavingGlobal = false; // whole-system mode is being taken down
  // the kill switch (killswitch.ts) left on with no session: tun2socks died, or it wouldn't come off. Reconnect (whole
  // system again) or Disconnect lifts it; why it couldn't go on or come off
  // what whole-system mode and the kill switch do as root, and look at of this computer
  #sys = { otherVpn, isPrivileged, firewallPriv, helperReady, helperFor, session: (o) => new GlobalSession(o) };
  #fw = null; // the kill switch (firewall.ts), as it is now; null on a phone, which has Android's own
  #ksHold = null; // Proxy only, connected: what lets its lookups out through it (#ksProxy)
  #netHold = null; // the same, while something waits for the internet (#followNet)
  #ksBootError = null; // Always on, but not at the computer's start
  #globalCountry = null;
  #tun2socksPath = null;
  #busy = false;
  #connecting = null; // the country being connected to
  #connectStop = null; // a connect under way: its AbortController (cancelConnect, its time up)
  #connectRun = null; // and its promise, settled once it's over
  #connectLimit = CONNECT_LIMIT_MS;
  // Connect pressed with no internet: { code, why: "offline" | "cut" (only the country's own sites open), tries: Try again's
  // that found it still so, quiet: not to bring the window up (a start at login), id }. It connects by itself once the
  // internet's back, as it was asked (#again), till it's cancelled.
  #offline = null;
  #again = null;
  #offlineSeq = 0;
  #offlineLook = false; // a Try again's look under way
  #skipLook = false; // Connect anyway: the next connect doesn't look at the network first
  #lost = null; // connected, but the internet's gone ("offline") or abroad's cut off ("cut"): it carries on by itself once it's back
  #globalDown = false; // whole-system mode's session says the network's down
  #netWatch = null; // the looks at the network (proxy.ts watchReach) while something waits for it
  #onScreen = false; // the window (a phone's app) is on screen
  #internet = new Internet(() => this.#internetSaid()); // whether the internet's there, while off and on screen: the dot under the big status
  // { tone: info | ok | warn | error, text, line, id, act }; act, what its button does: { kind: "connect", code, from }
  // (a location that works here, `from` the one blocked); { kind: "setupBridge", blocked } (the user's own Cloudflare
  // bridge, none kept: `blocked`, none works here; else Fox Knocks Hub signed out, #hubNeeds); or, for emergencies, with
  // a bridge kept that doesn't get through either, { kind: "relay" } or { kind: "setupRelay" } (#wayAct)
  #message = null;
  #viaFastest = false; // connected through "Fastest here": blocked here later, it moves on by itself
  #troubleRun = null; // a look at the server in use, its connections failing (#serverTrouble)
  #notice = null; // { title, text, kind, id }: the window shows it as an alert (an account already on the list), till its OK (noticeSeen)
  #notices = 0; // how many there have been: the next one's id
  #auth = { stage: "checking" };
  #email = null;
  #net; // undefined: not read yet
  #netPaused = null; // the location a network's rule paused (Settings → On this network), connected again on leaving it
  #ip; // undefined: checking
  // where "Fox Knocks Hub", which has no country of its own, came out ({ code, now }): as Cloudflare's trace said it
  // (else the hub proxy's own, hub.json's), asked with the IP (#refreshNet); `now`, through it now, else the last time.
  // Kept till the network changes (another one's nearest place may be another) or Foxhole quits
  #hubExit = null;
  #netSeq = 0; // drops answers from an older check
  #pw = null; // the administrator password popup: { error, checking, for: global | router | trust | untrust | dns }
  #trustAsk = false; // the window asks to trust foxhole's certificate: "relay" (relay mode) or "youtube" (Shield's YouTube switch)
  #trustFor = "relay"; // what the last ask was for: what trusting it does, said once it's done
  #caOk; // whether this computer trusts it; undefined: not checked yet
  #fwHint = null;
  #smartDns = null; // the home's DNS server, while Settings has it on and the account's signed in (smartdns.ts)
  #smartDnsAt = null; // the address it listens on
  #smartDnsError = null;
  #smartDnsYields = false; // a Mac's whole-system mode has port 53 for its own DNS relay
  #smartDnsTurn = Promise.resolve(); // one start or stop at a time
  #gateway = null; // what stops the router for a Smart DNS device's Telegram (gateway.ts), while it runs
  #gatewayPort = null; // the proxy port it was started with
  #gatewayError = null;
  #routerNeedsHelper = false; // Smart DNS is on, but the network helper it needs for the router isn't set up yet
  #settingsNote = null;
  #splitNote = null;
  #shieldNote = null;
  #reports; // usage reports (reports.ts): the question, what's counted once it's answered yes, and sending it
  #countPaused = false; // the Data sheet's Usage monitor, off till Foxhole restarts (its settings' countSites: for good)
  #motionSystem = null; // whether the system asks for less motion, as the screens last said (motionEnv); null: not yet this run
  #apps = []; // split tunneling's apps to pick from: [{ id, name }] (on Android the id is its package)
  #appsLoading = false; // being looked up: the picker says so, not "no apps"
  #icons = new Map(); // their icons, by id: data: URLs (null: none), asked for by the window apart from the state (appIcons)
  #fileIcon; // the desktop app's: an .app's or .exe's icon as a data: URL (Electron draws it)
  #restoring = false;
  #receiver = null;
  #accounts = loadAccounts(); // accounts.js: the list, and the one in use
  #gen = 0; // the account choice's: a change ends the sign-in's wait, which starts over with the new one
  #waits = new Set(); // those waits' looks (#until), each taken at once as the choice changes
  #signing = null; // the sign-in under way
  #tokenSource = null; // the account in use's token source
  #afterToken = null; // a connect Mozilla's refusal of the VPN's token stopped: asked for again once a new one's in (#signIn)
  #tokenRetry = false; // that connect, under way: refused again, it's said rather than tried again
  #entitled = null; // whether the account in use may use the VPN (null: not known yet)
  #entitledAt = 0; // when Mozilla was last asked (backInView: not again so soon)
  #switchTo = null; // an account picked (useAccount), until it's signed in with
  #switched = 0; // counts the switches done: the window closes Settings on each
  #unentitledAsk = 0; // counts the times it's found not to: each shows the window's how-to again
  #tvIn = null; // this device's wait for a sign-in from another one (tvpair.ts: a TV's sign-in screen; a phone's or computer's, where picked), or a TV's or phone's for a relay: a promise of it
  #tvWant = "signin"; // what it waits for: "signin", or "relay" alone
  #relayTest = null; // the test of the relay just turned on, or Checked (relaymode.ts relayTest): {id, via, from, unsaved, ...its report}
  #relayTests = 0;
  #relayOld = false; // its script's code is older (the test, or a site through it, found it): its setup's offered again, to update it
  #relayOldId = null; // the Deployment ID of the relay the test found older: the one the setup, to update, puts a new one in place of
  #relayGot = 0; // counts the relays that came from another device: the window closes its dialog on each
  #tvHandle = null; // ...and the wait itself, once it's started
  #tvError = null; // why it couldn't wait
  #tvFw = null; // a computer's firewall is on (Linux): the commands that let the other device in (netinfo.ts firewallHint)
  #tvQr = null; // { link, qr }: its QR code, drawn once per link
  #tgQr = null; // { link, qr }: Telegram's link to this proxy for other devices (sharing on), drawn once per link
  #share = null; // the Share dialog's page on the local network, while it's open (share.ts): a promise of its server
  #shareRelay = false; // its link carries the relay too
  #shareError = null; // why the page couldn't be served
  #shareQr = null; // { url, qr }: its QR code, drawn once per link
  #phoneApk; // phoneapk.js: Foxhole for Android, got for a phone (a computer's; null on a phone)
  #phone = null; // "Foxhole on your phone" (phoneOpen): its page on the local network, while it's open: a promise of its server
  #phoneError = null; // why the page couldn't be served
  #phoneQr = null; // { url, qr }: its QR code, drawn once per address
  #phoneFw = null; // a computer's firewall is on (Linux): the commands that let the phone in (netinfo.ts firewallHint)
  #wordsFor; // (lang) => a t`…` tag in that language (fa.js foxholeWords, from main.js): a page's words
  #tvsFound = []; // the TVs found waiting on this device's network (tvFind), for a code typed
  #firefoxEmail = null; // Firefox's sign-in's, once read (peekFirefox: where reading it asks nothing)
  #others = new Map(); // an account's id → { usage, error }: the data left of those not in use (refreshAccounts)
  // the accounts' pictures (Mozilla's profile) by email, lowercase: data: URLs (null: none, or being looked up), asked
  // for by the window apart from the state (avatars). By email, not id: Firefox's sign-in can change to another account
  #avatars = new Map();
  #openSignIn; // opens Foxhole's own Mozilla sign-in: the desktop's window (gui/signinwindow.js), the phone's page
  #updates; // updater.js: a new version of the app
  // Firefox VPN turned on for the Update button's download (#vpnForUpdate): { active: the location it went to,
  // selected and last: the pick before, to put back }, till it's off again or the user takes it up (pick, setMode, disconnect)
  #forUpdate = null;
  /**
   * On a phone (mobile/node/main.mjs), what it does in place of the desktop's ways; null elsewhere: openSignIn() its
   * own Mozilla sign-in, whose session comes back by signedIn(); globalSession() Android's VPN, with GlobalSession's methods; network();
   * caTrusted() and setCaTrust(add), relay mode's certificate in Android's store (setCaTrust says what's left to do);
   * tv: it's a TV (Android TV), which signs in from another device (tvWait); name: the device's.
   */
  #android;

  /** `connectLimit`: the longest a connect goes on, in ms (CONNECT_LIMIT_MS; tests: less). `reports`: where usage reports go and their waits (reports.ts; tests). `sys`: stand-ins for #sys's (tests). */
  constructor({ copy, updates, android = null, openSignIn = null, fileIcon = null, phoneApk = null, words = null, connectLimit = CONNECT_LIMIT_MS, reports = {}, sys = {} }) {
    super();
    Object.assign(this.#sys, sys);
    this.#connectLimit = connectLimit;
    this.#fileIcon = fileIcon;
    this.#copy = copy;
    this.#updates = updates;
    this.#phoneApk = android ? null : phoneApk; // a phone gives its own APK (Share Foxhole)
    this.#wordsFor = words;
    this.#android = android;
    this.#openSignIn = openSignIn ?? android?.openSignIn ?? null;
    if (!android) {
      const fw = (this.#fw = new Firewall({ find: this.#sys.firewallPriv, changed: () => this.#changed() }));
      setLetOut(fw.letOut); // what Foxhole itself looks up or dials, let out as it does
      useLetOut();
      setBlockedHere(() => fw.shut);
    }
    this.#reports = new Reports({
      platform: () => (android ? (android.tv ? "tv" : "android") : "desktop"),
      ...(android && { version: () => android.version ?? "", crashes: (since) => android.crashes?.(since) ?? Promise.resolve(0) }),
      changed: () => this.#changed(),
      ...reports,
    });
    this.#firefoxEmail = peekFirefox();
    this.#conn.onSignInEnded(() => void this.#signInEnded());
    // the internet's there, but nothing gets through the server in use: here, not in start(), as it's only for a
    // connection, and a connect needs no start
    onServerTrouble(() => void this.#serverTrouble());
  }

  #network = () => (this.#android?.network ?? network)();
  #caTrusted = () => (this.#android?.caTrusted ?? caTrusted)();

  /** connect: to the last location, on a start at login or a restart (opened by hand, it waits for the user); global: going on to whole-system mode. */
  async start({ connect = false, global = false } = {}) {
    void this.#reports.started(); // what crashed, or was updated, since it last ran
    // the DNS a whole-system session that never stopped left pointing at it: all below needs lookups, so a moment for it
    // first (one that has to ask goes on meanwhile)
    // the kill switch first: Always on, or left on by a Foxhole that didn't stop, it's on again before anything else here
    // (what Foxhole itself reaches for is let out while it's at work: firewall.ts)
    const atWork = this.#fw?.hold();
    const dnsBack = this.#ksBack().then(() => this.#dnsBack()).catch((err) => log(`DNS: ${err.message}`));
    await Promise.race([dnsBack, new Promise((r) => setTimeout(r, 5000).unref())]);
    useRelay(this.#relay()); // where vpn.mozilla.org is blocked, relay Guardian's control calls (httprelay.ts)
    useBridge(bridgesOf(this.#settings)); // the locations this network blocks, through the user's bridges (bridge.ts)
    onWorker(() => void this.#lookBridges()); // newer code for their Workers (worker.ts): which need it
    void refreshWorker(); // as hot.json comes
    void this.#lookBridges(); // whether they work, and their Workers are older ones, to update
    onUsage((e) => this.#usageSaid(e)); // each one's day: Settings' counts, and a word as one runs low or is spent
    useSplit(() => this.#settings.split); // live: a change applies to the next connection
    setCounting(this.#settings.countSites !== false); // the Data sheet's Usage monitor, unless it's off for good
    useBlocker(() => blockerOf(this.#settings.blocker)); // Shield's, live too
    onBlockerChange((written) => (written && this.#global?.blockerChanged?.(), this.#changed())); // macOS's DNS relay reads a new list
    void refreshBlocker(); // lists missing or old: directly till connected, then through the VPN
    setInterval(() => void refreshBlocker(), 6 * 3600_000).unref();
    // YouTube's ads (youtube.ts): never a TV's, and only once this device trusts Foxhole's certificate
    useYoutube(() => !this.#android?.tv && !!blockerOf(this.#settings.blocker).youtube, () => this.#caOk === true);
    onYoutubeNotice((msg) => this.#say("warn", msg));
    onLog(() => this.emit("log", logLines[logLines.length - 1]));
    onProxyWarning((msg) => this.#say("error", `proxy: ${msg}`));
    // the VPN's connections fail for the network (cut off, offline): connected, the orb says so till it's back (#lose)
    onNetState((said) => {
      if (said && this.#active) return this.#lose(said === NET_CUT ? "cut" : "offline");
      if (!said && this.#lost) return this.#back();
      if (said || !this.#active) this.#say(said ? "error" : "ok", said ?? "the internet is back");
    });
    onRelayNotice((msg) => (/older code/.test(msg) && (this.#relayOld = true), this.#say("warn", msg)));
    onRelaySplit((split) => this.#saveSplit(split)); // a bot-check page's "Open it directly"
    onHot(() => this.#changed()); // its notice, for the window to show
    void refreshHot(); // the network's newest fixes (hot.ts), before Mozilla's hosts are needed
    onNews(() => this.#changed()); // a post to bring up, and Settings → News
    void refreshNews(); // Foxhole's news (news.ts), as hot.json comes
    // a newer hub.json (hub.ts): "Fox Knocks Hub"'s last servers are its proxies at once, no wait for Mozilla's list, and looked at
    onHub(() => {
      this.#countries = withHub(this.#countries);
      this.checkServers(true);
      this.#changed();
    });
    void refreshHub(); // the hub's proxies, as hot.json comes
    void this.#caTrusted().then((ok) => ((this.#caOk = ok), this.#changed()));
    const list = this.reloadList(); // needs no login: ready once the sign-in is
    void list.finally(() => setTimeout(() => atWork?.(), 15_000).unref()); // and the look at the locations' servers, begun with it
    this.#refreshNet();
    // A network switch changes the public IP too; the LAN address catches switches the name can't show.
    let lan = lanIp();
    let had = true; // a network, at the last look
    setInterval(() => {
      void this.#network().then((n) => {
        const was = lan;
        lan = lanIp();
        // another network: Fox Knocks Hub comes out at its nearest place, maybe another, so where it did is put away (and
        // asked again with the IP, if it's in use)
        if (this.#net !== undefined && (n !== this.#net || lan !== was)) (this.#hubExit = null), this.#refreshNet();
        // another network blocks other servers, or none: what was heard of them was the last one's
        const where = `${n} ${lan}`;
        if (this.#serversWhere !== undefined && where !== this.#serversWhere) {
          this.#servers.forget(), this.checkServers(), void this.#lookBridges();
          if (this.#listError) void this.reloadList(); // nor may it block Mozilla's list
        }
        this.#serversWhere = where;
        const has = n !== null || lan !== null;
        if (has !== had) this.#netMoved(has);
        had = has;
      });
    }, 5000).unref();
    // No account, and Relay set up, or Fox Knocks Hub last used without one (through the bridge): the window
    // opens on Foxhole itself, the sign-in screen closed (a Location row of its own invites it), as neither needs one; a
    // phone's too. Not a TV's, which has no Relay row, nor signed-out locations.
    if (!this.#android?.tv && !this.#accounts.current && (this.#relayWay() || (loadLastCountry() === HUB_CODE && !hubNeeds()))) this.#signInClosed = true;
    const signing = this.#resignIn();
    // A connect at login waits for the sign-in, unless it's to Relay, which needs none; with no account to
    // sign in with, nothing comes to wait for (the connect asks for one, or goes through Relay)
    const code = loadLastCountry();
    if (!(code === RELAY_CODE && this.#relayWay())) await Promise.race([signing, this.#until(() => !this.#signing || this.#auth.stage === "choose")]);
    await list;
    if (connect) {
      // at login the network may not be up yet: then it waits for it, without bringing the window up, and connects
      const go = () => this.#atWork(() => this.connect(code, { again: go, quiet: true, whole: global }).then(() => global && this.#active && !this.#global && this.toggleGlobal()));
      if (this.#listError || this.#rows().some((c) => c.code === code)) void go();
    }
    setInterval(() => (this.#refreshUsage(), this.#avatarInUse(), this.#entitled === false && this.#checkEntitled(false)), 3 * 60_000).unref();
  }

  // ── No internet: a connect waits for it, a connection that lost it carries on once it's back ─────────────────────

  /** The device's network went away (`has` false) or came (true): connected, a look says whether it's offline; waiting, whether it's back. */
  #netMoved(has) {
    if (has) return void this.#netWatch?.now();
    if (this.#active && !this.#lost) void reach().then((r) => (r === "offline" || r === "cut") && this.#lose(r));
  }

  /** Looks at the network every few seconds while something waits for it: a connect, a connection that lost it, the sign-in, the locations. */
  #followNet() {
    const want = !!this.#offline || !!this.#lost || this.#listNet || (this.#auth.stage === "offline" && !!this.#auth.net);
    if (want) this.#netHold ??= this.#fw?.hold(); // its looks go through the kill switch
    else (this.#netHold?.(), (this.#netHold = null));
    if (want && !this.#netWatch) this.#netWatch = watchReach((r) => this.#seen(r));
    else if (!want && this.#netWatch) {
      this.#netWatch.stop();
      this.#netWatch = null;
    }
  }

  /** What a look at the network found (proxy.ts reach; null: it can't be told, in global mode): what waited for the internet goes on once it's back. */
  #seen(r) {
    if (this.#onScreen && !this.#active) this.#internet.saw(r);
    const back = r === "online" || (r === null && !this.#globalDown);
    if (back && this.#listError) void this.reloadList(); // the locations, as the start found no internet
    const a = this.#auth;
    if (a.stage === "offline" && a.net) {
      if (back) (a.net = null), this.retrySignIn();
      else if (r && r !== a.net) (a.net = r), this.#changed();
    }
    if (this.#lost) {
      if (!this.#active) this.#lost = null;
      else if (back) this.#back();
      else if (r && r !== this.#lost) this.#lose(r);
    }
    if (this.#offline) {
      if (back) this.#goOnline();
      else if (r && r !== this.#offline.why) (this.#offline = { ...this.#offline, why: r }), this.#changed();
    }
    this.#followNet();
  }

  /** The window (a phone's app) came to the screen or left it: the dot under its big status is looked after only while it's seen. */
  onScreen(on) {
    this.#onScreen = !!on;
    if (!on) this.#internet.forget();
    this.#changed();
  }

  /** The internet came or went while off: the Network card's IP too, which a network that stays joined (Wi-Fi with nothing behind it) wouldn't have looked at again. */
  #internetSaid() {
    const r = this.#internet.is;
    if (r === "online" ? this.#ip === null : r && this.#ip) this.#refreshNet();
    this.#changed();
  }

  /** Before a connect while off (part of it: busy, and stopped as it is): whether the internet's there (or can't be told). If not, the connect waits for it (#wait). */
  async #online(code, again, quiet, signal) {
    const country = this.#rows().find((c) => c.code === (code ?? this.#selected));
    this.#say("info", country === RELAY_ROW ? "connecting through your relay…" : country ? `connecting to ${label(country)}…` : "connecting…");
    const r = await unlessStopped(signal, reach());
    if (r !== "offline" && r !== "cut") return true;
    this.#reports.connectFailed(wayTo(country), "no_internet");
    this.#wait(code, r, again, quiet);
    return false;
  }

  /** No internet (`why`): the window says so, and the connect to `code` is made by `again` once it's back (#goOnline). */
  #wait(code, why, again, quiet) {
    const was = this.#offline;
    // asked again meanwhile (the tray's locations): the same wait, to the new choice
    this.#offline = { code: code ?? null, why, tries: was?.tries ?? 0, quiet: quiet && (was?.quiet ?? true), id: was?.id ?? ++this.#offlineSeq };
    this.#again = again;
    this.#message = null; // the dialog says it
    if (this.#onScreen) this.#internet.saw(why);
    if (!was) log(`connect: ${why === "cut" ? "international internet cut off" : "no internet"} — waiting for it, then connecting`);
    this.#followNet();
    this.#changed();
  }

  /** The internet's back: the connect that waited for it goes on, as it was asked. */
  #goOnline() {
    if (this.#busy) return; // something's under way: at the next look
    const again = this.#again;
    this.#offline = this.#again = null;
    this.#followNet();
    log("connect: the internet's back — connecting");
    void again?.();
  }

  /** The offline dialog's Try again: a look at once. Still offline, it's said (the dialog shakes), and it goes on waiting. */
  async retryOffline() {
    if (!this.#offline || this.#offlineLook) return;
    this.#offlineLook = true;
    this.#changed();
    const r = await reach();
    this.#offlineLook = false;
    if (this.#offline && (r === "online" || r === null)) this.#goOnline();
    else if (this.#offline) this.#offline = { ...this.#offline, why: r, tries: this.#offline.tries + 1 };
    this.#changed();
  }

  /** The offline dialog's Connect anyway, for a network the look gets wrong: the connect goes on now, without one. */
  connectAnyway() {
    if (!this.#offline || this.#busy) return;
    const again = this.#again;
    this.#offline = this.#again = null;
    this.#skipLook = true;
    this.#followNet();
    log("connect: anyway, without the internet found");
    void again?.();
  }

  /** The offline dialog's Cancel, and the tray's: it stops waiting, and doesn't connect. */
  cancelOffline() {
    if (!this.#offline) return;
    this.#offline = this.#again = null;
    this.#followNet();
    log("connect: cancelled while waiting for the internet");
    if (!this.#active) void this.#ksDone();
    this.#changed();
  }

  /** Connected, but the internet's gone (`why`: "offline", or "cut": abroad's cut off): the orb says so, and it's back by itself (#back) once it is. */
  #lose(why) {
    if (!this.#active || this.#lost === why) return;
    if (!this.#lost) this.#reports.trouble("no_internet");
    if (!this.#lost) log(`network: ${why === "cut" ? "international internet cut off" : "offline"} — the VPN carries on by itself once it's back`);
    this.#lost = why;
    this.#message = null; // the orb says it
    this.#followNet();
    this.#changed();
  }

  /** The internet's back while connected: a new pass if one's due, the IP and data left looked at again, and it's said. */
  #back() {
    if (!this.#lost) return;
    this.#lost = null;
    this.#followNet();
    if (!this.#active) return this.#changed();
    log("network: back online");
    if (!this.#relayOn() && !this.#conn?.server?.hub) void this.#conn?.currentPass().catch(() => {}); // before the first page needs it (a hub proxy needs none)
    this.#say("ok", this.#relayOn() ? "back online · connected through your relay again" : `back online · connected to ${label(this.#active)} again`);
    this.#refreshNet();
    this.#refreshUsage();
  }

  /**
   * The account's sign-in has ended (Connection onSignInEnded: signed out elsewhere, or expired), connecting or while
   * connected: nothing gets through it, so it disconnects rather than say it's on (once a connect or a switch under way
   * is over: a switch's failure leaves the connection there was), and the window asks to sign in again (#ensureAuth's "expired").
   */
  async #signInEnded() {
    log("sign-in: it has ended (signed out elsewhere, or expired) — nothing gets through it till it's signed in to again");
    for (let i = 0; this.#busy && i < 600; i++) await new Promise((r) => setTimeout(r, 100));
    if (this.#active && this.#active !== RELAY_ROW) await this.disconnect(); // Relay needs no account: it goes on
    void this.#resignIn(true);
  }

  /**
   * Signs in (again) with the account in use, ending a sign-in still waiting for the one before. `open`: the sign-in
   * screen's brought up, closed or not (an account added, switched to, signed out of, or its sign-in ended); a try again
   * by itself (a bridge or relay saved, the internet back) leaves it as it is.
   */
  #resignIn(open = false) {
    if (open) this.#signInClosed = false;
    this.#gen++;
    // its wait ends now, not at its next look a second on: the session the sign-in page hands over is signed in with
    // at once (its window says "Signed in" meanwhile: signinpage.js)
    for (const look of [...this.#waits]) look();
    return (this.#signing ??= this.#atWork(() => this.#signIn()).finally(() => (this.#signing = null)));
  }

  /** The VPN token from the account in use, then the Connection on it (the proxy carries on through it); the window shows what's needed meanwhile. */
  async #signIn() {
    for (;;) {
      const gen = this.#gen;
      this.#auth = { stage: "checking" };
      this.#entitled = null;
      this.#changed();
      const auth = await this.#ensureAuth(gen);
      if (gen !== this.#gen) continue; // another account picked meanwhile
      this.#conn.setAuth(auth);
      this.#email = this.#currentEmail();
      this.#auth = { stage: "ready" };
      this.#signInClosed = false; // the next time it's needed, it's up again
      void this.#servers.look(this.#countries); // which of Firefox VPN's locations answer here, held back till now
      this.#tokenSource = auth;
      this.#followSmartDns();
      this.#avatarInUse();
      if (this.#switchTo === this.#accounts.current) {
        this.#switchTo = null;
        this.#switched++;
        this.#say("ok", `switched to ${this.#email ?? "Firefox's account"}`);
      }
      this.#refreshUsage();
      void this.#checkEntitled();
      this.#changed();
      const after = this.#afterToken;
      this.#afterToken = null;
      // once the connect that asked for the token is over (its proxy closed)
      if (after) void this.#until(() => !this.#busy).then(() => ((this.#tokenRetry = true), after())).finally(() => (this.#tokenRetry = false));
      // a connect that brought the sign-in screen up: made now, as it was asked
      const asked = this.#afterSignIn;
      this.#afterSignIn = null;
      if (asked && !after) void this.#until(() => !this.#busy).then(asked);
      return;
    }
  }

  #currentEmail() {
    const a = this.#accounts;
    return a.current === FIREFOX ? this.#firefoxEmail : (a.own.find((x) => x.uid === a.current)?.email ?? null);
  }

  /** A token source for the account in use, once there's one that works; null if the choice changed meanwhile. */
  async #ensureAuth(gen) {
    for (let error = ""; gen === this.#gen; ) {
      const a = this.#accounts;
      if (!a.current) {
        // none yet (a first start, or all removed): how to sign in. Firefox's account named where reading it asks nothing.
        // Nothing of the last one stays in use: its passes, data left, email, nor Smart DNS, which goes through it
        this.#conn.setAuth(NO_ACCOUNT);
        this.#email = this.#tokenSource = null;
        this.#followSmartDns();
        this.#auth = { stage: "choose", firefox: this.#android ? null : { email: peekFirefox() }, error };
        this.#changed();
        await this.#until(() => false, gen);
        continue;
      }
      if (a.current === FIREFOX) return this.#firefoxAuth(gen);
      const auth = authFor(a, a.current);
      try {
        await auth.getAccessToken(AbortSignal.timeout(15_000));
        return auth;
      } catch (err) {
        const email = this.#currentEmail();
        // signed out elsewhere, or expired: signing in again brings it back (or another account)
        this.#switchTo = null; // it didn't take: no "switched" when it's signed in to again
        const net = err.errno === 110 || err instanceof GuardianBlocked ? null : await this.#netOff();
        if (gen !== this.#gen) continue;
        if (err.errno === 110) this.#auth = { stage: "expired", email, id: a.current };
        else if (err instanceof GuardianBlocked) this.#auth = { stage: "offline", email, blocked: err.host }; // the window offers a bridge
        else this.#auth = { stage: "offline", email, error: `Couldn't get the VPN's token: ${err.message}`, net }; // tried again in a while, or once the internet's back
        this.#changed();
        this.#followNet();
        const since = Date.now();
        await this.#until(() => this.#auth.stage === "offline" && !this.#auth.net && Date.now() - since > 20_000, gen);
      }
    }
    return null;
  }

  /**
   * As cli.ts's ensureAuth: Firefox's session, else a saved token, else waits for a sign-in or the Browser Console.
   * The Browser Console only where Mozilla's account server refused the login itself: not where it didn't answer, or
   * didn't take the request up (the relay turned away, too many tries, its own trouble: tried again in a while), nor
   * where the sign-in has ended (Firefox signed in to again: Firefox can't make a token from an ended one either).
   */
  async #firefoxAuth(gen) {
    while (gen === this.#gen) {
      const errors = [];
      let away = null, ended = false;
      const account = findAccount();
      if (account?.signedIn) {
        this.#firefoxEmail = account.email;
        const auth = new FirefoxAuth(account);
        try {
          await auth.getAccessToken(AbortSignal.timeout(15_000));
          return auth;
        } catch (err) {
          // no answer (offline, a timeout, or blocked here with no relay set: the window offers a bridge): the login is
          // fine, so try again in a while rather than the Browser Console (Firefox couldn't reach Mozilla either)
          if (err instanceof GuardianBlocked || ["TypeError", "TimeoutError", "AbortError"].includes(err.name)) {
            await this.#mozillaAway(account.email, err, gen);
            continue;
          }
          if (err instanceof FxaError && err.errno === 110) ended = true;
          else if (err instanceof FxaError && err.unanswered) away = err; // after a saved token, if there's one that works
          else errors.push(`Couldn't get a token from your Firefox login: ${err.message}`);
        }
      }
      const saved = loadSavedToken();
      if (saved) {
        const problem = await tokenProblem(saved);
        if (!problem) return new StaticAuth(saved);
        forgetToken();
        errors.push(`Your saved token ${problem}.`);
      }
      if (account?.blocked) {
        // macOS won't let the app read Firefox's profile: the window says how to allow it (Full Disk Access)
        this.#auth = { stage: "blocked", error: account.blocked.message, app: macApp() }; // app: the one macOS asks about
        this.#changed();
        await this.#until(() => !findAccount()?.blocked, gen); // allowed without a restart: carry on
        continue;
      }
      if (away) {
        await this.#mozillaAway(account.email, away, gen);
        continue;
      }
      if (ended) {
        // Firefox still has the session in its profile (it hasn't noticed yet): signed in to again, it's a new one
        const dead = firefoxSession(account);
        openBrowser(SYNC);
        this.#auth = { stage: "signin", error: `Firefox's sign-in${account.email ? ` to ${account.email}` : ""} has ended (signed out elsewhere, or expired): sign in to Firefox again.` };
        this.#changed();
        await this.#until(() => {
          const now = findAccount();
          const session = now?.signedIn ? firefoxSession(now) : null;
          return session !== null && session !== dead;
        }, gen);
        continue;
      }
      if (account?.signedIn) return this.#captureToken(errors.join("\n"), gen);
      // Signed out: the sign-in is all it takes, as the token then comes from that login.
      openBrowser(SYNC);
      this.#auth = { stage: "signin", error: errors.join("\n") };
      this.#changed();
      await this.#until(() => findAccount()?.signedIn, gen);
    }
    return null;
  }

  /**
   * Firefox's login is fine, but Mozilla didn't give a token for it (offline, blocked, or not taking it up from here):
   * the window says so, and it's tried again in a while, or once the internet's back.
   */
  async #mozillaAway(email, err, gen) {
    const cause = err.cause?.code ?? err.cause?.message;
    const net = err instanceof GuardianBlocked ? null : await this.#netOff();
    if (gen !== this.#gen) return;
    this.#auth = err instanceof GuardianBlocked
      ? { stage: "offline", email, blocked: err.host }
      : { stage: "offline", email, error: `Couldn't get the VPN's token: ${err.message}${cause ? ` (${cause})` : ""}`, net };
    this.#changed();
    this.#followNet();
    const since = Date.now();
    await this.#until(() => !this.#auth.net && Date.now() - since > 20_000, gen);
  }

  /** Signed in, but the login gave no token: the Browser Console snippet posts one to a loopback receiver. */
  async #captureToken(error, gen) {
    const rec = (this.#receiver = await startTokenReceiver(2 ** 31 - 1)); // no timeout: the window waits
    this.#copy(rec.snippet);
    this.#auth = { stage: "console", error, email: this.#firefoxEmail, snippet: rec.snippet };
    this.#changed();
    const token = await Promise.race([rec.token, this.#until(() => false, gen)]);
    this.#receiver = null;
    if (!token) {
      rec.close(); // another account picked
      return null;
    }
    saveToken(token);
    return new StaticAuth(token);
  }

  /** Why Mozilla couldn't be reached, when it's the internet: "offline", "cut" (only the country's own sites open), else null. */
  async #netOff() {
    const r = await reach();
    return r === "offline" || r === "cut" ? r : null;
  }

  /** Resolves once `ok()` holds (checked every second), or the account choice changes (`gen` given): then at once (#resignIn). */
  #until(ok, gen) {
    return new Promise((resolve) => {
      const look = () => {
        if ((gen === undefined || gen === this.#gen) && !ok()) return;
        clearInterval(timer);
        this.#waits.delete(look);
        resolve();
      };
      const timer = setInterval(look, 1000);
      if (gen !== undefined) this.#waits.add(look);
    });
  }

  /** Opens Firefox's sign-in again. */
  openFirefox() {
    openBrowser(SYNC);
  }

  /** Copies the Browser Console snippet again. */
  copySnippet() {
    if (this.#auth.snippet) this.#copy(this.#auth.snippet);
  }

  // ── Accounts (accounts.js) ─────────────────────────────────────────────────────────────────

  #saveAccounts(next) {
    this.#accounts = next;
    try {
      saveAccounts(next);
    } catch (err) {
      this.#say("error", `couldn't save the accounts: ${err.message}`);
    }
  }

  /**
   * Whether the account in use may use the VPN: Mozilla answers 403 until it's turned on once, in Firefox signed in to
   * it (the VPN button in the toolbar, then Get started). Not: the window shows how (`tell`: again, if it's put away).
   * Turned on since, it's found out by the how-to's Check again, a look every 3 minutes, one as the window's come back
   * to (backInView), and a connect (#connect: Mozilla's pass says so).
   */
  async #checkEntitled(tell = true) {
    const auth = this.#tokenSource, gen = this.#gen;
    this.#entitledAt = Date.now();
    let ok;
    try {
      ok = !!(await fetchEntitlement(await auth.getAccessToken(AbortSignal.timeout(15_000)), AbortSignal.timeout(15_000)));
    } catch (err) {
      if (!(err instanceof GuardianError && err.status === 403)) return; // offline, blocked: not known
      ok = false;
    }
    if (gen === this.#gen) this.#setEntitled(ok, tell);
  }

  #setEntitled(ok, tell) {
    if (!ok && tell) this.#unentitledAsk++;
    this.#entitled = ok;
    this.#changed();
  }

  /**
   * The how-to's Check again (its dialog's, and its wizard's last step): once it's turned on in Firefox, the window
   * goes back to its colors. Whether it is (null: couldn't tell), for the wizard to say.
   */
  async checkEntitled() {
    await this.#checkEntitled(false);
    this.#say(this.#entitled === false ? "error" : "ok", this.#entitled === false ? "the VPN isn't turned on for this account yet" : this.#entitled ? "the VPN is turned on for this account" : "couldn't check: try again in a moment");
    return this.#entitled;
  }

  /**
   * The window's come back to (focused, shown; the phone's app on screen again): an account that hadn't turned the VPN
   * on is looked at now, as that's done in Firefox, away from here: the window's back to its colors by itself, not at
   * the next look 3 minutes on. Not within ENTITLED_GAP_MS of the last one (a window manager that focuses what the
   * pointer's over).
   */
  backInView() {
    if (this.#entitled === false && Date.now() - this.#entitledAt >= ENTITLED_GAP_MS) void this.#checkEntitled(false);
  }

  // ── A sign-in from another device (tvpair.ts): a TV's way in, and a phone's or computer's other one ──────────

  /**
   * The TV's sign-in screen (a phone's or computer's "Sign in from another device") shown (on) or put away: meanwhile
   * it waits for a sign-in from a computer, phone or TV that's signed in. With `want` "relay", a TV or phone waits for
   * a relay alone, made on another device.
   */
  async tvWait(on, want = "signin") {
    if (on && this.#tvIn && want !== this.#tvWant) await this.tvWait(false); // the other wait goes first
    if (!on) {
      const h = await this.#tvIn;
      this.#tvIn = this.#tvHandle = null;
      h?.stop();
      return this.#changed();
    }
    this.#tvError = null;
    this.#tvWant = want === "relay" ? "relay" : "signin";
    if (!this.#android) void firewallHint(TV_PORT).then((hint) => ((this.#tvFw = hint), this.#changed()), () => {});
    this.#tvIn ??= waitForSignIn({
      name: this.#android ? this.#android.name || (this.#android.tv ? "TV" : "Phone") : this.#deviceName(),
      want: this.#tvWant,
      host: () => lanIp(),
      accept: (got, from) => this.#tvAccept(got, from),
      changed: () => this.#changed(),
    }).then(
      (h) => ((this.#tvHandle = h), this.#changed(), h),
      (err) => {
        this.#tvIn = null;
        this.#tvError = err.code === "EADDRINUSE" ? `Another app on this ${this.#deviceKind()} is using Foxhole's sign-in port (47533).` : err.message;
        this.#changed();
        return null;
      },
    );
  }

  /**
   * What another device sent: its bridge and relay, saved (in place of those here), Relay's switch as it was there (on,
   * from an older Foxhole), and in use at once; a sign-in, checked with Mozilla (through them where Mozilla's blocked;
   * the sender's told if it doesn't work), then added and in use.
   * An account that's on the list already, its sign-in still good, stays as it is (accounts.ts takeSent): a full
   * sign-in isn't given up for a VPN-only one, which couldn't sign in a TV in turn (tvSend). An alert says so, and its
   * sender's told (it ends the sign-in it made).
   */
  async #tvAccept({ account, relay, relayOn = null, bridge = null, moreRelays = [], moreBridges = [] }, from) {
    const ways = { ...(bridge && bridgesPatch([bridge, ...moreBridges])), ...(relay && { ...relaysPatch([relay, ...moreRelays]), relayOn: relayOn ?? true }) };
    if ((relay || bridge) && (await this.#changeSetting(ways)) !== true) throw new Error(this.#settingsNote?.text ?? "couldn't save the bridge and relay");
    if (bridge) void this.#lookBridges(); // whether its Worker is an older one
    const who = from || "another device";
    const off = !!relay && ways.relayOn === false; // switched off there: kept so here
    const came = bridge && relay
      ? off ? `Your bridge and VPN relay came from ${who}, the relay switched off as it was there.` : `Your bridge and VPN relay came from ${who}: where this network blocks Firefox VPN or Mozilla, Foxhole goes through them.`
      : relay
        ? off ? `Your VPN relay came from ${who}, switched off as it was there: turn it on in Settings → Relay to use it.` : `Your VPN relay came from ${who}: where Mozilla is blocked or refuses your country, Foxhole reaches it through the relay.`
        : bridge ? `Your bridge came from ${who}: the locations this network blocks are tried through it.` : "";
    let took = null;
    try {
      if (account) took = await takeSent(this.#accounts, account);
    } catch (err) {
      if (!(err instanceof AlreadySignedIn)) throw err;
      if (relay || bridge) this.#relayGot++;
      setTimeout(() => void this.tvWait(false)); // once the sender has its answer
      this.#alert([came, `You're already signed in with ${err.email}${err.id === FIREFOX ? " (Firefox's sign-in)" : ""}, so it isn't added again.`].filter(Boolean).join("\n"));
      throw err;
    }
    if (relay || bridge) this.#relayGot++;
    // first, whether the relay works (switched on): the window shows it, and says it came
    if (relay && relayEnabled(this.#settings)) void this.#testRelay(relay, "device", { from: from || null, bridge: !!bridge });
    if (!account) {
      // a TV's sign-in screen goes on waiting, for the sign-in
      if (this.#tvWant === "relay") setTimeout(() => void this.tvWait(false)); // once the sender has its answer
      log(`bridge and relay: ${[bridge && "the bridge", relay && "the relay"].filter(Boolean).join(" and ")} from ${who}`);
      if (!relay || !relayEnabled(this.#settings)) this.#say("ok", came); // no relay test to say it
      return;
    }
    const { uid, email } = account;
    await this.disconnect(); // as a switch of accounts does
    this.#saveAccounts(withSent(this.#accounts, took));
    if (took.replaced) void signOut(took.replaced); // the sign-in it replaces
    this.#others.delete(uid);
    setTimeout(() => void this.tvWait(false)); // once the sender has its answer
    this.#alert(`You're signed in with ${email}${from ? `, sent from ${from}` : ""}${bridge && relay ? ", with its bridge and VPN relay" : relay ? ", with its VPN relay" : bridge ? ", with its bridge" : ""}, and it's the account in use now.`, "Signed in");
    void this.#resignIn(true);
  }

  /** Telegram's link that sets this proxy on another device, with its sign-in, and its QR code; null unless shared. */
  #telegram() {
    const s = this.#settings, lan = lanIp();
    if (!s.share || !lan) return null;
    const link = telegramLink(lan, s.port, loginFor(s, lan));
    if (this.#tgQr?.link !== link) this.#tgQr = { link, qr: qrSvgPath(link) };
    return this.#tgQr;
  }

  /**
   * The Share dialog opened (`relay`: its link carries the bridge and relay too, "Bridge & Relay too", as ticked) or closed. While it's open, its page
   * is on the local network, for a phone's camera to open from its QR code: the app to download, the settings to take.
   */
  async shareOpen(on, relay) {
    if (on !== true) {
      const server = await this.#share;
      this.#share = null;
      this.#shareError = null;
      server?.close();
      return void this.#changed();
    }
    this.#shareRelay = relay === true;
    this.#shareError = null;
    // on Android its own APK (Core.kt), for a phone without Foxhole
    this.#share ??= serveShare({ name: this.#deviceName(), version: VERSION, apk: process.env.FOXHOLE_APK || null, t: this.#words(), lang: this.#settings.lang }).catch((err) => {
      this.#share = null;
      this.#shareError = err.code === "EADDRINUSE" ? `Another app here is using Foxhole's sharing port (${SHARE_PORT}).` : err.message;
      this.#changed();
      return null;
    });
    this.#changed();
  }

  /** The Share dialog's: its QR code (of the page, with the settings in it), the link to send elsewhere, what it shares. */
  #shareView() {
    if (!this.#share && !this.#shareError) return null;
    const s = this.#settings, lan = lanIp();
    const data = shareData(s, this.#shareRelay);
    const url = lan ? `http://${lan}:${SHARE_PORT}/${data ? `#${data}` : ""}` : null;
    if (this.#shareQr?.url !== url) {
      let qr = null;
      try {
        qr = url && qrSvgPath(url);
      } catch {
        /* too much for a QR code: the link is sent instead */
      }
      this.#shareQr = { url, qr };
    }
    return {
      error: this.#shareError,
      host: lan,
      qr: this.#shareQr.qr,
      link: data && shareLink(data),
      what: data ? sharedWhat(parseShared(data)) : [],
      apk: !!process.env.FOXHOLE_APK,
      relay: this.#shareRelay && !!s.relay,
      bridge: this.#shareRelay && !!s.bridge,
      hasRelay: !!(s.relay || s.bridge), // Bridge & Relay: either to send
    };
  }

  /**
   * "Foxhole on your phone" opened (again: a try that failed, tried again) or closed. While it's open, the page a phone's
   * camera opens from its QR code is on the local network (share.ts), with the Android app: the latest release's, got
   * here by the update's ways (phoneapk.js), so the phone needs no way to GitHub of its own. The page waits while it
   * comes; then the phone, Foxhole on it, signs in from here (tvSend), with the relay. Closed, a download under way
   * stops, and carries on from there the next time.
   */
  async phoneOpen(on) {
    if (!this.#phoneApk) return;
    if (on !== true) {
      const server = this.#phone; // let go of first: opened again meanwhile, it's a new one
      [this.#phone, this.#phoneError] = [null, null];
      this.#phoneApk.stop();
      this.#changed();
      return void (await server)?.close();
    }
    this.#phoneError = null;
    void firewallHint(SHARE_PORT).then((hint) => ((this.#phoneFw = hint), this.#changed()), () => {});
    this.#phone ??= serveShare({ name: this.#deviceName(), apk: () => this.#phoneApk.now(), computer: true, t: this.#words(), lang: this.#settings.lang }).catch((err) => {
      this.#phone = null;
      this.#phoneError = err.code === "EADDRINUSE" ? `Another app here is using Foxhole's sharing port (${SHARE_PORT}).` : err.message;
      this.#changed();
      return null;
    });
    void this.#phoneApk.get();
    this.#changed();
  }

  /** The phone dialog's: its QR code (of the page), the Android app's download here, a firewall's commands. */
  #phoneView() {
    if (!this.#phone && !this.#phoneError) return null;
    const lan = lanIp();
    const url = lan ? `http://${lan}:${SHARE_PORT}/` : null;
    if (this.#phoneQr?.url !== url) this.#phoneQr = { url, qr: url && qrSvgPath(url) };
    const { file, ...apk } = this.#phoneApk.now();
    return { error: this.#phoneError, host: lan, url, qr: this.#phoneQr.qr, apk: { ...apk, ready: !!file }, fw: this.#phoneFw };
  }

  /** The words of a page this app serves (share.ts), in Settings → Language; English where main.js gave none (a phone's). */
  #words() {
    return this.#wordsFor?.(this.#settings.lang ?? "en");
  }

  /** What importing a shared settings link would change here (share.ts), a line each, to show first; throws if it isn't one. */
  importCheck(text) {
    return importPlan(this.#settings, this.#shared(text)).what;
  }

  /**
   * Imports a shared settings link: its bridge and relay in place of these, Relay's switch as it was there, its sites
   * with these rules (its own win), its switches on.
   */
  async importSettings(text) {
    const plan = importPlan(this.#settings, this.#shared(text));
    if (plan.split && !this.#saveSplit(plan.split)) throw new Error(this.#splitNote?.text ?? "Couldn't save.");
    const { what: _, split: __, ...ways } = plan; // the bridges and relays, the first of each and the others
    if ((plan.relay || plan.bridge) && (await this.#changeSetting(ways)) !== true) throw new Error(this.#settingsNote?.text ?? "Couldn't save.");
    if (plan.bridge) void this.#lookBridges();
    if (plan.relay && plan.relayOn) void this.#testRelay(plan.relay, "import");
    log(`settings imported: ${plan.what.join("; ")}`);
    return plan.what;
  }

  #shared(text) {
    const shared = parseShared(String(text ?? ""));
    if (!shared) throw new Error("That isn't a Foxhole settings link: copy all of it again.");
    return shared;
  }

  /** What this device is, in the core's words. */
  #deviceKind() {
    return this.#android?.tv ? "TV" : this.#android ? "phone" : "computer";
  }

  /** This device's name, as other devices are shown it (a TV signed in from here, the Share page). */
  #deviceName() {
    return this.#android?.name || hostname().replace(/\.local$/, "");
  }

  /** The TV's screen (or a phone's, waiting for a relay): its code and QR code (drawn once each), or why it can't wait. */
  #tvView() {
    if (!this.#tvHandle) return this.#tvError ? { error: this.#tvError, want: this.#tvWant } : null;
    const w = this.#tvHandle.waiting();
    if (w.link && this.#tvQr?.link !== w.link) this.#tvQr = { link: w.link, qr: qrSvgPath(w.link) };
    return { code: w.code, host: w.host, qr: w.link ? this.#tvQr.qr : null, want: this.#tvWant, fw: this.#tvFw };
  }

  /**
   * The window's "Show the name" (the user was told why first): the system asked to show Foxhole the Wi-Fi's name
   * (Android's own question; Windows' Settings page). "allowed", "denied", "settings" (for the window to open), or on
   * Android "opened" (Settings is on screen) and "approximate" (the name needs Precise location).
   */
  async showWifiName() {
    const how = this.#android ? await this.#android.wifiAccess() : "settings"; // Windows has no question per desktop app
    this.#refreshNet();
    return how;
  }

  /** "Sign in a TV or phone": the devices waiting on this one's network (TVs, phones, computers), and what each waits for. */
  async tvFind() {
    this.#tvsFound = await findTvs();
    return this.#tvsFound.map(({ host, name, want }) => ({ host, name, want }));
  }

  /**
   * Sends a TV (or a phone or computer waiting as one) a sign-in of the account `id` (a VPN-only one of its own: auth.ts refreshToken), with this device's
   * bridge and relay (and Relay's switch) unless `withRelay` ("Bridge & Relay too") is false, to the TV in its QR
   * code's `link`, or to the one found waiting with the `code` typed. A TV or phone waiting for those alone (or
   * `relayOnly`: Settings → Bridge's or Relay's Send) gets just them; `only` "bridge" or "relay": that one alone
   * (Settings → Bridge's Send, Relay's), the other kept there as it is. Resolves with the TV's name and what it got;
   * `old`: an older Foxhole there left the bridge.
   */
  async tvSend({ code, link } = {}, id = this.#accounts.current, { relayOnly = false, withRelay = true, only = null } = {}) {
    let tvs;
    if (link) {
      const tv = parseTvLink(link);
      if (!tv) throw new Error("That QR code isn't one of Foxhole's.");
      const there = await askTv(tv);
      if (!there) throw new Error(`Can't reach the other device at ${tv.host}: is this ${this.#deviceKind()} on its Wi-Fi?`);
      if (there.pub !== tv.pub) throw new Error("That QR code is an old one: the other device shows a new one now.");
      tvs = [{ ...tv, name: there.name, want: there.want, ways: there.ways }];
    } else {
      // those found asked again, for their keys as they are now: the code typed is the one the other screen shows now,
      // and the key from before it (a new code after 5 wrong ones, or that screen opened again since the dialog found
      // it) would turn it away as a wrong one; none still waiting, they're looked for again
      tvs = this.#tvsFound = await askAgain(this.#tvsFound);
      if (!tvs.length) {
        await this.tvFind();
        tvs = this.#tvsFound;
      }
      if (!tvs.length) throw new Error("Nothing is waiting on this network. Is the other device on the same Wi-Fi, showing its code?");
    }
    // the settings' own bridges and relays (the first of each, and the others), with Relay's switch; or one way's alone
    const relay = only === "bridge" ? null : (this.#settings.relay ?? null);
    const bridge = only === "relay" ? null : (this.#settings.bridge ?? null);
    const { moreRelays, moreBridges } = this.#settings;
    const ways = { ...(relay && { relay, moreRelays, relayOn: relayEnabled(this.#settings) }), ...(bridge && { bridge, moreBridges }) };
    // the sign-in, made only when a TV takes one: a VPN-only refresh token of its own, and its first token (auth.ts)
    let account = null;
    const signIn = async () => {
      if (account) return account;
      if (!id) throw new Error("Sign in to a Mozilla account on this device first: Foxhole sends the other one a sign-in of it.");
      const auth = authFor(this.#accounts, id);
      if (typeof auth?.deviceSignIn !== "function") throw new Error("This account's sign-in came from another device: sign in to it here first, or send another account.");
      const a = this.#accounts;
      const email = id === FIREFOX ? (findAccount()?.email ?? this.#firefoxEmail) : a.own.find((x) => x.uid === id)?.email;
      const uid = id === FIREFOX ? findAccount()?.uid : id;
      if (!uid || !email) throw new Error("Couldn't read this account's details: try another one.");
      const { refreshToken, access } = await auth.deviceSignIn(AbortSignal.timeout(15_000));
      return (account = { uid, email, refreshToken, ...(access && { access }) });
    };
    const from = this.#deviceName();
    let lastErr;
    for (const tv of tvs)
      try {
        const alone = relayOnly || tv.want === "relay";
        if (alone && !relay && !bridge) {
          // each said whole, as fa.js and ru.js have them: this computer's, a phone's or a TV's, of the way asked for
          const none = {
            bridge: {
              computer: "This computer has no bridge to send: set one up first (Settings → Bridge).",
              phone: "This phone has no bridge to send: set one up first (Settings → Bridge).",
              tv: "This TV has no bridge to send. Make one on a computer (Foxhole there: Settings → Bridge), and send it from there.",
            },
            relay: {
              computer: "This computer has no VPN relay to send: set one up first (Settings → Relay).",
              phone: "This phone has no VPN relay to send: set one up first (Settings → Relay).",
              tv: "This TV has no VPN relay to send. Make one on a computer (Foxhole there: Settings → Relay), and send it from there.",
            },
            both: {
              computer: "This computer has no bridge or VPN relay to send: set them up first (Settings → Bridge, Settings → Relay).",
              phone: "This phone has no bridge or VPN relay to send: set them up first (Settings → Bridge, Settings → Relay).",
              tv: "This TV has no bridge or VPN relay to send. Make them on a computer (Foxhole there: Settings → Bridge, Settings → Relay), and send them from there.",
            },
          };
          throw new Error(none[only ?? "both"][!this.#android ? "computer" : this.#android.tv ? "tv" : "phone"]);
        }
        // an older Foxhole there takes a relay alone
        if (alone && !relay && !tv.ways) throw new Error(`Foxhole on ${tv.name} is older: it takes a VPN relay but not a bridge, and only a bridge is here. Update Foxhole there first.`);
        const what = alone ? ways : { account: await signIn(), ...(withRelay && ways) };
        const took = await sendToTv(tv, { code }, what, from);
        if (what.account && !took.account) void destroyToken(what.account.refreshToken); // it came to wait for a bridge and relay alone meanwhile
        const email = what.account?.email;
        this.#say("ok", took.account
          ? took.bridge && took.relay ? `${tv.name} is signed in with ${email}, with your bridge and VPN relay`
          : took.relay ? `${tv.name} is signed in with ${email}, with your VPN relay`
          : took.bridge ? `${tv.name} is signed in with ${email}, with your bridge`
          : `${tv.name} is signed in with ${email}`
          : took.bridge && took.relay ? `${tv.name} has your bridge and VPN relay now`
          : took.relay ? `${tv.name} has your VPN relay now`
          : `${tv.name} has your bridge now`);
        return { name: tv.name, ...took, old: !!what.bridge && !took.bridge };
      } catch (err) {
        lastErr = err;
      }
    if (account) void destroyToken(account.refreshToken); // no TV took it
    throw lastErr;
  }

  /** Another account: "mozilla", Foxhole's own sign-in (it comes back by signedIn()); "firefox", Firefox's sign-in. */
  addAccount(how) {
    if (how === "mozilla") return void this.#openSignIn?.();
    if (how !== "firefox" || this.#android) return;
    const twin = this.#accounts.own.find((x) => sameEmail(x.email, findAccount()?.email));
    if (twin) return this.#alert(`You're already signed in with ${twin.email}, so it isn't added again.`);
    this.#saveAccounts(withFirefox(this.#accounts));
    void this.#resignIn(true);
  }

  /** Foxhole's own sign-in's session (the desktop's window, the phone's page): added, and in use. */
  signedIn({ email, sessionToken, uid } = {}) {
    if (typeof uid !== "string" || !uid || typeof sessionToken !== "string" || !/^[0-9a-f]{64}$/.test(sessionToken)) return log("sign-in: no session in the answer");
    email = typeof email === "string" ? email : "";
    // already on the list (and its sign-in hasn't ended: then this one renews it): said so, not added twice
    const twin = this.#accounts.own.find((x) => x.uid === uid || sameEmail(x.email, email));
    if (twin?.sessionToken === sessionToken) return; // the same sign-in handed over again (a phone's page keeps its last one, to continue with)
    const ended = (id) => (this.#auth.stage === "expired" && this.#auth.id === id) || this.#others.get(id)?.error === "signed out";
    if ((twin && !ended(twin.uid)) || (!twin && this.#accounts.firefox && sameEmail(email, findAccount()?.email))) {
      void signOut({ sessionToken }); // the new session isn't kept
      return this.#alert(`You're already signed in with ${email || twin?.email}${twin ? "" : " (Firefox's sign-in)"}, so it isn't added again.`);
    }
    this.#saveAccounts(withOwn(this.#accounts, { uid, email, sessionToken }));
    this.#others.delete(uid);
    this.#alert(`You're signed in with ${email || "your account"}, and it's the account in use now.`, "Signed in");
    void this.#resignIn(true);
  }

  /** Uses another account on the list, from now on (the next start too); connected, it disconnects first. */
  async useAccount(id) {
    if (id === this.#accounts.current || !this.#ids().includes(id)) return;
    if (this.#busy) return this.#say("warn", "wait for it to connect (or disconnect), then switch");
    if (this.#active !== RELAY_ROW) await this.disconnect(); // Relay uses no account: it goes on
    this.#saveAccounts({ ...this.#accounts, current: id });
    this.#switchTo = id;
    void this.#resignIn(true);
  }

  /**
   * Signs an account out of Foxhole (Firefox's: Foxhole stops reading it; Firefox stays signed in), and says so. The one
   * in use is disconnected first, as a switch of accounts is (the terminal's too), so nothing goes on through it; Relay
   * & Bridge, which goes through none, stays connected. The last one gone, Firefox VPN's locations wait for a sign-in.
   */
  async removeAccount(id) {
    if (!this.#ids().includes(id)) return;
    if (id === this.#accounts.current) {
      if (this.#busy) return this.#say("warn", "wait for it to connect (or disconnect), then sign out");
      if (this.#active !== RELAY_ROW) await this.disconnect(); // Relay uses no account: it goes on
      if (!this.#ids().includes(id)) return; // signed out of meanwhile
    }
    const own = this.#accounts.own.find((x) => x.uid === id);
    if (own) void signOut(own);
    const was = this.#accounts.current;
    this.#saveAccounts(without(this.#accounts, id));
    this.#others.delete(id);
    if (id === FIREFOX) forgetToken(); // the token got from it
    this.#alert(
      own
        ? `You're signed out of ${own.email || "your account"}, and Foxhole has forgotten it. You can sign in again any time.`
        : "Foxhole doesn't use Firefox's sign-in anymore. Firefox itself stays signed in, and you can add it again any time.",
      "Signed out",
      "signedOut",
    );
    // the last one gone, with Relay set up: on without an account, as a start is (the Locations invite a sign-in)
    if (id !== was) return;
    const open = !!this.#accounts.current || !!this.#android?.tv || !this.#relayWay();
    if (!open) this.#signInClosed = true;
    void this.#resignIn(open);
  }

  /** The data left of the accounts not in use (the one in use's comes with its passes), and their pictures: when Settings opens. */
  refreshAccounts() {
    this.#avatarInUse();
    for (const id of this.#ids()) {
      if (id === this.#accounts.current) continue;
      if (id === FIREFOX) this.#firefoxEmail = findAccount()?.email ?? this.#firefoxEmail; // on the list: reading it was allowed
      const auth = authFor(this.#accounts, id);
      if (!auth) {
        this.#others.set(id, { usage: null, error: "signed out" });
        continue;
      }
      const email = id === FIREFOX ? this.#firefoxEmail : this.#accounts.own.find((x) => x.uid === id)?.email;
      void auth
        .getAccessToken(AbortSignal.timeout(15_000))
        .then((token) => (this.#loadAvatar(email, async () => token), fetchUsage(token, AbortSignal.timeout(15_000))))
        .then(
          (usage) => this.#others.set(id, { usage, error: null }),
          (err) => this.#others.set(id, { usage: this.#others.get(id)?.usage ?? null, error: err.errno === 110 ? "signed out" : "couldn't check" }),
        )
        .then(() => this.#changed());
    }
    if (process.platform !== "darwin" && !this.#android) this.#firefoxEmail = peekFirefox() ?? this.#firefoxEmail; // asks nothing there
    this.#changed();
  }

  /** "Try again" after Mozilla couldn't be reached. */
  retrySignIn() {
    void this.#resignIn();
  }

  /** Puts the low-data warning away for this account until its data renews. */
  dismissLow() {
    const id = this.#accounts.current;
    const u = this.#conn?.usage;
    if (!id || !u) return;
    this.#saveAccounts({ ...this.#accounts, lowSeen: { ...this.#accounts.lowSeen, [id]: u.reset?.toISOString() ?? "" } });
    this.#changed();
  }

  #ids() {
    const a = this.#accounts;
    return [...(a.firefox ? [FIREFOX] : []), ...a.own.map((x) => x.uid)];
  }

  /** The list, as the window shows it: each one's email and data left. */
  #accountList() {
    const a = this.#accounts;
    return this.#ids().map((id) => {
      const current = id === a.current;
      const usage = current ? this.#conn?.usage : this.#others.get(id)?.usage;
      return {
        id, current, firefox: id === FIREFOX,
        send: id === FIREFOX || !!a.own.find((x) => x.uid === id)?.sessionToken, // can sign in a TV (tvSend)
        email: id === FIREFOX ? this.#firefoxEmail : a.own.find((x) => x.uid === id).email,
        usage: usageView(usage),
        error: current ? null : (this.#others.get(id)?.error ?? null),
      };
    });
  }

  /**
   * The account in use's picture, till Mozilla's answered: once it's signed in with, and every 3 minutes (where Mozilla's
   * blocked, the first look often goes before Firefox VPN is connected, which is the way through).
   */
  #avatarInUse() {
    const auth = this.#tokenSource;
    if (this.#auth.stage === "ready" && auth) this.#loadAvatar(this.#email, () => auth.getAccessToken(AbortSignal.timeout(15_000)));
  }

  /** An account's picture, looked up once with a token from `token()`: again only where Mozilla didn't answer. */
  #loadAvatar(email, token) {
    const key = email?.toLowerCase();
    if (!key || this.#avatars.has(key)) return;
    this.#avatars.set(key, null); // one look at a time
    token()
      .then((t) => fetchAvatar(t, AbortSignal.timeout(30_000)))
      .then((url) => url && (this.#avatars.set(key, url), this.#changed()), () => this.#avatars.delete(key));
  }

  /** The accounts' pictures known so far: { email: data: URL }. Apart from the state, which goes to the window every second. */
  avatars() {
    return Object.fromEntries([...this.#avatars].filter(([, url]) => url));
  }

  /** The account in use has less than LOW_DATA left (and the warning wasn't put away this month): offer another. */
  #low() {
    const u = this.#conn?.usage;
    const id = this.#accounts.current;
    if (this.#auth.stage !== "ready" || !u || u.unlimited || u.remaining >= LOW_DATA) return null;
    if (this.#accounts.lowSeen[id] === (u.reset?.toISOString() ?? "")) return null;
    return { email: this.#email, left: gb(u.remaining) };
  }

  /**
   * The Locations are on screen (the window shown, their sheet opened): which of their servers answer here, looked at
   * again if the last look is older than 10 minutes (servercheck.ts STALE_MS); `force` (their head's button): at once.
   */
  checkServers(force) {
    if (this.#fw?.shut) return; // the kill switch would refuse each look: they'd all be said blocked by the network
    const at = this.#looked();
    if (at) void this.#servers.look(at, force === true);
  }

  /**
   * What the Locations' look is at: Firefox VPN's locations; signed out, the hub's proxies alone (#guestHub), as Firefox
   * VPN's are held back (none of a bridge's requests spent on them); null: nothing.
   */
  #looked() {
    if (!this.#guest()) return this.#countries;
    const hub = this.#guestHub();
    return hub?.servers.length ? [hub] : null;
  }

  /**
   * The Locations' refresh button: the look under way stopped, what it and the ones before it heard put away, and every
   * location looked at again from the start (servercheck.ts again).
   */
  checkServersAgain() {
    if (this.#fw?.shut) return;
    const at = this.#looked();
    if (at) void this.#servers.again(at);
  }

  /**
   * How the Locations are listed (servercheck.ts LocSort): "speed", the default, the quickest here first (their servers
   * looked at now, unless that's been done in the last 10 minutes); "free" (Firefox's way, free ones first); or "name".
   */
  async setSort(by) {
    if (by !== "free" && by !== "name" && by !== "speed") return;
    await this.#changeSetting({ sort: by === "speed" ? undefined : by }); // the default: no key
    if (by === "speed") this.checkServers();
  }

  /** The locations, loaded again (one load at a time: the window's Try again, the internet back, a connect that needs them). */
  reloadList() {
    return (this.#listing ??= this.#atWork(() => this.#loadList()).finally(() => (this.#listing = null)));
  }

  async #loadList() {
    this.#listError = this.#listBlocked = null;
    this.#listNet = false;
    clearTimeout(this.#listAgain);
    // the list kept from last time at once, till Mozilla's comes: on a bad network each way to it is waited out in
    // turn, and the Locations stayed empty all the while, with a good list on the disk
    const kept = this.#countries.length ? null : keptServerList();
    if (kept) {
      this.#countries = order(kept);
      this.#selected ??= FASTEST_CODE;
      const at = this.#looked();
      if (at) void this.#servers.look(at);
    }
    this.#changed();
    try {
      this.#countries = order(await fetchServerList(AbortSignal.timeout(LIST_MS)));
      // none picked yet (or one that's gone from the list): "Fastest here", which goes where it works
      if (!this.#rows().some((c) => c.code === this.#selected)) this.#selected = this.#countries.length ? FASTEST_CODE : null;
      const at = this.#looked();
      if (at) void this.#servers.look(at); // which answer here, for the Locations to say (signed in: #signIn)
    } catch (err) {
      if (err instanceof GuardianBlocked) this.#listBlocked = err; // the Locations say why; the window's dialog waits for a connect
      this.#listError = `server list failed: ${err.message}`;
      if (!this.#listBlocked) void this.#listLater();
    }
    this.#changed();
  }

  /** The locations didn't come, though Mozilla isn't blocked here: loaded again by themselves, once the internet's back (#seen), or in a while if it's there. */
  async #listLater() {
    const net = await this.#netOff();
    if (!this.#listError) return; // loaded meanwhile
    if (net) return (this.#listNet = true), this.#followNet();
    clearTimeout(this.#listAgain);
    this.#listAgain = setTimeout(() => this.#listError && void this.reloadList(), LIST_AGAIN_MS);
    this.#listAgain.unref();
  }

  /** Re-reads the network and the public IP: the VPN exit's when connected, else the real one. */
  #refreshNet() {
    const seq = ++this.#netSeq;
    this.#internet.now();
    if (this.#settings.smartDns) void this.#followSmartDns(); // to the network's new address
    const country = this.#global ? this.#globalCountry : this.#active;
    // Proxy mode: ask through the proxy. Global mode tunnels the direct check already (not on Android: the app's own
    // connections stay out of its VPN, or the proxy's would loop through it)
    const proxy = this.#global && !this.#android ? undefined : this.via();
    this.#ip = undefined;
    this.#changed();
    void this.#network().then((n) => {
      if (seq !== this.#netSeq) return;
      const joined = this.#net !== undefined && n !== this.#net; // not the first look, at the start
      this.#net = n;
      this.#changed();
      if (joined) this.#joined(n);
    });
    // Fox Knocks Hub: where it comes out too, from Cloudflare's trace (over HTTP, as relay mode's). Through it no more,
    // where it came out is the last time's
    const hub = country?.code === HUB_CODE;
    if (!hub && this.#hubExit?.now) this.#hubExit = { ...this.#hubExit, now: false };
    // relay mode: HTTP, as HTTPS in global mode would meet foxhole's own certificate, which Node doesn't trust
    const asked = hub ? publicExit(proxy) : publicIp(proxy, 3, country === RELAY_ROW).then((ip) => (ip ? { ip, country: null } : null));
    void asked.then((exit) => {
      if (seq !== this.#netSeq) return;
      this.#ip = exit?.ip ?? null;
      const code = hub && (exit?.country ?? this.#conn?.server?.hub?.country);
      if (code) {
        if (this.#hubExit?.code !== code || !this.#hubExit.now) log(`Fox Knocks Hub comes out in ${code}${exit?.country ? "" : " (the hub proxy's own country: Cloudflare's trace didn't say)"}`);
        this.#hubExit = { code, now: true };
      }
      this.#changed();
    });
  }

  /** Where Fox Knocks Hub came out (#hubExit), as its row has it: { code, name (English: the list's, else ICU's), now }; null: not known. */
  #hubExitView() {
    const exit = this.#hubExit;
    if (!exit) return null;
    const name = this.#countries.find((c) => c.code === exit.code)?.name ?? countryName(exit.code, exit.code);
    return { code: exit.code, name, now: exit.now };
  }

  /** The proxy into the VPN, once connected: for downloads (GitHub can be slow or blocked where the user is). */
  via() {
    return this.#proxy && this.#active ? { host: dialHost(this.#host), port: this.#proxy.port } : undefined;
  }

  /**
   * The same for the window's own frames (a post's video: videoframes.js), at the proxy's port for them, where YouTube
   * comes as it is though Shield's YouTube switch is on (proxy.ts startProxy's `own`). None while the VPN's off, or
   * where the proxy has no such port.
   */
  frameVia() {
    return this.#proxy?.own && this.#active ? { host: "127.0.0.1", port: this.#proxy.own } : undefined;
  }

  /**
   * The ways an update comes (updater.js, ways.ts updateWays): through Firefox VPN while it's on; else directly, then
   * Firefox VPN opened for it (signed in), over the bridge too, then the bridge to GitHub, then the relay. Relay mode isn't Firefox VPN: its proxy opens HTTPS with
   * foxhole's own certificate, which Node doesn't trust, so there the relay is called itself, last.
   */
  updateWays() {
    const relay = this.#relay();
    return updateWays({
      vpn: this.#active && this.#active !== RELAY_ROW ? this.via() : null,
      conn: this.#auth.stage === "ready" ? this.#conn : null,
      relay: this.#relayOn() && this.#conn.relay ? this.#conn : relay && { relay, server: null },
      bridge: bridgeInUse(),
    });
  }

  /**
   * The ways the Update button downloads the new version (updater.js, ways.ts downloadWays): a proxy first, the bridge,
   * then the relay; then Firefox VPN, through it while it's on, else turned on for it (#vpnForUpdate); directly last.
   * Connected through Relay, or on a phone (whose VPN is all of it, with the system's say-so), Firefox VPN isn't turned
   * on for it: it's opened for the download alone, as updateWays does.
   */
  downloadWays() {
    const relay = this.#relay();
    const conn = this.#auth.stage === "ready" ? this.#conn : null;
    const vpn = this.#active && this.#active !== RELAY_ROW ? this.via() : null;
    return downloadWays({
      vpn,
      conn,
      relay: this.#relayOn() && this.#conn.relay ? this.#conn : relay && { relay, server: null },
      bridge: bridgeInUse(),
      turnOn: !vpn && !this.#active && conn && !this.#android && this.#entitled !== false ? this.#vpnForUpdate() : null,
    });
  }

  /**
   * Firefox VPN turned on for a download while it's off (ways.ts VpnOn), as the power button would, but in proxy only:
   * whole-system mode isn't turned on, nor the setting changed, so the window shows Proxy only while it's on and the
   * mode it had once it's off again. `on` connects once, however often it's asked; `off` turns it off once the way's
   * done, unless the user has taken it up meanwhile.
   */
  #vpnForUpdate() {
    let once = null;
    return {
      on: async () => {
        once ??= this.#turnOnForUpdate();
        await once;
        const via = this.#active && this.#active !== RELAY_ROW ? this.via() : null; // never none: that would be directly
        if (!via) throw new Error("Firefox VPN didn't connect");
        return via;
      },
      off: () => this.#offAfterUpdate(),
    };
  }

  async #turnOnForUpdate() {
    if (this.#connectRun) await this.#connectRun; // the user's connect, under way already: its end
    if (this.#active) return; // on now: by it, theirs
    const selected = this.#selected;
    const last = loadLastCountry();
    // the location picked, or, with Relay picked (its ways were tried already), the quickest here
    const code = selected && selected !== RELAY_CODE ? selected : FASTEST_CODE;
    log("update: Firefox VPN's off — on for the download, in proxy only");
    await this.connect(code);
    if (this.#active && this.#active !== RELAY_ROW) this.#forUpdate = { active: this.#active, selected, last };
    else if (!this.#active) this.#putPickBack(selected, last); // it didn't connect: what was picked stays so
  }

  /** The location picked before a connect for an update (connect makes the one it went to the pick). */
  #putPickBack(selected, last) {
    if (this.#selected === selected) return;
    this.#selected = selected;
    if (last) saveLastCountry(last);
    this.#changed();
  }

  /** The download's done by Firefox VPN turned on for it: off again, as it was, unless the user's taken it up since. */
  async #offAfterUpdate() {
    const was = this.#forUpdate;
    this.#forUpdate = null;
    if (!was || this.#active !== was.active || this.#global || this.#connectRun) return;
    log("update: the download's done — Firefox VPN off again, as it was");
    await this.disconnect();
    this.#putPickBack(was.selected, was.last);
  }

  /** Re-reads the data used, quietly: a failed check keeps what's shown. */
  #refreshUsage() {
    if (this.#auth.stage !== "ready") return; // no account's to look at, or not yet
    this.#conn.refreshUsage().then(() => this.#changed(), () => {});
  }

  /**
   * Connects to `code`. `how.again`: how this connect is asked for once more (pick(), the phone's): with it, a connect
   * while off looks at the network first, and with no internet waits for it (the window says so), then connects by
   * `again`; `how.quiet`: the window isn't brought up meanwhile (a start at login). `how.from`: the hub proxy in use,
   * which carries nothing any more, so another's connected to (#hubKeep). Busy all along, but stopped by
   * cancelConnect (the orb's Cancel, Disconnect), and by itself after connectLimit, whatever it's waiting for.
   */
  async connect(code = this.#selected, how = null) {
    if (this.#busy || this.#connectRun) return;
    this.#afterSignIn = null; // a connect the sign-in screen held: this one instead
    // Relay asked for (the blocked prompt's "Use Relay") with its switch off and one saved: it's switched on, its row back
    if (code === RELAY_CODE && !this.#relayWay() && !relayEnabled(this.#settings) && this.#settings.relay && (await this.setRelayOn(true)) !== true) return;
    // Firefox VPN's locations need the account's token: the sign-in screen comes up, and once signed in, this connect's
    // made as it was asked. Relay needs none, nor Fox Knocks Hub signed out (#guestHub: the hub's proxies
    // through the user's bridge), once there's a bridge (#hubNeeds says what's missing). A TV's sign-in screen is up all
    // along: nothing to bring up
    const to = code ?? this.#selected;
    if (to === HUB_CODE && this.#guestHub() && hubNeeds()) return this.#hubNeeds();
    if (to !== RELAY_CODE && !(to === HUB_CODE && this.#guestHub()) && this.#auth.stage !== "ready") return this.#android?.tv ? undefined : this.#askSignIn(code, how);
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(timeUp()), this.#connectLimit);
    let over = () => {};
    this.#connectRun = new Promise((r) => (over = r));
    this.#connectStop = stop;
    this.#busy = true;
    this.#connecting = code ?? this.#selected ?? null;
    let relay = null;
    const atWork = this.#fw?.hold();
    try {
      if (how?.whole && !this.#active) await this.#ksBefore(code);
      relay = await this.#connect(code, how, stop.signal);
    } finally {
      atWork?.();
      clearTimeout(limit);
      this.#busy = false;
      this.#connecting = null;
      this.#connectStop = this.#connectRun = null;
      this.#refreshNet();
      this.#changed();
      over();
    }
    // Settings saved another relay, bridge or way while this ran (its fields save as they're typed): relay mode follows it now
    if (relay && JSON.stringify(this.#relayWay()) !== JSON.stringify(relay)) this.#followRelay();
  }

  /** connect()'s steps, till `signal` stops them: the relay connected through, if it was one, else null. */
  async #connect(code, how, signal) {
    const again = typeof how?.again === "function" ? how.again : null;
    const quiet = how?.quiet === true;
    const looked = !!again && !this.#skipLook && !this.#active;
    this.#skipLook = false;
    const since = Date.now();
    const took = () => `${((Date.now() - since) / 1000).toFixed(1)} s`;
    const stopped = () => {
      if (signal.aborted) throw signal.reason;
    };
    let step = "looking at the internet"; // what it's waiting for: the log says, should it be stopped or fail there
    let country = null;
    let relay = null;
    let fastest = false; // "Fastest here": `country` is its pick
    try {
      if (looked && !(await this.#online(code, again, quiet, signal))) return null;
      step = "getting the locations";
      if (this.#listError && !this.#rows().some((c) => c.code === code)) await unlessStopped(signal, this.reloadList()); // the start found no internet: the locations come now
      country = this.#rows().find((c) => c.code === (code ?? this.#selected));
      if (!country) {
        if (this.#listBlocked) throw this.#listBlocked; // no locations, as Mozilla's blocked here: said
        return null;
      }
      relay = country === RELAY_ROW ? this.#relayWay() : null; // { google }: the user's Apps Script
      if (relay) await this.#ksForRelay();
      fastest = country === FASTEST_ROW;
      this.#connecting = this.#selected = country.code;
      if (fastest) {
        // the quickest that answers here, as last heard; none heard yet, the first a look hears
        step = "finding the quickest location here";
        this.#say("info", "finding the quickest location here…");
        country = await unlessStopped(signal, this.#servers.quickest(this.#countries, [], signal));
        if (!country) throw new VpnCheckError("none of Firefox VPN's locations answer on this network", false);
        this.#connecting = country.code;
      }
      this.#say("info", relay ? "connecting through your relay…" : `connecting to ${label(country)}…`);
      log(`connect: ${relay ? "through your relay" : `to ${country.code}${fastest ? ", the quickest here" : ""}`}${this.#active ? ` (from ${this.#active.code})` : ""}…`);
      // between Firefox VPN and the relay: connections open now would go on the old way, so the proxy drops them
      const wayNow = this.#conn.relayWorker ? "cloudflare" : this.#conn.relay ? "google" : "vpn";
      const switching = !!this.#active && wayNow !== (relay ? "google" : "vpn");
      // Global on: the new server's IP is pinned first, or the proxy's dial to it would loop through the tunnel. Once
      // it's looked at, a stop meanwhile leaves the one in use as it was.
      const session = this.#global;
      if (relay) {
        step = "checking your relay";
        await unlessStopped(signal, relayCheck({ relay: relay.google, server: null })); // it answers, before anything moves to it
        await unlessStopped(signal, this.#conn.selectRelay(relay.google, async (s) => (await session?.addServer(s), stopped())));
      } else {
        step = "getting a VPN pass from Mozilla";
        const gen = this.#gen;
        // warm the pass; surfaces auth/quota errors now, while the relay (if on) still works. Mozilla gave one: the VPN's
        // turned on for this account, whatever the last look said (turned on in Firefox since). The window's back to its
        // colors as it connects, where it stayed red, connected too, till the next look. None asked for where all of
        // the location's servers are hub proxies (signed out: #guestHub), which need none
        const pass = country.servers.some((s) => !s.hub)
          ? this.#conn.currentPass().then((p) => {
              if (this.#entitled !== true && gen === this.#gen) this.#setEntitled(true, false);
              return p;
            })
          : null;
        // a location with hub proxies (hub.ts: "Fox Knocks Hub") waits for it once one of Firefox VPN's servers is
        // picked: a hub proxy needs none, its own login, where Mozilla may be as blocked as Firefox VPN's servers are
        if (!country.servers.some((s) => s.hub)) await unlessStopped(signal, pass);
        else pass?.catch(() => {});
        // the internet through the server picked, before anything moves to it: a pass is no proof (a network that blocks
        // the VPN's servers), and the window would say connected with nothing getting through. Failing, the one in use stays.
        const conn = this.#conn;
        // of the hub's proxies, free ones, one that carries the internet, and that Google doesn't refuse (hubkeep.ts)
        const hubs = new HubTries((s) => this.#servers.answers(s), how?.from ?? null, country);
        for (const tried = []; ; ) {
          const to = hubs.next ? { ...country, servers: [hubs.next] } : country;
          try {
            // of its several servers (its doors: serverlist.ts), one that answers here, looked for now where no look has heard one
            if (!signal.aborted) step = `looking for a server of ${country.code}'s that answers here`;
            if (!hubs.next) await unlessStopped(signal, this.#servers.sure(country, signal));
            await unlessStopped(
              signal,
              conn.selectServer(
                to.locked ? to : to.available ? to : null,
                async (s) => {
                  if (!s.hub) {
                    if (!signal.aborted) step = "getting a VPN pass from Mozilla";
                    await unlessStopped(signal, pass);
                  } else log(`connect: ${hubs.next ? "another of the hub's proxies" : `none of Firefox VPN's servers for ${country.code} answer here: the hub's proxy`}, ${s.hostname}:${s.port}${s.hub.place ? ` (${s.hub.place})` : ""}`);
                  if (!signal.aborted) step = `checking the internet through ${s.at ?? s.hostname}`;
                  await session?.addServer(s);
                  // what it found, the Locations say too: blocked here, or not
                  await hubs.check(conn, s).then(
                    () => this.#servers.heard(s, true),
                    (err) => {
                      if (err instanceof VpnCheckError) this.#servers.heard(s, err.answered);
                      else if (err instanceof GoogleRefuses) this.#servers.heard(s, true);
                      throw err;
                    },
                  );
                  stopped();
                },
                hubs.answers, // of its servers, one that answers here
              ),
            );
            break;
          } catch (err) {
            if (hubs.again(err, country)) continue;
            // "Fastest here"'s pick blocked here after all (the network changed its mind since the look): the next quickest
            if (!fastest || !(err instanceof VpnCheckError) || err.answered || tried.push(country) >= FASTEST_TRIES) throw err;
            const next = await unlessStopped(signal, this.#servers.quickest(this.#countries, tried, signal));
            if (!next) throw err;
            log(`connect: ${country.code} is blocked here; to ${next.code}, the next quickest…`);
            country = next;
            this.#connecting = country.code;
            this.#say("info", `connecting to ${label(country)}…`);
          }
        }
      }
      step = "starting the proxy";
      if (!this.#proxy) this.#proxy = await this.#startProxy();
      else if (switching) this.#proxy.reset();
      else if (how?.from) this.#proxy.reset(true); // what's open through the one that carries nothing hangs
      stopped();
      this.#active = country;
      this.#viaFastest = fastest;
      if (this.#global) this.#globalCountry = country;
      if (!relay && (this.#global || this.#ksMode.mode === "always")) await this.#ksAuto(); // back from Relay, which it doesn't guard
      this.#ksProxy();
      saveLastCountry(fastest ? FASTEST_CODE : country.code);
      this.#offline = this.#again = null; // a wait for the internet, made by another way meanwhile (the tray's)
      this.#hubKeep.reset();
      this.#followNet();
      log(`connect: connected in ${took()}`);
      this.#reports.connected(relay ? "relay" : wayOfServer(this.#conn.server), Date.now() - since);
      this.#say("ok", relay ? "connected through your relay" : this.#conn.server?.hub ? "connected through the hub's proxy" : "connected");
      void refreshBlocker(); // a list that didn't come directly comes through the VPN now
      if (relay) void this.#askTrust();
      else this.#refreshUsage();
    } catch (thrown) {
      if (signal.aborted && !signal.reason?.limit) {
        // the orb's Cancel, or Disconnect: a connection there was before (a switch's) carries on
        log(`connect: cancelled after ${took()}, while ${step}`);
        this.#say("info", "cancelled");
        if (!this.#active) await this.#ksDone(); // the user's own doing, as a Disconnect: a connect that fails leaves it on
        if (how?.from) how.stopped = true;
      } else {
        log(`connect: failed after ${took()}, while ${step}`);
        const err = signal.aborted ? new Error(`no answer within ${this.#connectLimit / 1000} s, while ${step}`) : thrown;
        const target = fastest ? FASTEST_CODE : (country?.code ?? code ?? this.#selected);
        // counted, in a report's words (reports.ts Reason); as the network's, where nothing at all gets through
        const why = reasonOf(thrown, { relay: !!relay, limit: signal.aborted });
        const way = wayTo(country);
        if (["server_blocked", "timeout", "other"].includes(why)) void netState().then((said) => this.#reports.connectFailed(way, said ? "no_internet" : why), () => {});
        else this.#reports.connectFailed(way, why);
        if (err.code === "EADDRINUSE") this.#say("error", `port ${this.#port} is in use by another app (a VPN or proxy?) — quit it, or pick another port in Settings`);
        else if (relay) this.#say("error", err.message);
        else if ((err instanceof GuardianError && err.status === 401) || (err instanceof FxaError && err.errno !== 110)) {
          // Mozilla refused the VPN's token (a new one too: Connection asks again), or wouldn't give one. What a restart
          // did, which this said to do: a new one, the window showing it being got (and trying again while Mozilla won't
          // give one), then this connect again by itself. Once: refused again, it's said.
          // (406: the relay turned away, which a bridge isn't)
          if (this.#tokenRetry) this.#say("error", `Mozilla refused the VPN's token: ${err.message} — try again in a few minutes`, err.status === 406 ? this.#bridgeAct() : null);
          else {
            this.#tokenSource?.forget?.();
            forgetToken(); // a saved one (Firefox's Browser Console)
            this.#afterToken = again ?? (() => this.connect(target));
            this.#say("info", "getting a new token from Mozilla…");
            void this.#resignIn(true);
          }
        } else if (err instanceof GuardianError && err.status === 403) {
          this.#setEntitled(false, true);
          this.#say("error", "this account hasn't turned on Firefox's VPN yet");
        } else {
          const blocked = this.#saysBlocked(err);
          // fetch's own message is just "fetch failed"; the network reason is in its cause
          const cause = err.cause;
          // its server blocked here: the toast's button goes to the quickest location that answers, else to a bridge (#wayAct).
          // Not for one of hub proxies alone (signed out: #guestHub), which none of Firefox VPN's stands in for: its own words
          const hubOnly = !!country?.servers?.length && country.servers.every((x) => x.hub);
          const here = err instanceof VpnCheckError && !err.answered && !hubOnly;
          const on = this.#active && this.#active !== RELAY_ROW ? this.#active : null; // a server that answers here, in use
          const works = here ? this.#servers.best(this.#countries, country, on) : null; // not the one it's on already
          const hint = !works && this.#rows().includes(RELAY_ROW) ? " · or pick Relay in Locations" : "";
          // short, so it's not cut off (the toast's two lines): why, in the log (checkVpn). Said blocked once another
          // location's known to answer here (it isn't the network), the one in use too
          const named = here && (works || on) && country && country !== RELAY_ROW && country !== FASTEST_ROW && (country.locked || country.available);
          const go = works && { kind: "connect", code: works.code, ...(named && { from: country.code }) };
          if (named) this.#say("error", `connect failed: ${label(country)} is blocked on this network`, go || null);
          else if (here && !works && this.#noneAnswer()) {
            const way = this.#wayAct(); // the hint beside the bridge's: with one kept, the button's the relay's own
            this.#say("error", `connect failed: Firefox VPN is blocked on this network${way?.kind === "setupBridge" ? hint : ""}`, way);
          }
          else this.#say("error", `connect failed: ${err.message}${cause ? ` (${cause.code ?? cause.message})` : ""}${hint}`, go || (blocked ? this.#bridgeAct() : null));
          const id = this.#message.id;
          // why, when it's the network (nothing said since): a connect that looked first waits for it, as one found offline does
          if (!blocked)
            void netState().then((said) => {
              if (!said || this.#message?.id !== id) return;
              if (looked && !this.#active && !this.#busy && !this.#offline) return this.#wait(target, said === NET_CUT ? "cut" : "offline", again, quiet);
              this.#say("error", said);
            });
        }
      }
      if (this.#proxy && !this.#active) {
        await this.#proxy.close();
        this.#proxy = null;
      }
    }
    return relay;
  }

  // ── Without an account: Relay alone, the sign-in screen closed till it's needed ─────────────────────────

  /**
   * Firefox VPN's locations held back for a sign-in (a computer's window and tray, a phone's screens): no account to
   * sign in with, or one that can't be signed in with now (its sign-in ended, Mozilla out of reach, Firefox's to
   * finish). Relay is the one location then. Not while a sign-in's under way (checking), nor on a TV, which has
   * no Relay row (its sign-in screen covers it all).
   */
  #guest() {
    return !this.#android?.tv && this.#auth.stage !== "ready" && this.#auth.stage !== "checking";
  }

  /** A connect to Firefox VPN with no account signed in with: the sign-in screen's up (the window brought up for it), and `how.again`, or this connect, is made once it's signed in. */
  #askSignIn(code, how) {
    this.#signInClosed = false;
    this.#signInAsked++;
    this.#afterSignIn = typeof how?.again === "function" ? how.again : () => this.connect(code);
    log("connect: Firefox VPN's locations need a Mozilla account — the sign-in screen's up; Relay needs none");
    this.#changed();
  }

  /** The sign-in screen's close (✕, Esc): Foxhole's window behind it, with Relay; a connect it held isn't made. */
  hideSignIn() {
    if (this.#auth.stage === "ready") return;
    this.#signInClosed = true;
    this.#afterSignIn = null;
    this.#changed();
  }

  /** The sign-in screen brought up again (the Locations' invite, the account's chip), as it is now. */
  showSignIn() {
    if (this.#auth.stage === "ready") return;
    this.#signInClosed = false;
    this.#changed();
  }

  /**
   * Relay, now (the sign-in screen's, the offline dialog's, Manage's while signed out): it needs no Mozilla
   * account, and may get through where the look at the network finds nothing (a network that lets only some sites
   * through: the look's knock at Cloudflare's and Microsoft's own sites isn't let through, a Worker or Google's script
   * is). The sign-in screen's closed, a wait for the internet ended, and it's connected without that look first.
   */
  /**
   * Fox Knocks Hub without an account (the sign-in screen's, as connectRelay): through the hub's proxies alone
   * (#guestHub), the sign-in screen closed.
   */
  connectHub() {
    if (this.#busy || this.#connectRun || !this.#guestHub()) return;
    this.#signInClosed = true;
    if (hubNeeds()) return this.#hubNeeds();
    log("connect: Fox Knocks Hub without an account: the hub's proxies");
    return this.#android ? this.#android.connectTo(HUB_CODE) : this.pick(HUB_CODE);
  }

  connectRelay() {
    if (this.#busy || this.#connectRun) return;
    if (this.#auth.stage !== "ready") this.#signInClosed = true;
    if (this.#offline) {
      this.#offline = this.#again = null;
      this.#followNet();
    }
    this.#skipLook = true;
    log("connect: through Relay, without a look at the network first");
    // a phone's, as its screens' connects are made (mobile/node/main.mjs): the whole system, a Resume while paused
    return this.#android ? this.#android.connectTo(RELAY_CODE) : this.pick(RELAY_CODE);
  }

  /**
   * The orb's Cancel while connecting, and Disconnect's first step: the connect under way stops at once (connect), a
   * connection there was before (a switch's) carrying on. Resolves once it has stopped.
   */
  async cancelConnect() {
    const run = this.#connectRun;
    if (!run) return;
    this.#connectStop?.abort(new Error("cancelled"));
    await run;
  }

  /**
   * Counts err when it says vpn.mozilla.org (or another of Mozilla's) is blocked here, or refuses the country, with no
   * relay set, for the window to say so; whether it did. A connect's alone, which needs the sign-in: at the start, with
   * no account yet, the dialog was there under the sign-in screen before anything was asked of Firefox VPN.
   */
  #saysBlocked(err) {
    if (!(err instanceof GuardianBlocked)) return false;
    this.#blockedRegion = err.region;
    this.#blockedHost = err.host;
    this.#blocked++;
    return true;
  }

  async disconnect() {
    this.#forUpdate = null; // off: an update's connection too
    await this.cancelConnect(); // a connect under way stops first, then off from what was there before
    if (this.#busy) return;
    this.#netPaused = null;
    this.cancelOffline(); // a connect waiting for the internet doesn't
    if (this.#global) await this.#disableGlobal();
    await this.#ksDone(); // Disconnect: the internet back, unless the kill switch is on by hand or always
    if (!this.#proxy) return;
    await this.#proxy.close();
    this.#proxy = null;
    this.#proxyStale = false;
    this.#active = null;
    this.#lost = null;
    this.#ksProxy();
    this.#hubKeep.reset();
    this.#followNet();
    this.#say("info", this.#fw?.on ? "disconnected — the kill switch is blocking the internet" : "disconnected");
    this.#refreshUsage();
    this.#refreshNet();
  }

  /** Whole-system mode didn't come up and nothing gets through: the connection goes, but not the kill switch ("Automatic" too), as it's not the user's doing. */
  async #dropProxy() {
    await this.#proxy?.close();
    this.#proxy = null;
    this.#proxyStale = false;
    this.#active = null;
    this.#lost = null;
    this.#ksProxy();
    this.#hubKeep.reset();
    this.#followNet();
    this.#refreshUsage();
    this.#refreshNet();
  }

  /** The power button: on to the selected country, or off; while connecting, its Cancel. */
  power() {
    if (this.#connectRun) return this.cancelConnect();
    return this.#active ? this.disconnect() : this.pick();
  }

  /** A location picked or the power button (the desktop's: a phone has its own, mobile/node/main.mjs): while off, connects in the mode last picked. */
  async pick(code) {
    this.#netPaused = null; // the user's choice from now on
    this.#forUpdate = null; // a connection an update turned on is the user's now
    // the kill switch blocking (tun2socks died): whole-system mode back first, which lets the next server out as it's picked
    if (this.#fw?.blocking && this.#active && !this.#settings.proxyOnly) await this.toggleGlobal();
    // at work till whole-system mode's up too: what the connection reaches stays let out in between
    await this.#atWork(() => this.#pick(code));
  }

  async #pick(code) {
    const off = !this.#active;
    await this.connect(code, { again: () => this.pick(code), whole: !this.#settings.proxyOnly }); // with no internet, once it's back
    if (!off || !this.#active || this.#settings.proxyOnly || this.#global) return;
    // relay mode's certificate first: its question and the password's would come up together
    if (this.#conn?.relay && !(await this.#caTrusted())) return;
    await this.toggleGlobal();
  }

  /** The desktop's Proxy only / Whole system: while off, only remembered for the next connect; while on, switches too. */
  async setMode() {
    if (this.#busy) return;
    this.#forUpdate = null; // a connection an update turned on is the user's now, in the mode picked
    const whole = !(this.#active ? this.#global : !this.#settings.proxyOnly);
    const { proxyOnly: _, ...rest } = this.#settings;
    this.#settings = whole ? rest : { ...rest, proxyOnly: true };
    saveSettings(this.#settings);
    this.#ksProxy();
    this.#changed();
    if (this.#active && whole !== !!this.#global) await this.toggleGlobal();
  }

  /** At a start at login: whether whole-system mode can come on with nothing to ask. */
  async wholeWithoutAsking() {
    if (this.#settings.proxyOnly) return false;
    return (process.platform === "win32" && helperInstalled()) || (await helperReady()) || (await isPrivileged());
  }

  /** Whole-system routing on or off (asks for the administrator password). */
  async toggleGlobal() {
    if (this.#busy) return;
    if (this.#global) return this.#disableGlobal();
    // another VPN taking all the traffic (Windscribe's routes, say): said now, not after a password (start() refuses it)
    const other = this.#android ? null : await this.#sys.otherVpn();
    if (other) return this.#say("error", `global failed: ${other.message}`);
    // Global needs a live proxy + chosen server; connect first if needed.
    if (!this.#proxy || !this.#active) {
      await this.connect(undefined, { whole: true });
      if (!this.#active) return; // connect failed; message already set
    }
    // Already root: nothing to ask. Windows has no sudo either: its own admin prompt (UAC) comes up
    // as whole-system mode starts, unless Foxhole runs as Administrator.
    if (this.#android || process.platform === "win32" || (await this.#sys.isPrivileged())) return this.#enableGlobal(null);
    if (await this.#sys.helperReady()) return this.#enableGlobal(""); // the network helper needs no password (helper.ts)
    return this.#sudoFor("global", "confirm with Touch ID to go global…", (password) => this.#enableGlobal(password));
  }

  /** The administrator's say-so: Touch ID where sudo takes it, then `go`; otherwise the password popup (submitPassword). */
  async #sudoFor(what, touchText, go) {
    let note = null;
    if (sudoUsesTouchId()) {
      // sudo takes the fingerprint here, so a typed password would go unused
      this.#busy = true;
      this.#say("warn", touchText);
      const ok = await touchIdSudo();
      this.#busy = false;
      if (ok) return go("");
      this.#message = null;
      note = "No Touch ID: type your password instead."; // cancelled, or no sensor (lid closed)
    }
    this.#pw = { error: note, checking: false, for: what };
    this.#changed();
  }

  /** tun2socks's path: a download goes through the VPN, its progress in the status line. */
  async #tun2socks() {
    return (this.#tun2socksPath ??= await ensureTun2socks({ proxy: this.via(), say: (msg) => this.#say("info", msg) }));
  }

  /**
   * The system's DNS, left pointing at a whole-system session that never stopped (the computer went off with it on,
   * Foxhole killed), so nothing opens (dnsback.ts), put back as Foxhole starts: without asking where nothing has to be
   * asked for (Administrator or root, the network helper), else through Windows' admin prompt or the administrator's
   * Touch ID or password, said why first. Not with #sudoFor: what waits on the fingerprint must not hold a connect at login.
   */
  async #dnsBack() {
    if (this.#android || !(await strandedDns().catch(() => null))) return;
    log("DNS: still pointing at Foxhole, from a whole-system session that didn't end");
    const quiet = await quietPriv().catch(() => null);
    if (quiet) return this.#putDnsBack(quiet);
    // a moment first: what may be putting it back already (Windows' restore task as someone signs in, the relay of a
    // Foxhole killed just now) spares the ask
    await new Promise((r) => setTimeout(r, 3000));
    if (!(await strandedDns().catch(() => null))) return void this.#netWatch?.now();
    if (process.platform === "win32") {
      this.#say("warn", "Your DNS still points at Foxhole from a whole-system session that didn't end, so nothing opens: allow Windows' prompt to put it back");
      const priv = await adminPriv(true).catch((err) => (this.#say("error", `DNS not put back: ${err.message}. Foxhole asks again as it starts next`), null));
      return priv && this.#putDnsBack(priv);
    }
    let note = null;
    if (sudoUsesTouchId()) {
      this.#say("warn", "confirm with Touch ID to put your DNS back…");
      if (await touchIdSudo()) return this.#putDnsBack(sudoPriv(""));
      this.#message = null;
      note = "No Touch ID: type your password instead."; // cancelled, or no sensor (lid closed)
    }
    if (this.#pw) return; // a popup up for something else: the next start asks
    this.#pw = { error: note, checking: false, for: "dns" };
    this.#changed();
  }

  /** Puts the DNS back through `priv`; then what waits for the network looks again at once. */
  async #putDnsBack(priv) {
    const ok = await putDnsBack(priv).catch((err) => (log(`DNS: ${err.message}`), false));
    if (ok) this.#say("ok", "Your DNS is back as it was: a whole-system session that didn't end had left it pointing at Foxhole");
    else this.#say("error", "DNS not put back. Foxhole asks again as it starts next");
    void this.#netWatch?.now();
  }

  cancelPassword() {
    if (this.#pw?.checking) return;
    this.#pw = null;
    this.#say("info", "cancelled");
  }

  /** Checks the password with the popup still open: a wrong one shows an error there and can be retyped. */
  async submitPassword(password) {
    if (!this.#pw || this.#pw.checking || typeof password !== "string") return;
    const what = this.#pw.for;
    this.#pw = { error: null, checking: true, for: what };
    this.#changed();
    if (!(await validateSudo(password))) {
      this.#pw = { error: "Incorrect password, try again.", checking: false, for: what };
      return this.#changed();
    }
    this.#pw = null;
    if (what === "global") void this.#enableGlobal(password);
    else if (what === "router") void this.#allowRouter(password);
    else if (what === "dns") void this.#putDnsBack(sudoPriv(password));
    else if (what === "killswitch") void this.#ksWith(password);
    else void this.#trust(what === "trust", sudoPriv(password));
  }

  /** password: for sudo; null when none is asked for here (root, or Windows). */
  async #enableGlobal(password) {
    const server = this.#conn.server;
    if (!server || !this.#proxy) return;
    this.#busy = true;
    const atWork = this.#fw?.hold(); // till its session's up, what it looks up goes around it
    let session = null;
    // why the connection goes too: nothing gets through the VPN (or the relay) either, or on Android, which has no Proxy
    // only (mobile/node/main.mjs), whole-system mode didn't come up
    let drop = null;
    try {
      if (this.#android) {
        this.#say("info", "going global… if Android asks, allow Foxhole's VPN");
        session = this.#android.globalSession({ server, proxyHost: this.#host, proxyPort: this.#proxy.port });
      } else {
        this.#say("info", "preparing tun2socks…");
        const tun2socks = () => this.#tun2socks();
        if (process.platform === "win32") this.#say("info", "going global… if Windows asks, allow PowerShell (Foxhole's network helper)");
        const helper = await this.#sys.helperFor(password, tun2socks);
        if (!helper) await tun2socks();
        const priv = helper?.priv ?? (password === null ? await adminPriv(true) : sudoPriv(password));
        // on by now, unless this is what had to be asked for (the first time), or it's to wait for the connection
        if (this.#ksMode.mode === "auto" && this.#ksMode.when !== "after") await this.#ksAuto(priv);
        this.#say("info", process.platform === "win32" ? "going global… if Windows asks, allow PowerShell (Foxhole's network helper)" : "going global…");
        session = this.#sys.session({
          priv,
          server,
          proxyHost: this.#host,
          proxyPort: this.#proxy.port,
          tun2socksPath: helper?.tun2socksPath ?? this.#tun2socksPath,
          force: false,
          firewall: this.#fw,
        });
      }
      session.onExit((code) => {
        // tun2socks died: tear down the routes so the system keeps working.
        this.#global = null;
        this.#globalCountry = null;
        this.#globalDown = false;
        this.#reports.trouble("whole_system_stopped");
        const stopped = `${this.#android ? "Android's VPN" : "tun2socks"} stopped (${code})`;
        this.#say("error", `${stopped} — restoring networking…`);
        // the kill switch stays: nothing goes around the VPN till Reconnect or Disconnect
        void session?.stop().finally(async () => {
          this.#smartDnsBack();
          this.#refreshNet();
          if (this.#fw?.on) return this.#say("error", `${stopped} — the kill switch is blocking the internet`);
          if (!this.#android) return this.#say("error", `${stopped} — global off`);
          // Android has no Proxy only (mobile/node/main.mjs): with its VPN gone, the connection goes too
          await this.disconnect();
          this.#say("error", `${stopped} — disconnected`);
        });
      });
      session.onNetworkChange((event, detail) => {
        // no network at all: the orb says so till it's back (#lose); the internet too, once the network is (a look)
        if (event === "lost" && detail.startsWith("network down")) return void ((this.#globalDown = true), this.#lose("offline"));
        if (event === "lost") return this.#say("warn", `global: ${detail}`);
        this.#globalDown = false;
        if (this.#lost) return void this.#netWatch?.now();
        this.#say("ok", `global ON · rerouted ${detail}`);
        this.#refreshNet();
      });
      if (process.platform === "darwin") {
        this.#smartDnsYields = true; // its DNS relay is about to have port 53
        await this.#followSmartDns();
      }
      await session.start();
      this.#global = session;
      this.#globalCountry = this.#active;
      this.#say("info", "verifying…");
      const relay = this.#relayOn();
      const ip = await session.verifyExitIp(relay);
      if (ip && !relay) await this.#ksAuto(); // "After connecting"
      if (ip && !this.#android) this.#reports.did("wholeSystem"); // (a phone has no other way)
      if (!ip) this.#reports.trouble("whole_system_failed");
      if (ip) this.#say("ok", `global ON · exit IP ${ip}`);
      else drop = await this.#globalNoInternet(session, relay);
    } catch (err) {
      this.#say("error", `global failed: ${err.message}`);
      const why = err.message;
      this.#reports.trouble("whole_system_failed");
      await session?.stop().catch(() => {});
      if (this.#fw?.on) this.#say("error", `global failed: ${why} — the kill switch is blocking the internet`);
      this.#global = null;
      this.#smartDnsBack();
      if (this.#android) drop = err; // Android's VPN refused, or not answering
    } finally {
      atWork?.();
      this.#ksProxy();
      this.#busy = false;
      this.#refreshNet();
    }
    if (!drop) return;
    await this.#dropProxy(); // rather than say connected with nothing getting through
    this.#say("error", `global failed: ${drop.message} — ${this.#fw?.on ? "the kill switch is blocking the internet" : "disconnected"}`);
  }

  /**
   * Whole-system mode came up, but the internet didn't open through it: it doesn't stay on, or the window would say Whole
   * system with nothing getting through. Then why: the VPN (or the relay) carrying nothing either is returned, for the
   * connection to go too; carrying, it's DNS or the tun, and the proxy stays on, as it was before whole-system mode (on
   * a computer: Android has no Proxy only, so there it's returned too).
   */
  async #globalNoInternet(session, relay) {
    this.#say("info", "restoring networking…");
    this.#global = null;
    this.#globalCountry = null;
    this.#globalDown = false;
    await session.stop().catch(() => {});
    this.#smartDnsBack();
    const conn = this.#conn;
    const check = !relay ? checkVpn(conn, conn.server)
      : conn.relayWorker ? askBridge(conn.relayWorker, 10_000).then((a) => { if (!a.ok) throw new Error(`your bridge's Worker: ${a.why}`); })
      : relayCheck({ relay: conn.relay, server: null });
    const why = await check.then(() => null, (err) => err);
    if (!why && this.#android) return new Error(`no internet through it, though the ${relay ? "relay" : "VPN"} works (a DNS problem?)`);
    if (!why) this.#say("error", `global failed: no internet through it, though the ${relay ? "relay" : "VPN"} works (a DNS problem?) — global off, SOCKS proxy still on`);
    return why;
  }

  async #disableGlobal() {
    if (!this.#global) return;
    this.#busy = true;
    this.#leavingGlobal = true; // the switch stays on Whole system until the routes are really back
    this.#say("info", "restoring networking…");
    this.#changed();
    const session = this.#global;
    this.#global = null;
    this.#globalDown = false;
    try {
      await this.#ksDone(); // first, while the session's privileges last (Windows' admin-prompt helper goes with its stop)
      await session.stop();
      this.#say("info", "global off (SOCKS proxy still on)");
    } finally {
      this.#smartDnsBack();
      this.#globalCountry = null;
      this.#leavingGlobal = false;
      this.#busy = false;
      this.#ksProxy();
      this.#refreshNet();
    }
    if (this.#proxyStale) await this.#restartProxy();
  }

  // ── The kill switch (firewall.ts), as Windscribe's firewall: when it goes on and off by itself, and by hand ───────

  /**
   * What Mozilla's sign-in window reaches (main.js: Chromium's connections, which don't go through Node's lookups), let
   * out as it asks: `addresses`, called only where there's something to let out. `hold`: for as long as it's open.
   */
  signInReaches = {
    hold: () => this.#fw?.hold() ?? (() => {}),
    out: async (addresses) => void (this.#fw?.blocking && (await this.#fw.letOut(await addresses().catch(() => [])))),
  };

  /** Its settings, as they are or the defaults: by hand, the local network let through. */
  get #ksMode() {
    return this.#settings.killSwitch ?? { mode: "manual" };
  }

  /** `fn`, with what Foxhole reaches itself let through the kill switch meanwhile. */
  #atWork(fn) {
    return this.#fw ? this.#fw.work(fn) : fn();
  }

  /** As Foxhole starts: Always on, or left on by one that didn't stop, it's on (and stays so till a Disconnect, as after a drop). */
  async #ksBack() {
    if (!this.#fw) return;
    await this.#fw.setLan(this.#ksMode.lan !== false);
    const left = await leftOn();
    if (this.#ksMode.mode !== "always" && !left) return (this.#settings.killSwitch || (await rulesLeft())) && this.#fw.turnOff({ left: true }); // whatever an older one left
    if (left) log("kill switch: left on by a Foxhole that didn't stop");
    if (await this.#fw.turnOn()) return this.#ksMode.mode === "always" && this.#ksBoot(); // this Foxhole's place may be new (an AppImage moved)
    this.#say("error", "the kill switch isn't on: turn it on again to allow it"); // its helper's gone, or is an older one
  }

  /** "Automatic", with whole-system mode, or "Always on", off till now for Relay: on, through `priv` where that's what had to be asked for. */
  async #ksAuto(priv = null) {
    if (!this.#fw || this.#ksMode.mode === "manual" || this.#fw.on || this.#relayOn()) return;
    // its own way to run its commands, where there's one to have: the session's goes with it
    if (!(await this.#fw.turnOn()) && priv && !this.#fw.error) {
      this.#fw.use({ ...priv, close: undefined }); // the session's to close
      await this.#fw.turnOn();
    }
    await this.#global?.firewallChanged();
  }

  /**
   * A connect that goes on to whole-system mode begins: "Automatic" is on before it, so nothing goes around the VPN
   * while it connects either. Where that has to be asked for (no network helper yet), it's on once whole-system mode has.
   */
  async #ksBefore(code) {
    if (!this.#fw || this.#fw.on || this.#ksMode.mode !== "auto" || this.#ksMode.when === "after" || (code ?? this.#selected) === RELAY_CODE) return;
    if (await this.#sys.otherVpn()) return; // whole-system mode won't start beside it (toggleGlobal): that VPN's traffic isn't to be cut for nothing
    await this.#fw.turnOn();
  }

  /** The user's done with the VPN (Disconnect, a connect cancelled, Proxy only): "Automatic" goes off with it; by hand, or always, it stays. */
  async #ksDone() {
    if (this.#ksMode.mode === "auto") await this.#fw?.turnOff();
  }

  /** Relay isn't guarded (Google's fronts change, and its checks borrow routes around the tunnel): "Automatic" goes off for it, one that's on otherwise is said. */
  async #ksForRelay() {
    if (!this.#fw?.on) return;
    if (this.#ksMode.mode !== "auto") throw new Error("Relay doesn't work with the kill switch on: turn it off first");
    await this.#fw.turnOff();
    await this.#global?.firewallChanged();
  }

  /** Proxy only, connected: the proxy's own lookups and direct sites are let out all along, as there's no tunnel for them. */
  #ksProxy() {
    const want = !!this.#active && !this.#global && !!this.#settings.proxyOnly;
    if (want) this.#ksHold ??= this.#fw?.hold();
    else (this.#ksHold?.(), (this.#ksHold = null));
  }

  /** The kill switch's switch: on now, connected or not (the internet's blocked till there's a tunnel), or off now. */
  async setKillSwitch(on) {
    if (this.#busy || !this.#fw || this.#ksMode.mode === "always") return;
    if (!on) {
      await this.#fw.turnOff();
      if (!this.#fw.on) this.#message = null; // it said the internet's blocked
      await this.#global?.firewallChanged();
      return this.#changed();
    }
    if (this.#relayOn()) return this.#say("error", "the kill switch doesn't work with Relay: pick another location first");
    if ((await this.#fw.turnOn()) || this.#fw.error) return this.#global?.firewallChanged(); // on, or why not: said by it
    return this.#ksAsk();
  }

  /** It needs an administrator's say-so: the network helper goes in first, asked for as whole-system mode asks. */
  async #ksAsk() {
    if (process.platform === "win32" || (await this.#sys.isPrivileged())) return this.#ksWith(null);
    return this.#sudoFor("killswitch", "confirm with Touch ID to turn the kill switch on…", (password) => this.#ksWith(password));
  }

  /** The kill switch turned on with `password` (null: Windows' own prompt), which puts the network helper in, so it's not asked for again. */
  async #ksWith(password) {
    this.#busy = true;
    try {
      if (process.platform === "win32") this.#say("info", "turning the kill switch on… if Windows asks, allow PowerShell (Foxhole's network helper)");
      const helper = await this.#sys.helperFor(password, () => this.#tun2socks());
      this.#fw.use(helper?.priv ?? (password === null ? await adminPriv(true) : sudoPriv(password)));
      if (await this.#fw.turnOn()) this.#message = null;
      await this.#ksBoot();
      await this.#global?.firewallChanged();
    } catch (err) {
      this.#say("error", `the kill switch isn't on: ${err.message}`);
    } finally {
      this.#busy = false;
      this.#changed();
    }
  }

  /** Settings → Kill switch: when it's on (`mode`, `when`) and whether the local network's let through (`lan`); in force at once. */
  async setKillSwitchMode(patch) {
    if (this.#busy || !this.#fw || !patch || typeof patch !== "object") return;
    const was = this.#ksMode;
    const { killSwitch: _, ...rest } = this.#settings;
    const next = parseKillSwitch({ ...was, ...patch });
    this.#settings = next ? { ...rest, killSwitch: next } : rest;
    saveSettings(this.#settings);
    this.#changed();
    const now = this.#ksMode;
    if ((now.lan !== false) !== (was.lan !== false)) await this.#fw.setLan(now.lan !== false);
    if (now.mode === "always") {
      if (this.#relayOn()) this.#say("warn", "the kill switch goes on once you leave Relay: it doesn't work with it");
      else if (!(await this.#fw.turnOn()) && !this.#fw.error) return this.#ksAsk(); // and at the computer's start, once it's on
    } else if (now.mode === "auto" && was.mode !== "auto") {
      if (this.#global) await this.#ksAuto();
      else if (!this.#active) await this.#ksDone(); // nothing to guard till the next connection
    }
    if (now.mode === "always" || was.mode === "always") await this.#ksBoot();
    await this.#global?.firewallChanged();
    this.#changed();
  }

  /** Always on: at the computer's start too (killswitch.ts killSwitchBootSh), for as long as this Foxhole's there. */
  async #ksBoot() {
    const always = this.#ksMode.mode === "always";
    const why = await this.#fw.always(always ? (process.env.APPIMAGE ?? process.execPath) : null);
    this.#ksBootError = always && why ? "On while Foxhole runs, but it couldn't be set to start with the computer." : null;
  }

  /** The proxy address; one port serves both SOCKS5 and HTTP. Shared: the one other devices use. */
  #proxyAddr() {
    const host = this.#host === "0.0.0.0" ? (lanIp() ?? this.#host) : this.#host;
    return `${host}:${this.#proxy?.port ?? this.#port}`;
  }

  setShare(on) {
    return this.#changeSetting({ share: on === true });
  }

  /** Settings → On this network: what joining `net` does from now on ("connect", "pause", or null for nothing). */
  setNetRule(net, rule) {
    if (ruleable(net)) return this.#changeSetting({ networks: withNetRule(this.#settings.networks, net, rule) });
  }

  /** The device joined network `n`: its rule pauses or connects, or leaving the one that paused connects again (onJoin). */
  #joined(n) {
    const a = this.#android;
    const what = onJoin(this.#settings.networks, n, { active: !!this.#active, paused: a ? a.netPaused() : !!this.#netPaused });
    if (!what || this.#busy) return;
    log(`${n}: ${what} (Settings → On this network)`);
    if (a) return void a[what](n); // the phone's own, which its notification shows (mobile/node/main.mjs)
    if (what === "pause") {
      const code = this.#viaFastest ? FASTEST_CODE : this.#active?.code; // its code, for pick(): "Fastest here" picks anew
      return void this.disconnect().then(() => (this.#netPaused = code));
    }
    const code = this.#netPaused;
    void this.pick(code ?? undefined);
  }

  /** Settings → Language: the window's (it draws itself anew), the tray's and the notification's. */
  setLang(lang) {
    if (lang === "en" || lang === "fa" || lang === "ru") return this.#changeSetting({ lang });
  }

  /** Smart DNS for the home's TV, console or iPhone: blocked and sanctioned sites through the VPN, set as their DNS server. */
  async setSmartDns(on) {
    if (!SMART_DNS) return;
    await this.#changeSetting({ smartDns: on === true || undefined });
    await this.#smartDnsTurn;
    if (on === true && this.#routerNeedsHelper) return this.allowRouter();
  }

  /** A Smart DNS device's Telegram, with this computer as its router (gateway.ts): the network helper does it, set up once with this. */
  allowRouter() {
    if (!GATEWAY || this.#busy) return;
    return this.#sudoFor("router", "confirm with Touch ID to let devices use this computer as a router…", (password) => this.#allowRouter(password));
  }

  async #allowRouter(password) {
    this.#busy = true;
    this.#say("info", "setting up the network helper…");
    const helper = await this.#sys.helperFor(password, () => this.#tun2socks());
    this.#busy = false;
    if (!helper) return this.#say("error", "Couldn't set up the network helper: connect first, then try again.");
    this.#message = null;
    await this.#followSmartDns();
  }

  /** Whole-system mode is over: Smart DNS has port 53 again, if it stepped aside. */
  #smartDnsBack() {
    if (!this.#smartDnsYields) return;
    this.#smartDnsYields = false;
    void this.#followSmartDns();
  }

  /**
   * Starts or stops Smart DNS as Settings has it, out of a Mac's whole-system mode's way, and moves it to the network's
   * new address, and the device's router with it. Resolves once done. A port it can't have is said in Settings.
   */
  #followSmartDns() {
    return (this.#smartDnsTurn = this.#smartDnsTurn.then(async () => {
      const want = SMART_DNS && !!this.#settings.smartDns && !!this.#tokenSource && !this.#smartDnsYields; // signed in once, with an account still
      const host = smartDnsHost(lanIp());
      if (this.#smartDns && (!want || this.#smartDnsAt !== host)) {
        this.#smartDns.close();
        this.#smartDns = null;
      }
      if (!want) this.#smartDnsError = null;
      if (want && !this.#smartDns) {
        try {
          if (!host) throw new Error("This computer isn't on a local network.");
          this.#smartDns = await startSmartDns(this.#conn, { host, self: () => lanIp(), vpn: () => !!this.#active && this.#active !== RELAY_ROW });
          this.#smartDnsAt = host;
          this.#smartDnsError = null;
        } catch (err) {
          this.#smartDnsError = smartDnsProblem(err);
        }
      }
      // only with port 53 held: then no whole-system session, here or in another Foxhole, has the tun
      await this.#followGateway(GATEWAY && want && !!this.#smartDns);
      this.#changed();
    }));
  }

  /** The router runs even with the VPN off: the device gets all its Internet through it. */
  async #followGateway(want) {
    if (this.#gateway && (!want || this.#gatewayPort !== this.#port)) {
      await this.#gateway().catch(() => {});
      this.#gateway = null;
    }
    if (!want) (this.#gatewayError = null), (this.#routerNeedsHelper = false);
    if (!want || this.#gateway) return;
    const proxyPort = this.#port;
    try {
      this.#routerNeedsHelper = !(await helperReady());
      if (this.#routerNeedsHelper) return; // Settings asks
      this.#gateway = await startGateway({
        ...(await helperFor("", () => this.#tun2socks())),
        proxyPort,
        onExit: (code) => {
          const stop = this.#gateway;
          this.#gateway = null;
          this.#gatewayError = `tun2socks stopped (${code})`;
          void stop?.().catch(() => {}).finally(() => this.#changed());
        },
      });
      this.#gatewayPort = proxyPort;
      this.#gatewayError = null;
    } catch (err) {
      this.#gatewayError = err.message;
    }
  }

  setPort(port) {
    if (!validPort(port)) return void this.#note("settings", "error", "A port is a number from 1 to 65535.");
    return this.#changeSetting({ port });
  }

  /** The login other devices give; both empty: none. HTTP Basic splits the username from the password at the first ":". */
  setLogin(username, password) {
    if (typeof username !== "string" || typeof password !== "string") return;
    if (username.includes(":")) return void this.#note("settings", "error", "A username can't contain “:”.");
    if (Buffer.byteLength(username) > 255 || Buffer.byteLength(password) > 255) return void this.#note("settings", "error", "255 bytes at most.");
    return this.#changeSetting({ username, password });
  }
  /**
   * The Apps Script relay for a blocked vpn.mozilla.org (httprelay.ts): both parts set it, both empty clear it (all of
   * them). The ID may be the web app's URL. It goes in place of the first of the user's relays (a phone's fields), the
   * others kept; the setup's (`via` "wizard") is one more after them, or with "update", in place of the one whose
   * script was found older. One with the same Deployment ID as one kept goes in its place.
   */
  async setRelay(id, authKey, via = "settings") {
    const text = String(id ?? "").trim();
    // an empty key field keeps the saved key ("type to replace"): the phone's field shows none
    const key = String(authKey ?? "").trim() || (text ? (this.#settings.relay?.authKey ?? "") : "");
    if (Boolean(text) !== Boolean(key)) return void this.#note("settings", "error", "Enter both the deployment ID and the auth key, or clear both to turn the relay off.");
    if (text && !deploymentId(text)) return void this.#note("settings", "error", "That isn't a Deployment ID or web app URL: copy it again from Google.");
    const list = relaysOf(this.#settings);
    const was = list[0];
    const relay = text ? { deploymentId: deploymentId(text), authKey: key } : undefined;
    const at = !relay ? -1 : list.findIndex((r) => r.deploymentId === (via === "update" && this.#relayOldId && !list.some((x) => x.deploymentId === relay.deploymentId) ? this.#relayOldId : relay.deploymentId));
    const next = !relay ? [] : at >= 0 ? list.map((r, i) => (i === at ? relay : r)) : via === "wizard" || via === "update" ? [...list, relay] : [relay, ...list.slice(1)];
    const ok = await this.#changeSetting({ ...relaysPatch(next), ...(relay && { relayOn: true }) }); // one saved is one to use: its switch on
    // turned on, or another one: first, whether it works (the setup's at once; the fields' as they save themselves)
    if (ok === true && relay && (via === "wizard" || via === "update" || relay.deploymentId !== was?.deploymentId || relay.authKey !== was?.authKey)) void this.#testRelay(relay, via === "update" ? "wizard" : via);
    return ok;
  }
  /**
   * Settings' relays (httprelay.ts), as its box has them: a relay a line, its Deployment ID (or web app URL), a space,
   * then its auth key; none, no relay. Each its own script, on another Google account, as an account's day of fetches is
   * all its scripts': they share the calls, those whose day isn't used up (withSpares). Kept with Relay's
   * switch on; the first that's new, tested at once (its dialog). True, or the line refused and why (#refuse).
   */
  async setRelays(text) {
    const lines = boxLines(text);
    const one = lines.length === 1;
    const relays = [];
    for (const { text: line, n } of lines) {
      const [idText, key, ...rest] = line.split(/\s+/);
      const did = deploymentId(idText);
      if (!did) return this.#refuse(n, one ? "That isn't a Deployment ID or web app URL: copy it again from Google." : `Line ${n} isn't a Deployment ID or web app URL: copy it again from Google.`, "That isn't a Deployment ID or web app URL: copy it again from Google.");
      if (!key || rest.length) return this.#refuse(n, one ? "Type the Deployment ID, a space, then its auth key." : `Line ${n}: type the Deployment ID, a space, then its auth key.`, "Type the Deployment ID, a space, then its auth key.");
      if (!keyOk(key)) return this.#refuse(n, one ? "An auth key is 16 or more letters, digits, - or _, as in the script." : `Line ${n}: an auth key is 16 or more letters, digits, - or _, as in the script.`, "An auth key is 16 or more letters, digits, - or _, as in the script.");
      const twice = relays.find((r) => r.deploymentId === did);
      if (twice) return this.#refuse(n, `Lines ${twice.n} and ${n} are the same relay: put each script in once.`);
      relays.push({ deploymentId: did, authKey: key, n });
    }
    const was = relaysOf(this.#settings);
    const kept = relays.map(({ n: _, ...r }) => r);
    const fresh = kept.find((r) => !was.some((w) => w.deploymentId === r.deploymentId && w.authKey === r.authKey));
    const ok = await this.#changeSetting({ ...relaysPatch(kept), ...(fresh && { relayOn: true }) });
    if (ok === true && fresh) void this.#testRelay(fresh, "settings");
    return ok;
  }
  /**
   * A box of bridges or relays refused at its line `line` (1 on): `text` in Settings' note, and back to the window, which
   * shows `row` (the same, said of that line alone) on that line's row of its table (app.js waysSave).
   */
  #refuse(line, text, row = text) {
    this.#note("settings", "error", text);
    return { line, why: row };
  }
  /**
   * Relay's switch (Settings → Relay's Manage): off, the relay saved is kept but not used, for Mozilla's calls or
   * updates, nor shown in Locations; on, as it was (with none saved yet, its fields and setup show).
   */
  setRelayOn(on) {
    return this.#changeSetting({ relayOn: !!on });
  }
  /**
   * Settings' bridges (bridge.ts): Cloudflare Workers of the user's own, each carrying the VPN's connection to the
   * locations this network blocks, and Mozilla's and GitHub's hosts where they're blocked. Those not spent today share
   * the connections (bridge.ts nextBridge). `text`: a link a line (the window's box), or one (a phone's field);
   * a Worker's address alone, typed after its code was copied (bridgeCode), is that code's link; empty: none. Each must
   * be on another Cloudflare account, as an account's Workers share its 100,000 requests a day. One not kept yet is
   * kept once it answers as one from here (asked now); one whose day is spent answers so, and is kept. True, or the line
   * refused and why (#refuse).
   */
  async setBridge(text) {
    const lines = boxLines(text);
    if (!lines.length) return this.#changeSetting(bridgesPatch([]));
    const many = lines.length > 1;
    const got = []; // { link, line }: each once, in their order
    for (const { text: typed, n } of lines) {
      const full = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
      const link = parseBridge(full) ?? (this.#bridgeKey ? parseBridge(`${full.replace(/\/+$/, "")}/${this.#bridgeKey}`) : null);
      if (!link) return this.#refuse(n, many ? `Line ${n} isn't a bridge's link: it's the Worker's address with its key after it.` : "That isn't a bridge's link: it's the Worker's address with its key after it.", "That isn't a bridge's link: it's the Worker's address with its key after it.");
      if (!got.some((g) => g.link === link)) got.push({ link, line: n });
    }
    const same = sameAccounts(got.map((g) => g.link))[0];
    if (same) {
      const n = same.at.map((i) => got[i].line);
      return this.#refuse(n.at(-1), `Lines ${n.slice(0, -1).join(", ")} and ${n.at(-1)} are on the same Cloudflare account, ${same.account}: its Workers share its 100,000 requests a day, so a second one there adds none. Make each bridge on another account.`);
    }
    // each asked (one updated at Cloudflare is found so); one kept already stays, whatever it answers on this network now
    const kept = bridgesOf(this.#settings);
    this.#note("settings", "info", many ? "Checking the bridges…" : "Checking the bridge…");
    const answers = await Promise.all(got.map((g) => askBridge(g.link)));
    for (const [i, a] of answers.entries()) {
      if (!a.ok && a.why !== SPENT && !kept.includes(got[i].link)) return this.#refuse(got[i].line, many ? `Line ${got[i].line}'s bridge isn't kept: ${a.why}.` : `The bridge isn't kept: ${a.why}.`, `The bridge isn't kept: ${a.why}.`);
      this.#watch.heard(got[i].link, a);
    }
    const ok = await this.#changeSetting(bridgesPatch(got.map((g) => g.link)));
    if (ok !== true) return ok;
    const old = got.find((g) => this.#watch.need(g.link));
    if (old) this.#note("settings", "ok", many ? `Kept. Line ${old.line}'s Worker is an older one: update it (Copy its code, below), and Mozilla's sign-in and Foxhole's updates go through it too.` : "The bridge answers, and is kept. Its Worker is an older one: update it, and Mozilla's sign-in and Foxhole's updates go through it too.");
    else this.#note("settings", "ok", many ? "The bridges answer, and are kept: Foxhole shares the work between them." : "The bridge answers, and is kept: the locations this network blocks are tried through it.");
    return ok;
  }
  /** The bridges kept asked how they are (bridgewatch.ts), quietly: those not known to work, or all of them (`again`). */
  async #lookBridges(again = false) {
    await this.#watch.look(again);
    this.#tellBridges();
  }
  /** Settings' and the update dialog's Check again: every bridge asked now. */
  async checkBridges() {
    await this.#lookBridges(true);
    return true;
  }
  /**
   * Bridges whose Workers must be updated now (worker.ts), not said yet this run: the window's dialog with their new code
   * to copy, or a phone's alert (a TV's too), and a notification ("bridgeNeeds", in Settings' language), as the window
   * may be in the tray. Those two name them, where there are several.
   */
  #tellBridges() {
    const fresh = this.#watch.news();
    if (!fresh.length) return this.#changed();
    this.#updating = [...new Set([...(this.#updating ?? []), ...fresh])];
    const many = fresh.length > 1;
    const hosts = fresh.map(bridgeHost).join(", ");
    const why = workerWhy(this.#settings.lang ?? "en");
    const t = this.#words() ?? plain;
    const said = why ?? (many ? t`Your bridges need new code in their Workers to keep working.` : t`Your bridge ${hosts} needs new code in its Worker to keep working.`);
    const body = many ? `${said} ${t`Bridges to update: ${hosts}.`}` : said;
    log(`bridge: ${hosts}: the Worker must be updated: ${workerWhy() ?? "worker.json says so"}`);
    this.emit("bridgeNeeds", { title: many ? t`Update your bridges` : t`Update your bridge`, body, until: 0 });
    // said here in its language: the developer's words have no other, and the rest goes with them; a TV's is updated
    // on the computer or phone it's from
    if (this.#android) {
      const how = !this.#android.tv
        ? many
          ? t`In Settings → Bridge → Manage, copy each one's code, and paste it over the old one at Cloudflare. Their links stay the same. If someone else made them for you, ask them to.`
          : t`In Settings → Bridge → Manage, copy its code, and paste it over the old one at Cloudflare. Its link stays the same. If someone else made it for you, ask them to.`
        : many
        ? t`Update each on the computer it was made on: in Foxhole there, Settings → Bridge → Manage. Their links stay the same. If someone else made them for you, ask them to.`
        : t`Update it on the computer it was made on: in Foxhole there, Settings → Bridge → Manage. Its link stays the same. If someone else made it for you, ask them to.`;
      this.#alert(`${body} ${how}`, many ? "Update your bridges" : "Update your bridge", "bridge");
    }
    this.#changed();
  }
  /** The window's "Update your bridge", closed: not again this run, unless another bridge needs it. */
  bridgeUpdateClosed() {
    this.#updating = null;
    this.#changed();
  }
  /** That dialog's: the bridges it's open for, which of them are still to be updated, and why; null while it's closed. */
  #bridgeUpdate() {
    const links = this.#android ? [] : (this.#updating ?? []).filter((l) => bridgesOf(this.#settings).includes(l));
    if (!links.length) return null;
    const needs = links.map((l) => this.#watch.need(l));
    return {
      why: workerWhy(this.#settings.lang ?? "en"),
      stop: needs.includes("stop"),
      bridges: links.map((l, i) => ({ host: bridgeHost(l), due: needs[i] === "urgent" || needs[i] === "stop" })),
    };
  }
  /**
   * Copies the Worker's code to paste at Cloudflare, with its key: for `host`, a bridge kept, its own (pasted over its
   * Worker's old code, that updates it, and the link stays); "new", a key made for a new Worker; none, the first
   * bridge's, else a new one (a phone's button). The Worker's address alone, typed next, is then its link.
   */
  bridgeCode(host) {
    const kept = host === "new" ? null : bridgesOf(this.#settings).find((l) => !host || bridgeHost(l) === host);
    this.#bridgeKey = (kept && bridgeKey(kept)) || (this.#newBridgeKey ??= newBridgeKey());
    this.#copy(workerFor(this.#bridgeKey));
    return true;
  }
  /**
   * Settings' Check (relaymode.ts relayVerdict) of a relay as it's typed, saved or not: the deployment ID, and the auth
   * key typed or else the one saved with that ID (a phone's field shows none).
   */
  async checkRelay(id, authKey, via = "check") {
    const text = String(id ?? "").trim();
    const did = deploymentId(text);
    const kept = relaysOf(this.#settings);
    const key = String(authKey ?? "").trim() || (kept.find((r) => r.deploymentId === did) ?? kept[0])?.authKey;
    if (!did) return { tone: "error", text: text ? "That isn't a Deployment ID or web app URL: copy it again from Google." : "Type the Deployment ID first." };
    if (!key) return { tone: "error", text: "Type the auth key first." };
    const unsaved = !kept.some((r) => r.deploymentId === did && r.authKey === key);
    // the dialog's Check again keeps its dialog (via: what turned the relay on)
    return this.#testRelay({ deploymentId: did, authKey: key }, ["wizard", "device", "import"].includes(via) ? via : "check", { unsaved });
  }

  /**
   * Tests a relay (relaymode.ts relayTest): it answers with its ID and key, steadily and how fast, it reaches Mozilla,
   * and its script's current; each step in state() as it's done (relayTest), for the window's dialog or Settings.
   * `via`: settings (its fields saved), wizard, device (sent from another; `from`), import, or check (Settings' Check).
   * A newer test, or the relay turned off, leaves this one's answer unshown.
   */
  async #testRelay({ deploymentId: did, authKey }, via, extra = {}) {
    const id = ++this.#relayTests;
    const put = (r) => {
      if (id !== this.#relayTests) return;
      this.#relayTest = { id, via, of: did, from: null, unsaved: false, ...extra, ...r }; // of: its Deployment ID, for Check again
      if (r.tone && !extra.unsaved) (this.#relayOld = r.old), (this.#relayOldId = r.old ? did : null);
      this.#changed();
    };
    const r = await relayTest({ relay: { url: relayUrl(did), key: authKey }, server: null }, put);
    put(r);
    log(`relay test (${via}): ${r.title}${r.steps.map((x) => `; ${x.tone}: ${x.text}`).join("")}`);
    return this.#relayTest;
  }

  /** The window's relay dialog, closed: Settings still shows the test's answer. */
  closeRelayTest() {
    if (this.#relayTest) this.#relayTest = { ...this.#relayTest, closed: true };
    this.#changed();
  }
  /**
   * The setup wizard's content (relaysetup.ts): its steps, the script as highlighted tokens with the key's placeholder,
   * and what its first step has ticked before going on (LIMITS: not every site opens through Relay). A phone's has its
   * own lines (onPhone).
   */
  relaySetup() {
    return { steps: this.#android ? onPhone(STEPS) : STEPS, tokens: highlightJs(relayTemplate()), placeholder: KEY_PLACEHOLDER, limits: LIMITS };
  }
  /**
   * The bridge's setup wizard's content (bridgesetup.ts): its steps, and the Worker's code as highlighted tokens with
   * its key's place marked, for the window to put the wizard's own key in (shown, and copied with it), as the relay's;
   * no LIMITS on its first step: that's the relay's alone.
   */
  bridgeSetup() {
    return { steps: this.#android ? onPhone(BRIDGE_STEPS) : BRIDGE_STEPS, tokens: highlightJs(bridgeTemplate()), placeholder: BRIDGE_PLACEHOLDER, limits: null };
  }
  /**
   * The how-to of the window's "Turn on Firefox's VPN" (firefoxsetup.ts), in the same wizard: its steps alone, no code
   * and nothing to tick; its Finish is checkEntitled.
   */
  firefoxSetup() {
    return { steps: FIREFOX_STEPS, tokens: null, placeholder: null, limits: null };
  }
  /**
   * The bridge wizard's last step: the Worker's address pasted, `key` put after it (the wizard's, in the code it
   * copied; with none, that of the code bridgeCode copied last), then asked and kept as setBridge does. True, or why
   * not, in words for the wizard to show.
   */
  async bridgeFinish(address, key) {
    const text = String(address ?? "").trim();
    if (!text) return { why: "Paste the Worker's address first." };
    if (!bridgeFromAddress(text, "x".repeat(8))) return { why: "That isn't the Worker's address: copy it again from Cloudflare (it ends in .workers.dev)." };
    if (typeof key === "string" && /^[A-Za-z0-9_-]{16,128}$/.test(key)) this.#bridgeKey = key; // the address alone, typed in Settings next, is its link too
    const link = bridgeFromAddress(text, this.#bridgeKey);
    if (!link) return { why: "Copy the code in step 3 first, and paste it at Cloudflare: the bridge's link needs the key that's in it." };
    // one more after the bridges kept, on another Cloudflare account; the same Worker again, in its own place
    const kept = bridgesOf(this.#settings).filter((l) => bridgeHost(l) !== bridgeHost(link));
    const account = bridgeAccount(link);
    const mate = account && kept.find((l) => bridgeAccount(l) === account);
    if (mate) return { why: `Your bridge ${bridgeHost(mate)} is on this Cloudflare account already, ${account}: its Workers share its 100,000 requests a day, so a second one there adds none. Sign in to Cloudflare with another account, and make this Worker there.` };
    const list = bridgesOf(this.#settings).map((l) => (bridgeHost(l) === bridgeHost(link) ? link : l));
    return (await this.setBridge((list.includes(link) ? list : [...list, link]).join("\n"))) === true || { why: this.#settingsNote?.text ?? "Couldn't keep the bridge." };
  }

  /** Saves a change and applies it: a new address or port restarts a running proxy. */
  async #changeSetting(patch) {
    const next = { ...this.#settings, ...patch };
    try {
      saveSettings(next);
    } catch (err) {
      return void this.#note("settings", "error", `Couldn't save: ${err.message}`);
    }
    this.#settings = next;
    this.#settingsNote = null;
    if ("relay" in patch || "moreRelays" in patch || "relayOn" in patch) {
      if ("relay" in patch && !next.relay) (this.#relayTests++, (this.#relayTest = null));
      // one found older gone, or none at all: what's known of its script is no more
      if ("relay" in patch && (!next.relay || !relaysOf(next).some((r) => r.deploymentId === this.#relayOldId))) (this.#relayOld = false), (this.#relayOldId = null);
      useRelay(this.#relay()); // takes effect at once, no restart
      this.#followRelay();
      // what a blocked Mozilla held up comes through it now: the sign-in's token, and the server list
      if (this.#relay()) {
        if (this.#auth.stage === "offline") void this.#resignIn();
        if (this.#listError) void this.reloadList();
      }
    }
    if ("bridge" in patch || "moreBridges" in patch) {
      // at once, no restart: each location's server through it is in the list it has (or gone from it), with no wait
      // for Mozilla's, and looked at
      useBridge(bridgesOf(next));
      this.#countries = withBridge(this.#countries);
      this.checkServers(true);
      this.#watch.forget();
      // what a blocked Mozilla held up may come through it now: the sign-in's token, and the server list
      if (next.bridge && this.#auth.stage === "offline") void this.#resignIn();
      if (next.bridge && this.#listError) void this.reloadList();
    }
    if ("share" in patch || "port" in patch) {
      this.#host = proxyHost(next);
      this.#port = next.port;
      this.#checkFirewall();
      await this.#restartProxy();
    }
    if ("smartDns" in patch || "port" in patch) this.#followSmartDns(); // the router follows the proxy's port
    this.#changed();
    return true;
  }

  /** The Settings panel opened: an old note goes, and the firewall is looked at again. */
  openSettings() {
    this.#settingsNote = null;
    this.refreshAccounts();
    this.#checkFirewall();
    void this.#caTrusted().then((ok) => ((this.#caOk = ok), this.#changed()));
    this.#changed();
  }

  /** The Split tunneling panel opened: an old note goes, and the apps to pick from are looked up again. */
  openSplit() {
    this.#splitNote = null;
    this.#changed();
    this.#appsLoading = true;
    const apps = this.#android ? this.#android.apps() : listApps().then((list) => list.map((a) => ({ id: a.name, ...a })));
    void apps.then(
      (a) => {
        this.#apps = a.map(({ id, name }) => ({ id, name }));
        this.#appsLoading = false;
        this.#changed();
        return this.#loadIcons(a);
      },
      (err) => {
        this.#appsLoading = false;
        this.#changed();
        log(`apps: ${err.message}`);
      },
    );
  }

  /** The icons of apps not seen before; `icon`: where it is (apps.ts), or Android's, drawn there already. */
  async #loadIcons(apps) {
    const fresh = apps.filter((a) => !this.#icons.has(a.id));
    if (!fresh.length) return;
    for (const a of fresh) this.#icons.set(a.id, null); // one look each
    await Promise.all(fresh.map(async (a) => this.#icons.set(a.id, await this.#iconOf(a.icon).catch(() => null))));
    this.#changed();
  }

  /** An icon as a data: URL, or null. */
  async #iconOf(src) {
    if (typeof src !== "string" || !src) return null;
    if (/^data:image\/png;base64,/.test(src)) return src;
    const svg = /\.svg$/i.test(src);
    if (svg || /\.png$/i.test(src)) {
      const b = await readFile(src);
      return b.length <= 256 * 1024 ? `data:image/${svg ? "svg+xml" : "png"};base64,${b.toString("base64")}` : null;
    }
    return this.#fileIcon ? this.#fileIcon(src) : null;
  }

  /** The apps' icons known so far: { id: data: URL }. Apart from the state, which goes to the window every second. */
  appIcons() {
    return Object.fromEntries([...this.#icons].filter(([, url]) => url));
  }

  /** An app rule's name, as the list shows it: on Android its label, not its package. */
  #appName(id) {
    return this.#apps.find((a) => a.id === id)?.name ?? id;
  }

  /** Looks up, in the background, whether a firewall would keep other devices off the proxy's port. */
  #checkFirewall() {
    void firewallHint(this.#settings.port).then((hint) => ((this.#fwHint = hint), this.#changed()));
  }

  /** Starts the proxy on the current address, and remembers which that is. */
  #startProxy() {
    this.#proxyAt = `${this.#host}:${this.#port}`;
    // live: a change applies to the next client. A computer's window gets a port of its own (frameVia)
    return startProxy(this.#conn, this.#host, this.#port, (address) => loginFor(this.#settings, address), !this.#android);
  }

  /** Moves a running proxy to the current address and port. Not in global mode: tun2socks is tied to the old one. */
  async #restartProxy() {
    if (!this.#proxy) return;
    if (this.#global) {
      // only a real change waits for global off (sharing switched on and back off isn't one)
      this.#proxyStale = `${this.#host}:${this.#port}` !== this.#proxyAt;
      // Android's whole-system mode is on as long as it's connected: there's no Proxy only to go to
      if (this.#proxyStale) this.#settingsNote = { tone: "warn", text: this.#android ? "Applies the next time you connect." : "Applies when whole-system mode is turned off." };
      return;
    }
    this.#proxyStale = false;
    this.#busy = true;
    this.#changed();
    try {
      await this.#proxy.close();
      this.#proxy = null;
      this.#proxy = await this.#startProxy();
      this.#say("ok", `proxy now on ${this.#proxyAddr()}`);
    } catch (err) {
      // e.g. the port is taken: nothing listens now, so say disconnected
      this.#active = null;
      this.#say("error", `proxy couldn't start on ${this.#host}:${this.#port}: ${err.message} — disconnected`);
    } finally {
      this.#busy = false;
      this.#refreshNet();
    }
  }

  /**
   * This month's data by site through the VPN (traffic.ts), the biggest first: the Data sheet, which asks while open.
   * Hidden sites only with `showHidden`. `counting`: Usage monitor on, "paused" till Foxhole restarts, or "off"
   * for good; not on, no sites.
   */
  traffic(showHidden = false) {
    const counting = this.#settings.countSites === false ? "off" : this.#countPaused ? "paused" : "on";
    if (counting !== "on") return { counting, since: "", direct: "", canSend: false, hidden: 0, sites: [] };
    const { since, sites: all } = traffic();
    const sp = this.#settings.split;
    const rules = new Map(sp.rules.map((r) => [r.match, r.via]));
    const hidden = new Set(this.#settings.hiddenSites ?? []);
    const used = all.filter((x) => x.vpn > 0);
    const sites = showHidden === true ? used : used.filter((x) => !hidden.has(x.site));
    return {
      counting,
      since: shortDate(new Date(since)),
      direct: all.some((x) => x.direct) ? sizeOf(all.reduce((n, x) => n + x.direct, 0)) : "",
      canSend: sp.default === "vpn", // "send direct" adds a rule, the other way from everything else
      hidden: used.filter((x) => hidden.has(x.site)).length, // this month's hidden ones: the sheet's "show hidden" switch
      // stuck: blocked here (save data found it so) or refusing Iran (not with Russia's sites picked), so it'd stop working direct
      sites: sites.slice(0, 15).map((x) => ({ site: x.site, vpn: x.vpn, size: sizeOf(x.vpn), rule: rules.get(x.site) ?? null, stuck: knownBlocked(x.site) || sanctioned(x.site, countryOf(sp)), hidden: hidden.has(x.site) })),
    };
  }

  /**
   * The Data sheet's Usage monitor: "on"; "paused" till Foxhole restarts (it counts again the next time it starts);
   * or "off" for good (settings' countSites), which forgets this month's list too. True once it's so.
   */
  async setCounting(how) {
    if (how !== "on" && how !== "paused" && how !== "off") return false;
    if ((how === "off") !== (this.#settings.countSites === false) && (await this.#changeSetting({ countSites: how === "off" ? false : undefined })) !== true) return false;
    this.#countPaused = how === "paused";
    setCounting(how === "on");
    if (how === "off") forgetTraffic();
    log(how === "on" ? "usage monitor on" : how === "paused" ? "usage monitor off till Foxhole restarts" : "usage monitor off; this month's list forgotten");
    return true;
  }

  /**
   * What the screens found (motion.ts): the device, as they first start (`facts`, kept once and not looked at again),
   * and whether the system asks for less motion now (`system`, each time it changes). Reduce Motion follows, unless
   * the user chose; reduced by itself where it wasn't, the state's motion.notice says so till it's seen.
   */
  async motionEnv(env) {
    const o = env && typeof env === "object" ? env : {};
    const facts = o.facts && typeof o.facts === "object" ? o.facts : null;
    const system = typeof o.system === "boolean" ? o.system : (this.#motionSystem ?? systemWas(this.#settings.motion));
    const was = this.#settings.motion;
    const next = withEnv(was, facts, system);
    this.#motionSystem = system;
    if (!was?.device && next?.device) {
      const d = next.device;
      log(`this device: a ${d.type === "desktop" ? "computer" : d.type}, its graphics ${d.tier}${d.gpu ? ` (${d.gpu})` : ""}${next.auto && !system ? ": motion reduced" : ""}`);
    }
    if (system !== systemWas(was) && next?.reduce === undefined) log(system ? "the system asks for less motion: motion reduced" : "the system no longer asks for less motion");
    if (JSON.stringify(next) !== JSON.stringify(was)) await this.#changeSetting({ motion: next });
    else this.#changed();
    return this.state().motion;
  }

  /** Settings → Reduce Motion: on or off from now on, whatever the device or the system say. True once it's so. */
  async setReduceMotion(on) {
    if (typeof on !== "boolean") return false;
    if ((await this.#changeSetting({ motion: withChoice(this.#settings.motion, on) })) !== true) return false;
    log(on ? "reduce motion on" : "reduce motion off");
    return true;
  }

  /** Settings → Theme: dark, light, or as the system is, which the window and the phone's screens draw. True once it's kept. */
  async setTheme(theme) {
    const t = parseTheme(theme);
    return !!t && (await this.#changeSetting({ theme: t })) === true;
  }

  /** The notice that motion's been reduced by itself, seen: not shown again till it newly is. */
  motionNoticeSeen() {
    if (this.#settings.motion?.notice) return this.#changeSetting({ motion: withNoticeSeen(this.#settings.motion) });
  }

  /** Usage reports (reports.ts): the question's answer, and Settings' switch. True once it's kept. */
  setReports(on) {
    return typeof on === "boolean" && this.#reports.answer(on);
  }

  /** A screen's action, done (main.js, the phone's main.mjs): counted, with usage reports on, if it's a feature's (reports.ts ACTIONS). */
  did(name, args, result) {
    this.#reports.did(name, args, result);
  }

  /** A screen opened, and a step of a setup wizard reached: the windows' word of them, only for that count (did). */
  opened() {}
  setupStep() {}

  /** Hides a site from the Data list, or shows it there again. */
  hideSite(site, hide) {
    if (typeof site === "string" && site) return this.#changeSetting({ hiddenSites: withHidden(this.#settings.hiddenSites, site, hide === true) });
  }

  setSplitDefault(via) {
    if (via === "vpn" || via === "direct") this.#saveSplit({ ...this.#settings.split, default: via });
  }

  /**
   * A country's sites direct (smart.ts): Iran's ("ir"), Russia's ("ru") or none (null); and save data, Iran's: the rest
   * tried directly first. Save data is kept as it is while Russia's or none are picked, for Iran's next time.
   */
  setSmart(country, probe = !!this.#settings.split.probe) {
    const { probe: _, ...sp } = withCountry(this.#settings.split, country === "ir" || country === "ru" ? country : null);
    this.#saveSplit({ ...sp, ...(probe === true && { probe: true }) });
  }

  /**
   * Notifications around the VPN (proxy.ts pushAround): Google's push messaging directly, where it connects that way,
   * so the VPN's servers don't close its connection every few minutes. Google sees the real IP: off unless picked.
   */
  setPush(on) {
    const { push: _, ...sp } = this.#settings.split;
    this.#saveSplit({ ...sp, ...(on === true && { push: true }) });
  }

  toggleRule(match) {
    const sp = this.#settings.split;
    this.#saveSplit({ ...sp, rules: sp.rules.map((r) => (r.match === match ? { ...r, via: flip(r.via) } : r)) });
  }

  removeRule(match) {
    const sp = this.#settings.split;
    this.#saveSplit({ ...sp, rules: sp.rules.filter((r) => r.match !== match) });
  }

  /**
   * Adds a typed site or app, going the other way than everything else, or `via` (the check's offer, which switches
   * the site's rule if it has one). True once it's in the list.
   */
  addRule(text, via) {
    const sp = this.#settings.split;
    const t = String(text ?? "").trim();
    let match = typeof text === "string" ? parseRule(text) : null;
    const app = match && appOf(match);
    if (app !== null && this.#android) {
      // Android's rules name packages: a typed name is the app's label
      const a = this.#apps.find((x) => x.id === app) ?? this.#apps.find((x) => x.name.toLowerCase() === app.toLowerCase());
      if (!a) {
        this.#note("split", "error", `No app called “${app.slice(0, 40)}” on this ${this.#android.tv ? "TV" : "phone"}: pick one below.`);
        return false;
      }
      match = `app:${a.id}`;
    }
    if (!match) {
      this.#note("split", "error", t ? `Not a site, or an app: “${t.slice(0, 40)}”. Try bbc.co.uk, *.ir or 1.2.3.4 or Telegram.` : "Type a site, or an app first.");
      return false;
    }
    const had = sp.rules.find((r) => r.match.toLowerCase() === match.toLowerCase());
    if (had && (via === "vpn" || via === "direct")) return this.#saveSplit({ ...sp, rules: sp.rules.map((r) => (r === had ? { ...r, via } : r)) });
    if (had) {
      this.#note("split", "warn", `${appOf(match) !== null ? this.#appName(appOf(match)) : match} is already in the list.`);
      return false;
    }
    return this.#saveSplit({ ...sp, rules: [...sp.rules, { match, via: via === "vpn" || via === "direct" ? via : flip(sp.default) }] });
  }

  /**
   * Blocked or sanctioned? `text`'s site tried directly and, connected, through the VPN (proxy.ts checkSite): the verdict,
   * each way's try, how it goes now, and the way to offer when that's not what the verdict wants. Null if not a site.
   */
  async checkSite(text) {
    const site = parseSite(String(text ?? ""));
    if (!site || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site)) {
      this.#note("split", "error", "Type a site's name to check it, like x.com.");
      return null;
    }
    const { direct, vpn } = await checkSite(this.#active && this.#active !== RELAY_ROW ? this.#conn : null, site);
    const country = countryOf(this.#settings.split); // Russia's picked: Russia's filter, and no Iranian sanctions
    const verdict = verdictOf(site, direct, vpn, country);
    const [title, more] = verdictText(verdict, direct, vpn, country);
    const now = wayOf(site);
    const want = wantOf(verdict);
    return {
      site,
      verdict,
      title,
      more,
      direct: tryText(direct),
      vpn: tryText(vpn),
      now, // "probe": save data decides, the way the verdict wants
      offer: want && now !== "probe" && now !== want ? want : null,
      shield: blocked(site), // what of Shield's stops it here (a list's id, "rule"), which the check itself goes past
    };
  }

  // ── Shield (blocker.ts): block lists, and the user's own rules

  #shield() {
    return blockerOf(this.#settings.blocker);
  }

  /** A block list on or off. */
  setBlockList(id, on) {
    if (!LIST_IDS.includes(id)) return false;
    const b = this.#shield();
    return this.#saveShield({ ...b, lists: LIST_IDS.filter((l) => (l === id ? on === true : b.lists.includes(l))) });
  }

  /** Adds a typed site to block, or with `via` "allow" to let through whatever list has it; true once it's in the list. */
  addBlockRule(text, via) {
    const t = String(text ?? "").trim();
    const match = typeof text === "string" ? parseSite(text) : null;
    if (!match) {
      this.#note("shield", "error", t ? `Not a site: “${t.slice(0, 40)}”. Try ads.example.com, *.example.com or 1.2.3.4.` : "Type a site first.");
      return false;
    }
    const b = this.#shield();
    const rules = b.rules ?? [];
    const want = via === "allow" ? "allow" : "block";
    const had = rules.find((r) => r.match === match);
    if (had?.via === want) {
      this.#note("shield", "warn", `${match} is already in the list.`);
      return false;
    }
    return this.#saveShield({ ...b, rules: had ? rules.map((r) => (r === had ? { match, via: want } : r)) : [...rules, { match, via: want }] });
  }

  toggleBlockRule(match) {
    const b = this.#shield();
    return this.#saveShield({ ...b, rules: (b.rules ?? []).map((r) => (r.match === match ? { match, via: r.via === "block" ? "allow" : "block" } : r)) });
  }

  removeBlockRule(match) {
    const { rules = [], ...b } = this.#shield();
    const left = rules.filter((r) => r.match !== match);
    return this.#saveShield(left.length ? { ...b, rules: left } : b);
  }

  /**
   * Shield's YouTube switch (youtube.ts): its ads taken out in this device's browsers, once it trusts Foxhole's certificate,
   * which is asked for then. Turned on, apps found refusing the certificate are tried again. Not on a TV.
   */
  setYoutubeAds(on) {
    if (this.#android?.tv) return false;
    const { youtube, ...b } = this.#shield();
    if (on) forgetRefusers();
    if (!this.#saveShield(on ? { ...b, youtube: true } : b)) return false;
    if (on)
      void this.#caTrusted().then((ok) => {
        this.#caOk = ok;
        if (!ok) (this.#trustAsk = "youtube"), (this.#trustFor = "youtube");
        this.#changed();
      });
    return true;
  }

  /** Saves Shield's settings: the proxy and DNS read them live, macOS's DNS relay is told, and a list turned on is got. */
  #saveShield(blocker) {
    const next = { ...this.#settings, blocker };
    try {
      saveSettings(next);
    } catch (err) {
      this.#note("shield", "error", `Couldn't save: ${err.message}`);
      return false;
    }
    this.#settings = next;
    this.#shieldNote = null;
    this.#global?.blockerChanged?.();
    void refreshBlocker();
    this.#changed();
    return true;
  }

  /**
   * Shield as the window shows it: each list, on with its state (blocking, being got, not got) or off; the user's rules;
   * the sites it stopped lately that it still blocks (its Recently blocked, the newest first: site, list or "rule", when),
   * and how many it has stopped since Foxhole started.
   */
  #shieldView() {
    const b = this.#shield();
    return {
      lists: LIST_IDS.map((id) => (b.lists.includes(id) ? { id, on: true, ...listState(id) } : { id, on: false })),
      rules: b.rules ?? [],
      youtube: !!b.youtube,
      recent: recentBlocks(),
      blocked: blockedSites(),
    };
  }

  /** Saves the rules: the proxy reads them live, so the next connection follows them. */
  #saveSplit(split) {
    const next = { ...this.#settings, split };
    try {
      saveSettings(next);
    } catch (err) {
      this.#note("split", "error", `Couldn't save: ${err.message}`);
      return false;
    }
    this.#settings = next;
    this.#global?.splitChanged();
    this.#splitNote = null;
    this.#changed();
    return true;
  }

  /**
   * The Locations: the relay first when one is set up, then the countries. Not on a TV: its apps don't trust relay
   * mode's certificate (Android's own store, which apps leave out), so there the relay only reaches Mozilla.
   */
  #rows() {
    const hub = this.#guestHub(); // signed out: Fox Knocks Hub is the hub's proxies alone
    return [...this.#heads(), ...this.#relayRow(), ...(hub ? [hub] : []), ...this.#countries.filter((c) => !hub || c.code !== HUB_CODE)];
  }

  /**
   * Fox Knocks Hub signed out (#guest): the hub's proxies through the user's bridge alone (serverlist.ts hubAlone), as
   * Firefox VPN's servers need a pass; its row's there with no bridge too, and a connect says what it needs (#hubNeeds).
   * Null signed in. Not on a TV (no signed-out locations).
   */
  #guestHub() {
    return this.#guest() ? hubAlone() : null;
  }

  /**
   * A connect to Fox Knocks Hub signed out, with what it needs missing (serverlist.ts hubNeeds): said, and how to get it.
   * Without an account, the hub's proxies go through the user's own Cloudflare bridge: its setup; or the hub's list,
   * which hasn't come (through the bridge too, where GitHub's blocked): asked for again.
   */
  #hubNeeds() {
    const need = hubNeeds();
    log(`connect: Fox Knocks Hub without an account needs ${need === "bridge" ? "a bridge" : "the hub's list"}`);
    if (need === "bridge") return this.#say("warn", "Without a Mozilla account, Fox Knocks Hub goes through your own Cloudflare bridge", { kind: "setupBridge" });
    void refreshHub();
    this.#say("warn", "Fox Knocks Hub's list hasn't come yet: try again in a minute, or sign in");
  }

  /** The row before the countries: "Fastest here", once there are countries. */
  #heads() {
    return this.#countries.length ? [FASTEST_ROW] : [];
  }

  /** Relay's row: once a relay is set up and its switch is on (Settings → Relay), not on a TV. */
  #relayRow() {
    return this.#relayWay() && !this.#android?.tv ? [RELAY_ROW] : [];
  }

  /**
   * The Locations as shown (the window's, the phone's, the tray's): "Fastest here", then the countries in Settings'
   * sort (servercheck.ts sortLocations), by their names in the app's language (fa.js and ru.js foxholeCountry). Relay,
   * where it's on, after "Fastest here" and "Fox Knocks Hub": Firefox VPN's own ways first.
   */
  #shownRows() {
    if (this.#guest()) return [this.#guestHub(), ...this.#relayRow()]; // signed out: Fox Knocks Hub (through the bridge) and Relay (the window invites the sign-in)
    const lang = this.#settings.lang ?? "en";
    const name = (c) => globalThis.foxholeCountry?.(lang, c.code) ?? label(c);
    const sorted = sortLocations(this.#countries, this.#settings.sort ?? "speed", (c) => this.#servers.of(c), name, lang);
    if (!this.#relayRow().length) return [...this.#heads(), ...sorted];
    return [...this.#heads(), ...sorted.filter((c) => c.code === HUB_CODE), RELAY_ROW, ...sorted.filter((c) => c.code !== HUB_CODE)];
  }

  /** Where "Fastest here" goes: the one it's connected to, else the quickest that answers here now (null: none heard yet). */
  #fastestTo() {
    return this.#viaFastest && this.#active ? this.#active : this.#servers.best(this.#countries);
  }

  /**
   * A row as the window gets it (state's countries): `here`, whether it answers on this network; "Fastest here"'s, its
   * pick's, and `to`, the pick; "Fox Knocks Hub"'s `exit`, where it came out (#hubExitView).
   */
  #rowView(c) {
    const row = { code: c.code, name: label(c), locked: c.locked, available: c.available, here: null };
    if (c === RELAY_ROW) return row;
    if (c.code === HUB_CODE) return { ...row, here: this.#servers.of(c), exit: this.#hubExitView() };
    if (c !== FASTEST_ROW) return { ...row, here: this.#servers.of(c) };
    const to = this.#fastestTo();
    const sv = this.#servers.summary(this.#countries);
    // none picked yet: being looked at, or none answers here
    const here = to ? this.#servers.of(to) : sv?.checking ? { s: "checking" } : sv?.looked ? { s: "blocked" } : null;
    return { ...row, name: "Fastest here", here, to: to?.code ?? null };
  }

  /** Relay mode follows the relay's settings: through the new relay or the other way, or off without one. */
  #followRelay() {
    if (this.#active !== RELAY_ROW) return;
    const way = this.#relayWay();
    if (!way) return void this.disconnect();
    const conn = this.#conn;
    const same = !conn?.relayWorker && JSON.stringify(way.google) === JSON.stringify(conn?.relay); // its spares too
    if (!same) void this.connect(RELAY_CODE);
  }

  /** The Apps Script relay as set up in Settings, or null: Relay's Google way, and Mozilla's calls and updates where they're blocked. */
  #relay() {
    return loadRelay(this.#settings);
  }

  /**
   * What the Relay row goes through, its switch on: { google: the relay }, the user's Apps Script; null: none set up.
   * Only Google's: the bridge is Firefox VPN's way to the locations a network blocks, not a Relay of its own.
   */
  #relayWay() {
    const google = this.#relay();
    return google ? { google } : null;
  }

  /** Connected through the relay (relaymode.ts), Google's or Cloudflare's, not Firefox VPN. */
  #relayOn() {
    return this.#active === RELAY_ROW && !!(this.#conn?.relay || this.#conn?.relayWorker);
  }

  /** After connecting to the relay: asks to trust foxhole's certificate, if this computer doesn't yet (sites won't open). */
  async #askTrust() {
    this.#caOk = await this.#caTrusted();
    this.#trustAsk = !this.#caOk && this.#relayOn() && "relay";
    if (this.#trustAsk) this.#trustFor = "relay";
    this.#changed();
  }

  /** The trust question's "Not now". */
  dismissTrust() {
    this.#trustAsk = false;
    this.#changed();
  }

  trustCa() {
    return this.#trust(true);
  }

  untrustCa() {
    return this.#trust(false);
  }

  /** Trusts foxhole's certificate (`add`), or stops: macOS and Windows ask in a window of their own, Linux for the password here. */
  async #trust(add, priv) {
    if (this.#busy) return;
    this.#trustAsk = false;
    if (process.platform === "linux" && !priv) {
      if (!(await isPrivileged())) return void ((this.#pw = { error: null, checking: false, for: add ? "trust" : "untrust" }), this.#changed());
      priv = await adminPriv(true);
    }
    this.#busy = true;
    this.#say("info", process.platform === "darwin" ? "macOS asks for your password…" : process.platform === "win32" ? "Windows asks you to confirm: choose Yes…" : add ? "trusting the certificate…" : "removing the certificate…");
    try {
      const todo = await (this.#android?.setCaTrust ?? setCaTrust)(add, priv); // Android: the rest is in its Settings
      this.#caOk = await this.#caTrusted();
      if (todo) this.#say("warn", todo);
      else if (!add) this.#say("info", "certificate removed");
      else if (this.#caOk) this.#say("ok", this.#trustFor === "youtube" ? "Certificate trusted. Restart your browser, then YouTube's ads are gone." : "Certificate trusted. Restart your browser, then sites open through the relay.");
      else this.#say("warn", "certificate added, but not trusted yet");
    } catch (err) {
      this.#say("error", `certificate ${add ? "not trusted" : "not removed"}: ${err.message}`);
    } finally {
      this.#busy = false;
      this.#changed();
    }
  }

  /** Copies what makes terminal tools trust relay mode's certificate and use the proxy (as `foxhole env` prints). */
  copyEnv() {
    loadCa(); // the files it names must be there
    this.#copy(envLines(`127.0.0.1:${this.#proxy?.port ?? this.#port}`).join("\n") + "\n");
  }

  logs() {
    return logLines;
  }

  copy(text) {
    if (typeof text === "string") this.#copy(text);
  }

  /** Copies every log line; false when there's none yet. */
  copyLogs() {
    if (!logLines.length) return false;
    this.#copy(logLines.join("\n") + "\n");
    return true;
  }

  /** Quitting: puts global mode's routes and DNS back, then closes the proxy. */
  async shutdown() {
    this.ending();
    // quitting's a Disconnect too, the kill switch on by hand or not; first, while the session's privileges last
    if (this.#ksMode.mode !== "always") await this.#fw?.turnOff();
    if (this.#global) {
      this.#restoring = true;
      this.#changed();
      await this.#global.stop().catch(() => {});
    }
    await this.#gateway?.().catch(() => {});
    await this.#proxy?.close();
    this.#receiver?.close();
    this.#smartDns?.close();
    void this.#share?.then((server) => server?.close());
  }

  /** It's about to end, by quitting or the system's shutting down: not a crash (reports.ts). */
  ending() {
    this.#reports.ended();
  }

  /** The window showed the hot config's notice, and it was closed: not again. */
  newsShown(text) {
    if (text === newNotice()) noticeShown(text);
    this.#changed();
  }

  /**
   * Who reads Foxhole's news here (news.ts Reader): in Settings' language, on a phone, a TV or a computer's app, and
   * where it says it is (where.ts): a phone by its own time zone and mobile network (main.mjs place), a computer by its
   * time zone; either by split tunneling's country.
   */
  #reader() {
    const on = this.#android ? [this.#android.tv ? "tv" : "android"] : ["desktop", { win32: "windows", darwin: "mac" }[process.platform] ?? "linux"];
    return { lang: this.#settings.lang ?? "en", on, where: whereHere(this.#android?.place) };
  }

  /**
   * The news as the state has them (news.ts newsState). Whatever goes wrong in them is theirs alone: null, and a line
   * in the log the first time, where a throw would leave every screen without its state.
   */
  #news() {
    try {
      return newsState(this.#reader(), () => this.#changed());
    } catch (e) {
      if (!this.#newsFailed) log(`news: ${e?.message ?? e}`);
      this.#newsFailed = true;
      return null;
    }
  }

  /** Foxhole's news, every post for this device, the newest first (news.ts PostView): Settings → News asks for them apart from the state. */
  posts() {
    return postList(this.#reader());
  }

  /** A post's pictures, as data: URLs by the `src` its blocks have (news.ts postImages): those kept here, the rest got now. */
  postImages(id) {
    return postImages(id, this.#reader().lang);
  }

  /** A post was shown, and closed or its button pressed: it doesn't come up again. */
  postSeen(id) {
    postSeen(id, this.#reader());
    this.#changed();
  }

  /** Whether `url` is an address one of the news' posts links (its button's, a link's, a video's page): what main.js opens of them. */
  newsLink(url) {
    return newsLink(url);
  }

  /**
   * One of those addresses as a QR code (qr.ts), for a device nothing on which opens it (a TV without a browser): a
   * phone's camera reads it off the screen. Null for any other address, or one too long for a code.
   */
  postQr(url) {
    if (!newsLink(url)) return null;
    try {
      return qrSvgPath(url);
    } catch {
      return null;
    }
  }

  /** The main screen showed these cards' badges (badges.ts): their days start. */
  badgesSeen(cards) {
    badgesSeen(cards);
  }

  /** A card with a badge was clicked: after its fifth click, it's gone. */
  badgeClicked(card) {
    badgeClicked(card);
    this.#changed();
  }

  /** A dialog with an OK; `kind` "relay": in the relay's colors, "signedOut": with sign-out's icon (the window's renderNotice). */
  #alert(text, title = "Already signed in", kind = "account") {
    this.#notice = { title, text, kind, id: ++this.#notices };
    this.#changed();
  }

  /** The alert was closed: not shown again by a page loaded anew (a reload, a phone's screen made again), unless a newer one's come. */
  noticeSeen(id) {
    if (this.#notice?.id !== id) return;
    this.#notice = null;
    this.#changed();
  }

  /** The toast's message; `act`, what its button does (#message), if it has one. */
  #say(tone, text, act = null) {
    // an error or warning is in the Logs too (the toast cuts it at two lines): `line`, the one a tap on the toast opens at
    let line;
    if (tone === "error" || tone === "warn") {
      line = logLines.slice(-20).findLast((l) => l.slice(10) === text); // logged already (proxy.ts warn)
      if (!line) log(text), (line = logLines[logLines.length - 1]);
    }
    this.#message = { tone, text, line, id: (this.#message?.id ?? 0) + 1, ...(act && { act }) };
    this.#changed();
  }

  /** None of the locations answers here, as the last look heard (not one under way). */
  #noneAnswer() {
    const sv = this.#servers.summary(this.#countries);
    return !!sv?.looked && !sv.checking && sv.ok === 0;
  }

  /** With something of Mozilla's or Firefox VPN's blocked here: the bridge's setup, on a button; null with one kept. */
  #bridgeAct() {
    return bridgesOf(this.#settings).length ? null : { kind: "setupBridge", blocked: true };
  }

  /**
   * With Firefox VPN blocked here, the button to the way past it: the user's own Cloudflare bridge's setup, while there's
   * none (a TV's too). With one kept, and it doesn't get through either, the relay, for emergencies: one saved (its
   * switch off too: connecting turns it on), else its setup; none on a TV (its apps don't trust relay mode).
   */
  #wayAct() {
    const bridge = this.#bridgeAct();
    if (bridge || this.#android?.tv) return bridge;
    return this.#relayWay() || this.#settings.relay ? { kind: "relay" } : { kind: "setupRelay" };
  }

  /**
   * The VPN's connections fail while the network's fine (proxy.ts onServerTrouble): the server in use is looked at, and
   * if it's silent, all of them (servercheck.ts trouble). Another of the location's servers answers: connected to it.
   * The location's blocked here now: "Fastest here" moves on to the quickest that answers by itself, else the toast
   * says so, its button to that one, or to a bridge when none answers. One look at a time. A hub proxy's are looked at
   * its own way (hubkeep.ts): it may answer still, and carry nothing.
   */
  async #serverTrouble() {
    if (this.#hubKeep.trouble()) return;
    const country = this.#active;
    const server = this.#conn?.server;
    if (!country || country === RELAY_ROW || !server || this.#busy || this.#lost || this.#troubleRun) return;
    this.#troubleRun = this.#servers.trouble(this.#looked() ?? [country], country, server);
    let found;
    try {
      found = await this.#troubleRun;
    } finally {
      this.#troubleRun = null;
    }
    // moved meanwhile, or off: what was found is the Locations', not the toast's
    if (!found || found.kind === "fine" || this.#active !== country || this.#busy || this.#conn?.server !== server) return;
    const name = label(country);
    this.#reports.trouble("server_blocked");
    if (found.kind === "server") {
      log(`server: ${server.at ?? server.hostname} doesn't answer on this network now; another of ${country.code}'s does`);
      return void this.connect(this.#viaFastest ? FASTEST_CODE : country.code);
    }
    if (found.to && this.#viaFastest) {
      log(`server: ${country.code} got blocked on this network; to the quickest that answers`);
      await this.connect(FASTEST_CODE);
      if (this.#active && this.#active !== country) this.#say("ok", `${name} got blocked on this network · moved to ${label(this.#active)}`);
      return;
    }
    if (found.to) this.#say("warn", `${name} got blocked on this network`, { kind: "connect", code: found.to.code, from: country.code });
    else this.#say("error", `${name} got blocked on this network, as all of Firefox VPN's locations are`, this.#wayAct());
  }

  /** Fox Knocks Hub on a hub proxy, looked after (hubkeep.ts): left for another once it carries nothing, and said, by a notification too ("hubNote"). */
  #hubKeep = new HubKeeper({
    conn: () => this.#conn,
    idle: () => !!this.#active && this.#active !== RELAY_ROW && !this.#busy && !this.#connectRun && !this.#lost,
    move: async (from) => {
      const how = { from };
      await this.connect(this.#viaFastest ? FASTEST_CODE : this.#active.code, how);
      if (how.stopped || !this.#active) return "stopped";
      return this.#conn.server === from ? "failed" : "moved";
    },
    moved: () => {
      const code = this.#conn.server?.hub?.country;
      const name = code && (this.#countries.find((c) => c.code === code)?.name ?? countryName(code, code));
      this.#reports.trouble("server_blocked");
      this.#say("ok", name ? `Fox Knocks Hub moved to another proxy (${name})` : "Fox Knocks Hub moved to another proxy");
      this.#tellHub("moved", name && (globalThis.foxholeCountry?.(this.#settings.lang, code) ?? name));
    },
    lost: () => {
      this.#reports.trouble("server_blocked");
      this.#say("error", "Fox Knocks Hub lost its connection: Foxhole keeps looking for a proxy that works", this.#message?.act); // what the connect that failed offered
      this.#tellHub("lost");
    },
    back: () => {
      this.#say("ok", "Fox Knocks Hub works again");
      this.#tellHub("back");
    },
    offline: (said) => this.#lose(said === NET_CUT ? "cut" : "offline"),
  });

  /** The system's own notification of it (main.js, the phone's main.mjs): the window may be in the tray, the app off the screen. */
  #tellHub(what, place = null) {
    this.emit("hubNote", hubNote(what, place || null, this.#words() ?? plain));
  }

  #note(where, tone, text) {
    if (where === "split") this.#splitNote = { tone, text };
    else if (where === "shield") this.#shieldNote = { tone, text };
    else this.#settingsNote = { tone, text };
    this.#changed();
  }

  #changed() {
    this.#reports?.follow(!!this.#active, !!this.#active && !this.#relayOn()); // (none yet while it's being made)
    this.#internet.follow(this.#onScreen && !this.#active && !this.#busy && !this.#netWatch);
    this.emit("change");
  }

  /** A way's day as Settings shows it: this device's requests through it today, of how many, and its data ("1.2 GB"; none yet, null); till when it's spent (ms), if it is. */
  #dayOf(key) {
    const bytes = usedData(key);
    return { today: used(key), day: key.startsWith("gs:") ? RELAY_DAY : BRIDGE_DAY, data: bytes >= 1000 ? sizeOf(bytes) : null, spent: spentUntil(key) };
  }

  /**
   * One of the user's bridges or relays counted (usage.ts): Settings' counts sent on, every few seconds at most; or
   * running low (a word, once a day) or found spent (a word, and what's used now; a bridge's, a notification too:
   * "bridgeOut", in Settings' language, `until` it's back).
   */
  #usageSaid({ key, kind }) {
    if (kind === "count") {
      if (this.#usageTimer) return;
      const wait = Math.max(0, this.#usageAt + 5_000 - Date.now());
      this.#usageTimer = setTimeout(() => ((this.#usageTimer = null), (this.#usageAt = Date.now()), this.#changed()), wait);
      return void this.#usageTimer.unref?.();
    }
    const bridge = key.startsWith("cf:");
    const name = key.slice(3);
    const mine = bridge ? bridgesOf(this.#settings).map((l) => bridgeWay(l).slice(3)) : relaysOf(this.#settings).map((r) => r.deploymentId);
    if (!mine.includes(name)) return void this.#changed(); // a check's, of one not kept
    const short = bridge ? name : `${name.slice(0, 8)}…${name.slice(-4)}`;
    if (kind === "near") {
      const more = mine.some((m) => m !== name && !spentUntil(`${key.slice(0, 3)}${m}`)); // another to go on with
      const n = used(key).toLocaleString("en-US");
      this.#say(
        "warn",
        bridge
          ? more ? `Your bridge ${short} has carried ${n} of its Cloudflare account's 100,000 requests today, from this device. Once they're spent, Foxhole goes on with your next bridge.`
            : `Your bridge ${short} has carried ${n} of its Cloudflare account's 100,000 requests today, from this device. Add another, on another Cloudflare account, in Settings → Bridge.`
          : more ? `Your relay ${short} has made ${n} of its Google account's 20,000 fetches today, from this device. Once they're used up, Foxhole goes on with your next relay.`
            : `Your relay ${short} has made ${n} of its Google account's 20,000 fetches today, from this device. Add another, on another Google account, in Settings → Relay.`,
      );
      return;
    }
    // spent: the next that isn't, if there's one
    const left = bridge ? (mine.find((m) => !spentUntil(`cf:${m}`)) ?? null) : (relaysOf(this.#settings).find((r) => !spentUntil(relayWay({ url: relayUrl(r.deploymentId) })))?.deploymentId ?? null);
    const nextShort = left && (bridge ? left : `${left.slice(0, 8)}…${left.slice(-4)}`);
    log(`${bridge ? "bridge" : "relay"}: ${name}'s day is spent${left ? `: on through ${left}` : ", and no other is left"}`);
    if (bridge) {
      const said = (t) =>
        left ? t`Your bridge ${short} has spent its 100,000 requests for today: Foxhole goes on through ${nextShort}.`
          : mine.length > 1 ? t`Your bridges have spent their requests for today: they work again after midnight UTC (03:30 in Tehran).`
          : t`Your bridge ${short} has spent its 100,000 requests for today: it works again after midnight UTC (03:30 in Tehran).`;
      this.#say(left ? "warn" : "error", said(plain));
      // and the system's own notification (main.js, the phone's main.mjs): the window may be in the tray, the app off the
      // screen, and the toast is soon another's (the connect that found it out fails next)
      const t = this.#words() ?? plain;
      return void this.emit("bridgeOut", { title: t`Cloudflare bridge ran out`, body: said(t), until: spentUntil(key) });
    }
    this.#say(
      left ? "warn" : "error",
      left ? `Your relay ${short} has used up its Google quota for today: Foxhole goes on through ${nextShort}.`
        : mine.length > 1 ? "Your relays have used up their Google quota for today: each comes back within 24 hours." : `Your relay ${short} has used up its Google quota for today: it comes back within 24 hours.`,
    );
  }

  /** Everything the window shows. */
  state() {
    const guest = this.#guest();
    const u = guest ? null : this.#conn.usage; // an account that can't be signed in with now: its data isn't known
    const sp = this.#settings.split;
    const listed = new Set(sp.rules.map((r) => r.match));
    const gc = this.#globalCountry;
    return {
      version: VERSION,
      news: newNotice(), // the hot config's notice, till the window has shown it (newsShown)
      // Foxhole's news (news.ts NewsState): how many posts there are and how many not shown here yet, and the one to
      // bring up now, in a dialog, till it's closed (postSeen); null while there are none. The rest are asked for (posts)
      posts: this.#news(),
      // Reduce Motion (motion.ts): whether to draw without animations, 3D or blur, why, and the notice to show once
      reports: this.#reports.state(), // usage reports: whether to ask now, and Settings' switch; null: none here
      bridgeUpdate: this.#bridgeUpdate(), // a bridge's Worker to update now: the window's dialog (#tellBridges)
      motion: motionView(this.#settings.motion, this.#motionSystem ?? systemWas(this.#settings.motion)),
      badges: badges(), // the cards' New and Updated (badges.ts), by card: till clicked 5 times or 2 weeks have gone by
      netRules: this.#settings.networks ?? {},
      update: this.#updates?.state() ?? null,
      platform: process.platform,
      auth: this.#auth,
      email: guest ? this.#currentEmail() : this.#email, // signed out: the account to sign in with again, if there's one
      // the sign-in screen's up (not when it's done, nor closed: hideSignIn); `signInAsked` counts the connects that
      // brought it up (main.js brings the window up for each)
      signInOpen: this.#auth.stage !== "ready" && !this.#signInClosed,
      signInAsked: this.#signInAsked,
      // Firefox VPN's locations held back for a sign-in (#guest): how many there are, for the Locations' invite; else null
      guest: guest ? { locations: this.#countries.length } : null,
      // here: whether its servers answer on this network (servercheck.ts Here), null for the relay and while not known
      countries: this.#shownRows().map((c) => this.#rowView(c)),
      servers: this.#servers.summary(this.#countries), // the Locations' head: a look under way, or how many answer

      listError: this.#listError,
      listBlocked: !!this.#listBlocked, // ...Mozilla's server for it blocked here: the Locations offer a bridge
      selected: this.#selected,
      active: this.#active?.code ?? null,
      global: this.#global || this.#leavingGlobal ? (gc?.code ?? null) : null,
      globalOn: !!this.#global || this.#leavingGlobal,
      busy: this.#busy,
      connecting: this.#connecting,
      offline: this.#offline && { ...this.#offline, checking: this.#offlineLook }, // a connect waiting for the internet
      lost: this.#active ? this.#lost : null, // connected, and the internet's gone ("offline") or abroad's cut off ("cut")
      internet: this.#active || this.#busy ? null : this.#internet.is, // off: "online", "offline" or "cut"; null: not known (not on screen, the kill switch on)
      message: this.#message,
      usage: usageView(u),
      accounts: this.#accountList(),
      avatars: [...this.#avatars.values()].filter(Boolean).length, // more pictures: the window asks for them (avatars)
      firefoxEmail: this.#firefoxEmail,
      low: this.#low(),
      notice: this.#notice,
      entitled: this.#entitled,
      unentitledAsk: this.#unentitledAsk,
      switched: this.#switched,
      tv: !!this.#android?.tv,
      tvWait: this.#tvView(),
      share: this.#shareView(),
      phoneApp: !!this.#phoneApk, // "Foxhole on your phone": a computer's
      phone: this.#phoneApk ? this.#phoneView() : null,
      net: this.#net ?? null,
      netChecking: this.#net === undefined,
      ip: this.#ip ?? null,
      ipChecking: this.#ip === undefined,
      proxy: this.#active ? { addr: this.#proxyAddr(), shared: this.#host === "0.0.0.0" } : null,
      splitSummary: splitSummary(sp),
      // the relay's auth key stays in the main process, out of the window; the id (it's in a URL) and whether a key is set are shown
      helper: ["linux", "darwin", "win32"].includes(process.platform) ? helperInstalled() : null, // null: no network helper here
      wantGlobal: !this.#settings.proxyOnly, // the mode shown while off
      // the kill switch (firewall.ts): when it's on (settings.killSwitch: mode, when, lan), whether it is now, blocking
      // the internet as there's no session, and why it couldn't go on or come off. Null on a phone: Android's "Block connections
      // without VPN" is the system's own
      killSwitch: !this.#fw ? null : { ...this.#ksMode, lan: this.#ksMode.lan !== false, on: this.#fw.on, blocking: this.#fw.blocking, error: this.#fw.error ?? this.#ksBootError },
      // the relay's key and the bridge's link stay here: the window has that there's one, and whose
      settings: {
        ...this.#settings,
        theme: this.#settings.theme ?? FIRST_THEME,
        relay: this.#settings.relay ? { deploymentId: this.#settings.relay.deploymentId, set: true } : null,
        relayOn: relayEnabled(this.#settings), // Relay's switch, as it's in force
        bridge: this.#settings.bridge ? { host: bridgeHost(this.#settings.bridge), set: true, old: !!this.#watch.need(this.#settings.bridge) } : null,
        moreRelays: undefined,
        moreBridges: undefined,
        // the window's boxes, a line each (Settings shows them as typed); and this device's requests through each today
        bridges: bridgesOf(this.#settings).map((link) => ({ link, host: bridgeHost(link), account: bridgeAccount(link), old: !!this.#watch.need(link), need: this.#watch.need(link), paste: this.#watch.paste(link), fault: this.#watch.fault(link), spare: spareBridges(bridgesOf(this.#settings)).includes(link), ...this.#dayOf(bridgeWay(link)) })),
        relays: relaysOf(this.#settings).map((r, _, all) => ({ ...r, spare: spareOf(all.map((x) => x.deploymentId)) === r.deploymentId, ...this.#dayOf(relayWay({ url: relayUrl(r.deploymentId) })) })),
      },
      lanIp: lanIp(),
      shareTg: this.#telegram(),
      smartDns: SMART_DNS ? { on: !!this.#smartDns, error: this.#smartDnsError, yields: this.#smartDnsYields } : null, // null: not on a phone
      smartRouter: GATEWAY ? { on: !!this.#gateway, error: this.#gatewayError, needsHelper: this.#routerNeedsHelper } : null,
      fwHint: this.#fwHint,
      settingsNote: this.#settingsNote,
      split: {
        default: sp.default,
        defaultHits: hits.get("") ?? 0,
        smart: countryOf(sp), // "ir", "ru" or null: whose sites go direct
        probe: !!sp.probe,
        push: !!sp.push, // notifications around the VPN (the phone's switch)
        smartHits: smartHits(sp),
        rules: sp.rules.map((r) => ({ ...r, hits: hits.get(r.match) ?? 0, app: appOf(r.match) !== null ? this.#appName(appOf(r.match)) : null })),
        recent: recentSites.filter((s) => !listed.has(s)).slice(0, 30),
        apps: this.#apps.filter((a) => !listed.has(`app:${a.id}`)),
        appsLoading: this.#appsLoading,
        canTypeApp: !this.#android, // a computer's rules take any app's name, one not running too; Android's name installed ones
        icons: [...this.#icons.values()].filter(Boolean).length, // more drawn: the window asks for them (appIcons)
      },
      splitNote: this.#splitNote,
      shield: this.#shieldView(),
      shieldNote: this.#shieldNote,
      pw: this.#pw,
      relayOn: this.#relayOn(),
      relayStats: this.#relayOn() && this.#conn.relay ? { ...relayStats } : null, // Google's script's count, against its quota
      caOk: this.#caOk ?? null,
      trustAsk: this.#trustAsk,
      restoring: this.#restoring,
      blocked: this.#blocked,
      blockedRegion: this.#blockedRegion,
      blockedHost: this.#blockedHost,
      relayGot: this.#relayGot,
      relayTest: this.#relayTest,
      relayOld: this.#relayOld,
    };
  }
}
