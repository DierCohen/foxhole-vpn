import readline from "node:readline";
import { PassThrough } from "node:stream";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { hostname } from "node:os";
import { userHome, findAccount, firefoxSession, openBrowser } from "./profile.js";
import { bridgeInUse, codeNow, fetchServerList, hubAlone, hubNeeds, useBridge, withBridge, withHub, HUB_CODE, type Country, type Server } from "./serverlist.js";
import { askBridge, bridgeAccount, bridgeHost, bridgeKey, bridgeWay, newBridgeKey, parseBridge, spareBridges, BRIDGE_DAY, SPENT } from "./bridge.js";
import { BridgeWatch } from "./bridgewatch.js";
import { Connection, RELAY_CODE, CONNECT_LIMIT_MS, timeUp, unlessStopped } from "./connection.js";
import { GuardianError, GuardianBlocked, GUARDIAN_HOST, useRelay } from "./guardian.js";
import { network, publicExit, publicIp, lanIp, firewallHint, WIFI_HIDDEN } from "./netinfo.js";
import { bridgesOf, bridgesPatch, relaysOf, relaysPatch, loadSettings, saveSettings, proxyHost, validPort, loginFor, telegramLink, onJoin, withHidden, type Relay, type Settings } from "./settings.js";
import { motionView, systemWas } from "./motion.js";
import { Reports, countedChange, reasonOf, wayOf as wayOfServer, wayTo } from "./reports.js";
import { qrLines } from "./qr.js";
import { SHARE_PORT, serveShare, shareData, shareLink, parseShared, sharedWhat, importPlan, type ShareServer } from "./share.js";
import { traffic, runsOut, sizeOf, setCounting, forget as forgetTraffic } from "./traffic.js";
import { knownBlocked, sanctioned, verdictOf, verdictText, tryText, wantOf, type Country as SmartCountry } from "./smart.js";
import { forgetToken } from "./tokenserver.js";
import { AlreadySignedIn, FIREFOX, LOW_DATA, authFor, loadAccounts, peekFirefox, saveAccounts, signOut, takeSent, withFirefox, withOwn, withSent, without, type Accounts } from "./accounts.js";
import { desktopApp, signInWindow, type FxaLogin } from "./fxalogin.js";
import { deviceLines, deviceName, waitProblem } from "./devicelogin.js";
import { fetchUsage, type Usage } from "./guardian.js";
import { startProxy, onProxyWarning, onServerTrouble, checkSite, checkVpn, VpnCheckError, netState, onNetState, reach, watchReach, NET_CUT, type ProxyHandle, type Reach } from "./proxy.js";
import { Internet } from "./internet.js";
import { ServerCheck, sortLocations, FASTEST_CODE, type LocSort } from "./servercheck.js";
import { startSmartDns, smartDnsHost, smartDnsProblem, type SmartDns } from "./smartdns.js";
import { log, logLines, onLog } from "./log.js";
import { useSplit, splitOn, splitSummary, parseRule, parseSite, appOf, wayOf, hits, recentSites, countryOf, withCountry, smartKey, type Split, type Via } from "./split.js";
import { useBlocker, blockerOf, blockerOn, refreshBlocker, onBlockerChange, listState, blocked, recentBlocks, blockedSites, LIST_IDS, type Blocker, type ListId, type Stopped } from "./blocker.js";
import { useYoutube, onYoutubeNotice, forgetRefusers } from "./youtube.js";
import { listApps } from "./apps.js";
import { helperFor, helperInstalled, helperReady } from "./helper.js";
import { GlobalSession, sudoPriv, adminPriv, isPrivileged, validateSudo, sudoUsesTouchId, touchIdSudo, ensureTun2socks, dialHost, otherVpn, type Priv } from "./global.js";
import { hot, onHot } from "./hot.js";
import { onWorker, workerFor, workerWhy, type Need } from "./worker.js";
import { onHub, refreshHub } from "./hub.js";
import { TERMINAL, onNews, postList, postSeen, postUp, type PostView } from "./news.js";
import { checkUpdate, canUpdate, canDownload, downloadUpdate, runUpdate, restart, versionLines, latestVersion, fetchNotes, updateHint, UPDATE_COMMAND, VERSION, type Notes, type Block, type Span } from "./update.js";
import { downloadWays, updateWays, wayName, triedText, type Way, type WayState } from "./ways.js";
import { useColor, bold, dim, under, italic, strike, green, red, yellow, cyan, lit, purple, litPurple, orange, sosTag, flagged, emoji, countryName, gb, shortDate, vw, fit, box, grid, centerIn, draw, write, overlay, repoLink, channelLink, REPO_URL, PRIVACY_URL, linkAt, linked, openUrl, copyText } from "./ui.js";
import { FIRST_THEME, THEMES, type Theme } from "./theme.js";
import { answers, groundOf, lookOf, wear, worn, ASK, WATCH, UNWATCH, type Answers, type Ground } from "./termtheme.js";
import { fox, FOX_W, FOX_H, type Mood } from "./fox.js";
import { loadRelay, relayEnabled, relayUrl, relayWay, RELAY_DAY, type RelayConfig } from "./httprelay.js";
import { deploymentId, keyOk } from "./relaysetup.js";
import { onUsage, spentUntil, used, usedData } from "./usage.js";
import { spareOf } from "./balance.js";
import { bridgeNeeds, bridgeOut, notify } from "./notify.js";
import { GoogleRefuses, HubKeeper, HubTries, hubNote } from "./hubkeep.js";
import { RelayWizard, GRAPHICS, CELL_QUERY, cellSize, pictureAt, wrap } from "./relaywizard.js";
import { BridgeWizard } from "./bridgewizard.js";
import { bridgeFromAddress } from "./bridgesetup.js";
import { relayCheck, relayTest, relayStats, onRelayNotice, onRelaySplit, type RelayReport } from "./relaymode.js";
import { caTrusted, setCaTrust } from "./catrust.js";
import { startGateway } from "./gateway.js";
import { TV_PORT, findTvs, normalizeCode, sendToTv, waitForSignIn, type TvAccount, type TvRelay, type TvSignIn, type TvWays } from "./tvpair.js";
import { FxaError, SessionAuth, destroyToken, type Authenticator } from "./auth.js";

const ESC = "\x1b[";
const ESC1 = "\x1b"; // the Esc key's own byte
// alternate screen + hidden cursor + mouse reports (SGR): clicks and the wheel, see #mouse()
// ?7l: no autowrap, so a window narrower than the frame cuts its lines at the edge instead of wrapping them into a mess
// WATCH: the terminal says when its look changes; 0m: a theme's own colors (termtheme.ts) stay on this screen
const ALT_ON = `${ESC}?1049h${ESC}?25l${ESC}?7l${ESC}?1000h${ESC}?1006h${WATCH}`;
const ALT_OFF = `${UNWATCH}${ESC}?1000l${ESC}?1006l${ESC}?7h${ESC}?25h${ESC}0m${ESC}?1049l`;
let screenOn = false;
/** Back to the normal screen with mouse reports off; also runs on exit, so a crash doesn't leave them on. */
function leaveScreen(): void {
  if (!screenOn) return;
  screenOn = false;
  process.stdout.write(ALT_OFF);
}
process.on("exit", leaveScreen);

const onOff = (v: boolean) => (v ? green("on") : dim("off"));
const flip = (v: Via): Via => (v === "vpn" ? "direct" : "vpn");

// Side by side, the fox and the details are in a panel this wide inside its border (its title fits
// " GLOBAL TUN ON  🇬🇧 United Kingdom"), beside the table of countries; the window needs SIDE_W columns
// for it (one spare: Terminal.app draws a flag's line a cell longer). Narrower, the table goes below. The table is
// TABLE_W wide at least, which holds what its caption and rows say, so the screen doesn't move as they change.
const LEFT_W = 53;
const TABLE_W = 55;
const SIDE_W = LEFT_W + 4 + 1 + TABLE_W + 1;
/** The Locations' sorts, in F's turn (servercheck.ts LocSort; the window's #loc-sort). */
const SORTS: LocSort[] = ["free", "name", "speed"];

/** Where a post's button goes in Foxhole (news.ts PLACES; #goPlace), as its popup says under its buttons. */
const PLACE_SAID: Record<string, string> = {
  settings: "opens Settings",
  locations: "goes to the locations",
  split: "opens Split tunneling",
  shield: "opens Shield",
  data: "opens Data this month",
  logs: "opens the logs",
  news: "opens the News",
  bridge: "opens Settings → Bridge's Manage",
  "bridge/setup": "opens the bridge's setup, step by step",
  relay: "opens Settings → Relay's Manage",
  "relay/setup": "opens the VPN relay's setup, step by step",
};
/** Share Foxhole (Share settings, Import settings): hidden for now; true shows them again (the window's: app.js SHARE_FOXHOLE). */
const SHARE_FOXHOLE: boolean = false;
/** A row that's shown. */
const shown = (key: string) => SHARE_FOXHOLE || (key !== "give" && key !== "take");
/** The Settings popup's rows, in order, each with its entry in `values`. "On this network" (key netRule) is hidden for now. */
const ALL_SETTINGS = [
  { key: "share", label: "Share with devices on this network" },
  { key: "port", label: "Proxy port" },
  { key: "username", label: "Username" },
  { key: "password", label: "Password" },
  { key: "telegram", label: "Use in Telegram" },
  { key: "smartDns", label: "Smart DNS for a TV or console" },
  { key: "shield", label: "Shield" },
  { key: "tv", label: "Sign in a TV or phone" },
  { key: "theme", label: "Theme" }, // shown where there are colors (#setRows)
  { key: "reports", label: "Share usage reports" }, // shown where Foxhole has them (#setRows)
  { key: "news", label: "News" },
  { key: "give", label: "Share settings" },
  { key: "take", label: "Import settings" },
  // these last ones in two boxes, as the window's Settings has them in short: the Bridge's, in Cloudflare's orange (its
  // line, Enter: Manage, its bridges; sending them), first as it's tried first; then Relay's, in its purple (its line,
  // Enter: Manage, its relays; its switch; sending them; the certificate)
  { key: "bridges", label: "Cloudflare Bridge" },
  { key: "bridgeSend", label: "Send to a TV or phone" }, // shown with a bridge kept (#setRows)
  { key: "relays", label: "Google Relay" },
  { key: "relayOn", label: "Relay" },
  { key: "relaySend", label: "Send to a TV or phone" }, // shown with a relay kept (#setRows)
  { key: "relayCert", label: "Certificate" }, // shown with Relay on and one kept, or once trusted, to remove it (#setRows)
] as const;
const SETTINGS = ALL_SETTINGS.filter((it) => shown(it.key));
/** A Smart DNS device's Telegram, with this computer as its router (gateway.ts): macOS's for now. */
const GATEWAY = process.platform === "darwin";
/**
 * The Relay "location", once a relay is set up and Relay's switch is on (Settings → Relay): the web through the user's
 * own Apps Script at Google (relaymode.ts). After "Fastest here" and "Fox Knocks Hub": Firefox VPN's own ways first. Its
 * name is the core's (connection.ts RELAY_CODE).
 */
const RELAY_ROW: Country = { code: RELAY_CODE, name: "Relay", locked: false, available: true, servers: [] };
/**
 * Its row while no relay is set up (its switch on), dimmed: Enter goes to its setup (Settings → Relay). Signed out, also
 * with its switch off: Enter turns it on, one being kept, as Relay needs no account.
 */
const RELAY_SETUP: Country = { code: "RELAY-SETUP", name: "Relay", locked: false, available: false, servers: [] };
/** Relay's location as the Locations, the status and the dialogs name it. */
const RELAY_NAME = "Relay";
/** What the Relay row goes through (#relayWay): the Apps Script relay. */
type RelayWay = { google: RelayConfig };

/**
 * The Connection's account with none signed in with (cli.ts's start without one, or the last one signed out of): Relay
 * and Fox Knocks Hub (through the bridge) go on it, as they need none (no pass); Firefox VPN's locations ask for the
 * sign-in (Accounts). As the window's (controller.js NO_ACCOUNT).
 */
export const NO_ACCOUNT: Authenticator = {
  getAccessToken: async () => {
    throw new Error("not signed in to a Mozilla account");
  },
};

/** A number as Settings says it: 184,655 (not by Intl, as shortDate isn't). Pure. */
const num = (n: number): string => String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
/** A relay's Deployment ID, short, as the window's words name one: AKfycbxy…a1B2. Pure. */
const shortId = (id: string): string => (id.length > 14 ? `${id.slice(0, 8)}…${id.slice(-4)}` : id);
/** A time of day, as "back at" says it: 03:30. */
const clock = (ms: number): string => {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/** A bridge's or relay's day, as Settings shows it (controller.js #dayOf): this device's requests through it today, of how many; till when it's spent (ms). */
export interface WayDay {
  today: number;
  day: number;
  data?: string | null; // "1.2 GB"; none yet, null
  spare?: boolean; // kept for when the others run out (balance.ts)
  spent: number | null;
}

/**
 * What this device has left to send today through all of a way kept (its bridges, or its relays), of all their days
 * together (two Workers: of 200,000), as Settings' summary says it (app.js dayLeft): one found spent has none left till
 * it's back; the percent rounded down, "<1%" for a little; `tone` "spent" with none left, "low" with a fifth or less.
 * Null with none kept. Pure.
 */
export function dayLeft(list: readonly WayDay[]): { left: number; all: number; sent: number; pct: string; words: string; tone: "spent" | "low" | "ok" } | null {
  if (!list.length) return null;
  const all = list.reduce((n, x) => n + (x.day || 0), 0);
  const sent = list.reduce((n, x) => n + (x.today || 0), 0);
  const left = list.reduce((n, x) => n + (x.spent ? 0 : Math.max(0, (x.day || 0) - (x.today || 0))), 0);
  const part = all ? left / all : 0;
  const p = left >= all ? 100 : Math.floor(part * 100); // rounded down: it never says more than's left
  const pct = `${left && !p ? "<1" : p}%`;
  return { left, all, sent, pct, words: `${num(left)} of ${num(all)} left today (${pct})`, tone: !left ? "spent" : part <= 0.2 ? "low" : "ok" };
}

/**
 * Settings' Bridge and Relay in short, a line a way (app.js drawWaysSum): how many are kept, and what's left of today;
 * the relays' while Relay's switch is off, that they're kept and not used. Pure.
 */
export function waysSum(bridges: readonly WayDay[], relays: readonly WayDay[], relayOn: boolean): { bridge: string; relay: string } {
  const b = dayLeft(bridges), r = dayLeft(relays);
  return {
    bridge: `Cloudflare Bridge — ${!b ? "Not set up yet" : `${bridges.length === 1 ? "1 Worker" : `${bridges.length} Workers`} — ${b.words}`}`,
    relay: `Google Relay — ${!r ? "Not set up yet" : !relayOn ? "Kept, and not used while Relay is off" : `${relays.length === 1 ? "1 script" : `${relays.length} scripts`} — ${r.words}`}`,
  };
}

/**
 * What needs doing about each way kept, as Settings says under its box (app.js drawWaysSum's warnings): a bridge's
 * Worker older than Foxhole's code, or every bridge spent for today (and when they're back); an older Apps Script; ""
 * for none. Pure.
 */
export function waysWarn(bridges: readonly { host: string; need: Need | null; fault: string | null; spent: number | null }[], relayOld: boolean): { bridge: string; relay: string } {
  const now = bridges.find((x) => x.need === "stop") ?? bridges.find((x) => x.need === "urgent");
  const bad = bridges.find((x) => x.fault);
  const old = bridges.find((x) => x.need);
  return {
    bridge: now ? `${now.host}'s Worker must be updated${now.need === "stop" ? " before Foxhole uses it again" : " now"}: in Cloudflare Bridge, c copies its code.`
      : bad ? `${bad.host} doesn't work: ${bad.fault}.`
      : old ? `${old.host}'s Worker is an older one: update it in Cloudflare Bridge (c copies its code).`
      : bridges.length && bridges.every((x) => x.spent) ? `Your bridges' requests are used up for today: back at ${clock(Math.min(...bridges.map((x) => x.spent!)))}.`
      : "",
    relay: relayOld ? "Your Apps Script has older code: update it in Google Relay (its setup, step by step)." : "",
  };
}

/** What a bridge's Worker needs (worker.ts Need), in words for its row's help: the developer's reason, and what to do. */
function needWords(need: Need | null): string {
  const first = need === "stop" ? `${workerWhy() ?? "Its Worker is too old to use."} Foxhole doesn't use it till it's updated`
    : need === "urgent" ? `${workerWhy() ?? "Its Worker needs new code to keep working."} Update it now`
    : "Its Worker is an older one";
  return `${first}: c copies its code, to paste over the old one at Cloudflare and Deploy. The link stays the same.`;
}

/**
 * Signed out (the Tui's guest): the Locations' invite to sign in for Firefox VPN's, held back, as the sign-in stands
 * (app.js guestInvite): none in use ("choose"), with `n` locations to have; or the sign-in of the one in use has ended
 * ("expired"). Pure.
 */
export function guestInvite(stage: "choose" | "expired", n: number, who: string | null): { title: string; line: string } {
  return stage === "expired"
    ? { title: "Your sign-in has ended", line: `Sign in to ${who || "your account"} again for Firefox VPN's locations.` }
    : { title: n ? `Firefox VPN's ${n} locations` : "Firefox VPN's locations", line: "Free with a Mozilla account: sign in to use them." };
}
/**
 * "Fastest here", first in the list: whichever location answers here quickest, picked as it connects (servercheck.ts
 * quickest), and again by itself if that one's blocked here later (#serverTrouble). The window's and the phone's too.
 */
const FASTEST_ROW: Country = { code: FASTEST_CODE, name: "Fastest here", locked: false, available: true, servers: [] };
/** A Settings note in lines that fit the popup (66, less its sides), in a color. */
const said = (text: string, paint: (s: string) => string): string => wrap(text, 62).map(paint).join("\n");
/** A connect to "Fastest here" whose pick is blocked here tries the next quickest, this many in all (controller.js's). */
const FASTEST_TRIES = 3;
/** What the status line offers on n (controller.js #message's act): a location that works here, a bridge's setup, or, for emergencies, the relay or its setup. */
type Offer = { kind: "connect"; code: string } | { kind: "relay" } | { kind: "setupRelay" } | { kind: "setupBridge" };

/** Shield's lists' names (blocker.ts), as the window has them. */
const LIST_NAMES: Record<ListId, string> = {
  malware: "Malware",
  ads: "Ads and trackers",
  social: "Social networks",
  porn: "Porn",
  gambling: "Gambling",
  clickbait: "Clickbait and fake news",
  vpns: "Other VPNs and proxies",
  crypto: "Crypto miners",
};
/** What Shield's stopping a site with: its list's name, or the user's own rule. */
const blockedBy = (by: ListId | "rule") => (by === "rule" ? "your own rule" : LIST_NAMES[by]);


/**
 * Accounts' "Sign in from another device", while it's open: this computer waiting as a TV does (tvpair.ts), `handle`
 * once it does (`error`: why it can't); a firewall's commands that let the other device in; how what was sent went.
 */
type DeviceIn = { wait: Promise<TvSignIn | null>; handle: TvSignIn | null; error: string; fw: string[] | null; note: string[] };

/** What was sent isn't taken, said both ways: to its sender (the message), and `here`, on this screen. */
class Refused extends Error {
  constructor(toSender: string, readonly here: string) {
    super(toSender);
  }
}

/** The last country connected to; the next start puts the cursor on it. */
const lastCountryFile = () => join(userHome(), ".config", "foxhole-vpn", "country");

export function loadLastCountry(): string | null {
  try {
    return codeNow(readFileSync(lastCountryFile(), "utf8").trim()) || null; // "Fox Knocks Hub" saved by its old code: HUB
  } catch {
    return null;
  }
}

export function saveLastCountry(code: string): void {
  try {
    mkdirSync(dirname(lastCountryFile()), { recursive: true, mode: 0o700 });
    writeFileSync(lastCountryFile(), code);
  } catch {
    // only a convenience; never fail a connect over it
  }
}

/** Sort order: free & usable first, then paid, each alphabetical. */
export function order(list: Country[]): Country[] {
  return [...list].sort((a, b) => {
    const rank = (c: Country) => (!c.locked && c.available ? 0 : c.locked ? 2 : 1);
    return rank(a) - rank(b) || countryName(a.code, a.name).localeCompare(countryName(b.code, b.name));
  });
}

/** The hot config's notice (hot.ts) in yellow, wrapped to `width`: 3 lines at most. */
const newsLines = (width: number): string[] => {
  const n = hot()?.notice;
  return n ? wrap(n, width).slice(0, 3).map(yellow) : [];
};

/**
 * A block of words (update.ts Block: the update's notes, a post's) as lines, set as it's written (bold, italic, code;
 * a link underlined, and a click on it opens it: #mouse), wrapped to `width`.
 */
function noteLines(b: Block, width: number): string[] {
  const set = (s: Span, w: string) => {
    if (s.s) w = strike(w); // before the colors: its marks go on letters, not on their codes
    if (s.code || b.kind === "pre") w = cyan(w);
    if (s.b || b.kind === "h") w = bold(w);
    if (s.i) w = italic(w);
    return s.href ? linked(s.href, under(w)) : w;
  };
  const pad = " ".repeat(b.kind === "li" ? (b.depth - 1) * 2 : b.depth * 2);
  if (b.kind === "pre") return b.spans.map((s) => s.text).join("").split("\n").map((l) => `${pad}  ${set(b.spans[0], fit(l, width - pad.length - 2))}`);
  const lead = pad + (b.mark ? `${b.mark} ` : "");
  const room = Math.max(8, width - vw(lead));
  // words, each a run's letters or several runs' with no space between; one longer than a line (an address) goes on over the next
  const words: [Span, string][][] = [];
  let glued = false;
  for (const s of b.spans) {
    s.text.split(" ").forEach((part, i) => {
      if (!part) return;
      if (i === 0 && glued && words.length) words[words.length - 1].push([s, part]);
      else words.push([[s, part]]);
    });
    glued = !s.text.endsWith(" ");
  }
  const fitting = words.flatMap((word) => {
    if (vw(word.map(([, text]) => text).join("")) <= room) return [word];
    const parts: [Span, string][][] = [[]];
    let w = 0;
    for (const [s, text] of word) {
      let run = "";
      for (const ch of text) {
        // (a mark that takes no room of its own stays with its letter)
        if (w + vw(ch) > room) (run && parts[parts.length - 1].push([s, run]), parts.push([]), (run = ""), (w = 0));
        run += ch;
        w += vw(ch);
      }
      if (run) parts[parts.length - 1].push([s, run]);
    }
    return parts;
  });
  const lines: string[] = [];
  let line = lead;
  // each run set on its own: a style can't run across the line break
  for (const w of fitting.filter((word) => word.length).map((word) => word.map(([s, text]) => set(s, text)).join(""))) {
    if (line.length > lead.length && vw(line) + 1 + vw(w) > width) (lines.push(line), (line = " ".repeat(vw(lead)) + w));
    else line += (line.length > lead.length ? " " : "") + w;
  }
  return [...(b.kind === "h" ? [""] : []), ...lines, line];
}

/** Words as a terminal may be given them: nothing in them that moves its cursor or sets its colors. */
const printable = (s: string): string => s.replace(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/g, "");
/** The same on one line (a title, a button's words, an address). */
const oneLine = (s: string): string => printable(s).replace(/\n/g, " ");
/** Plain words as lines `width` wide. */
const plainLines = (text: string, width: number): string[] => noteLines({ kind: "p", depth: 0, spans: [{ text }] }, width);
/** A post's day (YYYY-MM-DD) as "Nov 28, 2026". */
const postDay = (day: string): string => {
  const [y, m, d] = day.split("-").map(Number);
  return `${shortDate(new Date(y, m - 1, d))}, ${y}`;
};
const SITES = { youtube: "YouTube", aparat: "Aparat" };

/**
 * A post's words (news.ts PostView) as lines `width` wide: set as the update's notes are, an empty line between its
 * paragraphs; a picture is what it's said to show (a terminal draws none), a video its site and address, to click or
 * copy.
 */
export function postLines(v: PostView, width: number): string[] {
  const out: string[] = [];
  let before = "";
  for (const b of v.blocks) {
    const alt = oneLine(b.alt ?? "");
    let lines: string[];
    if (b.kind === "img") lines = alt ? plainLines(`[${alt}]`, width).map((l) => (b.href ? linked(b.href, dim(l)) : dim(l))) : [];
    else if (b.kind === "video") lines = [...(alt ? plainLines(alt, width) : []), `${cyan("▶")} ${dim(`${b.site ? SITES[b.site] : "Video"}:`)} ${b.href ? linked(b.href, under(fit(oneLine(b.href), width - 12))) : ""}`];
    else if (b.kind === "pre") lines = noteLines({ ...b, spans: b.spans.map((s) => ({ ...s, text: printable(s.text) })) }, width);
    else {
      // a line's end written in the words (two spaces, or a \) ends the line here too; an item's next lines under its words
      const rows: Span[][] = [[]];
      for (const s of b.spans)
        printable(s.text).split("\n").forEach((part, i) => {
          if (i) rows.push([]);
          if (part) rows[rows.length - 1].push({ ...s, text: part });
        });
      lines = rows.flatMap((spans, i) => noteLines({ ...b, spans, ...(i > 0 && b.mark ? { mark: " ".repeat(b.mark.length) } : {}) }, width).slice(b.kind === "h" ? 1 : 0)); // less a heading's own empty line: the one below is it
    }
    if (!lines.length) continue;
    if (out.length && !(b.kind === "li" && before === "li")) out.push("");
    out.push(...lines);
    before = b.kind;
  }
  return out;
}

export class Tui {
  readonly #conn: Connection;
  #host: string;
  #port: number;
  #settings: Settings = loadSettings();
  // usage reports (reports.ts): what's counted once the question's answered yes, and sending it; the question's popup, once ever
  #reports = new Reports({ platform: "terminal", changed: () => this.#render() });
  #reportsAsk = false;
  #reportsAsked = false; // it's been up, or another came up by itself in this run: the next start asks then
  #settingsOpen = false; // the Settings popup is open
  #tgOpen = false; // over it, Telegram's: the proxy's QR code for a phone, and Telegram on this computer
  // over it, Share settings' (share.ts): its page on the local network while it's open, and whether the relay's in it
  #give: { server: Promise<ShareServer | null>; relay: boolean; error: string; note: string } | null = null;
  #take: { text: string; what: string[] } | null = null; // a settings link pasted in Import settings, checked: enter imports it
  #dataOpen = false; // the Data popup: this month's data by site (traffic.ts), to send the big ones direct
  #dataSel = 0;
  #dataNote = "";
  #dataShowHidden = false; // the Data popup's "show hidden sites" switch: off each time it opens
  #dataAsk = false; // c pressed: its question, turn off the usage monitor till Foxhole restarts or always
  #countPaused = false; // Usage monitor, off till Foxhole restarts (settings' countSites: for good)
  #wizard: RelayWizard | BridgeWizard | null = null; // the relay's setup, or the bridge's, over Settings
  #blocked = false; // the popup saying vpn.mozilla.org is blocked here, with a bridge's setup and the relay's a key away
  #blockedHost = GUARDIAN_HOST; // ...or another of Mozilla's (guardian.ts mozillaFetch): its account server, the server list
  #blockedRegion = false; // ...or that Mozilla refuses this country (451)
  #blockedTold = false; // said once already: a background check doesn't say it again, a connect does
  #relayIntro = false; // the popup saying what Relay is (the n offer's, with none set up), with the setup a key away
  #watch = new BridgeWatch(() => bridgesOf(this.#settings), () => this.#render()); // the bridges: whose Worker needs newer code, which doesn't work
  #bridgeKey: string | null = null; // the key in the Worker's code last copied: the Worker's address alone is then its link
  #wizardKey: string | null = null; // the bridge wizard's key, kept till a bridge is kept with it
  #understood = false; // the relay setup's first step's box (relaywizard.ts limitsLines) ticked, while the TUI runs
  #newBridgeKey: string | null = null; // the key made for a new Worker, the same this session
  #wizardUpdate = false; // the relay's setup is to update the script found older (its relay's place), not one more
  #setSel = 0;
  #own: Ground | null = groundOf(); // the terminal's background, as it said (termtheme.ts); null: it hasn't
  #asked: { done: () => void; answered: Promise<void> } | null = null; // what the terminal was asked and hasn't answered yet
  #unsure = false; // the first frame waits for that: a ground painted, then the terminal's own back, would be a flash
  #edit: { key: "port" | "username" | "password" | "take" | "tv" | "bridgeSend" | "relaySend"; text: string } | null = null; // the setting being typed
  /**
   * A way's Manage, over Settings (the window's #ways-modal): whose (the bridge's or Relay's), its row (#manageRows),
   * what's typed in its add row, the row x was pressed on once (again removes it), what it says of the last thing done,
   * whether a bridge is being asked, and the list as it was before the last removal (u puts it back).
   */
  #manage: {
    way: "bridge" | "relay";
    sel: number;
    edit: { kind: "bridge" | "relay"; text: string } | null;
    removeAsk: string | null;
    note: string;
    busy: boolean;
    undo: { kind: "bridge"; list: string[] } | { kind: "relay"; list: Relay[] } | null;
  } | null = null;
  #tvRelay = true; // Sign in a TV or phone sends the bridge and relay too (tab while typing its code): on each time it's typed
  // how the last Sign in a TV or phone went (`of`: its row, or the Bridge's or Relay's Send)
  #tvNote: { tone: "ok" | "error" | "busy"; text: string; of: "tv" | "bridgeSend" | "relaySend" } | null = null;
  readonly #login = (address: string | undefined) => loginFor(this.#settings, address); // live: a change applies to the next client
  #settingsNote = "";
  #fwHint: string[] | null = null; // commands that open the proxy's port in an active firewall (Linux)
  #proxyStale = false; // the running proxy still has the old address (changed during global mode)
  #proxyAt = ""; // the address the running proxy was started on
  #list: Country[] = []; // the server list's countries
  #servers = new ServerCheck(() => this.#renderSoon()); // which of their servers answer on this network (servercheck.ts)
  #countries: Country[] = []; // the Locations shown: "Fastest here", the relay with its switch on (RELAY_SETUP until one is set up) after "Fox Knocks Hub", then #list (#heads)
  #sel = 0;
  // the cursor put on the top by itself (no location picked before, or a sort just chosen): it stays on the top as the
  // countries move (sorted by speed, as they're heard), till it's moved; else it stays on its country
  #selTop = false;
  #proxy: ProxyHandle | null = null;
  #active: Country | null = null;
  #message = "";
  #offer: (Offer & { for: string }) | null = null; // what n does while the status line is `for` (#say)
  #viaFastest = false; // connected through "Fastest here": blocked here later, it moves on by itself
  #troubleRun = false; // a look at the server in use, its connections failing (#serverTrouble)
  #busy = false;
  #connectStop: AbortController | null = null; // a connect under way: its stop (d or esc, its time up)
  #connectRun: Promise<void> | null = null; // and its promise, settled once it's over
  #tokenRetry = false; // a connect again on a new token, Mozilla having refused the last (#connect): refused again, it's said
  // Enter with no internet: the popup says so, and it connects to `country` by itself once the internet's back
  // (why "cut": only the country's own sites open; tries: the Try again's that found it still so; checking: one under way)
  #offline: { country: Country; why: Exclude<Reach, "online">; tries: number; checking: boolean } | null = null;
  #skipLook = false; // its Connect anyway: the next connect doesn't look at the network first
  #internet = new Internet(() => this.#internetSaid()); // whether the internet's there, while off: the dot beside "disconnected"
  #lost: Exclude<Reach, "online"> | null = null; // connected, but the internet's gone ("offline") or abroad's cut off ("cut")
  #listOffline = false; // the server list didn't come for want of the internet: it's loaded once it's back
  #globalDown = false; // global mode's session says the network's down
  #netWatch: { now(): void; stop(): void } | null = null; // the looks at the network while something waits for it
  #netPaused: Country | null = null; // the location a network's rule paused (Settings → On this network), connected again on leaving it
  #global: GlobalSession | null = null;
  #globalCountry: Country | null = null;
  #tun2socksPath: string | null = null;
  #pwMode = false; // the password popup is open
  #pw = "";
  #pwError = "";
  #pwChecking = false;
  #pwFor: "global" | "router" | "trust" | "untrust" = "global"; // what the password is for
  #trustAsk: false | "relay" | "youtube" = false; // the popup asking to trust foxhole's certificate: relay mode's, or Shield's YouTube switch's
  #trustFor: "relay" | "youtube" = "relay"; // what the last ask was for: what trusting it does, said once it's done
  #caOk: boolean | undefined; // whether this computer trusts it; undefined: not checked yet
  #relayCheck: { tone: "ok" | "warn" | "error" | "busy"; text: string; of: string } | null = null; // Manage's last Check of a relay (`of`: its Deployment ID)
  /** The test of the relay just turned on, or Checked (relaymode.ts relayTest); `open`: its popup's on screen. */
  #relayTest: (RelayReport & { via: string; from: string | null; of: string; open: boolean }) | null = null; // of: the Deployment ID tested
  #relayTests = 0;
  #relayOld = false; // its script's code is older (the test, or a site through it, found it): its setup's offered again, to update it
  #relayOldId: string | null = null; // and which of the relays that is, when a test found it (its Deployment ID)
  #splitOpen = false; // the Split tunneling popup is open
  #shieldOpen = false; // Shield's popup: its lists
  #shieldSel = 0;
  #shieldNote = "";
  #shieldRecent: (Stopped & { by: ListId | "rule" })[] = []; // Recently blocked as drawn: held while one's selected, so it doesn't move under the cursor
  #splitSel = 0; // 0: "Everything else", then the rules, then "+ add a site"
  #splitStart = 0; // the first row shown, when the list scrolls
  #splitShown = 0; // how many rows are shown
  #splitEdit: string | null = null; // the site being typed
  #splitTab: { query: string; i: number } | null = null; // Tab going through recent sites
  #smartDns: SmartDns | null = null; // the home's DNS server, while Settings has it on (smartdns.ts)
  #smartDnsAt: string | null = null; // the address it listens on
  #smartDnsError = "";
  #smartDnsYields = false; // a Mac's whole-system mode has port 53 for its own DNS relay
  #smartDnsTurn = Promise.resolve(); // one start or stop at a time
  #gateway: (() => Promise<void>) | null = null; // what stops the router for a Smart DNS device's Telegram (gateway.ts), while it runs
  #gatewayPort = 0; // the proxy port it was started with
  #gatewayError = "";
  #routerNeedsHelper = false; // Smart DNS is on, but the network helper the router needs isn't set up yet: a asks
  #checkLines: string[] | null = null; // the typed site's check (? while typing), shown for the help
  #checked: { site: string; via: Via } | null = null; // its offer: enter adds the site that way
  #splitNote = "";
  #apps: string[] = []; // apps to Tab through while typing, and to pick from (apps.ts)
  #pick: { query: string; sel: number } | null = null; // the app picker (p in the Split popup): what's searched for, the row
  #logsOpen = false; // the Logs popup is open
  #logsNote = ""; // how copying the logs went
  #restoring = false; // quitting: global mode's routes are being put back
  #loading = true; // the server list isn't in yet
  #renderTimer: NodeJS.Timeout | null = null;
  // where the last render put the fox on the screen, for its next frames (null: not shown, or under a popup)
  #foxAt: { x: number; y: number; cols: number; rows: number } | null = null;
  #foxDrawn: string[] = []; // its frame on the screen now, line by line
  #net: string | null | undefined; // undefined: not read yet
  #ip: string | null | undefined; // undefined: checking
  #ipNote = "";
  // where "Fox Knocks Hub", which has no country of its own, came out: as Cloudflare's trace said it (else the hub
  // proxy's own, hub.json's), asked with the IP (#refreshNet); `now`, through it now, else the last time. Kept till the
  // network changes (another one's nearest place may be another) or Foxhole quits
  #hubExit: { code: string; now: boolean } | null = null;
  #netSeq = 0; // drops answers from an older check
  // where the last render put the clickable parts; rows are frame lines, x columns in the frame
  #setLines: number[] = []; // the Settings popup's lines under its border: each one's row in #setRows, or -1 (a blank, a box's edge, a warning)
  #hit = { top: 0, left: 0, rowsTop: 0, rowsLeft: 0, start: 0, rows: 0, sep: -1, width: 0, buttonsY: -1, buttons: "", setTop: -1, setX: 0, setW: 0 };
  #accounts = loadAccounts(); // accounts.ts: the list, and the one in use (cli.ts signed in with it)
  #acctOpen = false; // the Accounts popup is open
  #acctSel = 0; // a row: the accounts, then "+ Add account"
  #acctNote = "";
  #removeAsk: string | null = null; // the account x was pressed on once: again signs it out
  #signingIn: AbortController | null = null; // Foxhole's own sign-in (fxalogin.ts), its window open: esc stops waiting
  #deviceIn: DeviceIn | null = null; // over Accounts, "Sign in from another device": this computer's code and QR code, till a sign-in comes or esc
  #others = new Map<string, { usage: Usage | null; error: string | null }>(); // data left of those not in use
  #lowOpen = false; // the popup saying the account in use is low on data
  #notesOpen = false; // the popup with what's new in the update ('u'), whose Enter updates
  #notes: Notes | null | undefined; // what's new, from GitHub: undefined while it's asked, null when it didn't answer
  #notesTop = 0; // the first line shown: ↑↓ scroll a long one
  #newsOpen = false; // the News popup ('e', or Settings' row): every post of Foxhole's news, the newest first
  #newsSel = 0;
  // a post being read, from its first line shown `top`: over that list, or by itself, from the line under the buttons that tells of it
  #post: { view: PostView; top: number } | null = null;
  // its Enter's download, till npm installs it: the way it goes, how far it's got, and `waiting`, nothing come yet by that way
  #updating: { stop: AbortController; way: Way | null; progress: number; waiting: boolean } | null = null;
  #updateError = ""; // why the last one didn't come
  #lowSeen = ""; // the account and month it was shown for
  #quit: (action?: "update" | "logout", file?: string) => Promise<void> = async () => {};
  readonly #firefoxEmail = this.#accounts.firefox ? findAccount()?.email ?? null : peekFirefox(); // read at the start: cli.ts may just have

  readonly #startBlocked: GuardianBlocked | null;
  /**
   * Signed out (the window's #guest): Firefox VPN's locations held back for a sign-in, Relay the one location,
   * as it needs no account. "choose": no account in use (cli.ts started without one, or the last was signed out of);
   * "expired": the sign-in of the one in use has ended. Null: signed in. Accounts signs in, and they're back.
   */
  #guest: "choose" | "expired" | null = null;
  #firefoxDead: string | null = null; // Firefox's session when its sign-in ended (#signInEnded): a new one is signed in with again
  #firefoxWait: ReturnType<typeof setInterval> | null = null; // waiting for it (#waitFirefox)
  #afterSignIn: string | null = null; // the location a connect while signed out was for (its code): made once signed in, unless Accounts is closed first
  #usageAt = 0; // when a bridge's or relay's count last redrew Settings (onUsage)
  #usageTimer: NodeJS.Timeout | null = null; // and the redraw due, a few seconds after the last

  /**
   * `blocked`: cli.ts found Mozilla's account server blocked here, with no relay set: the popup says so at once.
   * `guest`: started with no account (cli.ts cmdTui), `conn` on NO_ACCOUNT: Relay alone, till Accounts signs in.
   */
  constructor(conn: Connection, host: string, port: number, blocked: GuardianBlocked | null = null, guest = false) {
    this.#conn = conn;
    this.#host = host;
    this.#port = port;
    this.#startBlocked = blocked;
    if (guest) this.#guest = "choose";
  }

  /** Resolves "logout" when the user logged out, so the caller can forget the token. */
  async run(): Promise<"logout" | undefined> {
    void this.#reports.started(); // what crashed, or was updated, since it last ran
    useSplit(() => this.#settings.split); // live: a change applies to the next connection
    useBlocker(() => blockerOf(this.#settings.blocker)); // Shield's, live too
    onBlockerChange((written) => (written && this.#global?.blockerChanged(), this.#render())); // macOS's DNS relay reads a new list
    void refreshBlocker(); // lists missing or old: directly till connected, then through the VPN
    setInterval(() => void refreshBlocker(), 6 * 3600_000).unref();
    // YouTube's ads (youtube.ts), once this computer trusts foxhole's certificate
    useYoutube(() => !!blockerOf(this.#settings.blocker).youtube, () => this.#caOk === true);
    onYoutubeNotice((msg) => ((this.#message = yellow(msg)), this.#render()));
    void caTrusted().then((ok) => ((this.#caOk = ok), this.#render()), () => {});
    this.#followSmartDns();
    // the Split popup's counts climb as sites load, and relay mode's on the data row
    let seen = -1;
    setInterval(() => {
      const n = relayStats.relayed + relayStats.fronted;
      if (this.#splitOpen || this.#shieldOpen || (this.#relayOn() && n !== seen && !this.#wizard)) (seen = n), this.#render();
    }, 1000).unref();
    onRelayNotice((msg) => {
      if (/older code/.test(msg)) (this.#relayOld = true), (this.#relayOldId ??= this.#conn.relay ? relayWay(this.#conn.relay).slice(3) : (this.#settings.relay?.deploymentId ?? null));
      this.#message = yellow(msg);
      this.#render();
    });
    onUsage((e) => this.#usageSaid(e)); // each bridge's and relay's day: Settings' counts, and a word as one runs low or is spent
    onRelaySplit((split) => this.#saveSplit(split)); // a bot-check page's "Open it directly"
    onHot(() => this.#render()); // a new notice, under the buttons
    // a newer hub.json (hub.ts): "Fox Knocks Hub"'s last servers are its proxies at once, and looked at (cli.ts gets it)
    onHub(() => {
      this.#setList(withHub(this.#list));
      this.#look(true);
    });
    onNews(() => this.#render()); // and a new post's line there (news.ts)
    onWorker(() => void this.#lookBridges()); // newer code for the bridges' Workers (worker.ts; cli.ts gets it)
    setInterval(() => this.#animate(), 100).unref();
    onLog(() => this.#logsOpen && this.#renderSoon());
    onProxyWarning((msg) => {
      this.#message = red(`proxy: ${msg}`);
      this.#render();
    });
    this.#conn.onSignInEnded((err) => void this.#signInEnded(err));
    // the VPN's connections fail for the network (cut off, offline): connected, the status says so till it's back (#lose)
    onNetState((said) => {
      if (said && this.#active) return this.#lose(said === NET_CUT ? "cut" : "offline");
      if (!said && this.#lost) return this.#back();
      if (said || !this.#active) (this.#message = said ? red(said) : green("the internet is back")), this.#render();
    });
    onServerTrouble(() => void this.#serverTrouble()); // the internet's there, but nothing gets through the server in use
    // A closed terminal fails every write and read (EIO): that must not crash the quit that
    // puts global mode's routes back (it comes as SIGHUP, with nothing left to draw on).
    process.stdout.on("error", () => {});
    process.stdin.on("error", () => {});
    // The keys from the start, as the list can be long in coming (a slow or cut-off network): q quits meanwhile. And
    // before the screen: Windows' console lets its terminal know the mouse is wanted only while the keys are read raw.
    const ended = this.#loop();
    screenOn = true;
    process.stdout.write(ALT_ON);
    if (this.#asked && !this.#own) (this.#unsure = true), setTimeout(() => this.#sure(), 150); // a few ms in most; over SSH, or with none, no longer
    this.#message = dim("loading…");
    this.#render();
    void this.#start();
    return (await ended) === "logout" ? "logout" : undefined;
  }

  /** What run() starts with the screen up: the list, and what follows the network from then on. */
  async #start(): Promise<void> {
    await this.#loadList();
    void this.#lookBridges();
    if (this.#startBlocked && !this.#blockedTold) this.#saysBlocked(this.#startBlocked);
    this.#refreshUsage();
    setInterval(() => this.#refreshUsage(), 3 * 60_000).unref(); // also after each connect and disconnect
    this.#refreshNet();
    // A network switch changes the public IP too; the network is cheap to poll. The
    // LAN address catches switches the name can't show (when macOS hides it).
    let lan = lanIp();
    let had = true; // a network, at the last look
    let serversWhere: string | undefined; // the network the servers were looked at on: its name and this computer's address on it
    setInterval(() => {
      void network().then((n) => {
        const was = lan;
        lan = lanIp();
        // another network: Fox Knocks Hub comes out at its nearest place, maybe another, so where it did is put away (and
        // asked again with the IP, if it's in use)
        if (this.#net !== undefined && (n !== this.#net || lan !== was)) (this.#hubExit = null), this.#refreshNet();
        // another network blocks other servers, or none: what was heard of them was the last one's
        const where = `${n} ${lan}`;
        if (serversWhere !== undefined && where !== serversWhere) this.#servers.forget(), this.#look(), void this.#lookBridges(); // a bridge that didn't answer there may here
        serversWhere = where;
        // gone while connected: a look says whether the internet is too; back while waiting: a look at once
        const has = n !== null || lan !== null;
        if (has && !had) this.#netWatch?.now();
        else if (!has && had && this.#active && !this.#lost) void reach().then((r) => r && r !== "online" && this.#lose(r));
        had = has;
      });
    }, 5000).unref();
    void checkUpdate(this.#updateWays()).then(() => this.#render()); // show the update notice once npm answers (by another way if not directly)
    this.#render();
  }

  /** The server list into Locations; failing, why: blocked here (no relay set), the popup with a bridge's setup. */
  async #loadList(): Promise<void> {
    try {
      this.#setList(order(await fetchServerList()));
      this.#look(); // which answer here, for the table to say
      if (this.#loading || this.#listOffline) this.#message = "";
      this.#listOffline = false;
      this.#followNet();
    } catch (err) {
      this.#setList([]);
      const blocked = this.#saysBlocked(err);
      this.#message = existsSync("/sys/class/net/foxhole0")
        ? red("offline: a killed global session's routes are still on — quit and run  foxhole restore")
        : red(`server list failed: ${(err as Error).message}`) + this.#relayHint();
      const way = blocked ? this.#bridgeAct() : null;
      if (way) this.#say(this.#message, way); // n: a bridge's setup, once the popup's closed (or with none: signed out)
      // for want of the internet: said so, and loaded once it's back
      const failed = this.#message;
      if (!blocked)
        void reach().then((r) => {
          if (!r || r === "online" || this.#list.length) return;
          this.#listOffline = true;
          if (this.#message === failed) this.#message = yellow(r === "cut" ? "international internet looks cut off: the locations load once it's back" : "no internet: the locations load once you're back online");
          this.#followNet();
          this.#render();
        });
    }
    this.#loading = false;
  }

  /**
   * Which locations answer on this network (servercheck.ts look), unless that's been done lately (`force`: now). Signed
   * out, Firefox VPN's are held back for a sign-in, and none of a bridge's requests are spent on them: Fox Knocks Hub's
   * proxies through the bridge alone (#looked).
   */
  #look(force = false): void {
    const at = this.#looked();
    if (at) void this.#servers.look(at, force);
  }

  /** What a look is at: Firefox VPN's locations; signed out, Fox Knocks Hub's proxies through the bridge (hubAlone); null: nothing. */
  #looked(): Country[] | null {
    if (!this.#guest) return this.#list;
    const hub = hubAlone();
    return hub.servers.length ? [hub] : null;
  }

  /**
   * One of the user's bridges or relays counted (usage.ts): Settings' counts drawn again, every few seconds at most; or
   * running low (a word, once a day) or found spent (a word, and what's used now). As the window's (controller.js #usageSaid).
   */
  #usageSaid({ key, kind }: { key: string; kind: "count" | "near" | "spent" }): void {
    if (kind === "count") {
      // Settings' counts, while it's open: drawn every few seconds at most, the last of a burst too
      if (!this.#settingsOpen || this.#usageTimer) return;
      const wait = Math.max(0, this.#usageAt + 5_000 - Date.now());
      this.#usageTimer = setTimeout(() => ((this.#usageTimer = null), (this.#usageAt = Date.now()), this.#render()), wait);
      this.#usageTimer.unref();
      return;
    }
    const bridge = key.startsWith("cf:");
    const name = key.slice(3);
    const mine = bridge ? bridgesOf(this.#settings).map((l) => bridgeWay(l).slice(3)) : relaysOf(this.#settings).map((r) => r.deploymentId);
    if (!mine.includes(name)) return this.#render(); // a check's, of one not kept
    // the status line's short (the window's words in full go in the log): a bridge by its Worker and account, a relay by its ID's ends
    const short = bridge ? name.replace(/\.workers\.dev$/, "") : shortId(name);
    if (kind === "near") {
      const more = mine.some((m) => m !== name && !spentUntil(key.slice(0, 3) + m)); // another to go on with
      const n = num(used(key));
      log(
        bridge
          ? more ? `Your bridge ${name} has carried ${n} of its Cloudflare account's 100,000 requests today, from this device. Once they're spent, Foxhole goes on with your next bridge.`
            : `Your bridge ${name} has carried ${n} of its Cloudflare account's 100,000 requests today, from this device. Add another, on another Cloudflare account, in Settings → Bridge.`
          : more ? `Your relay ${shortId(name)} has made ${n} of its Google account's 20,000 fetches today, from this device. Once they're used up, Foxhole goes on with your next relay.`
            : `Your relay ${shortId(name)} has made ${n} of its Google account's 20,000 fetches today, from this device. Add another, on another Google account, in Settings → Relay.`,
      );
      return this.#say(
        yellow(bridge ? `bridge ${short}: ${n} of 100,000 today` : `relay ${short}: ${n} of 20,000 today`)
          + dim(more ? " · then your next" : ` · add another: Settings → ${bridge ? "Bridge" : "Relay"}`),
      );
    }
    // spent: the next that isn't, if there's one (the first kept that isn't spent, as bridgeFor and withSpares pick)
    const keys = bridge ? bridgesOf(this.#settings).map((l) => bridgeWay(l)) : relaysOf(this.#settings).map((r) => relayWay({ url: relayUrl(r.deploymentId) }));
    const left = keys.find((k) => k !== key && !spentUntil(k))?.slice(3) ?? null;
    const nextShort = left && (bridge ? left.replace(/\.workers\.dev$/, "") : shortId(left));
    log(`${bridge ? "bridge" : "relay"}: ${name}'s day is spent${left ? `: on through ${left}` : ", and no other is left"}`);
    const out = bridgeOut(key);
    if (out) notify(out.title, out.body); // a bridge's: a notification too, as the terminal may be behind other windows
    this.#say(
      left
        ? yellow(bridge ? `bridge ${short} is spent for today · on through ${nextShort}` : `relay ${short} is used up for today · on through ${nextShort}`)
        : red(
            bridge
              ? `${mine.length > 1 ? "your bridges are" : `bridge ${short} is`} spent for today · back after midnight UTC (03:30 in Tehran)`
              : `${mine.length > 1 ? "your relays are" : `relay ${short} is`} used up for today · back within 24 hours`,
          ),
    );
  }

  // ── No internet: Enter waits for it (the popup says so), a connection that lost it carries on once it's back ──────

  /** Looks at the network every few seconds while something waits for it: a connect, a connection that lost it, the list. */
  #followNet(): void {
    const want = !!this.#offline || !!this.#lost || this.#listOffline;
    if (want && !this.#netWatch) this.#netWatch = watchReach((r) => this.#seen(r));
    else if (!want && this.#netWatch) {
      this.#netWatch.stop();
      this.#netWatch = null;
    }
  }

  /** What a look at the network found (proxy.ts reach; null: it can't be told, in global mode): what waited for the internet goes on once it's back. */
  #seen(r: Reach | null): void {
    if (!this.#active) this.#internet.saw(r);
    const back = r === "online" || (r === null && !this.#globalDown);
    if (back && this.#listOffline) {
      this.#listOffline = false;
      void this.#loadList().then(() => this.#render());
    }
    if (this.#lost) {
      if (!this.#active) this.#lost = null;
      else if (back) this.#back();
      else if (r && r !== this.#lost) this.#lose(r);
    }
    if (this.#offline) {
      if (back) void this.#goOnline();
      else if (r && r !== this.#offline.why) (this.#offline.why = r), this.#render();
    }
    this.#followNet();
  }

  /** The internet came or went while off: the IP's looked at again too (gui/controller.js #internetSaid). */
  #internetSaid(): void {
    const r = this.#internet.is;
    if (r === "online" ? this.#ip === null : r && this.#ip) this.#refreshNet();
    this.#render();
  }

  /** Before Enter's connect while off (part of it: busy, and stopped as it is): whether the internet's there (or can't be told). If not, the popup says so (#offlinePopup). */
  async #online(country: Country, signal: AbortSignal): Promise<boolean> {
    if (this.#skipLook) return !(this.#skipLook = false);
    this.#message = dim(country === RELAY_ROW ? "connecting through your relay…" : `connecting to ${countryName(country.code, country.name)}…`);
    this.#render();
    const r = await unlessStopped(signal, reach());
    if (!r || r === "online") return true;
    this.#reports.connectFailed(wayTo(country), "no_internet");
    this.#wait(country, r);
    return false;
  }

  /** No internet (`why`): the popup says so, and it connects to `country` once it's back (#goOnline). */
  #wait(country: Country, why: Exclude<Reach, "online">): void {
    this.#offline = { country, why, tries: 0, checking: false };
    this.#message = "";
    this.#internet.saw(why);
    this.#followNet();
    this.#render();
  }

  /** The internet's back, or Connect anyway: the connect that waited goes on (without another look), to the location it was for. */
  async #goOnline(): Promise<void> {
    if (this.#busy || !this.#offline) return; // something's under way: at the next look
    const { country } = this.#offline;
    this.#offline = null;
    this.#followNet();
    if (!this.#list.length && country !== RELAY_ROW) await this.#loadList(); // the start found no internet: the locations come now
    const i = this.#countries.findIndex((c) => c.code === country.code);
    if (i < 0 || this.#busy) return this.#render();
    this.#sel = i;
    this.#selTop = false;
    this.#skipLook = true;
    await this.#connectInMode();
  }

  /**
   * The popup's keys: Enter tries again at once, c connects anyway (a network the look gets wrong), r goes through Relay
   * & Bridge instead (or its setup), l shows the logs over it (it waits on), esc cancels.
   */
  #offlineKey(key: readline.Key): void {
    const o = this.#offline!;
    if (key.name === "escape") (this.#offline = null), this.#followNet();
    else if (key.name === "l") return this.#seeLogs();
    else if (key.name === "c") return void this.#goOnline();
    else if (key.name === "return" && !o.checking) {
      o.checking = true;
      void reach().then((r) => {
        o.checking = false;
        if (this.#offline !== o) return;
        if (!r || r === "online") return void this.#goOnline();
        o.why = r;
        o.tries++;
        this.#render();
      });
    }
    this.#render();
  }

  /** Connected, but the internet's gone (`why`: "offline", or "cut": abroad's cut off): the status says so till it's back (#back). */
  #lose(why: Exclude<Reach, "online">): void {
    if (!this.#active || this.#lost === why) return;
    if (!this.#lost) this.#reports.trouble("no_internet");
    this.#lost = why;
    this.#message = yellow(why === "cut" ? "international internet looks cut off · foxhole reconnects by itself once it's back" : "offline · foxhole reconnects by itself once you're back online");
    this.#followNet();
    this.#render();
  }

  /** The internet's back while connected: a new pass if one's due, the IP and data left looked at again, and it's said. */
  #back(): void {
    if (!this.#lost) return;
    this.#lost = null;
    this.#followNet();
    if (!this.#active) return this.#render();
    const relay = this.#relayOn();
    if (!relay && !this.#conn.server?.hub) void this.#conn.currentPass().catch(() => {}); // before the first page needs it (a hub proxy needs none)
    const c = this.#global ? this.#globalCountry : this.#active;
    this.#message = relay ? purple("back online · connected through your relay again") : green(`back online · connected to ${c ? countryName(c.code, c.name) : "the VPN"} again`);
    this.#refreshNet();
    this.#refreshUsage();
    this.#render();
  }

  /** Re-reads the network and the public IP: the VPN exit's when connected, else the real one. */
  #refreshNet(): void {
    if (this.#settings.smartDns) void this.#followSmartDns(); // to the network's new address
    const seq = ++this.#netSeq;
    this.#internet.now();
    const country = this.#global ? this.#globalCountry : this.#active;
    // Proxy mode: ask through the proxy. Global mode tunnels the direct check already.
    const proxy = this.#proxy && this.#active && !this.#global
      ? { host: dialHost(this.#host), port: this.#proxy.port }
      : undefined;
    this.#ip = undefined;
    void network().then((n) => {
      if (seq !== this.#netSeq) return;
      const joined = this.#net !== undefined && n !== this.#net; // not the first look, at the start
      this.#net = n;
      this.#render();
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
      const code = hub && (exit?.country ?? this.#conn.server?.hub?.country);
      if (code) {
        if (this.#hubExit?.code !== code || !this.#hubExit.now) log(`Fox Knocks Hub comes out in ${code}${exit?.country ? "" : " (the hub proxy's own country: Cloudflare's trace didn't say)"}`);
        this.#hubExit = { code, now: true };
      }
      this.#ipNote = country === RELAY_ROW
        ? (this.#conn.relayWorker ? "Cloudflare's · through your Worker" : "Google's · sites can still see yours")
        : country ? `VPN · ${flagged(country.code, countryName(country.code, country.name))}` : "not via Foxhole";
      this.#render();
    });
  }

  /**
   * Where "Fox Knocks Hub" came out (#hubExit), after its name, as the window has it: ": 🇳🇱 Netherlands, for now!"
   * while it's connected, else " · last time 🇳🇱 Netherlands" (`now`: only the first, as while connected); "" where
   * it isn't known.
   */
  #hubExitText(now = false, room = Infinity): string {
    const exit = this.#hubExit;
    if (!exit || (now && !exit.now)) return "";
    const place = flagged(exit.code, countryName(exit.code, this.#list.find((c) => c.code === exit.code)?.name ?? exit.code));
    const said = exit.now ? [`: ${place}, for now!`, `: ${place}`] : [` · last time ${place}`, ` · ${place}`];
    return said.find((t) => vw(t) <= room) ?? "";
  }

  /** Re-reads the data used, quietly: a failed check keeps what's shown. None while signed out: there's no account's. */
  #refreshUsage(): void {
    if (this.#guest) return;
    this.#conn.refreshUsage().then(() => (this.#checkLow(), this.#render()), (err) => !this.#blockedTold && this.#saysBlocked(err) && this.#render());
  }

  // ── Accounts (accounts.ts) ───────────────────────────────────────────────────────────────

  get #email(): string | null {
    const a = this.#accounts;
    return a.current === FIREFOX ? this.#firefoxEmail : (a.own.find((x) => x.uid === a.current)?.email ?? null);
  }

  #ids(): string[] {
    return [...(this.#accounts.firefox ? [FIREFOX] : []), ...this.#accounts.own.map((x) => x.uid)];
  }

  #emailOf(id: string): string {
    return id === FIREFOX ? (this.#firefoxEmail ?? "Firefox's account") : (this.#accounts.own.find((x) => x.uid === id)?.email ?? "");
  }

  #saveAccounts(next: Accounts): void {
    this.#accounts = next;
    try {
      saveAccounts(next);
    } catch (err) {
      this.#acctNote = red(`couldn't save the accounts: ${(err as Error).message}`);
    }
  }

  /**
   * Uses another account from now on (the next start too); connected, it disconnects first (but from Relay,
   * signing in while signed out: it needs no account). Signed out till now, Firefox VPN's locations are back, looked
   * at, and a connect that asked for the sign-in is made.
   */
  async #use(id: string): Promise<void> {
    const auth = authFor(this.#accounts, id);
    if (!auth) {
      this.#acctNote = red(id === FIREFOX ? "Firefox isn't signed in (or can't be read): sign in to Firefox, then try again." : "That account isn't there anymore.");
      return;
    }
    if (this.#busy) return void (this.#acctNote = yellow("wait for it to connect (or disconnect), then switch"));
    const guest = !!this.#guest;
    if (!guest || this.#active !== RELAY_ROW) await this.#disconnect();
    this.#saveAccounts({ ...this.#accounts, current: id });
    this.#conn.setAuth(auth);
    this.#lowOpen = false;
    this.#acctNote = "";
    this.#message = green(`using ${this.#emailOf(id)}`);
    if (guest) {
      this.#guest = null;
      this.#setList(this.#list); // Firefox VPN's locations, with "Fastest here", back
      this.#look();
      if (!this.#list.length && !this.#loading) void this.#loadList().then(() => this.#render());
    }
    this.#refreshUsage();
    this.#render();
    const after = this.#afterSignIn;
    this.#afterSignIn = null;
    const to = after && this.#countries.find((c) => c.code === after);
    if (guest && to) void this.#connect(to);
  }

  /** Signs an account out of foxhole (Firefox's: foxhole stops reading it); the last one gone, cli.ts asks how to sign in, or with Relay kept, it's signed out here. */
  #remove(id: string): void {
    const own = this.#accounts.own.find((x) => x.uid === id);
    if (own) void signOut(own);
    if (id === FIREFOX) forgetToken();
    const was = this.#accounts.current;
    this.#saveAccounts(without(this.#accounts, id));
    this.#others.delete(id);
    this.#acctSel = Math.min(this.#acctSel, this.#acctRows() - 1);
    if (id !== was) return;
    const next = this.#accounts.current;
    if (next && authFor(this.#accounts, next)) return void this.#use(next);
    if (!this.#waysKept()) return void this.#quit("logout");
    void this.#signedOut("choose");
  }

  /** Any bridge or relay kept, whatever Relay's switch: Foxhole can go on without an account (Fox Knocks Hub through the bridge, Relay). */
  #waysKept(): boolean {
    return bridgesOf(this.#settings).length > 0 || relaysOf(this.#settings).length > 0;
  }

  /**
   * Signed out (`stage`, #guest): Firefox VPN's locations held back for a sign-in, Fox Knocks Hub (through the bridge)
   * and Relay the locations (a connection through Relay carries on), as the window's. Connected to Firefox VPN, it disconnects first.
   */
  async #signedOut(stage: "choose" | "expired"): Promise<void> {
    if (this.#active && this.#active !== RELAY_ROW) await this.#disconnect();
    if (stage === "choose") this.#conn.setAuth(NO_ACCOUNT);
    this.#guest = stage;
    this.#setList(this.#list);
    this.#lowOpen = false;
    this.#message = stage === "choose" ? dim("signed out · Fox Knocks Hub needs no account") : this.#message;
    this.#render();
  }

  /**
   * A connect to one of Firefox VPN's locations while signed out: Accounts opens to sign in (the window's sign-in screen
   * comes up), and once signed in, this connect's made, unless Accounts is closed first. Fox Knocks Hub needs none.
   */
  #askSignIn(country: Country): void {
    this.#afterSignIn = country.code;
    log("connect: Firefox VPN's locations need a Mozilla account — Accounts is open to sign in; Fox Knocks Hub needs none");
    this.#openAccounts();
    const firefox = this.#guest === "expired" && this.#accounts.current === FIREFOX;
    this.#acctNote = wrap(
      firefox ? `Firefox's sign-in${this.#email ? ` to ${this.#email}` : ""} has ended: sign in to Firefox again (its Sync settings), and foxhole goes on by itself. Fox Knocks Hub needs none.`
      : this.#guest === "expired" ? `The sign-in to ${this.#email ?? "your account"} has ended: sign in to it again for Firefox VPN's locations (Sign in to a Mozilla account). Fox Knocks Hub needs none.`
      : "Firefox VPN's locations need a Mozilla account: sign in to one here. Fox Knocks Hub needs none.",
      58,
    ).map(yellow).join("\n");
    this.#acctSel = firefox ? Math.max(0, this.#ids().indexOf(FIREFOX)) : this.#ids().length; // on Firefox's, or the first way to add one
    this.#render();
  }

  /** The data left of the accounts not in use, as the popup opens. */
  #refreshOthers(): void {
    for (const id of this.#ids()) {
      if (id === this.#accounts.current) continue;
      const auth = authFor(this.#accounts, id);
      if (!auth) {
        this.#others.set(id, { usage: null, error: "signed out" });
        continue;
      }
      void auth
        .getAccessToken(AbortSignal.timeout(15_000))
        .then((token) => fetchUsage(token, AbortSignal.timeout(15_000)))
        .then(
          (usage) => this.#others.set(id, { usage, error: null }),
          (err) => this.#others.set(id, { usage: this.#others.get(id)?.usage ?? null, error: (err as { errno?: number }).errno === 110 ? "signed out" : "couldn't check" }),
        )
        .then(() => this.#render());
    }
  }

  #openAccounts(): void {
    this.#acctOpen = true;
    this.#accounts = { ...loadAccounts(), current: this.#accounts.current }; // those added in the desktop app meanwhile, too
    this.#acctNote = "";
    this.#removeAsk = null;
    this.#acctSel = Math.max(0, this.#ids().indexOf(this.#accounts.current ?? ""));
    this.#refreshOthers();
    this.#render();
  }

  /** The account in use has less than LOW_DATA left: a popup offers another (once a month per account, unless put away). */
  #checkLow(): void {
    const u = this.#conn.usage;
    const id = this.#accounts.current;
    if (!id || !u || u.unlimited || u.remaining >= LOW_DATA) return;
    const month = u.reset?.toISOString() ?? "";
    if (this.#accounts.lowSeen[id] === month || this.#lowSeen === `${id} ${month}`) return;
    this.#lowSeen = `${id} ${month}`;
    this.#lowOpen = true;
  }

  /** Keystrokes while the low-data popup is open: Enter, the accounts; Esc, later (not again this month). */
  #lowKey(key: readline.Key): void {
    if (key.name === "return") return void ((this.#lowOpen = false), this.#openAccounts());
    if (key.name !== "escape") return;
    this.#lowOpen = false;
    const id = this.#accounts.current, u = this.#conn.usage;
    if (id && u) this.#saveAccounts({ ...this.#accounts, lowSeen: { ...this.#accounts.lowSeen, [id]: u.reset?.toISOString() ?? "" } });
    this.#render();
  }

  /** What's new in the update, newest first, with Enter to update; ↑↓ scroll it when it's taller than the window. */
  #notesPopup(width: number, frameHeight: number): string[] {
    const inner = Math.min(70, width - 6); // box border + padding (4) and the overlay's margin (2)
    const notes = this.#notes;
    const body = notes === undefined ? [dim("Getting what's new…")]
      : !notes?.some((n) => n.blocks.length) ? [dim("What's new is on the releases page:"), dim(`${REPO_URL}/releases`)]
      : notes.flatMap((n, i) => [
        ...(notes.length > 1 ? [...(i ? [""] : []), bold(n.version)] : []),
        ...n.blocks.flatMap((b) => noteLines(b, inner)),
      ]);
    // under the buttons: what Enter does; once it's been pressed, how far its download got, or why it didn't come
    const up = this.#updating;
    const below = up ? [] : this.#updateError ? wrap(this.#updateError, inner).slice(0, 2).map(red) : [dim(updateHint())];
    const room = Math.max(3, frameHeight - 9 - below.length); // the box's border, the blank lines, the buttons, what's below them, the margin
    this.#notesTop = Math.min(this.#notesTop, Math.max(0, body.length - room));
    const shown = body.slice(this.#notesTop, this.#notesTop + room);
    const more = body.length > room ? dim(`  ↑↓ ${this.#notesTop + shown.length} of ${body.length} lines`) : "";
    return box(
      [
        "",
        ...shown,
        "",
        // till anything's come by the way it's trying (the bridge asked, Firefox VPN opened), it's starting (the window's words)
        up
          ? `${yellow(up.waiting && !up.progress ? `Starting download${up.way ? ` ${wayName(up.way)}` : ""}…` : `Downloading ${up.progress}%${up.way ? ` ${wayName(up.way)}` : ""}…`)}   ${dim("[esc Cancel]")}${more}`
          : `${bold(green(this.#updateError ? "[⏎ Try again]" : "[⏎ Update and restart]"))}   ${this.#updateError ? `${dim("[L See logs]")}   ` : ""}${dim("[esc Not now]")}${more}`,
        ...below,
      ],
      { title: bold(green(`Foxhole ${latestVersion()} is out`)), width: inner },
    );
  }

  // ── Foxhole's news (news.ts): a new post said under the buttons, e reads it; all of them in a popup ────────────────

  /** The post there is to read, said under the buttons till it's read (the apps bring it up; a terminal says so, as it does of an update). */
  #postLine(width: number): string[] {
    const up = postUp(TERMINAL);
    const tail = " · press e to read";
    return up ? [[`news: ${fit(oneLine(up.title), width - 6 - tail.length)} · press `, under("e"), " to read"].map(yellow).join("")] : [];
  }

  /** Settings' News row: how many posts there are, and how many of them not read here. */
  #newsValue(): string {
    const all = postList(TERMINAL);
    const fresh = all.filter((p) => p.fresh).length;
    return all.length ? `${all.length} ${all.length === 1 ? "post" : "posts"}${fresh ? yellow(` · ${fresh} new`) : ""}${dim("  ⏎ or e")}` : dim("none yet");
  }

  /** e, or Settings' row: every post; `told` (e): the one the line under the buttons tells of at once, if there's one. */
  #openNews(told: boolean): void {
    const up = told ? postUp(TERMINAL) : null;
    this.#reports.did("opened", ["news"]);
    if (up) this.#post = { view: up, top: 0 };
    else [this.#newsOpen, this.#newsSel] = [true, 0];
    this.#render();
  }

  /**
   * A post's button that goes to a place in Foxhole (its foxhole://, news.ts PLACES; the window's goPlace), the post and
   * the News closed: a popup (s, t, b, m, l, e's), the locations (the screen itself), or Settings → Bridge's or Relay's
   * Manage (#goSetUp), and with "/setup" its setup step by step over Manage, where what it keeps shows as it's done.
   */
  #goPlace(place: string): void {
    this.#newsOpen = false;
    switch (place) {
      case "settings": return this.#openSettings();
      case "split": return this.#openSplit();
      case "shield": return this.#openShield();
      case "data": return this.#openData();
      case "logs": return this.#seeLogs();
      case "news": return this.#openNews(false);
      case "bridge":
      case "relay":
        return this.#goSetUp(place);
      case "bridge/setup":
        this.#goSetUp("bridge");
        return this.#openBridgeWizard();
      case "relay/setup":
        this.#goSetUp("relay");
        return this.#openRelayWizard(this.#relayToUpdate());
    }
    this.#render();
  }

  /** Keystrokes in the News popup: its list, or over it the post being read (enter: its button's site or place, if it has one). */
  #newsKey(key: readline.Key): void {
    const p = this.#post;
    if (p) {
      if (key.name === "up" || key.name === "k") p.top = Math.max(0, p.top - 1);
      else if (key.name === "down" || key.name === "j") p.top++; // #postPopup keeps it in range
      else if (key.name === "return" || key.name === "escape" || key.name === "e") {
        if (key.name === "return" && p.view.url?.startsWith("https://")) openUrl(p.view.url);
        postSeen(p.view.id, TERMINAL); // read: closed, or its button pressed. It isn't told of again
        this.#post = null;
        if (key.name === "return" && p.view.place) return this.#goPlace(p.view.place);
      }
      return this.#render();
    }
    const posts = postList(TERMINAL);
    if (key.name === "escape" || key.name === "e") this.#newsOpen = false;
    else if (!posts.length) return;
    else if (key.name === "up" || key.name === "k") this.#newsSel = (Math.min(this.#newsSel, posts.length - 1) - 1 + posts.length) % posts.length;
    else if (key.name === "down" || key.name === "j") this.#newsSel = (this.#newsSel + 1) % posts.length;
    else if (key.name === "return") this.#post = { view: posts[Math.min(this.#newsSel, posts.length - 1)], top: 0 };
    this.#render();
  }

  /** Every post, the newest first: its day, its title, and "new" till it's read here. */
  #newsPopup(frameHeight: number): string[] {
    const posts = postList(TERMINAL);
    this.#newsSel = Math.min(this.#newsSel, Math.max(0, posts.length - 1));
    const { start, slice } = window(this.#newsSel, posts.length, Math.max(3, frameHeight - 8));
    const rows = slice.map((i) => {
      const here = i === this.#newsSel;
      const title = fit(oneLine(posts[i].title), 62 - 2 - 14 - (posts[i].fresh ? 5 : 0));
      return `${here ? cyan("❯") : " "} ${dim(postDay(posts[i].date).padEnd(12))}  ${here ? bold(title) : title}${posts[i].fresh ? yellow("  new") : ""}`;
    });
    const range = posts.length > slice.length ? dim(`  ${start + 1}–${start + slice.length} of ${posts.length}`) : "";
    return box(
      ["", ...(posts.length ? rows : [dim("None yet: what's new around Foxhole comes here.")]), "", dim(posts.length ? "↑↓ select · enter read · esc close" : "esc close") + range],
      { title: bold(cyan(emoji("📣 ") + "News")), width: 62 },
    );
  }

  /** A post: its title, its words (↑↓ scroll them when they're taller than the window), its own buttons, and where its button goes. */
  #postPopup(width: number, frameHeight: number): string[] {
    const p = this.#post!;
    const v = p.view;
    const inner = Math.min(70, width - 6); // box border + padding (4) and the overlay's margin (2)
    const title = noteLines({ kind: "p", depth: 0, spans: [{ text: oneLine(v.title), b: true }] }, inner);
    const body = postLines(v, inner);
    // its buttons: its own words on them, side by side if they fit; under them, the address enter opens, or where in Foxhole it goes
    const close = `[esc ${oneLine(v.close ?? (v.submit ? "Not now" : "Close"))}]`;
    const both = v.submit ? [bold(green(fit(`[⏎ ${oneLine(v.submit)}]`, inner))), dim(fit(close, inner))] : [bold(fit(close, inner))];
    const buttons = vw(both.join("   ")) <= inner ? [both.join("   ")] : both;
    const below = v.url ? [linked(v.url, dim(fit(oneLine(v.url), inner)))] : v.place ? [dim(fit(`⏎ ${PLACE_SAID[v.place] ?? "goes to a place in Foxhole"}`, inner))] : [];
    const room = Math.max(3, frameHeight - 8 - title.length - buttons.length - below.length); // the box's border, its empty lines, the scroll's line, the margin
    p.top = Math.min(p.top, Math.max(0, body.length - room));
    const shown = body.slice(p.top, p.top + room);
    const more = body.length > room ? dim(`↑↓ ${p.top + shown.length} of ${body.length} lines`) : "";
    return box(
      ["", ...title, "", ...shown, more, ...buttons, ...below],
      { title: bold(cyan(emoji("📣 ") + "News")), right: dim(postDay(v.date)), width: inner },
    );
  }

  #lowPopup(): string[] {
    const u = this.#conn.usage;
    return box(
      ["", `${bold(this.#email ?? "This account")} has ${yellow(u ? gb(u.remaining) : "little")} left this month.`, "Switch to another account, or add one, to carry on.", "", dim("enter accounts · esc later")],
      { title: bold(yellow("Data is running low")), width: 62 },
    );
  }

  /** Keystrokes while the Accounts popup is open. */
  #acctKey(key: readline.Key): void {
    if (this.#signingIn) return void (key.name === "escape" && this.#signingIn.abort());
    if (this.#deviceIn) return void (key.name === "escape" && (this.#deviceClose(), this.#render()));
    const ids = this.#ids();
    if (key.name !== "x" && key.name !== "delete" && key.name !== "backspace") {
      this.#removeAsk = null; // a sign-out asked for goes with any other key
      this.#acctNote = "";
    }
    switch (key.name) {
      case "escape":
      case "a":
      case "o":
        this.#acctOpen = false;
        this.#afterSignIn = null; // closed without signing in: the connect it held isn't made (the window's hideSignIn)
        break;
      case "up":
      case "k":
        this.#acctSel = (this.#acctSel - 1 + this.#acctRows()) % this.#acctRows();
        this.#removeAsk = null;
        break;
      case "down":
      case "j":
        this.#acctSel = (this.#acctSel + 1) % this.#acctRows();
        this.#removeAsk = null;
        break;
      case "return": {
        // after the accounts, the ways to add one (#acctAdds)
        const add = this.#acctSel >= ids.length ? this.#acctAdds()[this.#acctSel - ids.length] : null;
        if (add === "window") return void this.#windowSignIn();
        if (add === "device") return this.#deviceOpen();
        if (add === "firefox") {
          if (!authFor(withFirefox(this.#accounts), FIREFOX)) return void ((this.#acctNote = red("Firefox isn't signed in (or can't be read): sign in to Firefox, then try again.")), this.#render());
          const ff = findAccount()?.email?.toLowerCase();
          const twin = this.#accounts.own.find((x) => !!ff && x.email.toLowerCase() === ff);
          if (twin) return void ((this.#acctNote = yellow(`You're already signed in with ${twin.email}, so it isn't added again.`)), this.#render());
          this.#saveAccounts(withFirefox(this.#accounts));
          void this.#use(FIREFOX);
          this.#acctSel = 0;
        } else if (this.#guest === "expired" && ids[this.#acctSel] === this.#accounts.current && ids[this.#acctSel] !== FIREFOX) {
          return void this.#windowSignIn(); // its sign-in ended: signed in to again (the window's "Sign in again"), in its place
        } else if (this.#guest === "expired" && ids[this.#acctSel] === FIREFOX && this.#accounts.current === FIREFOX && this.#firefoxNow() === this.#firefoxDead) {
          // Firefox's ended, and Firefox hasn't a new one yet: its Sync settings again, and the wait goes on
          this.#waitFirefox();
          return void ((this.#acctNote = yellow("Sign in to Firefox again (its Sync settings are open): foxhole goes on by itself.")), this.#render());
        } else if (ids[this.#acctSel] !== this.#accounts.current || this.#guest) void this.#use(ids[this.#acctSel]); // signed out: the one in use, again (Firefox's read anew)
        break;
      }
      case "x":
      case "delete":
      case "backspace": {
        const id = ids[this.#acctSel];
        if (!id) break;
        if (this.#removeAsk === id) {
          this.#removeAsk = null;
          this.#remove(id);
        } else {
          this.#removeAsk = id;
          this.#acctNote = yellow(id === FIREFOX ? "press x again to stop using Firefox's sign-in (Firefox stays signed in)" : `press x again to sign out of ${this.#emailOf(id)}`);
          return this.#render();
        }
      }
    }
    this.#render();
  }

  /** The ways to add an account, after the accounts in the popup: Foxhole's own sign-in, Firefox's till it's on the list, another device's. */
  #acctAdds(): ("window" | "firefox" | "device")[] {
    return ["window", ...(this.#accounts.firefox ? [] : (["firefox"] as const)), "device"];
  }

  /** The Accounts popup's rows: the accounts, then the ways to add one. */
  #acctRows(): number {
    return this.#ids().length + this.#acctAdds().length;
  }

  /** Foxhole's own sign-in: in a window of its own, the desktop app's or a Firefox of its own (fxalogin.ts), through the VPN while connected. */
  async #windowSignIn(): Promise<void> {
    const stop = (this.#signingIn = new AbortController());
    this.#acctNote = dim(desktopApp() ? "Sign in on Mozilla's page, in the window that opened…" : "In the Firefox window that opened: Sign in (no Sync)…");
    this.#render();
    // Proxy mode: the page loads through the proxy. Global mode tunnels it already.
    const proxy = this.#proxy && this.#active && !this.#global ? `http://${dialHost(this.#host)}:${this.#proxy.port}` : undefined;
    try {
      const s = await signInWindow(stop.signal, proxy);
      this.#acctNote = "";
      if (s) this.#fxaDone(s);
    } catch (err) {
      this.#acctNote = wrap((err as Error).message, 58).map(red).join("\n");
    } finally {
      this.#signingIn = null;
      this.#render();
    }
  }

  /** Signed in: added and in use, unless it's on the list already (as in the desktop app's signedIn). */
  #fxaDone({ uid, email, sessionToken }: FxaLogin): void {
    const same = (a?: string | null) => !!a && a.toLowerCase() === email.toLowerCase();
    const twin = this.#accounts.own.find((x) => x.uid === uid || same(x.email));
    // one whose sign-in has ended (the one in use's, signed out here: #guest "expired") is signed in to again, in its place
    const ended = !!twin && (this.#others.get(twin.uid)?.error === "signed out" || (twin.uid === this.#accounts.current && this.#guest === "expired"));
    if ((twin && !ended) || (!twin && this.#accounts.firefox && same(this.#firefoxEmail))) {
      void signOut({ sessionToken }); // the new session isn't kept
      this.#acctNote = wrap(`You're already signed in with ${email}${twin ? "" : " (Firefox's sign-in)"}, so it isn't added again.`, 58).map(yellow).join("\n");
      return;
    }
    this.#saveAccounts(withOwn(this.#accounts, { uid, email, sessionToken }));
    this.#others.delete(uid);
    this.#acctSel = this.#ids().indexOf(uid);
    void this.#use(uid).then(() => ((this.#acctNote = wrap(`✓ Signed in with ${email}, and it's the account in use now.`, 58).map(green).join("\n")), this.#render()));
  }

  /**
   * Accounts' "Sign in from another device" (devicelogin.ts): this computer waits as a TV does (tvpair.ts), its code
   * and QR code in a popup (#devicePopup), till a sign-in comes or esc. A phone, computer or TV where Foxhole is signed
   * in sends it, from its Settings → Sign in a TV or phone.
   */
  #deviceOpen(): void {
    const d: DeviceIn = { wait: Promise.resolve(null), handle: null, error: "", fw: null, note: [] };
    d.wait = waitForSignIn({
      name: deviceName(),
      host: () => lanIp(),
      accept: (got, from) => this.#deviceTake(d, got, from),
      changed: () => this.#render(), // a new code
    }).then(
      (h) => ((d.handle = h), this.#render(), h),
      (err) => ((d.error = waitProblem(err)), this.#render(), null),
    );
    void firewallHint(TV_PORT).then((fw) => ((d.fw = fw), this.#render()), () => {});
    this.#deviceIn = d;
    this.#render();
  }

  /** Puts it away: back to Accounts, and this computer waits no more (`now` false: once a sender has its answer). */
  #deviceClose(now = true): void {
    const d = this.#deviceIn;
    this.#deviceIn = null;
    const stop = () => void d?.wait.then((h) => h?.stop());
    if (now) stop();
    else setTimeout(stop);
  }

  /** Resolves once nothing's connecting or disconnecting here; a sender isn't kept waiting long for it. */
  async #idle(): Promise<void> {
    for (let i = 0; this.#busy && i < 100; i++) await new Promise((r) => setTimeout(r, 100));
    if (this.#busy) throw new Refused("the other device is busy connecting: send it again in a moment", "this computer was busy connecting. Send it again in a moment.");
  }

  /**
   * What another device sent: its bridge and relay, saved (in place of those here, Relay's switch as it was there) and
   * in use at once; a sign-in, checked with Mozilla (through them where Mozilla's blocked), then added and in use. What's thrown, the sender is told. As
   * the desktop app's tvAccept (gui/controller.js): an account that's on the list already, its sign-in still good,
   * stays as it is (accounts.ts takeSent), and Accounts opens on it.
   */
  async #deviceTake(d: DeviceIn, { account, relay, relayOn, bridge, moreRelays, moreBridges }: { account: TvAccount | null } & TvWays, from: string): Promise<void> {
    const who = from || "another device";
    const off = !!relay && relayOn === false ? ", Relay switched off as it was there" : "";
    const came = relay || bridge ? wrap(`✓ Your ${bridge && relay ? "bridge and VPN relay" : relay ? "VPN relay" : "bridge"} came from ${who}${off}.`, 58).map(purple) : [];
    const gone = () => new Refused("the other device stopped waiting", "this computer had stopped waiting.");
    try {
      if (this.#deviceIn !== d) throw gone();
      await this.#idle();
      if (relay || bridge) {
        // Mozilla's reached through them at once, where it's blocked; the sender's others with each, in place of these
        await this.#changeSetting({ ...(bridge && bridgesPatch([bridge, ...moreBridges])), ...(relay && { ...relaysPatch([relay, ...moreRelays]), relayOn: relayOn ?? true }) });
        if ((relay && this.#settings.relay !== relay) || (bridge && this.#settings.bridge !== bridge))
          throw new Refused("couldn't save the bridge and relay", "the bridge and relay couldn't be saved on this computer."); // as the desktop app says it
        if (bridge) void this.#lookBridges();
        if (relay && relayEnabled(this.#settings)) void this.#testRelay("device", from || null); // first, whether it works: its popup, step by step
      }
      if (!account) return void ((d.note = [...came, dim("Still waiting for the sign-in…")]), this.#render());
      const took = await takeSent(this.#accounts, account);
      if (this.#deviceIn !== d) throw gone(); // esc while Mozilla was asked
      await this.#idle(); // a relay in use reconnects through the new one
      this.#saveAccounts(withSent(this.#accounts, took));
      if (took.replaced) void signOut(took.replaced); // the sign-in it replaces
      this.#others.delete(account.uid);
      await this.#use(account.uid);
      this.#deviceClose(false);
      this.#acctSel = Math.max(0, this.#ids().indexOf(account.uid));
      const along = bridge && relay ? ", with its bridge and VPN relay" : relay ? ", with its VPN relay" : bridge ? ", with its bridge" : "";
      this.#acctNote = wrap(`✓ Signed in with ${account.email}${from ? `, sent from ${from}` : ""}${along}: it's the account in use now.`, 58).map(green).join("\n");
      this.#render();
    } catch (err) {
      if (err instanceof AlreadySignedIn && this.#deviceIn === d) {
        // on the list all along: Accounts, on it (enter uses it)
        this.#deviceClose(false);
        this.#acctSel = Math.max(0, this.#ids().indexOf(err.id));
        this.#acctNote = [...came, ...wrap(`You're already signed in with ${err.email}${err.id === FIREFOX ? " (Firefox's sign-in)" : ""}, so it isn't added again.`, 58).map(yellow)].join("\n");
      } else d.note = [...came, ...wrap(`The sign-in from ${who} wasn't taken: ${err instanceof Refused ? err.here : (err as Error).message}`, 58).map(red)];
      this.#render();
      throw err;
    }
  }

  /** This computer's code and QR code for a sign-in from another device, in Accounts' place while it waits. */
  #devicePopup(width: number, frameHeight: number): string[] {
    const d = this.#deviceIn!;
    const w = d.handle?.waiting();
    const note = d.note.length ? ["", ...d.note] : [];
    // the room the frame leaves: the overlay's margin, the box's border, a blank line above, and one before the key under it
    const body = d.error
      ? wrap(d.error, 58).map(red)
      : w
        ? deviceLines(w, { width: Math.min(width - 6, 98), height: frameHeight - 7 - note.length, net: this.#net, fw: d.fw })
        : [dim("Getting a code…")];
    return box(["", ...body, ...note, "", dim(d.error ? "esc back" : "waiting for the sign-in · esc back")], { title: bold(cyan("Sign in from another device")), width: 62 });
  }

  #accountsPopup(): string[] {
    const ids = this.#ids();
    const rows = ids.map((id, i) => {
      const here = i === this.#acctSel;
      const current = id === this.#accounts.current;
      const o = this.#others.get(id);
      const u = current ? this.#conn.usage : o?.usage;
      const left = (current ? null : o?.error) ?? (!u ? "" : u.unlimited ? "unlimited" : `${gb(u.remaining)} left`);
      const email = this.#emailOf(id);
      const name = email.length > 30 ? email.slice(0, 29) + "…" : email;
      return `${here ? cyan("❯") : " "} ${current ? green("●") : dim("○")} ${here ? bold(name.padEnd(30)) : name.padEnd(30)} ${dim([left, id === FIREFOX ? "Firefox" : ""].filter(Boolean).join(" · "))}`;
    });
    const ff = this.#firefoxEmail;
    const pick = (i: number) => (this.#acctSel === i ? cyan("❯") : " ");
    const way = {
      window: "Sign in to a Mozilla account",
      firefox: `Use Firefox's sign-in${ff ? `, ${ff}` : ""}${process.platform === "darwin" ? dim(" (Full Disk Access)") : ""}`,
      device: "Sign in from another device",
    };
    const add = [
      ...this.#acctAdds().map((a, i) => `${pick(ids.length + i)} ${cyan("+")} ${way[a]}`),
      "",
      ...this.#acctNote.split("\n"),
      "",
      dim(this.#signingIn ? "esc stop waiting" : "↑↓ select · enter use / add · x sign out · esc close"),
    ];
    // signed out: what a sign-in brings, and that Fox Knocks Hub (through one's own bridge) goes on without one
    const lead = this.#guest === "choose"
      ? [yellow("Not signed in."), dim("Sign in for Firefox VPN's. Fox Knocks Hub needs none.")]
      : this.#guest === "expired" && this.#accounts.current === FIREFOX
        ? [yellow(`Firefox's sign-in${this.#email ? ` to ${this.#email}` : ""} has ended.`), dim("Sign in to Firefox again: foxhole goes on by itself.")]
      : this.#guest === "expired"
        ? [yellow(`The sign-in to ${this.#email ?? "the account in use"} has ended.`), dim("Enter on it signs in again, or add another.")]
        : [dim("The VPN uses the one in use (●), from now on too.")];
    return box(["", ...lead, "", ...rows, ...add], { title: bold(cyan("Accounts")), width: 62 });
  }

  #loop(): Promise<"update" | "logout" | undefined> {
    return new Promise((resolve) => {
      // stdin minus mouse reports: readline would split those into stray keypresses ("0", ";", "M"…).
      // SGR mouse report: ESC [ < button ; col ; row (M = press, m = release)
      // ponytail: assumes a report never straddles two reads, true for terminals in practice
      const input = new PassThrough();
      readline.emitKeypressEvents(input);
      // Esc alone is a key at once: readline waits half a second for the rest of a sequence, and takes the next key pressed
      // meanwhile as Alt with it, so the popup Esc was for stayed open. A sequence cut in two has 50 ms to come together.
      let esc: NodeJS.Timeout | undefined;
      let part = ""; // an answer of the terminal's that came cut in two: its first half (no key begins as one)
      const onData = (buf: Buffer) => {
        let typed = part + buf.toString();
        if (esc) clearTimeout(esc), (esc = undefined), (typed = ESC1 + typed);
        const said = answers(typed);
        part = said.part;
        typed = said.keys;
        this.#heard(said);
        if (typed === ESC1) return void (esc = setTimeout(() => ((esc = undefined), input.emit("keypress", undefined, { name: "escape", sequence: ESC1, ctrl: false, meta: false, shift: false })), 50));
        const rest = typed.replace(/\x1b\[<(\d+);(\d+);(\d+)([Mm])/g, (_, b: string, x: string, y: string, kind: string) => {
          // as a keypress, so it goes where a key would (and nowhere once quitting)
          if (kind === "M") this.#mouse(Number(b), Number(x) - 1, Number(y) - 1, (name) => input.emit("keypress", undefined, { name }));
          return "";
        }).replace(/\x1b\[([46]);(\d+);(\d+)t/g, (_, what: string, h: string, w: string) => {
          // CELL_QUERY's answers, in pixels: a cell (6), or the window (4) to divide by its cells
          const [cols, rows] = what === "6" ? [1, 1] : [process.stdout.columns || 80, process.stdout.rows || 24];
          cellSize(Math.floor(Number(w) / cols), Math.floor(Number(h) / rows));
          return "";
        });
        if (rest) input.write(rest);
      };
      process.stdin.on("data", onData);
      if (process.stdin.isTTY) process.stdin.setRawMode(true);
      process.stdin.resume();
      if (GRAPHICS === "sixel") process.stdout.write(CELL_QUERY); // the wizard's pictures need a cell's size in pixels
      this.#ask();
      const onResize = () => this.#render();
      process.stdout.on("resize", onResize);

      // Ctrl+C outside raw mode, a closed terminal or a kill: quit properly, so the
      // screen and mouse mode are restored and global mode puts the routes back.
      // SIGBREAK: Ctrl+Break on Windows.
      const signals = ["SIGINT", "SIGTERM", "SIGHUP", ...(process.platform === "win32" ? ["SIGBREAK"] as const : [])];
      const onSignal = () => void quit();
      for (const sig of signals) process.on(sig, onSignal);
      // A closed terminal ends stdin for every process reading it, signalled or not: its SIGHUP goes
      // to the terminal's first process only (after an update, the old version waiting behind this one).
      process.stdin.once("end", onSignal);

      let quitting = false;
      const quit = (this.#quit = async (action?: "update" | "logout", file?: string) => {
        // Once: a signal or the terminal's end can follow the first. The listeners stay, as without
        // any a late signal would kill the process midway through putting the routes back.
        if (quitting) return;
        quitting = true;
        this.#reports.ended(); // no crash
        input.removeListener("keypress", onKey); // keys now do nothing
        this.#updating?.stop.abort(); // an update's download under way: stopped, and its folder goes (downloadUpdate)
        if (this.#global) {
          // Stay on our screen with a popup until everything is closed: stdin is still read raw
          // and swallowed, so keys and clicks pressed meanwhile aren't echoed as ^[[<0;… junk.
          this.#restoring = true;
          this.#render();
          await this.#global.stop().catch(() => {});
        }
        await this.#gateway?.().catch(() => {});
        await this.#proxy?.close();
        this.#smartDns?.close();
        void this.#give?.server.then((server) => server?.close());
        this.#deviceClose();
        // an answer still on its way would land in the shell, as if typed there
        await Promise.race([this.#asked?.answered, new Promise((r) => setTimeout(r, 200))]);
        process.stdin.removeListener("data", onData);
        process.stdout.removeListener("resize", onResize);
        leaveScreen(); // the keys still raw: else Windows' console keeps the mouse's end from its terminal (run)
        try {
          if (process.stdin.isTTY) process.stdin.setRawMode(false);
        } catch {
          /* the terminal is gone */
        }
        process.stdin.pause();
        if (action === "update") {
          // runs npm in this terminal on the package downloaded (asks for sudo if needed), then the new version in its place
          if (runUpdate(file) === 0) restart();
          console.log(red(`\nNot updated (see above). To try again: ${UPDATE_COMMAND}`));
        }
        resolve(action);
      });

      const onKey = (s: string, key: readline.Key) => {
        if (!key) return;
        if (key.ctrl && key.name === "c") return void quit();
        if (this.#pwMode) return this.#pwKey(s, key);
        if (this.#logsOpen) {
          // the popup only copies and closes (back to a popup it was opened over: the offline one waits on); other keys
          // stay with it, so nothing happens behind it
          if (key.name === "escape" || key.name === "l") (this.#logsOpen = false), this.#render();
          else if (key.name === "c") void this.#copyLogs();
          return;
        }
        if (this.#wizard) return this.#wizardKeys(s, key);
        if (this.#relayTest?.open) return this.#relayTestKey(key);
        if (this.#blocked || this.#relayIntro) {
          if (key.name === "l" && this.#blocked) return this.#seeLogs(); // over it, closing back to it
          // blocked: a bridge (Enter), as the window's. What's Relay?: a bridge first, while there's none, and the relay (r),
          // for emergencies; with one kept, the relay (Enter)
          const bridge = key.name === "return" && (this.#blocked || !this.#bridgeKept());
          const relay = !this.#blocked && !bridge && (key.name === "return" || key.name === "r");
          if (bridge) this.#openBridgeWizard();
          else if (relay) this.#wizard = new RelayWizard(() => this.#render(), this.#understood);
          if (key.name === "return" || key.name === "escape" || relay) (this.#blocked = this.#relayIntro = false), this.#render();
          return;
        }
        if (this.#trustAsk) {
          if (key.name === "return") void this.#trust(true);
          if (key.name === "return" || key.name === "escape") (this.#trustAsk = false), this.#render();
          return;
        }
        if (this.#offline) return this.#offlineKey(key);
        if (this.#reportsAsk) {
          // y alone is a yes, as no key of the screen under it is; w: the page that says what's in them
          if (key.name === "w") return openUrl(PRIVACY_URL);
          if (key.name !== "y" && key.name !== "n" && key.name !== "escape") return;
          this.#reportsAsk = false;
          this.#reports.answer(key.name === "y");
          return this.#render();
        }
        if (this.#lowOpen) return this.#lowKey(key);
        if (this.#notesOpen) {
          if (key.name === "return") return void this.#startUpdate();
          if (key.name === "l" && this.#updateError && !this.#updating) return this.#seeLogs(); // why it didn't come: over it, closing back to it
          if (key.name === "escape" || key.name === "u") (this.#notesOpen = false), this.#updating?.stop.abort(); // and its download, if it's under way
          else if (key.name === "up" || key.name === "k") this.#notesTop = Math.max(0, this.#notesTop - 1);
          else if (key.name === "down" || key.name === "j") this.#notesTop++; // #notesPopup keeps it in range
          return this.#render();
        }
        if (this.#post || this.#newsOpen) return this.#newsKey(key);
        if (this.#acctOpen) return this.#acctKey(key);
        if (this.#settingsOpen) return this.#settingsKey(s, key);
        if (this.#splitOpen) return this.#splitKey(s, key);
        if (this.#shieldOpen) return this.#shieldKey(key);
        if (this.#dataOpen) return this.#dataKey(key);
        this.#look(); // someone's at the table: its servers looked at again, if not lately
        if (key.name === "q") return void quit();
        if (key.name === "l") return this.#seeLogs();
        // connecting: d or esc stops it (the window's orb is a Cancel meanwhile), a connection there was carrying on
        if (this.#connectRun && (key.name === "d" || key.name === "escape")) return void this.#cancelConnect();
        if (this.#busy) return;
        if (key.name === "s") return this.#openSettings();
        if (key.name === "b") return this.#openShield();
        if (key.name === "m") return this.#openData();
        if (key.name === "t") return this.#openSplit();
        switch (key.name) {
          case "up":
          case "k":
            if (!this.#countries.length) break; // still loading
            this.#sel = (this.#sel - 1 + this.#countries.length) % this.#countries.length;
            this.#selTop = false;
            break;
          case "down":
          case "j":
            if (!this.#countries.length) break;
            this.#sel = (this.#sel + 1) % this.#countries.length;
            this.#selTop = false;
            break;
          case "return":
            void this.#connectInMode();
            return;
          case "g":
            void this.#setMode();
            return;
          case "d":
            void this.#disconnect();
            return;
          case "r":
            // the relay, from anywhere in the list
            if (!this.#countries.includes(RELAY_ROW)) break;
            this.#sel = this.#countries.indexOf(RELAY_ROW);
            this.#selTop = false;
            void this.#connectInMode();
            return;
          case "c":
            // which locations answer on this network, looked at again now: from the start (servercheck.ts again), the
            // look under way stopped and what was heard put away. None while signed out: they're held back, and the
            // window and the phone have no refresh then (nor the head its [Check C]), Fox Knocks Hub's looked at as it starts
            {
              const at = this.#guest ? null : this.#looked();
              if (at) void this.#servers.again(at);
              if (at) this.#reports.did("checkServersAgain");
            }
            break;
          case "n":
            // what the status line offers: a location that works here (its server blocked), or the relay
            this.#doOffer();
            break;
          case "f":
            // how they're listed, in turn: Firefox's way, by name, the quickest here first (the window's #loc-sort); signed out, there's none to sort
            if (!this.#guest) this.#sortBy(SORTS[(SORTS.indexOf(this.#settings.sort ?? "speed") + 1) % SORTS.length]);
            break;
          case "u":
            // what's new first: its Enter updates
            if (!canUpdate()) break;
            [this.#notesOpen, this.#notesTop, this.#updateError] = [true, 0, ""];
            if (this.#notes === undefined) void fetchNotes(latestVersion()!).then((n) => ((this.#notes = n), this.#render()));
            break;
          case "e":
            return this.#openNews(true);
          case "a":
          case "o": // where logging out was
            return this.#openAccounts();
          case "w":
            // Windows hides the Wi-Fi's name from desktop apps till Location is on: its Settings page, as the desktop app opens
            if (this.#wifiHidden()) openUrl("ms-settings:privacy-location");
            break;
        }
        this.#render();
      };
      input.on("keypress", onKey);
    });
  }

  /**
   * A mouse press at the 0-based screen cell (x, y). The wheel moves the selection; a click
   * on a country selects it (again: connects), on a button or setting presses it.
   */
  #mouse(b: number, x: number, y: number, press: (name: string) => void): void {
    if (b === 64 || b === 65) return press(b === 64 ? "up" : "down");
    if (b === 0 && (this.#post || this.#notesOpen) && !this.#pwMode && !this.#restoring) {
      const url = linkAt(x, y); // a link in the post's words, or in the notes'
      return void (url?.startsWith("https://") && openUrl(url));
    }
    if (b !== 0 || this.#newsOpen || this.#pwMode || this.#logsOpen || this.#dataOpen || this.#restoring || this.#wizard || this.#relayTest?.open || this.#blocked || this.#relayIntro || this.#reportsAsk || this.#trustAsk || this.#offline || this.#acctOpen || this.#lowOpen || this.#notesOpen) return;
    const h = this.#hit;
    const fx = x - h.left, fy = y - h.top;
    if (this.#manage) return; // Manage's rows: keys alone
    if (this.#settingsOpen && !this.#tgOpen && !this.#give) {
      const i = this.#setLines[fy - h.setTop + 1] ?? -1; // the ways' boxes' edges and warnings are no row's
      if (this.#edit || i < 0 || i >= this.#setRows().length || fx < h.setX || fx >= h.setX + h.setW) return;
      this.#setSel = i;
      return press("return");
    }
    if (this.#shieldOpen) {
      const i = fy - h.setTop;
      if (i < 0 || i > LIST_IDS.length || fx < h.setX || fx >= h.setX + h.setW) return; // the lists, and YouTube's row
      this.#shieldSel = i;
      return press("return");
    }
    if (this.#splitOpen) {
      const i = fy - h.setTop;
      if (this.#splitEdit !== null || this.#pick || i < 0 || i >= this.#splitShown || fx < h.setX || fx >= h.setX + h.setW) return;
      this.#splitSel = this.#splitStart + i;
      return press("return");
    }
    const url = linkAt(x, y); // the repo's, or the channel's
    if (url) return openUrl(url);
    const k = fy - h.rowsTop;
    if (k >= 0 && k < h.rows && k !== h.sep && fx >= h.rowsLeft && fx < h.rowsLeft + h.width) {
      if (this.#busy) return;
      const i = h.start + k - (h.sep >= 0 && k > h.sep ? 1 : 0); // the line under the relay and "Fastest here" takes a row
      if (i === this.#sel) return press("return");
      this.#sel = i;
      this.#selTop = false;
      return this.#render();
    }
    if (fy === h.buttonsY) {
      // the [...] around the click, if any
      const a = h.buttons.lastIndexOf("[", fx), z = h.buttons.indexOf("]", fx);
      if (a < 0 || z < 0 || h.buttons.lastIndexOf("]", fx - 1) > a) return;
      const label = h.buttons.slice(a + 1, z);
      press(label.startsWith("⏎") ? "return" : label.startsWith("esc") ? "escape" : label.startsWith("Split") ? "t" : label.startsWith("Data") ? "m" : label[0].toLowerCase());
    }
  }

  /**
   * Connects to `country`. `look`: the network's looked at first (Enter's, while off), and with no internet it waits for
   * it (the popup), then connects; `looked`: it was, so a failure for want of the internet waits for it too. Busy all
   * along, but stopped by d or esc (#cancelConnect), and by itself after CONNECT_LIMIT_MS, whatever it's waiting for: as
   * the window's and the phone's (gui/controller.js connect).
   */
  async #connect(country = this.#countries[this.#sel], looked = false, look = false, from: Server | null = null): Promise<void> {
    if (!country || this.#busy || this.#connectRun) return;
    if (country === RELAY_SETUP) return this.#relaySetupGo();
    // signed out: Firefox VPN's locations need the sign-in (Accounts), made once it's in; Relay needs none, nor
    // Fox Knocks Hub, whose proxies go through the user's bridge then (hubAlone): without one, it's said (#hubNeeds)
    if (this.#guest && country.code === HUB_CODE) {
      if (hubNeeds()) return this.#hubNeeds();
      country = hubAlone();
    } else if (this.#guest && country !== RELAY_ROW) return this.#askSignIn(country);
    const relay = country === RELAY_ROW ? this.#relayWay() : null; // { google }: the user's Apps Script
    if (country === RELAY_ROW && !relay) return;
    const stop = new AbortController();
    const limit = setTimeout(() => stop.abort(timeUp()), CONNECT_LIMIT_MS);
    let over = () => {};
    this.#connectRun = new Promise<void>((r) => (over = r));
    this.#connectStop = stop;
    this.#busy = true;
    let again = false;
    try {
      again = await this.#connectSteps(country, relay, looked, look, stop.signal, from);
    } finally {
      clearTimeout(limit);
      this.#busy = false;
      this.#connectStop = this.#connectRun = null;
      this.#refreshNet();
      this.#render();
      over();
    }
    // Settings saved another relay, bridge or way while this ran: relay mode follows it now (as the window's connect)
    if (relay && this.#active === RELAY_ROW && JSON.stringify(this.#relayWay()) !== JSON.stringify(relay)) this.#followRelay();
    if (!again) return;
    this.#tokenRetry = true;
    try {
      await this.#connect(country);
    } finally {
      this.#tokenRetry = false;
    }
  }

  /** #connect's steps, till `signal` stops them. True: Mozilla refused the VPN's token, a new one's in, so it connects again. */
  async #connectSteps(country: Country, relay: RelayWay | null, looked: boolean, look: boolean, signal: AbortSignal, from: Server | null): Promise<boolean> {
    const since = Date.now();
    const took = () => `${((Date.now() - since) / 1000).toFixed(1)} s`;
    const stopped = () => {
      if (signal.aborted) throw signal.reason;
    };
    let step = "looking at the internet"; // what it's waiting for: the log says, should it be stopped or fail there
    let again = false;
    const fastest = country === FASTEST_ROW; // "Fastest here": `country` becomes its pick
    try {
      if (look && !(await this.#online(country, signal))) return false; // no internet: the popup waits for it, then connects (#goOnline)
      if (fastest) {
        // the quickest that answers here, as last heard; none heard yet, the first a look hears
        step = "finding the quickest location here";
        this.#message = dim("finding the quickest location here…");
        this.#render();
        const pick = await unlessStopped(signal, this.#servers.quickest(this.#list, [], signal));
        if (!pick) throw new VpnCheckError("none of Firefox VPN's locations answer on this network", false);
        country = pick;
      }
      this.#message = dim(relay ? "connecting through your relay…" : `connecting to ${countryName(country.code, country.name)}…`);
      this.#render();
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
        // warm the pass; surfaces auth/quota errors now, while the relay (if on) still works. A location with hub proxies
        // (hub.ts: "Fox Knocks Hub") waits for it once one of Firefox VPN's servers is picked: a hub proxy needs none
        // (none asked for where all its servers are hub proxies: signed out, hubAlone)
        const pass = country.servers.some((s) => !s.hub) ? this.#conn.currentPass() : null;
        if (!country.servers.some((s) => s.hub)) await unlessStopped(signal, pass);
        else pass?.catch(() => {});
        // the internet through the server picked, before anything moves to it: a pass is no proof (a network that blocks
        // the VPN's servers), and it would say connected with nothing getting through. Failing, the one in use stays.
        const conn = this.#conn;
        // of the hub's proxies, free ones, one that carries the internet, and that Google doesn't refuse (hubkeep.ts)
        const hubs = new HubTries((s) => this.#servers.answers(s), from, country);
        for (const tried: Country[] = []; ; ) {
          const at: Country = country;
          const to: Country = hubs.next ? { ...at, servers: [hubs.next] } : at;
          try {
            // of its several servers (its doors: serverlist.ts), one that answers here, looked for now where no look has heard one
            if (!signal.aborted) step = `looking for a server of ${to.code}'s that answers here`;
            if (!hubs.next) await unlessStopped(signal, this.#servers.sure(to, signal));
            await unlessStopped(
              signal,
              conn.selectServer(
                to.locked ? to : to.available ? to : null,
                async (s) => {
                  if (!s.hub) {
                    if (!signal.aborted) step = "getting a VPN pass from Mozilla";
                    await unlessStopped(signal, pass);
                  } else log(`connect: ${hubs.next ? "another of the hub's proxies" : `none of Firefox VPN's servers for ${to.code} answer here: the hub's proxy`}, ${s.hostname}:${s.port}${s.hub.place ? ` (${s.hub.place})` : ""}`);
                  if (!signal.aborted) step = `checking the internet through ${s.at ?? s.hostname}`;
                  await session?.addServer(s);
                  // what it found, the table says too: blocked here, or not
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
            if (hubs.again(err, at)) continue;
            // "Fastest here"'s pick blocked here after all (the network changed its mind since the look): the next quickest
            if (!fastest || !(err instanceof VpnCheckError) || err.answered || tried.push(at) >= FASTEST_TRIES) throw err;
            const next = await unlessStopped(signal, this.#servers.quickest(this.#list, tried, signal));
            if (!next) throw err;
            log(`connect: ${to.code} is blocked here; to ${next.code}, the next quickest…`);
            country = next;
            this.#message = dim(`connecting to ${countryName(next.code, next.name)}…`);
            this.#render();
          }
        }
      }
      step = "starting the proxy";
      if (!this.#proxy) this.#proxy = await this.#startProxy();
      else if (switching) this.#proxy.reset();
      else if (from) this.#proxy.reset(true); // what's open through the one that carries nothing hangs
      stopped();
      this.#active = country;
      this.#viaFastest = fastest;
      if (this.#global) this.#globalCountry = country;
      this.#hubKeep.reset();
      saveLastCountry(fastest ? FASTEST_CODE : country.code);
      log(`connect: connected in ${took()}`);
      this.#reports.connected(relay ? "relay" : wayOfServer(this.#conn.server), Date.now() - since);
      this.#message = relay ? purple(`connected through your ${"worker" in relay ? "Cloudflare Worker" : "Google script"}`) : green(this.#conn.server?.hub ? "connected through the hub's proxy" : "connected");
      void refreshBlocker(); // a list that didn't come directly comes through the VPN now
      if (relay) void this.#askTrust();
      else this.#refreshUsage();
    } catch (thrown) {
      if (signal.aborted && !(signal.reason as { limit?: boolean }).limit) {
        // d or esc: a connection there was before (a switch's) carries on
        log(`connect: cancelled after ${took()}, while ${step}`);
        this.#message = dim("cancelled");
        this.#stopped = true;
      } else {
        log(`connect: failed after ${took()}, while ${step}`);
        // counted, in a report's words (reports.ts Reason); as the network's, where nothing at all gets through
        const reason = reasonOf(thrown, { relay: !!relay, limit: signal.aborted });
        const way = wayTo(country);
        if (["server_blocked", "timeout", "other"].includes(reason)) void netState().then((said) => this.#reports.connectFailed(way, said ? "no_internet" : reason), () => {});
        else this.#reports.connectFailed(way, reason);
        const err = signal.aborted ? new Error(`no answer within ${CONNECT_LIMIT_MS / 1000} s, while ${step}`) : thrown;
        if ((err as NodeJS.ErrnoException).code === "EADDRINUSE") this.#message = red(`port ${this.#port} is in use by another app (a VPN or proxy?) — quit it, or pick another port in Settings`);
        else if (relay) {
          // an unreachable network's error can come with no words (Node's AggregateError, its addresses each tried): its code then
          const code = (err as NodeJS.ErrnoException).code ?? ((err as Error).cause as { code?: string } | undefined)?.code;
          const why = (err as Error).message || `couldn't reach ${"worker" in relay ? "your Worker" : "Google"}${code ? ` (${code})` : ""}`;
          log(`connect: ${why}`); // in full: the status line's short
          this.#message = red(why);
        }
        else if ((err instanceof GuardianError && err.status === 401) || (err instanceof FxaError && err.errno !== 110)) {
          // Mozilla refused the VPN's token (a new one too: Connection asks again), or wouldn't give one. As the window and
          // the phone do (controller.js): a new one from the account in use, then this connect again by itself. Once:
          // refused again, it's said. Where there's no other (a pasted token, its account signed out), Accounts signs in.
          // the status line's short (the action first), the log has why
          forgetToken(); // a saved one (the token window's)
          const auth = this.#tokenRetry || !this.#accounts.current ? null : authFor(this.#accounts, this.#accounts.current);
          log(`connect: Mozilla refused the VPN's token (${(err as Error).message})${this.#tokenRetry ? ", the new one too" : auth ? " — a new one, and connecting again" : ""}`);
          if (this.#tokenRetry) this.#message = red("token refused again — try in a few minutes");
          else if (!auth) this.#message = red("token refused") + dim(" · a: Accounts, sign in again");
          else {
            auth.forget?.(); // its kept token: asked for anew
            this.#conn.setAuth(auth);
            this.#message = dim("getting a new token from Mozilla…");
            again = true;
          }
        } else {
          const blocked = this.#saysBlocked(err);
          // fetch's own message is just "fetch failed"; the network reason is in its cause
          const cause = (err as Error).cause as { code?: string; message?: string } | undefined;
          const ended = (err as { errno?: number }).errno === 110; // the sign-in's gone (onSignInEnded)
          // its server blocked here: n goes to the quickest location that answers, else to a bridge (the window's button).
          // Not for one of hub proxies alone (signed out: hubAlone), which none of Firefox VPN's stands in for: its own words
          const hubOnly = country.servers.length > 0 && country.servers.every((x) => x.hub);
          const here = err instanceof VpnCheckError && !err.answered && !hubOnly;
          const on = this.#active && this.#active !== RELAY_ROW ? this.#active : null; // a server that answers here, in use
          const works = here ? this.#servers.best(this.#list, country, on) : null; // not the one it's on already
          // said blocked once another location's known to answer here (it isn't the network), the one in use too
          const named = here && (works || on) && country !== FASTEST_ROW && (country.locked || country.available);
          const none = here && !works && this.#noneAnswer();
          // what n does goes on a line of its own (#offerLine), the status line being too short for both
          // none of them, with no bridge: its setup is what n does, and the relay, for emergencies, a hint
          const hint = ended ? dim(this.#accounts.current === FIREFOX ? " · sign in to Firefox again: foxhole goes on by itself" : " · a: Accounts, to sign in again") : works || (none && this.#bridgeKept()) ? "" : this.#relayHint();
          this.#say(
            red(named ? `connect failed: ${countryName(country.code, country.name)} is blocked on this network` : none ? "connect failed: Firefox VPN is blocked on this network" : `connect failed: ${(err as Error).message}${cause ? ` (${cause.code ?? cause.message})` : ""}`) + hint,
            works ? { kind: "connect", code: works.code } : none ? this.#wayAct() : blocked ? this.#bridgeAct() : null,
          );
          const failed = this.#message;
          // why, when it's the network (nothing said since): after a look first, it waits for it, as one found offline does
          if (!blocked)
            void netState().then((said) => {
              if (!said || this.#message !== failed) return;
              if (looked && !this.#active && !this.#busy && !this.#offline) return this.#wait(country, said === NET_CUT ? "cut" : "offline");
              this.#message = red(said);
              this.#render();
            });
        }
      }
      if (this.#proxy && !this.#active) {
        await this.#proxy.close();
        this.#proxy = null;
      }
    }
    return again;
  }

  /** d or esc while connecting, and Disconnect's first step: the connect under way stops at once, a connection there was before (a switch's) carrying on. */
  async #cancelConnect(): Promise<void> {
    const run = this.#connectRun;
    if (!run) return;
    this.#connectStop?.abort(new Error("cancelled"));
    await run;
  }

  async #disconnect(): Promise<void> {
    await this.#cancelConnect(); // a connect under way stops first, then off from what was there before
    this.#netPaused = null;
    this.#offline = null; // a connect waiting for the internet doesn't
    if (this.#global) await this.#disableGlobal();
    if (!this.#proxy) return void this.#followNet();
    await this.#proxy.close();
    this.#proxy = null;
    this.#proxyStale = false;
    this.#active = null;
    this.#lost = null;
    this.#hubKeep.reset();
    this.#followNet();
    this.#message = dim("disconnected");
    this.#refreshUsage();
    this.#refreshNet();
    this.#render();
  }

  /** The computer joined network `n`: its rule pauses or connects, or leaving the one that paused connects again (onJoin). */
  #joined(n: string | null): void {
    const what = onJoin(this.#settings.networks, n, { active: !!this.#active, paused: !!this.#netPaused });
    if (!what || this.#busy) return;
    this.#message = dim(`${n}: ${what === "pause" ? "paused here, on again when you leave it" : what === "resume" ? "left the network that paused it" : "connecting"} (Settings → On this network)`);
    if (what === "pause") {
      const was = this.#viaFastest ? FASTEST_ROW : this.#active; // "Fastest here" picks anew, as the network may block its pick by then
      return void this.#disconnect().then(() => (this.#netPaused = was));
    }
    const back = this.#netPaused;
    if (back && this.#countries.includes(back)) (this.#sel = this.#countries.indexOf(back)), (this.#selTop = false);
    void this.#connectInMode();
  }

  /** Enter: while off, connects in the mode last picked; while on, moves to the selected country as it is. */
  async #connectInMode(): Promise<void> {
    this.#netPaused = null; // the user's choice from now on
    const off = !this.#active;
    const looked = off && !this.#skipLook;
    await this.#connect(undefined, looked, off); // while off, it looks at the network first
    if (!off || !this.#active || this.#settings.proxyOnly || this.#global) return;
    // relay mode's certificate first (Google's, as the window's pick: a Worker carries apps without it): its question and the password's would come up together
    if (this.#relayOn() && this.#conn.relay && !(await caTrusted())) return;
    await this.#toggleGlobal();
  }

  /** The Global TUN checkbox: while off, only remembered for the next connect; while on, switches too. */
  async #setMode(): Promise<void> {
    if (this.#busy) return;
    const whole = !(this.#active ? this.#global : !this.#settings.proxyOnly);
    await this.#changeSetting({ proxyOnly: whole ? undefined : true });
    if (this.#active && whole !== !!this.#global) await this.#toggleGlobal();
  }

  /** Toggle whole-system routing for the selected country (asks for sudo). */
  async #toggleGlobal(): Promise<void> {
    if (this.#global) return void this.#disableGlobal();
    // another VPN taking all the traffic (Windscribe's routes, say): said now, not after a password (start() refuses it)
    const other = await otherVpn();
    if (other) {
      this.#message = red(`global failed: ${other.message}`);
      return void this.#render();
    }
    // Global needs a live proxy + chosen server; connect first if needed.
    if (!this.#proxy || !this.#active) {
      await this.#connect();
      if (!this.#active) return; // connect failed; message already set
    }
    // Already root (e.g. in the Docker sandbox, which has no sudo): nothing to ask. Windows has no sudo
    // either: its own admin prompt (UAC) comes up as global mode starts, unless foxhole runs as Administrator.
    if (process.platform === "win32" || (await isPrivileged())) return void this.#enableGlobal(null);
    if (await helperReady()) return void this.#enableGlobal(""); // the network helper needs no password (helper.ts)
    let note = "";
    if (sudoUsesTouchId()) {
      // sudo takes the fingerprint here, so a password typed in the popup would go unused
      this.#busy = true;
      this.#message = yellow("Touch ID once: sets up the network helper"); // what fits the status line
      this.#render();
      const ok = await touchIdSudo();
      this.#busy = false;
      if (ok) return void this.#enableGlobal("");
      this.#message = "";
      note = "No Touch ID: type your password instead."; // cancelled, or no sensor (lid closed)
    }
    this.#askPassword("global", note);
  }

  /** Opens the password popup, for `what`. */
  #askPassword(what: "global" | "router" | "trust" | "untrust", note = ""): void {
    this.#pwFor = what;
    this.#pwMode = true;
    this.#pw = "";
    this.#pwError = note;
    this.#render();
  }

  /** Keystrokes while the password popup is open. */
  #pwKey(s: string, key: readline.Key): void {
    if (this.#pwChecking) return;
    if (key.name === "escape") {
      this.#pwMode = false;
      this.#pw = "";
      this.#message = dim("cancelled");
    } else if (key.name === "return") {
      void this.#submitPassword();
      return;
    } else if (key.name === "backspace") {
      this.#pw = this.#pw.slice(0, -1);
    } else if (s && s.length === 1 && s >= " " && !key.ctrl && !key.meta) {
      this.#pw += s;
    }
    this.#render();
  }

  /** Checks the password with the popup still open: a wrong one shows an error there and can be retyped. */
  async #submitPassword(): Promise<void> {
    const pw = this.#pw;
    this.#pwChecking = true;
    this.#pwError = "";
    this.#render();
    const ok = await validateSudo(pw);
    this.#pwChecking = false;
    this.#pw = "";
    if (!ok) {
      this.#pwError = "Incorrect password, try again.";
      this.#render();
      return;
    }
    this.#pwMode = false;
    if (this.#pwFor === "global") void this.#enableGlobal(pw);
    else if (this.#pwFor === "router") void this.#allowRouter(pw);
    else void this.#trust(this.#pwFor === "trust", sudoPriv(pw));
  }

  /** password: for sudo; null when none is asked for here (root, or Windows). */
  async #enableGlobal(password: string | null): Promise<void> {
    const server = this.#conn.server;
    if (!server || !this.#proxy) return;
    this.#busy = true;
    this.#message = dim("preparing tun2socks…");
    this.#render();
    let session: GlobalSession | null = null;
    let drop: Error | null = null; // why the connection goes too: nothing gets through the VPN (or the relay) either
    try {
      // a download goes through the VPN (GitHub can be slow or blocked), its progress in the status line
      const tun2socks = () => this.#tun2socks();
      if (process.platform === "win32") {
        this.#message = dim(helperInstalled() ? "going global… if Windows asks, allow PowerShell" : "Allow PowerShell once: sets up a helper"); // what fits the status line
        this.#render();
      }
      const helper = await helperFor(password, tun2socks);
      if (!helper) await tun2socks();
      this.#message = dim(process.platform === "win32" ? "going global… if Windows asks, allow PowerShell" : "going global…");
      this.#render();
      session = new GlobalSession({
        priv: helper?.priv ?? (password === null ? await adminPriv(true) : sudoPriv(password)),
        server,
        proxyHost: this.#host,
        proxyPort: this.#proxy.port,
        tun2socksPath: helper?.tun2socksPath ?? this.#tun2socksPath!,
        force: false,
      });
      session.onExit((code) => {
        // tun2socks died: tear down the routes so the system keeps working.
        this.#reports.trouble("whole_system_stopped");
        this.#global = null;
        this.#globalCountry = null;
        this.#globalDown = false;
        this.#message = red(`tun2socks stopped (${code}) — restoring networking…`);
        this.#render();
        void session?.stop().finally(() => {
          this.#message = red(`tun2socks stopped (${code}) — global off`);
          this.#smartDnsBack();
          this.#refreshNet();
          this.#render();
        });
      });
      session.onNetworkChange((event, detail) => {
        // no network at all: the status says so till it's back (#lose); the internet too, once the network is (a look)
        if (event === "lost" && detail.startsWith("network down")) return void ((this.#globalDown = true), this.#lose("offline"));
        if (event === "restored") this.#globalDown = false;
        if (event === "restored" && this.#lost) return void this.#netWatch?.now();
        this.#message = event === "lost" ? yellow(`global: ${detail}`) : green(`global ON · rerouted ${detail}`);
        if (event === "restored") this.#refreshNet();
        this.#render();
      });
      if (process.platform === "darwin") {
        this.#smartDnsYields = true; // its DNS relay is about to have port 53
        await this.#followSmartDns();
      }
      await session.start();
      this.#global = session;
      this.#globalCountry = this.#active;
      this.#message = dim("verifying…");
      this.#render();
      const relay = this.#relayOn();
      const ip = await session.verifyExitIp(relay);
      if (ip) this.#reports.did("wholeSystem");
      else this.#reports.trouble("whole_system_failed");
      if (ip) this.#message = (relay ? purple : green)(`global ON · exit IP ${ip}`);
      else drop = await this.#globalNoInternet(session, relay);
    } catch (err) {
      this.#message = red(`global failed: ${(err as Error).message}`);
      this.#reports.trouble("whole_system_failed");
      await session?.stop().catch(() => {});
      this.#global = null;
      this.#smartDnsBack();
    } finally {
      this.#busy = false;
      this.#refreshNet();
      this.#render();
    }
    if (!drop) return;
    const hint = this.#relayHint(); // while still on: none when it's the relay that failed
    await this.#disconnect(); // rather than say connected with nothing getting through
    this.#message = red(`global failed: ${drop.message} — disconnected`) + hint;
    this.#render();
  }

  /**
   * As the desktop app's (controller.js): whole-system mode the internet didn't open through doesn't stay on. The VPN (or
   * the relay) carrying nothing either is returned, for the connection to go too; carrying, it's DNS or the tun, and the
   * proxy stays on, as it was before whole-system mode.
   */
  async #globalNoInternet(session: GlobalSession, relay: boolean): Promise<Error | null> {
    this.#message = dim("restoring networking…");
    this.#render();
    this.#global = null;
    this.#globalCountry = null;
    this.#globalDown = false;
    await session.stop().catch(() => {});
    this.#smartDnsBack();
    const conn = this.#conn;
    const why = await (
      !relay ? checkVpn(conn, conn.server!)
      : conn.relayWorker ? askBridge(conn.relayWorker, 10_000).then((a) => { if (!a.ok) throw new Error(`your bridge's Worker: ${a.why}`); })
      : relayCheck({ relay: conn.relay!, server: null })
    ).then(() => null, (err: Error) => err);
    if (!why) this.#message = red(`global failed: no internet through it, though the ${relay ? "relay" : "VPN"} works (a DNS problem?) — global off, SOCKS proxy still on`);
    return why;
  }

  /**
   * The account's sign-in has ended (Connection onSignInEnded): connected to Firefox VPN, it disconnects rather than say
   * it's on (Relay goes on), and it's signed out here (#signedOut "expired") till Accounts signs in again.
   */
  async #signInEnded(err: Error): Promise<void> {
    // once a connect or a switch under way is over: a switch's failure leaves the connection there was
    const busy = this.#busy;
    for (let i = 0; this.#busy && i < 600; i++) await new Promise((r) => setTimeout(r, 100));
    // signed out here, as the window does (its sign-in screen's "expired"): Firefox VPN's locations wait for the sign-in
    // again, and Relay, which needs no account, goes on
    log("sign-in: it has ended (signed out elsewhere, or expired) — Firefox VPN's locations wait till it's signed in to again; Relay needs none");
    const said = !this.#active && busy; // the connect's failure said so
    await this.#signedOut("expired");
    // Firefox's: it's signed in to again in Firefox, and used again by itself once it is (the window's #firefoxAuth "ended")
    const firefox = this.#accounts.current === FIREFOX;
    if (firefox) this.#waitFirefox(true);
    if (!said) this.#message = red(err.message) + dim(firefox ? " · sign in to Firefox again: foxhole goes on by itself" : " · a: Accounts, to sign in again");
    this.#render();
  }

  /** Firefox's session now (firefoxSession), or null: none signed in, or its profile not read. */
  #firefoxNow(): string | null {
    try {
      const a = findAccount();
      return a?.signedIn ? firefoxSession(a) : null;
    } catch {
      return null;
    }
  }

  /**
   * Firefox's sign-in has ended, the account in use being Firefox's: its Sync settings open, to sign in to it again, and
   * once Firefox has a new session, it's used again by itself (connecting where a connect was asked meanwhile), as the
   * window does (controller.js #firefoxAuth's "ended"). `ended`: just now, its session the one that's ended.
   */
  #waitFirefox(ended = false): void {
    if (ended) this.#firefoxDead = this.#firefoxNow();
    openBrowser("about:preferences#sync");
    if (this.#firefoxWait) return;
    this.#firefoxWait = setInterval(() => {
      const session = this.#guest === "expired" && this.#accounts.current === FIREFOX ? this.#firefoxNow() : undefined;
      if (session === null || session === this.#firefoxDead) return; // not yet
      clearInterval(this.#firefoxWait!);
      this.#firefoxWait = null;
      if (session !== undefined) void this.#use(FIREFOX); // else signed in otherwise meanwhile
    }, 3000);
    this.#firefoxWait.unref?.();
  }

  /** tun2socks, downloaded once: through the VPN while connected (GitHub can be slow or blocked), its progress in the status line. */
  async #tun2socks(): Promise<string> {
    const via = this.#proxy && this.#active ? { host: dialHost(this.#host), port: this.#proxy.port } : undefined;
    return (this.#tun2socksPath ??= await ensureTun2socks({ proxy: via, say: (msg) => ((this.#message = dim(msg)), this.#render()) }));
  }

  /** Windows hides the Wi-Fi's name (netinfo.ts WIFI_HIDDEN): Location shows it. macOS's comes with the network helper. */
  #wifiHidden(): boolean {
    return process.platform === "win32" && !!this.#net?.endsWith(WIFI_HIDDEN);
  }

  /** Smart DNS's router for Telegram: the network helper does it, set up once with the password (or Touch ID). */
  async #askRouter(): Promise<void> {
    if (!GATEWAY || this.#busy || !this.#routerNeedsHelper) return;
    if (await isPrivileged()) return this.#allowRouter(null);
    if (sudoUsesTouchId()) {
      this.#message = yellow("Touch ID once: sets up the network helper");
      this.#render();
      if (await touchIdSudo()) return this.#allowRouter("");
      return this.#askPassword("router", "No Touch ID: type your password instead.");
    }
    this.#askPassword("router");
  }

  async #allowRouter(password: string | null): Promise<void> {
    this.#busy = true;
    this.#message = dim("setting up the network helper…");
    this.#render();
    const helper = await helperFor(password, () => this.#tun2socks()).catch(() => null);
    this.#busy = false;
    this.#message = helper ? "" : red("Couldn't set up the network helper: connect first, then try again.");
    await this.#followSmartDns();
  }

  async #disableGlobal(): Promise<void> {
    if (!this.#global) return;
    this.#busy = true;
    this.#message = dim("restoring networking…");
    this.#render();
    const session = this.#global;
    this.#global = null;
    this.#globalCountry = null;
    this.#globalDown = false;
    try {
      await session.stop();
      this.#message = dim("global off (SOCKS proxy still on)");
    } finally {
      this.#smartDnsBack();
      this.#busy = false;
      this.#refreshNet();
      this.#render();
    }
    if (this.#proxyStale) await this.#restartProxy();
  }

  /** The proxy address; one port serves both SOCKS5 and HTTP. Shared: the one other devices use. */
  #proxyAddr(): string {
    const host = this.#host === "0.0.0.0" ? (lanIp() ?? this.#host) : this.#host;
    return `${host}:${this.#proxy?.port ?? this.#port}`;
  }

  /** Keystrokes while the Settings popup is open. */
  #settingsKey(s: string, key: readline.Key): void {
    if (this.#give) return this.#giveKey(s, key);
    if (this.#take) {
      if (key.name === "return") void this.#import(this.#take.text);
      else if (key.name === "escape") this.#take = null;
      return this.#render();
    }
    if (this.#tgOpen) {
      // Telegram on this computer takes the proxy from its own link, and asks first
      if (key.name === "return") openUrl(telegramLink("127.0.0.1", this.#settings.port, null, true));
      else if (key.name === "escape") this.#tgOpen = false;
      return this.#render();
    }
    if (this.#manage) return this.#manageKey(s, key);
    const e = this.#edit;
    if (e) {
      if (key.name === "escape") this.#edit = null;
      else if (key.name === "backspace") e.text = e.text.slice(0, -1);
      else if (key.name === "return") {
        if (e.key === "port" && !validPort(Number(e.text))) this.#settingsNote = red("A port is a number from 1 to 65535.");
        else if (e.key === "tv" || e.key === "bridgeSend" || e.key === "relaySend") {
          const code = normalizeCode(e.text);
          if (!code) this.#tvNote = { tone: "error", text: "The code is 6 letters and digits, as on the other screen.", of: e.key };
          else return void ((this.#edit = null), this.#tvSend(code, e.key === "bridgeSend" ? "bridge" : e.key === "relaySend" ? "relay" : null));
        } else if (e.key === "take") {
          const shared = parseShared(e.text);
          if (!shared) this.#settingsNote = red("That isn't a Foxhole settings link: copy all of it again.");
          else (this.#take = { text: e.text, what: importPlan(this.#settings, shared).what }), (this.#edit = null);
        } else {
          this.#edit = null;
          return void this.#changeSetting(e.key === "port" ? { port: Number(e.text) } : e.key === "username" ? { username: e.text } : { password: e.text });
        }
      } else if (e.key === "port") {
        if (/^\d$/.test(s) && e.text.length < 5) e.text += s;
      } else if (e.key === "tv" || e.key === "bridgeSend" || e.key === "relaySend") {
        if (key.name === "tab" && e.key === "tv") this.#tvRelay = !this.#tvRelay;
        else if (s && /^[\w-]+$/.test(s) && e.text.length + s.length <= 8) e.text += s.toUpperCase();
      } else if (e.key === "take") {
        if (s && /^[\x21-\x7e]+$/.test(s) && e.text.length + s.length <= 8192) e.text += s; // a link: no spaces, nothing else
      } else if (s && s.length === 1 && s >= " " && !key.ctrl && !key.meta && Buffer.byteLength(e.text + s) <= 255) {
        // HTTP Basic splits the username from the password at the first ":"
        if (e.key === "username" && s === ":") this.#settingsNote = red("A username can't contain “:”.");
        else e.text += s;
      }
      return this.#render();
    }
    const rows = this.#setRows();
    this.#setSel = Math.min(this.#setSel, rows.length - 1); // Relay's rows gone with its switch
    if (s === "a" && rows[this.#setSel].key === "smartDns") return void this.#askRouter();
    switch (key.name) {
      case "escape":
      case "s":
        this.#settingsOpen = false;
        break;
      case "up":
      case "k":
        this.#setSel = (this.#setSel - 1 + rows.length) % rows.length;
        break;
      case "down":
      case "j":
        this.#setSel = (this.#setSel + 1) % rows.length;
        break;
      case "return":
      case "space": {
        const item = rows[this.#setSel].key;
        if (item === "share") return void this.#changeSetting({ share: !this.#settings.share });
        if (item === "relayOn") return void this.#changeSetting({ relayOn: !relayEnabled(this.#settings) });
        if (item === "theme") return void (this.#ask(), this.#changeSetting({ terminalTheme: THEMES[(THEMES.indexOf(this.#theme) + 1) % THEMES.length] }));
        if (item === "bridges" || item === "relays") return this.#openManage(item === "bridges" ? "bridge" : "relay");
        if (item === "smartDns")
          return void this.#changeSetting({ smartDns: !this.#settings.smartDns || undefined }).then(() => this.#smartDnsTurn).then(() => this.#askRouter());
        if (item === "relayCert") return void this.#trust(!this.#caOk);
        if (item === "telegram") return void ((this.#tgOpen = true), this.#render());
        if (item === "shield") return void ((this.#settingsOpen = false), this.#openShield());
        if (item === "reports") return void (this.#reports.answer(!this.#reports.state()?.on) || (this.#settingsNote = red("Couldn't save it: see the Logs.")), this.#render());
        if (item === "news") return void ((this.#settingsOpen = false), this.#openNews(false));
        if (item === "give") return this.#giveOpen();
        // typed in place: the username starts from the current value, the rest from scratch
        this.#edit = { key: item, text: item === "username" ? this.#settings.username : "" };
        this.#settingsNote = "";
        if (item === "tv" || item === "bridgeSend" || item === "relaySend") (this.#tvRelay = true), (this.#tvNote = null);
      }
    }
    this.#render();
  }

  /**
   * Settings' rows as shown: the Bridge's Send with a bridge kept, Relay's with a relay kept; the certificate with Relay
   * on and a relay kept (the window's), or once trusted, to remove it.
   */
  #setRows(): (typeof SETTINGS)[number][] {
    const bridge = bridgesOf(this.#settings).length > 0, relay = this.#relayKept();
    return SETTINGS.filter((it) => (it.key !== "theme" || useColor) && (it.key !== "reports" || !!this.#reports.state()) && (it.key !== "bridgeSend" || bridge) && (it.key !== "relaySend" || relay) && (it.key !== "relayCert" || (relay && relayEnabled(this.#settings)) || !!this.#caOk));
  }

  /** The terminal UI's theme (Settings → Theme). */
  get #theme(): Theme {
    return this.#settings.terminalTheme ?? FIRST_THEME;
  }

  /** The terminal's asked for its background (termtheme.ts); #heard has its answer. */
  #ask(): void {
    if (!useColor || !ASK || this.#asked) return;
    let done = () => {};
    this.#asked = { answered: new Promise((resolve) => (done = resolve)), done };
    process.stdout.write(ASK);
  }

  /** What the terminal said of its background, and of its look as it changed: the screens follow it (System). */
  #heard({ own, done, turned }: Answers): void {
    if (done) this.#asked?.done(), (this.#asked = null);
    if (turned) this.#ask(); // its new colors, themselves
    if (own && own !== this.#own) (this.#own = own), (this.#unsure = false), this.#render();
    else if (done) this.#sure();
  }

  /** The first frame, once the terminal has said what it is, or won't. */
  #sure(): void {
    if (this.#unsure) (this.#unsure = false), this.#render();
  }

  /** Settings opened (s), as the window's openSettings: an old note goes, and the firewall and the certificate are looked at again. */
  #openSettings(): void {
    this.#settingsOpen = true;
    this.#reports.did("opened", ["settings"]);
    this.#settingsNote = "";
    this.#checkFirewall();
    void caTrusted().then((ok) => ((this.#caOk = ok), this.#render()));
    this.#render();
  }

  /** t: Split tunneling's popup, and the apps it can pick from asked for. */
  #openSplit(): void {
    this.#splitOpen = true;
    this.#reports.did("opened", ["split"]);
    this.#splitNote = "";
    void listApps().then((a) => (this.#apps = a.map((x) => x.name)), () => {});
    this.#render();
  }

  /** b: Shield's popup. */
  #openShield(): void {
    this.#shieldOpen = true;
    this.#reports.did("opened", ["shield"]);
    this.#shieldNote = "";
    this.#shieldSel = Math.min(this.#shieldSel, LIST_IDS.length); // on a list or YouTube's: Recently blocked's rows, as they are now
    this.#render();
  }

  /** m: the Data popup, its "show hidden sites" off and its question not asked. */
  #openData(): void {
    [this.#dataOpen, this.#dataSel, this.#dataNote, this.#dataShowHidden, this.#dataAsk] = [true, 0, "", false, false];
    this.#reports.did("opened", ["data"]);
    this.#render();
  }

  // ── A way's Manage (the window's #ways-modal): the bridges, or the relays, kept, one by one ─────────────────────────

  /** Manage's rows: the way's kept ones, then its ways to add one (a link or an ID and key typed, or step by step). */
  #manageRows(way = this.#manage?.way ?? "bridge"): ({ kind: "bridge"; link: string } | { kind: "relay"; relay: Relay } | { kind: "addBridge" | "setupBridge" | "addRelay" | "setupRelay" })[] {
    return way === "bridge"
      ? [...bridgesOf(this.#settings).map((link) => ({ kind: "bridge" as const, link })), { kind: "addBridge" as const }, { kind: "setupBridge" as const }]
      : [...relaysOf(this.#settings).map((relay) => ({ kind: "relay" as const, relay })), { kind: "addRelay" as const }, { kind: "setupRelay" as const }];
  }

  /**
   * `way`'s Manage (the bridge's or the relay's) opened over Settings: on its first kept, else its step by step (the
   * window's, with none kept).
   */
  #openManage(way: "bridge" | "relay"): void {
    const rows = this.#manageRows(way);
    const first = rows.findIndex((r) => r.kind === way);
    const sel = first >= 0 ? first : rows.findIndex((r) => r.kind === (way === "bridge" ? "setupBridge" : "setupRelay"));
    this.#manage = { way, sel, edit: null, removeAsk: null, note: "", busy: false, undo: null };
    this.#settingsOpen = true;
    this.#render();
  }

  /**
   * Keystrokes in Manage: ↑↓ a row; Enter checks a bridge or relay (its answer in the help), types one in (its add row),
   * or opens a setup step by step; c copies a bridge's Worker's code (a new one's on its add rows); x twice removes one,
   * u puts it back; esc back to Settings.
   */
  #manageKey(s: string, key: readline.Key): void {
    const m = this.#manage!;
    const rows = this.#manageRows();
    m.sel = Math.min(m.sel, rows.length - 1);
    const row = rows[m.sel];
    const e = m.edit;
    if (e) {
      if (key.name === "escape") m.edit = null;
      else if (key.name === "backspace") e.text = e.text.slice(0, -1);
      else if (key.name === "return") {
        const text = e.text;
        if (m.busy || !text.trim()) return this.#render();
        // kept: the row's back to its words; refused: what was typed stays, to put right (#addBridge says why not, #addRelay false)
        void (e.kind === "bridge" ? this.#addBridge(text).then((why) => why === null) : this.#addRelay(text)).then((kept) => {
          if (kept && this.#manage === m) m.edit = null;
          this.#render();
        });
      } else if (s && !key.ctrl && !key.meta && /^[\x20-\x7e]+$/.test(s) && e.text.length + s.length <= 2048) {
        e.text += e.kind === "bridge" ? s.replace(/\s+/g, "") : s.replace(/\s+/g, " "); // a link has no spaces; an ID and key, one between
      }
      return this.#render();
    }
    if (key.name !== "x" && key.name !== "delete" && key.name !== "backspace") m.removeAsk = null;
    switch (key.name) {
      case "escape":
        this.#manage = null;
        this.#setSel = Math.max(0, this.#setRows().findIndex((it) => it.key === (m.way === "relay" ? "relays" : "bridges")));
        break;
      case "up":
      case "k":
        m.sel = (m.sel - 1 + rows.length) % rows.length;
        break;
      case "down":
      case "j":
        m.sel = (m.sel + 1) % rows.length;
        break;
      case "return":
        if (row.kind === "bridge") return void this.#checkBridge(row.link);
        if (row.kind === "relay") return void this.#checkRelay(row.relay.deploymentId);
        if (row.kind === "addBridge" || row.kind === "addRelay") (m.edit = { kind: row.kind === "addBridge" ? "bridge" : "relay", text: "" }), (m.note = "");
        if (row.kind === "setupBridge") return this.#openBridgeWizard();
        if (row.kind === "setupRelay") return this.#openRelayWizard(this.#relayToUpdate());
        break;
      case "c":
        if (row.kind === "bridge") this.#copyBridgeCode(bridgeHost(row.link));
        else if (row.kind === "addBridge" || row.kind === "setupBridge") this.#copyBridgeCode("new");
        break;
      case "u":
        if (m.undo) {
          const undo = m.undo;
          m.undo = null;
          return void this.#changeSetting(undo.kind === "bridge" ? bridgesPatch(undo.list as string[]) : relaysPatch(undo.list as Relay[])).then(() => {
            m.note = dim(`${undo.kind === "bridge" ? "The bridge" : "The relay"} is back.`);
            this.#render();
          });
        }
        break;
      case "x":
      case "delete":
      case "backspace": {
        if (row.kind !== "bridge" && row.kind !== "relay") break;
        const id = row.kind === "bridge" ? row.link : row.relay.deploymentId;
        if (m.removeAsk !== id) {
          m.removeAsk = id;
          m.note = said(row.kind === "bridge" ? `press x again to remove the bridge ${bridgeHost(row.link)}` : `press x again to remove the relay ${shortId(row.relay.deploymentId)}`, yellow);
          break;
        }
        m.removeAsk = null;
        return void this.#removeWay(row);
      }
    }
    this.#render();
  }

  /**
   * A bridge or relay removed from Manage (x twice): the others kept, in their order; u puts it back while Manage is
   * open (the window's Undo).
   */
  async #removeWay(row: { kind: "bridge"; link: string } | { kind: "relay"; relay: Relay }): Promise<void> {
    const m = this.#manage;
    if (row.kind === "bridge") {
      const was = bridgesOf(this.#settings);
      await this.#changeSetting(bridgesPatch(was.filter((l) => l !== row.link)));
      if (m) (m.undo = { kind: "bridge", list: was }), (m.note = said(`The bridge ${bridgeHost(row.link)} is removed · u undo`, dim));
    } else {
      const was = relaysOf(this.#settings);
      await this.#changeSetting(relaysPatch(was.filter((r) => r.deploymentId !== row.relay.deploymentId)));
      if (m) (m.undo = { kind: "relay", list: was }), (m.note = dim(`The relay ${shortId(row.relay.deploymentId)} is removed · u undo`));
    }
    this.#render();
  }

  /**
   * A bridge typed in Manage, or kept by its setup (as the window's setBridge and bridgeFinish): its link, or the
   * Worker's address alone after its code was copied; one more after those kept, each on another Cloudflare account
   * (an account's Workers share its 100,000 requests a day); the same Worker again in its own place. Kept once it
   * answers as one from here (or answers that its day is spent). Null once kept, else why not.
   */
  async #addBridge(text: string): Promise<string | null> {
    const m = this.#manage;
    const say = (note: string) => {
      if (m) m.note = note;
      this.#settingsNote = note;
      this.#render();
    };
    const typed = text.trim();
    const full = /^https?:\/\//i.test(typed) ? typed : `https://${typed}`;
    const link = parseBridge(full) ?? (this.#bridgeKey ? parseBridge(`${full.replace(/\/+$/, "")}/${this.#bridgeKey}`) : null);
    if (!link) {
      const why = "That isn't a bridge's link: it's the Worker's address with its key after it.";
      return say(said(why, red)), why;
    }
    const host = bridgeHost(link);
    const kept = bridgesOf(this.#settings);
    const account = bridgeAccount(link);
    const mate = account && kept.find((l) => bridgeHost(l) !== host && bridgeAccount(l) === account);
    if (mate) {
      const why = `Your bridge ${bridgeHost(mate)} is on this Cloudflare account already, ${account}: its Workers share its 100,000 requests a day, so a second one there adds none. Sign in to Cloudflare with another account, and make this Worker there.`;
      return say(said(why, red)), why;
    }
    if (m) m.busy = true;
    say(dim("Checking the bridge…"));
    const a = await askBridge(link).finally(() => m && (m.busy = false));
    if (!a.ok && a.why !== SPENT && !kept.includes(link)) {
      const why = `The bridge isn't kept: ${a.why}.`;
      return say(said(why, red)), why;
    }
    this.#watch.heard(link, a);
    const list = kept.some((l) => bridgeHost(l) === host) ? kept.map((l) => (bridgeHost(l) === host ? link : l)) : [...kept, link];
    await this.#changeSetting(bridgesPatch(list));
    if (!bridgesOf(this.#settings).includes(link)) return "Couldn't save the settings file.";
    say(
      this.#watch.need(link)
        ? said("The bridge answers, and is kept. Its Worker is an older one: update it (c copies its code), and Mozilla's sign-in and Foxhole's updates go through it too.", yellow)
        : said(list.length > 1 ? "✓ The bridges answer, and are kept: Foxhole shares the work between them." : "✓ The bridge answers, and is kept: the locations this network blocks are tried through it.", green),
    );
    return null;
  }

  /**
   * A relay typed in Manage (as the window's setRelays, a line): its Deployment ID (or web app URL), a space, then its
   * auth key; one more after those kept, or in its own place (the same ID). Kept with Relay's switch on, then checked
   * (its answer in the help). True once kept.
   */
  async #addRelay(text: string): Promise<boolean> {
    const m = this.#manage;
    const say = (note: string) => (m && (m.note = note), this.#render());
    const [idText = "", authKey, ...rest] = text.trim().split(/\s+/);
    const did = deploymentId(idText);
    if (!did) return say(said("That isn't a Deployment ID or web app URL: copy it again from Google.", red)), false;
    if (!authKey || rest.length) return say(said("Type the Deployment ID, a space, then its auth key.", red)), false;
    if (!keyOk(authKey)) return say(said("An auth key is 16 or more letters, digits, - or _, as in the script.", red)), false;
    const relay = { deploymentId: did, authKey };
    const kept = relaysOf(this.#settings);
    const list = kept.some((r) => r.deploymentId === did) ? kept.map((r) => (r.deploymentId === did ? relay : r)) : [...kept, relay];
    await this.#changeSetting({ ...relaysPatch(list), relayOn: true }); // one saved is one to use: its switch on
    if (!relaysOf(this.#settings).some((r) => r.deploymentId === did)) return say(red("Couldn't save the settings file.")), false;
    const checking = said("✓ The relay is kept: checking it…", purple);
    say(checking);
    // its check's answer goes in its row's help: the note then says it's kept, no longer that it's being checked
    void this.#checkRelay(did).then(() => m && m.note === checking && say(said("✓ The relay is kept.", purple)));
    return true;
  }

  /** The bridges kept asked (bridgewatch.ts), quietly: those whose Workers must be updated now are said, once. */
  async #lookBridges(): Promise<void> {
    await this.#watch.look();
    const fresh = this.#watch.news();
    this.#render();
    if (!fresh.length) return;
    const many = fresh.length > 1;
    const stopped = fresh.filter((l) => this.#watch.need(l) === "stop").length;
    for (const l of fresh) log(`bridge: ${bridgeHost(l)}'s Worker must be updated${this.#watch.need(l) === "stop" ? ", and isn't used till it is" : ""}: ${workerWhy() ?? "worker.json says so"}`);
    notify(many ? "Update your bridges" : "Update your bridge", `${bridgeNeeds(fresh)} In foxhole: Settings → Cloudflare Bridge.`); // the terminal may be behind other windows
    const till = !stopped ? "" : stopped < fresh.length ? ": some aren't used till then" : many ? ": they aren't used till then" : ": it isn't used till then";
    if (!this.#busy) this.#say((stopped ? red : yellow)(`update ${many ? `the code of ${fresh.length} bridges` : "your bridge's code"}${till}`), { kind: "setupBridge" });
  }

  /** Manage's Enter on a bridge: asked now (one of its requests), its answer in Manage's note. */
  async #checkBridge(link: string): Promise<void> {
    const m = this.#manage;
    if (!m || m.busy) return;
    m.busy = true;
    m.note = said(`Asking ${bridgeHost(link)}…`, dim);
    this.#render();
    const a = await askBridge(link).finally(() => (m.busy = false));
    this.#watch.heard(link, a);
    m.note = !a.ok
      ? said(a.fault === "spent" ? `${bridgeHost(link)}: its requests are spent for today. It works again after midnight UTC (03:30 in Tehran).` : `${bridgeHost(link)} doesn't work: ${a.why}.`, a.fault === "spent" ? yellow : red)
      : this.#watch.need(link)
        ? said(`${bridgeHost(link)} answers. ${needWords(this.#watch.need(link))}`, yellow)
        : said(`✓ ${bridgeHost(link)} answers, and its Worker is up to date.`, green);
    this.#render();
  }

  /** The bridge's setup, step by step (bridgewizard.ts), over Settings: it makes one more, after those kept. */
  #openBridgeWizard(): void {
    this.#wizard = new BridgeWizard(() => this.#render(), (code) => this.#wizardBridgeCode(code), (this.#wizardKey ??= newBridgeKey()));
    this.#reports.did("setupStep", ["bridge", 1]);
    this.#render();
  }

  /** The relay whose script was found older is still kept: its setup is to update it, in its place. */
  #relayToUpdate(): boolean {
    return this.#relayOld && relaysOf(this.#settings).some((r) => r.deploymentId === this.#relayOldId);
  }

  /** The relay's setup, step by step (relaywizard.ts): one more after those kept, or (`update`) in the place of the one whose script was found older. */
  #openRelayWizard(update: boolean): void {
    this.#wizardUpdate = update;
    this.#reports.did("setupStep", ["relay", 1]);
    this.#wizard = new RelayWizard(() => this.#render(), this.#understood);
    this.#render();
  }

  /** The Worker's code with its key: for `host`, that bridge's own (pasted over its old code, that updates it); "new", or none kept, a key made for a new one (the same this session). */
  #bridgeCode(host: string | "new" = "new"): { code: string; kept: boolean } {
    const link = host === "new" ? null : bridgesOf(this.#settings).find((l) => bridgeHost(l) === host);
    const kept = link ? bridgeKey(link) : "";
    this.#bridgeKey = kept || (this.#newBridgeKey ??= newBridgeKey());
    return { code: workerFor(this.#bridgeKey), kept: !!kept };
  }

  /**
   * The bridge wizard's Copy code (its key in it): on the clipboard; without a clipboard tool, in a file only this user
   * can read, to copy it from. What to say of it.
   */
  async #wizardBridgeCode(code: string): Promise<{ ok: boolean; text: string }> {
    if (await copyText(code)) return { ok: true, text: "✓ Copied, with your key in it. Paste it into Cloudflare's editor." };
    const file = join(userHome(), ".config", "foxhole-vpn", "bridge-worker.js");
    try {
      mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, code, { mode: 0o600 });
      return { ok: false, text: `No clipboard here: copy it from ${file}` };
    } catch (err) {
      return { ok: false, text: `Couldn't copy: ${(err as Error).message}` };
    }
  }

  /**
   * Manage's c: the Worker's code on the clipboard, to paste at Cloudflare (the window's bridgeCode): `host`'s, with its
   * own key (pasted over its Worker's old code, that updates it, and the link stays); "new", a key made for a new one,
   * whose address alone, typed next, is its link.
   */
  #copyBridgeCode(host: string | "new" = "new"): void {
    const { code, kept } = this.#bridgeCode(host);
    void copyText(code).then((ok) => {
      const note = ok
        ? said(kept ? "✓ copied its code, with its own key: paste it over the old one at Cloudflare, and Deploy" : "✓ copied the Worker's code, with a key made for it: once it's deployed, type its address in Add a bridge's link", green)
        : said(process.platform === "linux" ? "couldn't copy: install wl-clipboard or xclip, or run  foxhole bridge new" : "couldn't copy: run  foxhole bridge new", yellow);
      if (this.#manage) this.#manage.note = note;
      else this.#settingsNote = note;
      this.#render();
    });
  }

  /** The relay to hand on: both its parts set, or none. */
  #fullRelay() {
    const r = this.#settings.relay;
    return r?.deploymentId && r.authKey ? r : null;
  }

  /** What Sign in a TV or phone can send along: the bridge, and the relay with Relay's switch; null for neither. */
  #ways(): { relay?: TvRelay; moreRelays?: TvRelay[]; relayOn?: boolean; bridge?: string; moreBridges?: string[] } | null {
    const relay = this.#fullRelay(), bridge = this.#settings.bridge;
    const { moreRelays, moreBridges } = this.#settings;
    return relay || bridge ? { ...(relay && { relay, moreRelays, relayOn: relayEnabled(this.#settings) }), ...(bridge && { bridge, moreBridges }) } : null;
  }

  /**
   * Sign in a TV or phone: the account in use (a VPN-only sign-in of its own: auth.ts refreshToken), with the bridge and
   * relay as ticked, to the TV (or the phone or computer waiting as one) on this network with that `code`; a TV or phone
   * waiting for those alone gets just them, and an older Foxhole leaves the bridge (it's said). `only` "bridge" or
   * "relay" (Settings → Bridge's or Relay's Send): that one alone, no sign-in, the other kept there as it is.
   * As the desktop app's tvSend (gui/controller.js).
   */
  async #tvSend(code: string, only: "bridge" | "relay" | null = null): Promise<void> {
    const of = only === "bridge" ? "bridgeSend" : only === "relay" ? "relaySend" : "tv";
    const relayOnly = !!only;
    this.#tvNote = { tone: "busy", text: "looking for it on this network…", of };
    if (!only) this.#reports.did("tvSend");
    this.#render();
    const all = this.#ways();
    // one way's alone: the bridge's links, or the relays with Relay's switch
    const ways = !all || !only ? all
      : only === "bridge" ? (all.bridge ? { bridge: all.bridge, moreBridges: all.moreBridges } : null)
      : all.relay ? { relay: all.relay, moreRelays: all.moreRelays, relayOn: all.relayOn } : null;
    let account: TvAccount | null = null;
    const signIn = async () => {
      if (account) return account;
      const id = this.#guest === "choose" ? null : this.#accounts.current;
      if (!id) throw new Error("Sign in to a Mozilla account on this computer first (Accounts): Foxhole sends the other one a sign-in of it.");
      const auth = authFor(this.#accounts, id);
      if (!(auth instanceof SessionAuth)) throw new Error("This account's sign-in came from another device: sign in to it here first.");
      const ff = id === FIREFOX ? findAccount() : null;
      const email = ff ? (ff.email ?? this.#firefoxEmail) : this.#accounts.own.find((x) => x.uid === id)?.email;
      const uid = ff ? ff.uid : id;
      if (!uid || !email) throw new Error("Couldn't read this account's details.");
      const { refreshToken, access } = await auth.deviceSignIn(AbortSignal.timeout(15_000)); // its first token too (auth.ts)
      return (account = { uid, email, refreshToken, ...(access && { access }) });
    };
    try {
      const tvs = await findTvs();
      if (!tvs.length) throw new Error("Nothing is waiting on this network. Is the other device on the same Wi-Fi, showing its code?");
      this.#tvNote = { tone: "busy", text: "sending…", of };
      this.#render();
      let lastErr: unknown;
      for (const tv of tvs)
        try {
          const alone = relayOnly || tv.want === "relay"; // the Bridge's or Relay's Send: it alone, no sign-in
          if (alone && !ways)
            throw new Error(only === "bridge" ? "This computer has no bridge to send: set one up first (Settings → Bridge)."
              : only === "relay" ? "This computer has no VPN relay to send: set one up first (Settings → Relay)."
              : "This computer has no bridge or VPN relay to send: set them up first (Settings → Bridge, Settings → Relay).");
          if (alone && !ways!.relay && !tv.ways) throw new Error(`Foxhole on ${tv.name} is older: it takes a VPN relay but not a bridge, and only a bridge is here. Update Foxhole there first.`);
          const what: { account?: TvAccount; relay?: TvRelay; relayOn?: boolean; bridge?: string } = alone ? ways! : { account: await signIn(), ...(this.#tvRelay && ways) };
          const took = await sendToTv(tv, { code }, what, hostname().replace(/\.local$/, ""));
          if (what.account && !took.account) void destroyToken(what.account.refreshToken); // it came to wait for them alone meanwhile
          const along = took.bridge && took.relay ? "your bridge and VPN relay" : took.relay ? "your VPN relay" : took.bridge ? "your bridge" : "";
          const old = what.bridge && !took.bridge ? " Its Foxhole is older and left the bridge: update Foxhole there, then send again." : "";
          this.#tvNote = { tone: "ok", text: (took.account ? `✓ ${tv.name} is signed in with ${what.account!.email}${along && `, with ${along}`}` : `✓ ${tv.name} has ${along} now`) + old, of };
          return;
        } catch (err) {
          lastErr = err;
        }
      throw lastErr;
    } catch (err) {
      if (account) void destroyToken((account as TvAccount).refreshToken); // no TV took it
      this.#tvNote = { tone: "error", text: (err as Error).message, of };
    } finally {
      this.#render();
    }
  }

  /** Share settings opened: its page on the local network, for a phone's camera (share.ts), till it's closed. */
  #giveOpen(): void {
    this.#reports.did("shareOpen");
    const give = { server: Promise.resolve<ShareServer | null>(null), relay: false, error: "", note: "" };
    give.server = serveShare({ name: hostname().replace(/\.local$/, ""), version: VERSION, apk: null }).catch((err) => {
      give.error = err.code === "EADDRINUSE" ? `Another app here is using Foxhole's sharing port (${SHARE_PORT}).` : (err as Error).message;
      this.#render();
      return null;
    });
    this.#give = give;
    this.#render();
  }

  /** Keystrokes in Share settings: r the bridge and relay in it or not, c copies the link, esc closes it (and its page). */
  #giveKey(s: string, key: readline.Key): void {
    const g = this.#give!;
    const data = shareData(this.#settings, g.relay);
    if (key.name === "escape") {
      void g.server.then((server) => server?.close());
      this.#give = null;
    } else if (s === "r" && (this.#settings.relay || this.#settings.bridge)) (g.relay = !g.relay), (g.note = "");
    else if (s === "c" && data) {
      void copyText(shareLink(data)).then((ok) => {
        g.note = ok ? green("✓ copied the link") : yellow(process.platform === "linux" ? "couldn't copy: install wl-clipboard or xclip" : "couldn't copy to the clipboard");
        this.#render();
      });
    }
    this.#render();
  }

  /** Share settings: the QR code of its page (the settings in it) if it fits, what it shares, and the link. */
  #givePopup(frameHeight: number): string[] {
    const g = this.#give!;
    const data = shareData(this.#settings, g.relay);
    const lan = lanIp();
    let qr: string[] = [];
    try {
      if (data && lan) qr = qrLines(`http://${lan}:${SHARE_PORT}/#${data}`);
    } catch {
      /* too much for a QR code: the link alone */
    }
    const link = data ? shareLink(data) : "";
    const linkLines = link.match(/.{1,62}/g) ?? [];
    const center = (l: string) => " ".repeat(Math.max(0, Math.floor((62 - vw(l)) / 2))) + l;
    const wide = qr.length > 0 && vw(qr[0]) <= 62;
    const fits = wide && qr.length + linkLines.length + 14 <= frameHeight;
    const body = g.error
      ? wrap(g.error, 62).map(red)
      : !data
        ? [yellow("Nothing to share yet: no bridge or relay, and split tunneling as it comes.")]
        : [
            ...(fits
              ? ["", ...qr.map(center), "", "Scan it with the phone's camera, on this Wi-Fi: it opens these", "settings in Foxhole."]
              : [dim(!lan ? "Not on a network: no QR code to scan." : wide ? "A taller terminal shows its QR code." : "Its QR code is too big for a terminal: send the link instead.")]),
            "",
            ...sharedWhat(parseShared(data)!).map((w) => `${green("✓")} ${w}`),
            ...(g.relay && (this.#settings.relay || this.#settings.bridge)
              ? [yellow(this.#settings.relay && this.#settings.bridge ? "Anyone with this code or link can use your bridge and relay." : this.#settings.relay ? "Anyone with this code or link can use your relay." : "Anyone with this code or link can use your bridge.")]
              : []),
            ...(g.relay && this.#settings.bridge ? wrap("Every device that takes your bridge uses the same Worker: together they get its 100,000 free requests a day.", 62).map(yellow) : []),
            "",
            dim("Elsewhere? Send this link, to paste in Foxhole's Import settings:"),
            ...linkLines.map((l) => cyan(l)),
          ];
    const keys = [(this.#settings.relay || this.#settings.bridge) && (g.relay ? "r without Bridge & Relay" : "r with Bridge & Relay too"), data && "c copy the link", "esc back"].filter(Boolean).join(" · ");
    return box([...body, "", ...(g.note ? [g.note] : []), dim(keys)], { title: bold(cyan("⇪ Share settings")), width: 66 });
  }

  /**
   * Imports a settings link pasted (share.ts): its bridge and relay in place of these (Relay's switch as it was there),
   * its sites with these rules, its switches on.
   */
  async #import(text: string): Promise<void> {
    const shared = parseShared(text);
    this.#take = null;
    if (!shared) return;
    this.#reports.did("importSettings");
    const plan = importPlan(this.#settings, shared);
    if (plan.split) this.#saveSplit(plan.split);
    const { what: _, split: __, ...ways } = plan;
    if (plan.relay || plan.bridge) await this.#changeSetting(ways);
    if (plan.bridge && this.#settings.bridge === plan.bridge) void this.#lookBridges();
    if (plan.relay && plan.relayOn && this.#settings.relay === plan.relay) void this.#testRelay("import");
    const saved = (!plan.split || this.#settings.split === plan.split) && (!plan.relay || this.#settings.relay === plan.relay) && (!plan.bridge || this.#settings.bridge === plan.bridge);
    this.#settingsNote = saved ? green("✓ Imported: foxhole uses them from now on.") : this.#settingsNote || red("Couldn't save the settings file.");
    this.#render();
  }

  /**
   * Manage's Check of a relay kept (`of`: its Deployment ID; relayVerdict): its ID and auth key, and its script's code.
   * Its answer in Manage's help on its row, in short on the status line. The environment's ID and key, when set, are
   * what foxhole uses over Settings' first: checked in its place, and said so.
   */
  async #checkRelay(of: string): Promise<void> {
    if (this.#relayCheck?.tone === "busy") return;
    const env = ["FOXHOLE_RELAY_ID", "FOXHOLE_RELAY_KEY"].filter((k) => process.env[k]?.trim());
    this.#relayCheck = { tone: "busy", text: "", of };
    this.#render();
    const r = await this.#testRelay("check", null, of);
    if (!r) return;
    const fail = r.steps.find((x) => x.tone === "error" || x.tone === "warn");
    if (env.length && this.#relayCheck) this.#relayCheck.text += ` Checked with ${env.join(" and ")} from your environment, which foxhole uses over Settings.`;
    this.#message = r.tone === "ok" ? purple("✓ Relay works") : r.tone === "warn" ? yellow(`Relay works, with a problem: ${fail?.text ?? r.text}`) : red(fail?.text ?? r.text); // in full in Manage
    this.#render();
  }

  /** Manage's Check, of a test done (Check's, or the popup's): how it went, and what's wrong. */
  #checkLine(r: RelayReport): { tone: "ok" | "warn" | "error"; text: string } {
    if (r.tone === "ok") return { tone: "ok", text: `${r.title}: ${r.steps.map((x) => x.text.charAt(0).toLowerCase() + x.text.slice(1)).join(", ")}.` };
    return { tone: r.tone ?? "error", text: [`${r.title}.`, ...r.steps.filter((x) => x.tone !== "ok").map((x) => `${x.text}.`), r.text].join(" ") };
  }

  /**
   * Tests a relay (relaymode.ts relayTest): it answers with its ID and key, steadily and how fast, it reaches Mozilla,
   * and its script's current. `of`: the one kept with that Deployment ID; none, the one in use (the environment's, or
   * the first: loadRelay). `via`: check (Manage's Check: its row says how it went), or what turned it on (wizard,
   * device, import: a popup, step by step). A newer test leaves this one's answer unshown.
   */
  async #testRelay(via: string, from: string | null = null, of: string | null = null): Promise<RelayReport | null> {
    const kept = of ? relaysOf(this.#settings).find((r) => r.deploymentId === of) : null;
    const relay: RelayConfig | null = kept && !process.env.FOXHOLE_RELAY_ID?.trim() ? { url: relayUrl(kept.deploymentId), key: kept.authKey } : loadRelay({ ...this.#settings, relayOn: true });
    if (!relay) return null;
    const did = relayWay(relay).slice(3); // its Deployment ID, as the counts have it
    const id = ++this.#relayTests;
    const open = via !== "check";
    const put = (r: RelayReport) => {
      if (id !== this.#relayTests) return;
      this.#relayTest = { ...r, via, from, of: of ?? did, open: open && (this.#relayTest?.open ?? true) };
      if (r.tone) (this.#relayOld = r.old), (this.#relayOldId = r.old ? did : null), (this.#relayCheck = { ...this.#checkLine(r), of: of ?? did });
      this.#render();
    };
    this.#relayTest = null;
    const spin = setInterval(() => this.#relayTest?.open && this.#render(), 120); // its spinner turns
    const r = await relayTest({ relay, server: null }, put).finally(() => clearInterval(spin));
    put(r);
    log(`relay test (${via}): ${r.title}${r.steps.map((x) => `; ${x.tone}: ${x.text}`).join("")}`);
    return id === this.#relayTests ? r : null;
  }

  /** Keys while the relay's test popup is open: enter or esc closes it (the test goes on), r tests again, u updates an old script. */
  #relayTestKey(key: readline.Key): void {
    const r = this.#relayTest!;
    if (key.name === "return" || key.name === "escape") r.open = false;
    else if (key.name === "l") return this.#seeLogs(); // over it, closing back to it
    else if (key.name === "r" && r.tone && r.tone !== "ok") void this.#testRelay(r.via, r.from, r.of);
    else if (key.name === "u" && r.old) (r.open = false), this.#openRelayWizard(true);
    this.#render();
  }

  /** The relay just turned on, tested step by step: ✓, ! or ✕ once each is done. */
  #relayTestPopup(): string[] {
    const r = this.#relayTest!;
    const now = r.tone ? -1 : r.steps.findIndex((x) => !x.tone);
    const spin = "⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏"[Math.floor(Date.now() / 100) % 10];
    const mark = (x: RelayReport["steps"][number], i: number) =>
      x.tone === "ok" ? green("✓") : x.tone === "warn" ? yellow("!") : x.tone === "error" ? red("✕") : i === now ? purple(spin) : dim("·");
    const steps = r.steps.flatMap((x, i) => wrap(x.text, 52).map((l, j) => `${j ? " " : mark(x, i)} ${x.tone === null && i !== now ? dim(l) : l}`));
    const came =
      r.via === "device" ? `Your VPN relay came from ${r.from || "another device"}.`
      : r.via === "import" ? "Your VPN relay came with the settings you imported."
      : "Your VPN relay is set up.";
    // See logs once it didn't work, or not well (what the test found, logged), as the window's and the phone's; l works anyway
    const keys = !r.tone ? dim("checking… · esc close") : [r.tone !== "ok" && "r check again", r.old && "u update the script", r.tone !== "ok" && "l see logs", "enter done"].filter(Boolean).join(" · ");
    const color = r.tone === "ok" ? purple : r.tone === "warn" ? yellow : r.tone === "error" ? red : purple;
    return box(
      ["", bold(color(r.tone ? r.title : "Checking your relay…")), "", ...wrap(`${came} First, foxhole checks that it works, and how steadily.`, 54).map(dim), "", ...steps, ...(r.tone ? ["", ...wrap(r.text, 54)] : []), "", r.tone ? dim(keys) : keys, ""],
      { title: bold(purple(emoji("🟣 ") + "Relay")) },
    );
  }

  /**
   * Keystrokes while the relay's setup is open; it finishes by saving the relay, back in Settings. The bridge's
   * finishes once the bridge at the address pasted (the wizard's key after it, as in the code) answers, and is kept.
   */
  #wizardKeys(s: string, key: readline.Key): void {
    const w = this.#wizard!;
    const was = w.step;
    const further = () => w.step > was && this.#reports.did("setupStep", [w instanceof BridgeWizard ? "bridge" : "relay", w.step]);
    if (w instanceof BridgeWizard) {
      const done = w.key(s, key);
      further();
      this.#wizardKey = w.secret; // closed and opened again: the same key, so a Worker deployed with its code still fits
      if (done === "close") this.#wizard = null;
      else if (done) {
        this.#bridgeKey = done.key; // the Worker's address alone, typed in Settings next, is its link too
        const link = bridgeFromAddress(done.address, done.key);
        if (!link) w.refused("That isn't the Worker's address: copy it again from Cloudflare (it ends in .workers.dev)."); // the key's always one
        else {
          w.asking();
          // one more after the bridges kept, on another Cloudflare account (the window's bridgeFinish)
          void this.#addBridge(link).then((why) => {
            if (this.#wizard !== w) return; // closed meanwhile: Settings says how it went
            if (why) w.refused(why);
            else {
              // kept: Manage, on the bridge's row, says so; another bridge's setup makes another key
              this.#wizard = null;
              this.#wizardKey = null;
              this.#settingsOpen = true;
              this.#setSel = Math.max(0, this.#setRows().findIndex((it) => it.key === "bridges"));
              const note = this.#manage?.note ?? this.#settingsNote;
              this.#openManage("bridge");
              this.#manage!.sel = Math.max(0, this.#manageRows().findIndex((r) => r.kind === "bridge" && r.link === link));
              this.#manage!.note = note;
            }
            this.#render();
          });
        }
      }
      return this.#render();
    }
    const done = w.key(s, key);
    further();
    this.#understood = w.understood;
    if (done) this.#wizard = null;
    if (done && done !== "close") {
      // one more after the relays kept (the window's setRelay "wizard"); the same one again, or the update of the one
      // whose script was found older, in its place
      const kept = relaysOf(this.#settings);
      const at = kept.findIndex((r) => r.deploymentId === done.deploymentId);
      const old = this.#wizardUpdate && at < 0 ? kept.findIndex((r) => r.deploymentId === this.#relayOldId) : -1;
      const list = at >= 0 ? kept.map((r, i) => (i === at ? done : r)) : old >= 0 ? kept.map((r, i) => (i === old ? done : r)) : [...kept, done];
      this.#wizardUpdate = false;
      return void this.#changeSetting({ ...relaysPatch(list), relayOn: true }).then(() => {
        if (!relaysOf(this.#settings).some((r) => r.deploymentId === done.deploymentId)) return this.#render();
        // whether it works, at once, step by step (from the blocked popup too); then Manage, on its row
        this.#message = purple("✓ Relay set up");
        this.#settingsOpen = true;
        this.#setSel = Math.max(0, this.#setRows().findIndex((it) => it.key === "relays"));
        this.#openManage("relay");
        this.#manage!.sel = Math.max(0, this.#manageRows().findIndex((r) => r.kind === "relay" && r.relay.deploymentId === done.deploymentId));
        this.#relayCheck = null;
        void this.#testRelay("wizard", null, done.deploymentId);
      });
    }
    this.#render();
  }

  /** Keystrokes while Shield's popup is open: a list on or off, or a site stopped lately let through. */
  #shieldKey(key: readline.Key): void {
    const b = blockerOf(this.#settings.blocker);
    const fixed = LIST_IDS.length + 1; // the lists, and YouTube's ads
    const n = fixed + (blockerOn(b) ? this.#shieldRecent.length : 0); // and Recently blocked
    if (key.name === "t" && b.youtube && !this.#caOk) return void ((this.#trustAsk = "youtube"), (this.#trustFor = "youtube"), this.#render());
    switch (key.name) {
      case "escape":
      case "b":
        this.#shieldOpen = false;
        break;
      case "up":
      case "k":
        this.#shieldSel = (this.#shieldSel - 1 + n) % n;
        break;
      case "down":
      case "j":
        this.#shieldSel = (this.#shieldSel + 1) % n;
        break;
      case "return":
      case "space": {
        if (this.#shieldSel >= fixed) return this.#letThrough(this.#shieldSel - fixed);
        const id = LIST_IDS[this.#shieldSel];
        if (id) return this.#saveShield({ ...b, lists: LIST_IDS.filter((l) => (l === id) !== b.lists.includes(l)) });
        // YouTube's ads: turned on, apps found refusing the certificate are tried again, and it's asked for if need be
        const { youtube, ...rest } = b;
        if (youtube) return this.#saveShield(rest);
        forgetRefusers();
        this.#saveShield({ ...rest, youtube: true });
        return void caTrusted().then((ok) => {
          this.#caOk = ok;
          if (!ok) (this.#trustAsk = "youtube"), (this.#trustFor = "youtube");
          this.#render();
        });
      }
    }
    this.#render();
  }

  /** Recently blocked's `i`th site let through: an Allow rule for it (the window's Let through), the rows under it moving up. */
  #letThrough(i: number): void {
    const r = this.#shieldRecent[i];
    if (!r) return this.#render();
    const b = blockerOf(this.#settings.blocker);
    const match = parseSite(r.site) ?? r.site;
    const rules = b.rules ?? [];
    const had = rules.find((x) => x.match === match);
    this.#saveShield({ ...b, rules: had ? rules.map((x) => (x === had ? { match, via: "allow" as const } : x)) : [...rules, { match, via: "allow" as const }] });
    if (this.#shieldNote) return; // not saved: the note says why
    this.#shieldRecent = this.#shieldRecent.filter((x) => x !== r);
    this.#shieldSel = Math.min(this.#shieldSel, LIST_IDS.length + this.#shieldRecent.length); // the last one gone: the one before, or YouTube's
    this.#shieldNote = green(`✓ Let through: ${fit(match, 44)}`); // the help above says how
    this.#render();
  }

  /** Saves Shield's settings: the proxy and DNS read them live, macOS's DNS relay is told, and a list turned on is got. */
  #saveShield(blocker: Blocker): void {
    const next = { ...this.#settings, blocker };
    try {
      saveSettings(next);
    } catch (err) {
      this.#shieldNote = red(`Couldn't save: ${(err as Error).message}`);
      return this.#render();
    }
    this.#nowSet(next);
    this.#shieldNote = "";
    this.#global?.blockerChanged();
    void refreshBlocker();
    this.#render();
  }

  /** Keystrokes while the Split tunneling popup is open. */
  #splitKey(s: string, key: readline.Key): void {
    const sp = this.#settings.split;
    const n = sp.rules.length;
    const e = this.#splitEdit;
    if (this.#pick) return this.#pickKey(s, key);
    if (e !== null) {
      if (key.name === "tab") return void (this.#nextRecent(), this.#render());
      if (s === "?") return void this.#check(e);
      this.#splitTab = null;
      if (key.name !== "return" && this.#checkLines) (this.#checkLines = this.#checked = null), (this.#splitNote = ""); // a check of what was typed before
      if (key.name === "escape") this.#splitEdit = null;
      else if (key.name === "return") return this.#addRule(e);
      else if (key.name === "backspace") this.#splitEdit = e.slice(0, -1);
      else if (s && s.length === 1 && s > " " && !key.ctrl && !key.meta && e.length < 253) this.#splitEdit = e + s;
      return this.#render();
    }
    const sel = this.#splitSel;
    switch (key.name) {
      case "escape":
      case "t":
        this.#splitOpen = false;
        break;
      case "up":
      case "k":
        this.#splitSel = (sel - 1 + n + 2) % (n + 2);
        break;
      case "down":
      case "j":
        this.#splitSel = (sel + 1) % (n + 2);
        break;
      case "return":
      case "space":
        if (sel === 0) return this.#saveSplit({ ...sp, default: flip(sp.default) });
        if (sel <= n) return this.#saveSplit({ ...sp, rules: sp.rules.map((r, i) => (i === sel - 1 ? { ...r, via: flip(r.via) } : r)) });
        this.#splitEdit = "";
        this.#splitNote = "";
        break;
      case "a":
        this.#splitSel = n + 1;
        this.#splitEdit = "";
        this.#splitNote = "";
        break;
      case "x":
      case "delete":
      case "backspace":
        if (sel >= 1 && sel <= n) return this.#saveSplit({ ...sp, rules: sp.rules.filter((_, i) => i !== sel - 1) });
        break;
      case "i":
      case "r": {
        // smart: Iran's (i) or Russia's (r) sites direct (smart.ts), the one picked's key again for none; save data
        // stays as it was for Iran's next time
        if (sp.default !== "vpn") break;
        const c: SmartCountry = key.name === "i" ? "ir" : "ru";
        return this.#saveSplit(withCountry(sp, countryOf(sp) === c ? null : c));
      }
      case "s": {
        if (sp.default !== "vpn" || countryOf(sp) !== "ir") break;
        const { probe, ...rest } = sp;
        this.#saveSplit(probe ? rest : { ...rest, probe: true });
        if (!probe) this.#splitNote = dim("Other sites are tried directly first: your provider sees which.");
        break;
      }
      case "p":
        this.#pick = { query: "", sel: 0 };
        this.#splitNote = "";
        void listApps().then((a) => ((this.#apps = a.map((x) => x.name)), this.#render()), () => {});
    }
    this.#render();
  }

  /** The app picker's rows: the apps not listed yet that have what's searched for, those starting with it first; none found, the typed name itself. */
  #pickRows(): { name: string; typed?: boolean }[] {
    const q = this.#pick?.query.trim().toLowerCase() ?? "";
    const listed = new Set(this.#settings.split.rules.map((r) => r.match.toLowerCase()));
    const has = this.#apps.filter((a) => !listed.has(`app:${a.toLowerCase()}`) && a.toLowerCase().includes(q));
    const rows = [...has.filter((a) => a.toLowerCase().startsWith(q)), ...has.filter((a) => !a.toLowerCase().startsWith(q))].map((name) => ({ name }));
    return rows.length || !q ? rows : [{ name: this.#pick!.query.trim(), typed: true }];
  }

  /** Keystrokes in the app picker: typing searches, ↑↓ pick, enter adds, esc goes back to the rules. */
  #pickKey(s: string, key: readline.Key): void {
    const pick = this.#pick!;
    const rows = this.#pickRows();
    if (key.name === "escape") this.#pick = null;
    else if (key.name === "up") pick.sel = Math.max(0, pick.sel - 1);
    else if (key.name === "down") pick.sel = Math.min(rows.length - 1, pick.sel + 1);
    else if (key.name === "pageup") pick.sel = Math.max(0, pick.sel - 10);
    else if (key.name === "pagedown") pick.sel = Math.min(rows.length - 1, pick.sel + 10);
    else if (key.name === "return") {
      const row = rows[pick.sel];
      if (!row) return;
      this.#pick = null;
      return this.#addRule(`app:${row.name}`);
    } else if (key.name === "backspace") (pick.query = pick.query.slice(0, -1)), (pick.sel = 0);
    else if (s && s.length === 1 && s >= " " && !key.ctrl && !key.meta && pick.query.length < 60) (pick.query += s), (pick.sel = 0);
    this.#render();
  }

  /** Adds a typed site or app, going the other way than everything else. */
  #addRule(text: string): void {
    const sp = this.#settings.split;
    const match = parseRule(text);
    if (!match) {
      this.#splitNote = red(text.trim() ? `Not a site or an app: “${fit(text.trim(), 20)}”. Try *.ir or Telegram.` : "Type a site or an app first.");
      return this.#render();
    }
    this.#splitEdit = null;
    const via = this.#checked?.site === match ? this.#checked.via : null; // the check's offer
    this.#checkLines = this.#checked = null;
    const i = sp.rules.findIndex((r) => r.match.toLowerCase() === match.toLowerCase());
    if (i >= 0 && via && sp.rules[i].via !== via) {
      this.#splitSel = i + 1;
      return this.#saveSplit({ ...sp, rules: sp.rules.map((r, j) => (j === i ? { ...r, via } : r)) });
    }
    if (i >= 0) {
      this.#splitSel = i + 1;
      this.#splitNote = yellow(`${match} is already in the list.`);
      return this.#render();
    }
    this.#splitSel = sp.rules.length + 1; // the new row
    this.#saveSplit({ ...sp, rules: [...sp.rules, { match, via: via ?? flip(sp.default) }] });
  }

  /** Blocked or sanctioned? The typed site tried directly and, connected, through the VPN (proxy.ts checkSite). */
  async #check(text: string): Promise<void> {
    const site = parseSite(text);
    if (!site || !/^[a-z0-9-]+(\.[a-z0-9-]+)+$/.test(site)) {
      this.#splitNote = red("Type a site's name to check it, like x.com.");
      return this.#render();
    }
    const vpn = this.#active && this.#active !== RELAY_ROW;
    this.#checkLines = [cyan(`Checking ${fit(site, 40)}…`), dim(vpn ? "Directly and through the VPN: a few seconds." : "Directly: a few seconds.")];
    this.#splitNote = "";
    this.#render();
    const got = await checkSite(vpn ? this.#conn : null, site);
    if (this.#splitEdit === null || parseSite(this.#splitEdit) !== site) return; // typed over meanwhile
    const country = countryOf(this.#settings.split); // Russia's picked: Russia's filter, and no Iranian sanctions
    const verdict = verdictOf(site, got.direct, got.vpn, country);
    const [title, more] = verdictText(verdict, got.direct, got.vpn, country);
    const want = wantOf(verdict);
    const now = wayOf(site);
    this.#checked = want && now !== "probe" && now !== want ? { site, via: want } : null;
    const tone = verdict === "blocked" ? red : verdict === "sanctioned" || verdict === "partly" ? yellow : verdict === "open" ? green : bold;
    const way = now === "probe" ? "Save data sends it the way it opens." : `It ${now === "vpn" ? "uses the VPN" : "goes direct"} now.`;
    // three lines where typing's help has two: the smart line isn't there while typing
    // and Shield's, which the check itself goes past: from the window, or Shield's Recently blocked (b) once it's tried
    const by = blocked(site);
    const shield = by ? [red(by === "rule" ? "Shield blocks it: one of your own rules." : `Shield blocks it: it's on the ${LIST_NAMES[by]} list.`)] : [];
    this.#checkLines = [tone(bold(title)), `directly: ${tryText(got.direct)} · VPN: ${tryText(got.vpn)}`, dim(more), ...shield];
    this.#splitNote = this.#checked ? `${way} ${cyan(`enter: ${want === "vpn" ? "use the VPN for it" : "send it direct"}`)}` : dim(way);
    this.#render();
  }

  /** Tab while typing: the next site seen lately, or app on this computer, that has what was typed, and isn't listed yet. */
  #nextRecent(): void {
    const tab = (this.#splitTab ??= { query: this.#splitEdit ?? "", i: -1 });
    const listed = new Set(this.#settings.split.rules.map((r) => r.match.toLowerCase()));
    const q = tab.query.toLowerCase();
    const found = [...recentSites, ...this.#apps.map((a) => `app:${a}`)].filter((x) => x.toLowerCase().includes(q) && !listed.has(x.toLowerCase()));
    if (!found.length) {
      this.#splitNote = dim(tab.query ? `No site seen lately nor app has “${fit(tab.query, 24)}”.` : "No sites seen yet: browse through foxhole first.");
      return;
    }
    tab.i = (tab.i + 1) % found.length;
    this.#splitEdit = found[tab.i];
    this.#splitNote = dim(`${tab.i + 1} of ${found.length} seen lately or apps · tab next`);
  }

  /** The settings, changed and saved: counted, with usage reports on (reports.ts). */
  #nowSet(next: Settings): void {
    for (const e of countedChange(this.#settings, next)) this.#reports.count(e);
    this.#settings = next;
  }

  /** Saves the rules: the proxy reads them live, so the next connection follows them. */
  #saveSplit(split: Split): void {
    const next = { ...this.#settings, split };
    try {
      saveSettings(next);
    } catch (err) {
      this.#splitNote = red(`Couldn't save: ${(err as Error).message}`);
      return this.#render();
    }
    this.#nowSet(next);
    this.#global?.splitChanged();
    this.#splitNote = "";
    this.#splitSel = Math.min(this.#splitSel, split.rules.length + 1);
    this.#render();
  }

  /** Looks up, in the background, whether a firewall would keep other devices off the proxy's port. */
  #checkFirewall(): void {
    void firewallHint(this.#settings.port).then((hint) => ((this.#fwHint = hint), this.#render()));
  }

  /** Saves a change and applies it: a new address or port restarts a running proxy. */
  async #changeSetting(patch: Partial<Settings>): Promise<void> {
    const next = { ...this.#settings, ...patch };
    try {
      saveSettings(next);
    } catch (err) {
      this.#settingsNote = red(`Couldn't save: ${(err as Error).message}`);
      return this.#render();
    }
    this.#nowSet(next);
    this.#settingsNote = "";
    if ("relay" in patch || "moreRelays" in patch || "relayOn" in patch) {
      if ("relay" in patch && !next.relay) (this.#relayTests++, (this.#relayTest = null));
      // one found older gone, or none at all: what's known of its script is no more
      if ("relay" in patch && (!next.relay || !relaysOf(next).some((r) => r.deploymentId === this.#relayOldId))) (this.#relayOld = false), (this.#relayOldId = null);
      if (this.#relayCheck && !relaysOf(next).some((r) => r.deploymentId === this.#relayCheck!.of)) this.#relayCheck = null;
      useRelay(loadRelay(next)); // takes effect at once, no restart
      this.#setList(this.#list);
      this.#followRelay(); // relay mode follows: through the new relay or the other way, or off without one
      // what a blocked Mozilla held up comes through it now: the server list, and the VPN's token (the data row fills in)
      if (loadRelay(next)) {
        if (!this.#list.length && !this.#loading) void this.#loadList().then(() => this.#render());
        this.#refreshUsage();
      }
    }
    if ("bridge" in patch || "moreBridges" in patch) {
      // at once, no restart: each location's server through it is in the list (or gone from it), and looked at
      useBridge(bridgesOf(next));
      this.#watch.forget();
      this.#setList(withBridge(this.#list));
      this.#look(true);
      // what a blocked Mozilla held up may come through it now: the server list, and the VPN's token
      if (next.bridge) {
        if (!this.#list.length && !this.#loading) void this.#loadList().then(() => this.#render());
        this.#refreshUsage();
      }
      this.#followRelay(); // Relay through Cloudflare: through the new bridge, or the other way, or off
    }
    if ("smartDns" in patch) this.#followSmartDns();
    if ("share" in patch || "port" in patch) {
      this.#host = proxyHost(next);
      this.#port = next.port;
      this.#checkFirewall();
      await this.#restartProxy();
    }
    this.#render();
  }

  /** Whole-system mode is over: Smart DNS has port 53 again, if it stepped aside. */
  #smartDnsBack(): void {
    if (!this.#smartDnsYields) return;
    this.#smartDnsYields = false;
    void this.#followSmartDns();
  }

  /**
   * Starts or stops Smart DNS as Settings has it, out of a Mac's whole-system mode's way, and moves it to the network's
   * new address. Resolves once done. A port it can't have is said in Settings.
   */
  #followSmartDns(): Promise<void> {
    return (this.#smartDnsTurn = this.#smartDnsTurn.then(async () => {
      const want = !!this.#settings.smartDns && !this.#smartDnsYields;
      const host = smartDnsHost(lanIp());
      if (this.#smartDns && (!want || this.#smartDnsAt !== host)) {
        this.#smartDns.close();
        this.#smartDns = null;
      }
      if (!want) this.#smartDnsError = "";
      if (want && !this.#smartDns) {
        try {
          if (!host) throw new Error("This computer isn't on a local network.");
          this.#smartDns = await startSmartDns(this.#conn, { host, self: () => lanIp(), vpn: () => !!this.#active && this.#active !== RELAY_ROW });
          this.#smartDnsAt = host;
          this.#smartDnsError = "";
        } catch (err) {
          this.#smartDnsError = smartDnsProblem(err as NodeJS.ErrnoException);
        }
      }
      // only with port 53 held: then no whole-system session, here or in another Foxhole, has the tun
      await this.#followGateway(GATEWAY && want && !!this.#smartDns);
      this.#render();
    }));
  }

  /** The router runs even with the VPN off: the device gets all its Internet through it. As the desktop app's. */
  async #followGateway(want: boolean): Promise<void> {
    if (this.#gateway && (!want || this.#gatewayPort !== this.#port)) {
      await this.#gateway().catch(() => {});
      this.#gateway = null;
    }
    if (!want) (this.#gatewayError = ""), (this.#routerNeedsHelper = false);
    if (!want || this.#gateway) return;
    const proxyPort = this.#port;
    try {
      this.#routerNeedsHelper = !(await helperReady());
      if (this.#routerNeedsHelper) return; // Settings asks
      const helper = await helperFor("", () => this.#tun2socks());
      if (!helper) throw new Error("The network helper isn't ready.");
      this.#gateway = await startGateway({
        ...helper,
        proxyPort,
        onExit: (code) => {
          const stop = this.#gateway;
          this.#gateway = null;
          this.#gatewayError = `tun2socks stopped (${code})`;
          void stop?.().catch(() => {}).finally(() => this.#render());
        },
      });
      this.#gatewayPort = proxyPort;
      this.#gatewayError = "";
    } catch (err) {
      this.#gatewayError = (err as Error).message;
    }
  }

  /** Moves a running proxy to the current address and port. Not in global mode: tun2socks is tied to the old one. */
  /** Starts the proxy on the current address, and remembers which that is. */
  #startProxy(): Promise<ProxyHandle> {
    this.#proxyAt = `${this.#host}:${this.#port}`;
    return startProxy(this.#conn, this.#host, this.#port, this.#login);
  }

  async #restartProxy(): Promise<void> {
    if (!this.#proxy) return;
    if (this.#global) {
      // only a real change waits for global off (sharing switched on and back off isn't one)
      this.#proxyStale = `${this.#host}:${this.#port}` !== this.#proxyAt;
      this.#settingsNote = this.#proxyStale ? yellow("Applies when global mode is turned off.") : "";
      return;
    }
    this.#proxyStale = false;
    this.#busy = true;
    this.#render();
    try {
      await this.#proxy.close();
      this.#proxy = null;
      this.#proxy = await this.#startProxy();
      this.#message = green(`proxy now on ${this.#proxyAddr()}`);
    } catch (err) {
      // e.g. the port is taken: nothing listens now, so say disconnected
      this.#active = null;
      this.#message = red(`proxy couldn't start on ${this.#host}:${this.#port}: ${(err as Error).message} — disconnected`);
    } finally {
      this.#busy = false;
      this.#refreshNet();
    }
  }

  /** A way's day as Settings shows it (the window's #dayOf): this device's requests through it today, of how many, and its data; till when it's spent. */
  #dayOf(key: string): WayDay {
    const bytes = usedData(key);
    return { today: used(key), day: key.startsWith("gs:") ? RELAY_DAY : BRIDGE_DAY, data: bytes >= 1000 ? sizeOf(bytes) : null, spent: spentUntil(key) };
  }

  /** The bridges' days, and the relays', in their order (Settings' summary, and Manage's rows). */
  #days(): { bridges: (WayDay & { link: string })[]; relays: (WayDay & { relay: Relay })[] } {
    const bridges = bridgesOf(this.#settings), relays = relaysOf(this.#settings);
    const spares = spareBridges(bridges), spare = spareOf(relays.map((r) => r.deploymentId));
    return {
      bridges: bridges.map((link) => ({ link, spare: spares.includes(link), ...this.#dayOf(bridgeWay(link)) })),
      relays: relays.map((relay) => ({ relay, spare: relay.deploymentId === spare, ...this.#dayOf(relayWay({ url: relayUrl(relay.deploymentId) })) })),
    };
  }

  /** A way kept, in short for its Settings row (the room's 21 columns): how many, and the percent of today's left, colored as it stands. */
  #waysValue(list: readonly WayDay[], one: string, many: string): string {
    const d = dayLeft(list);
    if (!d) return dim("none · ⏎ set up");
    const words = `${list.length === 1 ? `1 ${one}` : `${list.length} ${many}`} · ${d.pct} left`;
    return d.tone === "spent" ? red(words) : d.tone === "low" ? yellow(words) : green(words);
  }

  #settingsPopup(frameHeight = Infinity): string[] {
    if (this.#manage) return this.#managePopup(frameHeight);
    const s = this.#settings;
    const e = this.#edit;
    const cursor = cyan("▏");
    const days = this.#days();
    const relayOnNow = relayEnabled(s);
    const kept = this.#relayKept();
    const values = [
      onOff(s.share),
      e?.key === "port" ? e.text + cursor : String(s.port),
      e?.key === "username" ? e.text + cursor : s.username || dim("optional"),
      e?.key === "password" ? "•".repeat(e.text.length) + cursor : s.password ? "••••••••" : dim("optional"),
      dim("⏎ QR code for your phone"),
      onOff(!!s.smartDns) + (s.smartDns && this.#smartDnsYields ? yellow("  paused") : s.smartDns && this.#smartDnsError ? red("  ✗ can't start") : s.smartDns && this.#routerNeedsHelper ? yellow("  a allow Telegram") : ""),
      (blockerOf(s.blocker).lists.length ? green(`${blockerOf(s.blocker).lists.length} of ${LIST_IDS.length} lists`) + (blockedSites() ? dim(` · ${blockedSites().toLocaleString("en-US")} sites blocked`) : "") : dim("off")) + dim("  ⏎ or b"),
      e?.key === "tv" ? e.text + cursor : dim("⏎ type its code"),
      THEMES.map((t) => (t === this.#theme ? green : dim)(t)).join(dim(" · ")),
      onOff(!!this.#reports.state()?.on),
      this.#newsValue(),
      dim("⏎ QR code and link"),
      e?.key === "take" ? (e.text.length > 23 ? "…" + e.text.slice(-22) : e.text) + cursor : this.#take ? yellow("⏎ import") : dim("⏎ paste a link"),
      // the Bridge and Relay in short (the window's sections): each way's kept ones, and what's left of today; Enter: Manage
      this.#waysValue(days.bridges, "Worker", "Workers"),
      e?.key === "bridgeSend" ? e.text + cursor : dim("⏎ type its code"),
      days.relays.length && !relayOnNow ? dim("kept · Relay is off") : this.#waysValue(days.relays, "script", "scripts"),
      onOff(relayOnNow) + (kept && !relayOnNow ? dim("  yours are kept") : ""),
      e?.key === "relaySend" ? e.text + cursor : dim("⏎ type its code"),
      this.#caOk === undefined ? dim("…") : this.#caOk ? green("trusted") + dim("  ⏎ remove") : yellow("not trusted") + dim("  ⏎ trust"),
    ].filter((_, i) => shown(ALL_SETTINGS[i].key));
    const setRows = this.#setRows();
    // where the Bridge's rows start: the last ones, in an orange box and a purple one (Relay's, from "relays")
    const waysAt = setRows.findIndex((it) => it.key === "bridges");
    const w = Math.max(...SETTINGS.map((it) => it.label.length));
    const rows = setRows.map((it, i) => {
      const here = i === this.#setSel;
      const label = it.label.padEnd(i < waysAt ? w : w - 2); // in the ways' boxes too, the values line up
      return `${here ? cyan("❯") : " "} ${here ? bold(label) : label}   ${values[SETTINGS.indexOf(it)]}`;
    });
    const loginHelp = (what: string) =>
      e?.key === what
        ? [dim(`Type the ${what} · enter save (empty: none) · esc cancel`)]
        : [dim("Asked from other devices when sharing is on; apps on"), dim("this computer don't need it. Optional: empty means no login.")];
    const lines = (text: string, paint = dim) => wrap(text, 62).map(paint);
    // what needs doing about each way kept, under its box (the window's sections' warnings): an older Worker, all bridges spent; an older script
    const warn = waysWarn(days.bridges.map((b) => ({ host: bridgeHost(b.link), need: this.#watch.need(b.link), fault: this.#watch.fault(b.link), spent: b.spent })), this.#relayOld);
    // the Bridge's rows in Cloudflare's orange, then Relay's in its purple, each a part of foxhole of its own (as in the
    // desktop app); 62: the popup's 66 less a box's sides. Relay's rows start at its line (always shown)
    const relayAt = setRows.findIndex((it) => it.key === "relays");
    const bridgeWarn = warn.bridge ? lines(warn.bridge, yellow) : [];
    const list = [
      ...rows.slice(0, waysAt),
      ...box(rows.slice(waysAt, relayAt), { width: 62, color: orange, title: bold(orange("Bridge")) }),
      ...bridgeWarn,
      ...box(rows.slice(relayAt), { width: 62, color: purple, title: bold(purple("Relay")) }),
      ...(warn.relay ? lines(warn.relay, yellow) : []),
    ];
    const note = this.#settingsNote.split("\n");
    // a short window (80×24): no blank lines over the rows, under them or over the keys, so the help and the keys fit
    const short = frameHeight - 7 - list.length - note.length < 3;
    const gap = short ? [] : [""];
    const foot = [...(short && !this.#settingsNote ? [] : note), dim("↑↓ select · enter change · esc close")];
    const head = [...gap, ...list, ...gap];
    // a click's row (#mouse): each box has a line over its rows and one under them, the bridge's warning between them
    const at = (from: number, to: number) => Array.from({ length: to - from }, (_, k) => from + k);
    this.#setLines = [...gap.map(() => -1), ...at(0, waysAt), -1, ...at(waysAt, relayAt), -1, ...bridgeWarn.map(() => -1), -1, ...at(relayAt, setRows.length)];
    // the help's room, the popup within the frame (overlay's margin and the popup's border, above and below)
    const room = frameHeight - 4 - head.length - foot.length;
    /** A row's help in the room there is: `must` and `end` stay, `more`'s paragraphs go from the last as it's short. */
    const inRoom = (must: string[], more: string[][], end: string[]): string[] => {
      const kept = [...more];
      while (kept.length && must.length + kept.flat().length + end.length > room) kept.pop();
      return [...must, ...kept.flat(), ...end];
    };
    // each way in full, as the window's summary says it: how many, and today's left of all their days
    const sum = waysSum(days.bridges, days.relays, relayOnNow);
    const tone = (list: readonly WayDay[]) => ({ spent: red, low: yellow, ok: purple })[dayLeft(list)?.tone ?? "ok"];
    const counted = lines("Since midnight UTC, from this device: other devices using them aren't counted here.");
    const bridgeAbout = lines("A free Worker on your own Cloudflare account carries Firefox VPN to the locations this network blocks, and Mozilla's sign-in and Foxhole's updates where they're blocked. Tried before Relay.");
    const bridgeTone = (list: readonly WayDay[]) => ({ spent: red, low: yellow, ok: orange })[dayLeft(list)?.tone ?? "ok"];
    const relayAbout = lines("A free Apps Script on your own Google account reaches Mozilla for Foxhole where neither Mozilla nor the bridge answers, or Mozilla refuses your country.");
    const tvNote = (of: "tv" | "bridgeSend" | "relaySend") => (this.#tvNote?.of === of ? wrap(this.#tvNote.text, 62).map({ ok: green, error: red, busy: dim }[this.#tvNote.tone]) : []);
    const help = {
      share: s.share
        ? [
            `Set your phone's Wi-Fi proxy to ${bold(cyan(`${lanIp() ?? "this computer's IP"}:${s.port}`))}.`,
            s.username || s.password
              ? dim("Devices sign in with the username and password below.")
              : yellow("No password: anyone on this network can use it. Set one below."),
            ...(this.#fwHint ? [dim("If they can't connect, open the port in the firewall:"), ...this.#fwHint.map((c) => cyan(c))] : []),
          ]
        : [dim("Only this computer can use the proxy."), dim("Turn on to use the VPN from your phone, on the same Wi-Fi.")],
      port: e?.key === "port"
        ? [dim("Type the new port · enter save · esc cancel")]
        : [dim("One port serves SOCKS5 and HTTP. Default 1080.")],
      username: loginHelp("username"),
      password: loginHelp("password"),
      telegram: [dim("Telegram through the VPN, other apps not: its proxy set by a"), dim("QR code on your phone, or in a click on this computer.")],
      smartDns: !s.smartDns
        ? [dim("YouTube and blocked or sanctioned sites on a TV, a console or an"), dim("iPhone, with no app: only its DNS is set to this computer.")]
        : this.#smartDnsYields
          ? [yellow("On a Mac it works in Proxy only mode: Whole system mode needs"), yellow("port 53 for its own DNS.")]
          : this.#smartDnsError
          ? wrap(this.#smartDnsError, 62).map(red)
          : [
              `Set the TV's or console's DNS to ${bold(cyan(lanIp() ?? "this computer's IP"))}.`,
              this.#active ? dim("Only the web and WhatsApp's messages: not games or calls.") : yellow("Connect first: till then it gets the network's own answers."),
              dim("An iPhone's apps need Local Network on, in Privacy & Security."),
              ...(!GATEWAY
                ? [dim("Telegram doesn't use DNS: its QR code is in the row above.")]
                : this.#routerNeedsHelper
                  ? [yellow("Telegram doesn't use DNS: this computer has to be the device's"), yellow(`router, which needs your permission once: press ${bold("a")}.`)]
                  : this.#gatewayError
                    ? [yellow("Telegram: this computer couldn't become the device's router:"), ...wrap(this.#gatewayError, 62).map(red)]
                    : [
                        dim("Telegram doesn't use DNS: in the device's Wi-Fi details, set"),
                        `${dim("Configure IP to Manual, keep its address and mask, and set")}`,
                        `${dim("Router to")} ${bold(cyan(lanIp() ?? "this computer's IP"))}${dim(".")}`,
                        yellow("All its Internet then goes through this computer: set it back"),
                        yellow("to Automatic while this computer is off or asleep."),
                      ]),
            ],
      shield: [dim("Blocks ads, trackers, malware and more before they load, in"), dim("every app in Whole system mode, else in apps using the proxy.")],
      tv: [
        ...(e?.key === "tv"
          ? [
              dim("Type the 6-character code on its screen · enter send · esc cancel"),
              ...(this.#ways() ? [`${this.#tvRelay ? green("✓") : dim("✗")} ${this.#tvRelay ? "Bridge & Relay too" : dim("Bridge & Relay too")}${dim("  tab change")}`] : []),
              // the bridge going along: the other device uses the same Worker, and its requests a day
              ...(this.#tvRelay && this.#settings.bridge ? lines("Every device you send your bridge to uses the same Worker: together they get its 100,000 free requests a day.") : []),
            ]
          : [dim("A TV, phone or computer on this Wi-Fi, showing Foxhole's code"), dim("(a phone or computer: Sign in from another device): send it"), dim(`a sign-in of the account in use${this.#ways() ? ", with your bridge and relay" : ""}.`)]),
        ...tvNote("tv"),
      ],
      theme: lines(
        this.#theme !== "system"
          ? `${this.#theme === "dark" ? "Dark" : "Light"}, whatever the terminal is. The desktop app has a theme of its own, in its Settings.`
          : this.#own
            ? `As the terminal is: ${this.#own}. The desktop app has a theme of its own, in its Settings.`
            : "As the terminal is. This one doesn't say, so it's dark: pick light if yours is a light one.",
      ),
      reports: lines("Foxhole's version, your device and system, which features you use, how often and for how long, and how well it works, sent to Google Analytics through the VPN with a random ID. Turning this off deletes the ID."),
      news: [dim("What's new around Foxhole, from its developer. A new post is"), dim("said once, under the buttons; all of them stay here.")],
      give: [dim("Your bridge, relay and split tunneling, for the family's other"), dim("devices: a QR code for a phone to scan, or a link to send.")],
      take: e?.key === "take"
        ? [dim("Paste a Foxhole settings link · enter check · esc cancel")]
        : this.#take
          ? [
              ...this.#take.what.map((w) => `${green("✓")} ${w}`),
              ...(this.#take.what.some((w) => w.startsWith("VPN relay") || w.startsWith("Bridge "))
                ? wrap("A bridge or relay is run by whoever made it, and sees where your traffic goes: take one only from someone you trust.", 62).map(yellow)
                : []),
              dim("enter import · esc cancel"),
            ]
          : [dim("Settings someone shared with you: paste their link"), dim("(foxhole://settings…), see what it changes, then import it.")],
      // what they are goes first where the popup's short of room (inRoom): what's left of today and the keys stay
      bridges: inRoom(
        lines(sum.bridge, days.bridges.length ? bridgeTone(days.bridges) : dim),
        days.bridges.length ? [counted, bridgeAbout] : [bridgeAbout],
        [dim(days.bridges.length ? "enter manage them: add, check, copy their code, remove" : "enter set one up, step by step, or add a link")],
      ),
      relays: inRoom(
        lines(sum.relay, days.relays.length && relayOnNow ? tone(days.relays) : dim),
        days.relays.length && relayOnNow ? [counted, relayAbout] : [relayAbout],
        [dim(days.relays.length ? "enter manage them: add, check, remove" : "enter set one up, step by step, or add one")],
      ),
      relayOn: inRoom(
        lines(
          relayOnNow
            ? "On: Firefox VPN goes through your relays when neither Mozilla nor the bridge answers, or Mozilla refuses your country, and Relay is in Locations."
            : "Off: your relays are kept, and not used. Relay isn't in Locations.",
        ),
        [],
        [],
      ),
      bridgeSend: inRoom(
        e?.key === "bridgeSend"
          ? [dim("Type the 6-character code on its screen · enter send · esc cancel")]
          : lines("A TV, phone or computer on this Wi-Fi, showing Foxhole's code: send it your bridges. No sign-in goes with them, and its relays stay as they are."),
        [lines("Every device you send your bridge to uses the same Worker: together they get its 100,000 free requests a day.")],
        tvNote("bridgeSend"),
      ),
      relaySend: inRoom(
        e?.key === "relaySend"
          ? [dim("Type the 6-character code on its screen · enter send · esc cancel")]
          : lines("A TV, phone or computer on this Wi-Fi, showing Foxhole's code: send it your relays, with Relay's switch. No sign-in goes with them, and its bridges stay as they are."),
        [],
        tvNote("relaySend"),
      ),
      relayCert: [
        dim("Relay mode opens sites' encryption on this computer, with"),
        dim("certificates from foxhole's own authority, made here alone."),
        `Terminal tools: ${cyan(process.platform === "win32" ? "foxhole env | iex" : 'eval "$(foxhole env)"')}`,
      ],
    }[setRows[Math.min(this.#setSel, setRows.length - 1)].key];
    return box([...head, ...(help ?? []), ...foot], { title: bold(cyan(`${emoji("⚙ ")}Settings`)), width: 66 });
  }

  /**
   * A way's Manage (the window's #ways-modal): the bridges in Cloudflare's orange, or the relays in Relay's purple, a
   * row each with what this device has sent through it today, of its day (spent: when it's back), and the ways to add
   * one. The row's own words in the help.
   */
  #managePopup(frameHeight = Infinity): string[] {
    const m = this.#manage!;
    const color = m.way === "bridge" ? orange : purple;
    const rows = this.#manageRows();
    const sel = Math.min(m.sel, rows.length - 1);
    const days = this.#days();
    const cursor = cyan("▏");
    const lines = (text: string, paint = dim) => wrap(text, 62).map(paint);
    const day = (d: WayDay) =>
      d.spent ? red(`spent · back ${clock(d.spent)}`) : (d.day - d.today) / d.day <= 0.2 ? yellow(`${num(d.today)} of ${num(d.day)}`) : dim(`${num(d.today)} of ${num(d.day)}`);
    const pick = (i: number) => (i === sel ? cyan("❯") : " ");
    const name = (i: number, text: string) => (i === sel ? bold(text) : text);
    const typing = (kind: "bridge" | "relay") => {
      const t = m.edit?.kind === kind ? m.edit.text : null;
      if (t === null) return null;
      // a bridge's link is a secret, and a relay's key: what's typed masked (an ID shown), its tail as it goes
      const shown = kind === "bridge" ? "•".repeat(t.length) : t.replace(/(\S+\s+)(\S*)$/, (_, id: string, key: string) => id + "•".repeat(key.length));
      return (shown.length > 50 ? "…" + shown.slice(-49) : shown) + cursor;
    };
    const out: string[] = [];
    // its head: its kept ones in short (as Settings' row), and what it carries (the window's Manage's)
    const head = (title: string, value: string, what: string) => {
      out.push("", `${bold(color(title))}${" ".repeat(Math.max(1, 60 - vw(title) - vw(value)))}${value}`, dim(what));
    };
    if (m.way === "bridge") head("Cloudflare Bridge", this.#waysValue(days.bridges, "Worker", "Workers").replace("none · ⏎ set up", "not set up yet"), "All of Firefox VPN, for every app: no certificate");
    else
      head(
        "Google Relay",
        days.relays.length && !relayEnabled(this.#settings) ? dim("kept · Relay is off") : this.#waysValue(days.relays, "script", "scripts").replace("none · ⏎ set up", "not set up yet"),
        "Web pages only, through Foxhole's own certificate",
      );
    rows.forEach((r, i) => {
      if (r.kind === "bridge") {
        const d = days.bridges.find((b) => b.link === r.link)!;
        const n = days.bridges.indexOf(d) + 1;
        const need = this.#watch.need(r.link);
        const old = need === "stop" || need === "urgent" ? red(" update") : this.#watch.fault(r.link) ? red(" not working") : need ? yellow(" older") : d.spare ? dim(" spare") : "";
        const host = fit(bridgeHost(r.link), 36 - vw(old));
        out.push(`${pick(i)} ${dim(String(n))} ${name(i, host)}${old}${" ".repeat(Math.max(1, 58 - 3 - vw(host) - vw(old) - vw(day(d))))}${day(d)}`);
      } else if (r.kind === "addBridge") out.push(`${pick(i)} ${cyan("+")} ${typing("bridge") ?? name(i, "Add a bridge's link")}`);
      else if (r.kind === "setupBridge") out.push(`${pick(i)} ${cyan("+")} ${name(i, days.bridges.length ? "Set up another step by step" : "Set up step by step")}`);
      else if (r.kind === "relay") {
        const d = days.relays.find((x) => x.relay.deploymentId === r.relay.deploymentId)!;
        const n = days.relays.indexOf(d) + 1;
        const old = (d.spare ? dim(" spare") : "") + (this.#relayOld && this.#relayOldId === r.relay.deploymentId ? yellow(" older") : "");
        const c = this.#relayCheck?.of === r.relay.deploymentId ? this.#relayCheck : null;
        const mark = !c ? "" : c.tone === "busy" ? dim(" …") : c.tone === "ok" ? purple(" ✓") : c.tone === "warn" ? yellow(" !") : red(" ✕");
        const id = shortId(r.relay.deploymentId);
        out.push(`${pick(i)} ${dim(String(n))} ${name(i, id)}${mark}${old}${" ".repeat(Math.max(1, 58 - 3 - vw(id) - vw(mark) - vw(old) - vw(day(d))))}${day(d)}`);
      } else if (r.kind === "addRelay") out.push(`${pick(i)} ${cyan("+")} ${typing("relay") ?? name(i, "Add a relay: Deployment ID and auth key")}`);
      else if (r.kind === "setupRelay") out.push(`${pick(i)} ${cyan("+")} ${name(i, this.#relayOld && relaysOf(this.#settings).some((x) => x.deploymentId === this.#relayOldId) ? "Update the script step by step" : days.relays.length ? "Set up another step by step" : "Set up step by step")}`);
    });
    // the row's own words: what it is, what's known of it, its keys; where the popup's short of room within the frame,
    // what it is goes first (its paragraphs from the last), what's known of it and the keys stay
    const r = rows[sel];
    const note = m.note ? m.note.split("\n") : [];
    const undo = m.undo ? " · u undo" : "";
    const foot = ["", dim(`↑↓ select${undo} · esc back`)];
    // the bridges' footer (the window's accountsFootHtml): at least two Cloudflare accounts recommended for daily use;
    // the blank line over it goes first in a short terminal, then it, so the row's own words keep their room
    if (m.way === "bridge") {
      const n = new Set(days.bridges.map((b) => bridgeAccount(b.link) ?? bridgeHost(b.link))).size;
      const tip = ["", n >= 2 ? `${n} Cloudflare accounts: good for daily use` : "Recommended for daily use: at least 2 Cloudflare accounts"];
      const fits = [tip, tip.slice(1)].find((t) => frameHeight - 4 - out.length - t.length - 1 - note.length - foot.length >= 5);
      if (fits) out.push(...fits);
    }
    const room = frameHeight - 4 - out.length - 1 - note.length - foot.length; // overlay's margin and the border, above and below
    const inRoom = (must: string[], more: string[][], end: string[]): string[] => {
      const kept = [...more];
      while (kept.length && must.length + kept.flat().length + end.length > room) kept.pop();
      return [...must, ...kept.flat(), ...end];
    };
    const check = r.kind === "relay" && this.#relayCheck?.of === r.relay.deploymentId ? this.#relayCheck : null;
    // a kept one's day: its data, and how it shares the work with the others (balance.ts)
    const of = r.kind === "bridge" ? days.bridges.find((b) => b.link === r.link) : r.kind === "relay" ? days.relays.find((x) => x.relay.deploymentId === r.relay.deploymentId) : undefined;
    const data = of?.data ? ` Its data today: ${of.data}.` : "";
    const shared = of?.spare ? " It's your spare, for when the others run out." : (r.kind === "bridge" ? days.bridges : days.relays).length > 1 ? " Foxhole shares the work between yours." : "";
    const help: string[] =
      r.kind === "bridge"
        ? inRoom(
            [fit(r.link.replace(/\/[^/]+$/, "/•••"), 62), ...(this.#watch.fault(r.link) ? lines(`It doesn't work: ${this.#watch.fault(r.link)}.`, red) : []), ...(this.#watch.need(r.link) ? lines(needWords(this.#watch.need(r.link)), yellow) : [])],
            [lines(`${bridgeAccount(r.link) ? `On the Cloudflare account ${bridgeAccount(r.link)}. ` : ""}This device's requests through it today: ${num(of!.today)} of 100,000, from midnight UTC.${data}${shared}`)],
            [dim("enter check it · c copy its code · x remove")],
          )
        : r.kind === "relay"
          ? inRoom(
              [fit(r.relay.deploymentId, 62), ...(check && check.tone !== "busy" ? lines(check.tone === "ok" ? `✓ ${check.text}` : check.text, check.tone === "ok" ? purple : check.tone === "warn" ? yellow : red) : [])],
              check && check.tone !== "busy" ? [] : [lines(`This device's fetches through it today, of about 20,000 Google gives each account a day.${data}${shared}`)],
              [dim(check?.tone === "busy" ? "checking…" : "enter check it · x remove")],
            )
          : r.kind === "addBridge"
            ? m.edit
              ? lines("Paste its link, or the Worker's address once its code is copied (c) · enter check and keep · esc cancel")
              : inRoom([], [lines("A Worker you made at Cloudflare: its link, the address with its key after it. Each on another Cloudflare account: an account's Workers share its 100,000 requests a day.")], [dim("enter type or paste it · c copy a new Worker's code")])
            : r.kind === "setupBridge"
              ? [
                  ...lines("Walks you through making a bridge at Cloudflare, a step at a time: a few minutes, free, on your own account."),
                  ...lines("Cloudflare's terms don't allow a VPN or proxy on its services: the account is yours, and so is the call.", yellow),
                  dim("enter start"),
                ]
              : r.kind === "addRelay"
                ? m.edit
                  ? lines("The Deployment ID (or the web app's URL), a space, then its auth key · enter check and keep · esc cancel")
                  : inRoom([], [lines("An Apps Script you made: its Deployment ID and auth key. Each on another Google account: an account's scripts share its fetches a day.")], [dim("enter type or paste them")])
                : inRoom([], [lines("Walks you through making a relay on Google Apps Script, a step at a time: a few minutes, free, on your own account.")], [dim("enter start")]);
    return box([...out, "", ...help, ...note, ...foot], { title: bold(color(m.way === "bridge" ? "Cloudflare Bridge" : "Google Relay")), width: 66 });
  }

  /** Telegram's popup: the QR code that sets this proxy in a phone's Telegram (sharing on), and this computer's. */
  #telegramPopup(frameHeight: number): string[] {
    const s = this.#settings;
    const lan = lanIp();
    const link = s.share && lan ? telegramLink(lan, s.port, loginFor(s, lan)) : null;
    const qr = link ? qrLines(link) : [];
    const center = (l: string) => " ".repeat(Math.max(0, Math.floor((62 - vw(l)) / 2))) + l;
    const phone = !link
      ? [yellow("Turn on “Share with devices on this network” to use this"), yellow("proxy from your phone's Telegram.")]
      : qr.length + 9 <= frameHeight
        ? ["", ...qr.map(center), "", "Scan it with your phone's camera: Telegram asks to use this proxy."]
        : [dim("A taller terminal shows its QR code. Or open this on the phone:"), ...wrap(link, 62).map((l) => cyan(l))];
    return box([...phone, "", dim("enter Telegram on this computer · esc back")], { title: bold(cyan("✈ Telegram")), width: 66 });
  }

  /** Usage monitor: on, "paused" till Foxhole restarts, or "off" for good. */
  #counting(): "on" | "paused" | "off" {
    return this.#settings.countSites === false ? "off" : this.#countPaused ? "paused" : "on";
  }

  /** Counts data by site again, or stops: till Foxhole restarts ("paused") or for good ("off", which forgets the month's list). */
  #setCounting(how: "on" | "paused" | "off"): void {
    if ((how === "off") !== (this.#settings.countSites === false)) {
      const { countSites: _, ...rest } = this.#settings;
      const next: Settings = how === "off" ? { ...rest, countSites: false } : rest;
      try {
        saveSettings(next);
        this.#nowSet(next);
      } catch (err) {
        return void (this.#dataNote = red(`Couldn't save: ${(err as Error).message}`));
      }
    }
    this.#countPaused = how === "paused";
    setCounting(how === "on");
    if (how === "off") forgetTraffic();
    this.#dataSel = 0;
    this.#dataNote = how === "on" ? green("✓ Usage monitor on") + dim(": sites show here as they load.") : "";
  }

  /** The sites the Data popup lists: those that used the VPN this month, the biggest first; hidden ones only while shown. None while not counted. */
  #dataRows() {
    const hidden = new Set(this.#settings.hiddenSites ?? []);
    const used = this.#counting() === "on" ? traffic().sites.filter((x) => x.vpn > 0) : [];
    const rows = (this.#dataShowHidden ? used : used.filter((x) => !hidden.has(x.site))).slice(0, 12);
    return { rows, hidden, hiddenCount: used.filter((x) => hidden.has(x.site)).length };
  }

  /**
   * Keystrokes in the Data popup: ↑↓ pick a site, enter sends it direct (a rule), h hides it, a shows the hidden, c
   * stops counting (asked: r till Foxhole restarts, a always) or counts again, esc or m closes.
   */
  #dataKey(key: readline.Key): void {
    const { rows, hidden } = this.#dataRows();
    const sp = this.#settings.split;
    if (this.#dataAsk) {
      this.#dataAsk = false;
      if (key.name === "r" || key.name === "a") this.#setCounting(key.name === "r" ? "paused" : "off");
      return this.#render(); // anything else: it stays on
    }
    if (key.name === "escape" || key.name === "m") this.#dataOpen = false;
    else if (key.name === "c") {
      if (this.#counting() === "on") (this.#dataAsk = true), (this.#dataNote = "");
      else this.#setCounting("on");
    }
    else if (key.name === "a") (this.#dataShowHidden = !this.#dataShowHidden), (this.#dataSel = 0);
    else if (key.name === "h" && rows[this.#dataSel]) {
      const site = rows[this.#dataSel].site;
      const next = { ...this.#settings, hiddenSites: withHidden(this.#settings.hiddenSites, site, !hidden.has(site)) };
      try {
        saveSettings(next);
        this.#nowSet(next);
        this.#dataNote = "";
        this.#dataSel = Math.max(0, Math.min(this.#dataSel, this.#dataRows().rows.length - 1));
      } catch (err) {
        this.#dataNote = red(`Couldn't save: ${(err as Error).message}`);
      }
    }
    else if (key.name === "up" || key.name === "k") this.#dataSel = Math.max(0, this.#dataSel - 1);
    else if (key.name === "down" || key.name === "j") this.#dataSel = Math.min(rows.length - 1, this.#dataSel + 1);
    else if (key.name === "return" && rows[this.#dataSel]) {
      const site = rows[this.#dataSel].site;
      if (sp.default !== "vpn") this.#dataNote = yellow("Everything not listed goes direct already: see Split tunneling.");
      else if (sp.rules.some((r) => r.match === site)) this.#dataNote = yellow(`${site} has a rule already: see Split tunneling.`);
      // blocked here (save data found it so), or refusing Iran: direct, it would stop working
      else if (knownBlocked(site) || sanctioned(site, countryOf(sp))) this.#dataNote = yellow(`${site} doesn't open direct here: it stays on the VPN.`);
      else {
        this.#saveSplit({ ...sp, rules: [...sp.rules, { match: site, via: "direct" }] });
        this.#dataNote = green(`✓ ${site} goes direct now`) + dim(": new connections skip the VPN.");
      }
    }
    this.#render();
  }

  /** The Data popup: the month's data left and when it runs out at its rate, then the sites that spent it. */
  #dataPopup(frameHeight: number): string[] {
    const u = this.#conn.usage;
    const counting = this.#counting();
    const on = counting === "on";
    const { since, sites } = on ? traffic() : { since: 0, sites: [] };
    const { rows, hidden, hiddenCount } = this.#dataRows();
    const top = rows[0]?.vpn || 1;
    const direct = sites.reduce((n, x) => n + x.direct, 0);
    const out = u && !u.unlimited ? runsOut(u.max, u.remaining, u.reset) : null;
    const left = !u ? dim("Data left: unknown till connected.") : u.unlimited ? green("Unlimited data.") : `${bold(gb(u.remaining))} of ${gb(u.max)} left${u.reset ? dim(` · resets ${shortDate(u.reset)}`) : ""}`;
    const pace = out ? yellow(`At this rate it runs out around ${shortDate(out)}.`) : u && !u.unlimited && u.reset ? dim("At this rate it lasts till it resets.") : "";
    const listed = new Set(this.#settings.split.rules.filter((r) => r.via === "direct").map((r) => r.match));
    const room = Math.max(3, frameHeight - 18); // the rest of the popup, its question's line too
    const lines = rows.slice(0, room).map((x, i) => {
      const here = i === this.#dataSel;
      const bar = "█".repeat(Math.max(1, Math.round((x.vpn / top) * 16)));
      const off = hidden.has(x.site); // shown by "show hidden sites": grayed
      return `${here ? cyan("❯") : " "} ${(here ? bold : off ? dim : (t: string) => t)(fit(x.site, 28).padEnd(28))} ${(off ? dim : cyan)(bar.padEnd(16))} ${(off ? dim : (t: string) => t)(sizeOf(x.vpn).padStart(7))}${listed.has(x.site) ? (off ? dim : green)("  direct now") : ""}${off ? dim("  hidden") : ""}`;
    });
    // Usage monitor: its switch (c), or its question; off, no list
    const count = this.#dataAsk
      ? [yellow("Turn off the usage monitor?") + dim("  any other key keeps it on"), `${bold("r")} till Foxhole restarts · ${bold("a")} always, and forget this month's list`]
      : [`${on ? lit("[x]") : dim("[ ]")} Usage monitor ${dim("· c")}${counting === "paused" ? yellow("  paused till Foxhole restarts") : counting === "off" ? dim("  off: no list of sites is kept") : ""}`];
    return box(
      [
        "",
        left,
        pace,
        "",
        ...(on
          ? [
              rows.length ? `Through the VPN since ${shortDate(new Date(since))}, on this computer:` : dim("Nothing through the VPN yet this month on this computer."),
              ...lines,
              "",
              direct ? dim(`Direct: ${sizeOf(direct)}, none of it the VPN's data.`) : "",
              hiddenCount || this.#dataShowHidden ? `${this.#dataShowHidden ? lit("[x]") : dim("[ ]")} Show hidden sites ${dim(`(${hiddenCount}) · a`)}` : "",
            ]
          : []),
        ...count,
        this.#dataNote,
        "",
        dim(on ? `↑↓ select · enter send it direct · h ${rows[this.#dataSel] && hidden.has(rows[this.#dataSel].site) ? "unhide" : "hide"} · esc close` : "c count again · esc close"),
      ],
      { title: bold(cyan("◔ Data this month")), width: 66 },
    );
  }

  /** Redraws at most every 100 ms: tun2socks can log many lines a second while the Logs popup is open. */
  #renderSoon(): void {
    this.#renderTimer ??= setTimeout(() => {
      this.#renderTimer = null;
      this.#render();
    }, 100);
  }

  /** The fox's mood: what the connection is doing. */
  #mood(): Mood {
    return this.#busy || this.#loading || this.#lost || this.#offline ? "waiting" : this.#global ? "global" : this.#active ? "proxy" : "off";
  }

  /** The fox's next frame, over the last where the last render put it: only its lines that changed are drawn. */
  /** Reduce Motion, as the desktop app's Settings (or its look at this computer) left it in settings.json: the fox holds still. */
  #still(): boolean {
    return motionView(this.#settings.motion, systemWas(this.#settings.motion)).reduced;
  }

  #animate(): void {
    if (this.#still()) return;
    const at = this.#foxAt;
    // resized: a render is coming, which places it anew
    if (!at || !screenOn || at.cols !== (process.stdout.columns || 80) || at.rows !== (process.stdout.rows || 24)) return;
    const lines = fox(this.#mood(), Date.now(), false, this.#relayOn(), worn().light);
    const out = lines.map((l, i) => (l === this.#foxDrawn[i] ? "" : `\x1b[${at.y + i + 1};${at.x + 1}H${l}`)).join("");
    this.#foxDrawn = lines;
    if (out) write("\x1b[0m" + out);
  }

  #render(): void {
    if (!screenOn || this.#unsure) return; // a late redraw (timer, log line) must not paint over the normal screen
    wear(lookOf(this.#theme, this.#own));
    this.#followReports();
    this.#internet.follow(!this.#active && !this.#busy && !this.#netWatch);
    const u = this.#conn.usage;
    // relay mode in purple where Firefox VPN is green
    const relayOn = this.#relayOn();
    const ok = relayOn ? purple : green, on = relayOn ? litPurple : lit;
    // relay mode through Google: its script's requests, against its quota (the window's); through Cloudflare, Firefox
    // VPN's data as ever (a Worker's day is Settings'); signed out, there's no account's
    const data = relayOn && this.#conn.relay
      ? `${bold(String(relayStats.relayed))} relayed ${dim(`· ${relayStats.fronted} straight to Google · ~20k a day`)}`
      : this.#guest
      ? dim("no Mozilla account")
      : !u
      ? dim("unknown")
      : u.unlimited
        ? green("unlimited")
        : `${bold(gb(u.remaining).replace(" GB", ""))} of ${gb(u.max)} left` + // as Firefox shows it; then when it runs out at this rate, if before it resets
          (runsOut(u.max, u.remaining, u.reset) ? yellow(` · runs out ~${shortDate(runsOut(u.max, u.remaining, u.reset)!)}`) : u.reset ? dim(` · resets ${shortDate(u.reset)}`) : "");
    const gc = this.#globalCountry;
    // Fox Knocks Hub: where it comes out, once that's known
    const cols = process.stdout.columns || 80, rows = process.stdout.rows || 24;
    const wide = cols >= SIDE_W;
    const title = bold(cyan(emoji("🦊 ") + "foxhole-vpn"));
    // beside the table, its panel and the table are as wide as the window lets them, not as what they say: the table's edge would go
    const stateRoom = wide ? LEFT_W - vw(title) - 6 : Infinity;
    const place = (c: Country) => {
      if (c === RELAY_ROW) return RELAY_NAME;
      const name = flagged(c.code, countryName(c.code, c.name));
      return name + (c.code === HUB_CODE ? this.#hubExitText(true, stateRoom - vw(name) - vw(" GLOBAL TUN ON  ")) : "");
    };
    const state = this.#lost // connected, with no internet: it carries on once it's back
      ? yellow(`◌ waiting for the internet · ${place(this.#global ? gc! : this.#active!)}`)
      : this.#global
        ? `${on(" GLOBAL TUN ON ")} ${ok(place(gc!))}`
        : this.#active
          ? ok(`● connected ${place(this.#active)}`)
          : dim("○ disconnected") + (this.#busy || !this.#internet.is ? "" // off: whether the internet's there, as the window has it under its big status
            : dim(" · ") + (this.#internet.is === "online" ? green("● online") : yellow(this.#internet.is === "cut" ? "● cut off abroad" : "● no internet")));
    const sp = this.#settings.split;
    const split = splitSummary(sp);
    const route = this.#global
      // the relay carries the web; what isn't goes direct
      ? ok(sp.default === "direct" ? "system traffic → direct" : relayOn ? "web → relay · the rest direct" : "all system traffic → VPN") + (split ? dim(` · ${split}`) : "")
      : this.#active
        ? `${cyan(this.#proxyAddr())}  ${dim([split ? "" : "SOCKS5 or HTTP", this.#host === "0.0.0.0" ? "shared on this network" : "", split ?? ""].filter(Boolean).join(" · "))}`
        : dim("—");
    const status = this.#message;
    const net = this.#net === undefined ? dim("checking…") : this.#net ? this.#net + (this.#wifiHidden() ? dim("  W show it (Location)") : "") : yellow("offline");
    const ip = this.#ip === undefined ? dim("checking…") : this.#ip === null ? yellow("unreachable") : `${bold(this.#ip)}  ${dim(this.#ipNote)}`;
    // signed out: none in use, or the one in use's sign-in ended (Accounts signs in)
    const account = this.#guest === "choose"
      ? `${yellow("not signed in")}  ${dim("A sign in")}`
      : this.#guest === "expired"
        ? `${this.#email ?? dim("unknown")} ${yellow("· signed out")}  ${dim("A sign in")}`
        : `${this.#email ?? dim("unknown")}  ${dim("A accounts")}`;
    // A long value (e.g. a --verbose proxy error) would widen the box past the terminal, or its panel, and wrap.
    const room4value = (wide ? LEFT_W : cols - 6) - 9; // border 4, slack 2; label and gap 9
    const offer = this.#offerLine(); // what n does, on a line of its own under the status: one more line meanwhile
    const extra = offer ? 1 : 0;
    const headLines = [
      ["account", account],
      ["data", data],
      ["network", net],
      ["ip", ip],
      ["route", route],
      ["status", status],
    ].map(([label, value]) => `${dim(label.padEnd(8))} ${fit(value, room4value)}`);
    if (offer) headLines.push(`${bold(cyan("n".padEnd(8)))} ${fit(offer, room4value)}`);

    const version = [...newsLines(Math.min(cols - 4, 76)), ...this.#postLine(Math.min(cols - 4, 76)), ...versionLines(true)];
    // A short window drops the tips, then the fox, before the buttons (they name the keys) get cut off.
    const foot = 4 + version.length; // a blank line, the buttons, a blank line, the version, the link
    const foxOn = wide ? rows - foot >= FOX_H + 9 + extra : rows - 18 - extra - version.length - (FOX_H + 1) >= 5;
    const tips = wide
      ? rows - foot - 3 >= (foxOn ? FOX_H + 9 + extra : 9 + extra)
      : rows - 21 - extra - version.length - (foxOn ? FOX_H + 1 : 0) >= 6; // not at the cost of the list (6: its header, 5 countries)
    // the repo's link goes too before the list gets shorter than that
    const link = wide || rows - (tips ? 21 : 18) - extra - version.length - (foxOn ? FOX_H + 1 : 0) >= 6;
    const room = Math.max(3, wide
      ? rows - foot - (tips ? 3 : 0) - 6 // beside the details: the window's height
      : rows - (tips ? 21 : 18) - extra - version.length - (foxOn ? FOX_H + 1 : 0) + (link ? 0 : 1));
    this.#arrange(); // as now heard, sorted by speed
    const by = this.#settings.sort ?? "speed";
    const { start, slice } = window(this.#sel, this.#countries.length, room - 1); // a line goes under the relay
    const label = (c: Country) => flagged(c.code, countryName(c.code, c.name));
    const nameRoom = wide ? cols - (LEFT_W + 5) - 1 - (by === "speed" ? 27 : 29) : Infinity; // the last column's, past the others and the lines between
    const body: (string[] | null)[] = slice.map((i) => {
      const c = this.#countries[i];
      const here = i === this.#sel;
      if (c === RELAY_SETUP) {
        // its switch on, none set up (Enter: its setup)
        const name = emoji("🟣 ") + `${RELAY_NAME} · not set up yet`; // within the column's 30
        return [`${here ? cyan("❯") : " "} ${dim("○")}`, "", dim("relay"), here ? purple(name) : dim(name)];
      }
      if (c === RELAY_ROW) {
        const name = emoji("🟣 ") + `${RELAY_NAME} · via Google`;
        return [`${here ? cyan("❯") : " "} ${this.#active === c ? purple("●") : dim("○")}`, "", purple("relay"), here ? bold(purple(name)) : purple(name)];
      }
      if (c === FASTEST_ROW) {
        // where it goes now: the one it's connected to, else the quickest that answers here; or it's looking, or none answers
        const to = this.#fastestTo();
        const heard = to && this.#servers.of(to);
        const sv = this.#servers.summary(this.#list);
        const lit = this.#viaFastest && !!this.#active;
        const name = emoji("⚡ ") + "Fastest here" + (to ? ` · ${countryName(to.code, to.name)}` : "");
        const speed = heard?.s === "ok" ? green(heard.ms ? `${heard.ms} ms` : "ok") : sv?.checking ? dim("…") : sv?.looked ? red("none") : dim("—");
        return [`${here ? cyan("❯") : " "} ${lit ? green("●") : to ? green("○") : dim("○")}`, "", speed, fit(here ? bold(cyan(name)) : name, nameRoom)];
      }
      // whether its servers answer on this network (servercheck.ts): blocked here, it's dimmed and says so in place of its tier
      const heard = this.#servers.of(c);
      const active = this.#active?.code === c.code;
      const blocked = heard?.s === "blocked" && !active;
      const mark = !c.available || blocked ? red("×") : active ? green("●") : heard?.s === "ok" ? green("○") : heard?.s === "checking" ? dim("◌") : dim("○");
      // sorted by speed, its column says how quickly it answers here, in place of its tier
      const speed = !c.available ? dim("—")
        : heard?.s === "ok" ? green(heard.ms ? `${heard.ms} ms` : "ok")
        : blocked ? red("blocked") : heard?.s === "checking" ? dim("…") : dim("—");
      const code = c.code; // "Fox Knocks Hub"'s HUB too, in the column's width ("Code")
      // Fox Knocks Hub: where it comes out now, or came out last time
      const exit = c.code === HUB_CODE ? this.#hubExitText(false, nameRoom - vw(label(c))) : "";
      return [
        `${here ? cyan("❯") : " "} ${mark}`,
        here ? bold(code) : dim(code),
        by === "speed" ? speed : blocked ? red("blocked") : c.locked ? `${dim(strike("paid"))} ${green("free")}` : green("free"),
        // only through the user's bridge (bridge.ts), or only a hub proxy (hub.ts)
        fit((here ? bold(cyan(label(c))) : blocked ? dim(label(c)) : label(c)) + (exit && (this.#hubExit?.now ? exit : dim(exit))) +
          (heard?.s === "ok" && heard.bridge ? dim(" · bridge") : heard?.s === "ok" && heard.hub ? dim(" · hub proxy") : ""), nameRoom),
      ];
    });
    if (!this.#list.length && !this.#guest) body.push(["   ", "", "", dim("loading…")]);
    // signed out: Firefox VPN's locations held back, an invite to sign in for them (the window's), under Relay
    if (this.#guest) body.push(...this.#inviteRows().map((l) => ["", "", "", l]));
    // a line between the relay and "Fastest here" and the countries (grid's null), under the last of those shown: `sep`,
    // its line in the table (#mouse), -1 for none
    const heads = this.#heads().length;
    const last = heads - 1 - start;
    let sep = -1;
    if (last >= 0 && last < body.length - 1) body.splice((sep = last + 1), 0, null);
    // once their servers are looked at, how many answer here; c looks again, from the start
    const sv = this.#guest ? null : this.#servers.summary(this.#list);
    const heard = !sv ? ""
      // what the look's at (servercheck.ts LookStep): the user's bridge, how far it's got in its orange; or "Fox
      // Knocks Hub", the last one. Each word as long as the others: the table doesn't widen, and the screen move, from one to the next
      : sv.checking ? (sv.step === "bridge" ? `bridging ${orange(`${sv.done}`)}${dim(`/${sv.total}…`)}` : `${sv.step === "hub" ? "last one" : "checking"} ${sv.done}/${sv.total}…`)
      : !sv.looked ? ""
      : sv.ok === sv.of ? green(`all ${sv.of} work here`) : !sv.ok ? red("none work here") : `${sv.ok} of ${sv.of} work here`;
    // and when that was, once it's a minute or more ago (not scrolled: the range takes its room)
    const min = sv?.looked && !sv.checking && sv.at ? Math.floor((Date.now() - sv.at) / 60_000) : 0;
    const age = min < 1 ? "" : dim(` · ${min < 60 ? `${min} min` : `${Math.floor(min / 60)} h`} ago`);
    // its key said too, scrolled or not (the range shorter beside what's heard, so the table needn't widen)
    const check = dim(`[Check ${under("C")}]`);
    const at = `${start + 1}–${start + slice.length}`;
    const range = this.#guest ? dim("signed out") : this.#countries.length > room
      ? `${heard ? `${at}/${this.#countries.length} · ${heard}` : `${at} of ${this.#countries.length}`}  ${check}`
      : this.#list.length ? `${heard ? heard + age : `${this.#list.length} countries`}  ${check}` : ""; // none yet: the list says loading…

    const key = (k: string, rest: string) => `[${under(k)}${rest}]`;
    // Lit while on, each part on its own: the underline's reset would end an outer style
    // The checkbox: what's on while connected, what connecting will do while off
    const globalOn = this.#active ? this.#global : !this.#settings.proxyOnly;
    const globalBtn = (tun: string) => (globalOn ? ["[x] ", under("G"), "lobal" + tun].map(on).join("") : dim(`[ ] ${under("G")}lobal${tun}`));
    // On the connected country, D disconnects (lit like a switch that's on); elsewhere Enter connects
    const sel = this.#countries[this.#sel];
    const connectBtn = this.#connectRun
      ? bold(yellow("[esc Cancel]")) // a connect under way: it stops (#cancelConnect)
      : this.#active && (sel?.code === this.#active.code || (sel === FASTEST_ROW && this.#viaFastest))
      ? ["[", under("D"), "isconnect]"].map(on).join("")
      : sel === RELAY_SETUP ? bold(purple("[⏎ Set up]"))
      : bold((sel === RELAY_ROW ? purple : cyan)("[⏎ Connect]"));
    // Lit while any site is split off, like a switch that's on
    const splitBtn = (unnel: string) => (splitOn(sp) ? ["[Split ", under("T"), unnel + "]"].map(lit).join("") : dim(`[Split ${under("T")}${unnel}]`));
    const rest = [dim(key("S", "ettings")), dim(`[Data ${under("M")}]`), dim(key("A", "ccounts")), dim(key("L", "ogs")), dim(key("Q", "uit"))];
    const full = [connectBtn, globalBtn(" TUN"), splitBtn("unnel"), ...rest].join("  ");
    // An 80-column terminal: shorter labels, single spaces
    const buttons = wide || vw(full) <= 78 ? full : [connectBtn, globalBtn(""), splitBtn(""), ...rest].join(" ");
    // the sorted column's heading says so (F sorts another way): Firefox's tiers, the names, or how quickly they answer
    const titles = ["", "Code", by === "speed" ? "Speed ↓" : by === "free" ? "Tier ↓" : "Tier", this.#guest ? "Location" : `Country${by === "name" ? " ↓" : ""}  ${dim(`[Sort ${under("F")}]`)}`];
    const table = (minWidth: number) => grid(titles, body, { caption: bold("Locations"), captionRight: dim(range), minWidth });
    // Under a popup, its shape alone: the backdrop's colors go, which would leave half of each two-color cell
    const covered = this.#restoring || this.#pwMode || this.#settingsOpen || this.#splitOpen || this.#shieldOpen || this.#logsOpen || this.#dataOpen || this.#newsOpen || !!this.#post;
    const foxLines = foxOn ? fox(this.#mood(), this.#still() ? 0 : Date.now(), covered, relayOn, worn().light) : [];
    let panels: string[];
    let foxX: number, foxY: number; // where the fox is in the frame
    let tableX = 0, tableY: number, tableW: number; // and the table's first country
    if (wide) {
      // the panel and the table as tall as each other: the window's height, or the fox's
      const height = Math.max(foxOn ? FOX_H + 9 + extra : 8 + extra, 6 + body.length);
      while (body.length < height - 6) body.push(["", "", "", ""]);
      // the fox above the details, the two in the middle of the panel
      const group = [...foxLines.map((l) => centerIn(l, LEFT_W)), ...(foxOn ? [""] : []), ...headLines];
      const gap = Math.floor((height - 2 - group.length) / 2);
      const side = box([...Array<string>(gap).fill(""), ...group, ...Array<string>(height - 2 - gap - group.length).fill("")], {
        title, right: fit(state, stateRoom), width: LEFT_W,
      });
      const t = table(TABLE_W);
      panels = side.map((l, i) => `${l} ${t[i]}`);
      [foxX, foxY] = [2 + Math.floor((LEFT_W - FOX_W) / 2), 1 + gap];
      [tableX, tableY, tableW] = [vw(side[0]) + 1, 5, vw(t[0])]; // after its caption and headings
    } else {
      const head = [...foxLines, ...(foxOn ? [""] : []), ...headLines];
      const t = table(Math.max(vw(box(head, { title, right: state })[0]), vw(buttons), 78)); // a steady 78, whichever buttons show: fits an 80-column terminal
      const inner = vw(t[0]) - 4;
      panels = [...box(head.map((l, i) => (i < foxLines.length ? centerIn(l, inner) : l)), { title, right: state, width: inner }), ...t];
      [foxX, foxY] = [2 + Math.floor((inner - FOX_W) / 2), 1];
      [tableY, tableW] = [head.length + 2 + 5, vw(t[0])]; // the head box, then the table's caption and headings
    }
    const width = vw(panels[0]);
    const frame = [
      ...panels,
      ...(tips ? this.#tipLines(width).map((l) => centerIn(l, width)) : []),
      "",
      centerIn(buttons, width),
      "",
      ...version.map((l) => centerIn(l, width)),
      ...(link ? [centerIn(dim(repoLink) + dim(" · Telegram: ") + dim(channelLink), width)] : []),
    ];
    const popup = this.#restoring
      ? this.#restoringPopup()
      : this.#pwMode
        ? this.#passwordPopup()
        : this.#logsOpen // over any other: the offline, blocked, relay test and update ones' See logs, closing back to them
        ? this.#logsPopup(width, frame.length)
        : this.#wizard
          ? this.#wizard.render(cols, frame.length - 2)
          : this.#relayTest?.open
          ? this.#relayTestPopup()
          : this.#blocked
          ? this.#blockedPopup()
          : this.#relayIntro
          ? this.#relayPopup()
          : this.#trustAsk
          ? this.#trustPopup()
          : this.#offline
          ? this.#offlinePopup()
          : this.#reportsAsk
          ? this.#reportsPopup()
          : this.#lowOpen
          ? this.#lowPopup()
          : this.#notesOpen
          ? this.#notesPopup(width, frame.length)
          : this.#post
          ? this.#postPopup(width, frame.length)
          : this.#newsOpen
          ? this.#newsPopup(frame.length)
          : this.#acctOpen
          ? this.#deviceIn ? this.#devicePopup(width, frame.length) : this.#accountsPopup()
          : this.#settingsOpen
          ? this.#tgOpen ? this.#telegramPopup(frame.length) : this.#give ? this.#givePopup(frame.length) : this.#settingsPopup(frame.length)
          : this.#shieldOpen
          ? this.#shieldPopup(frame.length)
          : this.#splitOpen
            ? this.#splitPopup(frame.length)
            : this.#dataOpen
            ? this.#dataPopup(frame.length)
            : null;
    const { top, left } = draw(popup ? overlay(frame, popup, width) : frame);
    // the wizard's screenshot as a real picture, over the room it left (as overlay() places the popup: centered, a 1-cell margin)
    if (GRAPHICS) {
      const at = popup && this.#wizard?.picture ? this.#wizard.picture : null;
      const y = top + Math.floor((frame.length - (popup?.length ?? 0) - 2) / 2) + 1, x = left + Math.floor((width - (popup ? vw(popup[0]) : 0) - 2) / 2) + 1;
      process.stdout.write(pictureAt(at, y, x));
    }
    // the fox's next frames go over this one (#animate); under a popup it waits
    this.#foxAt = foxOn && !popup ? { x: left + foxX, y: top + foxY, cols, rows } : null;
    this.#foxDrawn = foxLines;
    const buttonsY = frame.length - version.length - (link ? 3 : 2);
    // as overlay() places it: centered, with a 1-cell margin; the rows follow the border and a blank line
    const setW = popup ? vw(popup[0]) : 0;
    this.#hit = {
      top, left, buttonsY, setW,
      rowsTop: tableY, rowsLeft: tableX, width: tableW,
      start, sep,
      rows: slice.length + (sep > 0 ? 1 : 0),
      buttons: frame[buttonsY].replace(/\x1b\[[0-9;]*m/g, "").replace(/\[[x ]\] Global( TUN)?/, (m) => `[Global${m.slice(10)}  ]`), // one button for #mouse, box and label
      setTop: Math.max(0, Math.floor((frame.length - (popup?.length ?? 0) - 2) / 2)) + 3,
      setX: Math.floor((width - setW - 2) / 2) + 1,
    };
  }

  /**
   * Signed out, under Fox Knocks Hub and Relay in the Locations: Firefox VPN's locations held back, an invite
   * to sign in for them as the sign-in stands (guestInvite). Nothing of Relay's: Fox Knocks Hub is the way
   * without an account.
   */
  #inviteRows(): string[] {
    const W = 28; // the Location column's room, the table as wide as ever
    const inv = guestInvite(this.#guest === "expired" ? "expired" : "choose", this.#list.length, this.#email);
    return ["", bold(inv.title), ...wrap(inv.line, W).map(dim), cyan(this.#guest === "expired" ? "A: sign in again" : "A: sign in")];
  }

  /**
   * The tips' three lines under the Locations, as the cursor is: on a location reached only through the bridge, why
   * (the window's tip on its "bridge" tag); on Relay, what it is; else the shared IPs' tip.
   */
  #tipLines(width: number): string[] {
    const sel = this.#countries[this.#sel];
    const heard = sel && sel !== RELAY_ROW && sel !== RELAY_SETUP && sel !== FASTEST_ROW ? this.#servers.of(sel) : null;
    const w = Math.min(width - 4, 96);
    if (heard?.s === "ok" && heard.bridge) {
      // a hub proxy through it: always so signed out (hubAlone), else as Firefox VPN's servers are, blocked here
      const why = !heard.hub ? "This network blocks Firefox VPN's servers for this location. Foxhole reaches them through your bridge, your own Cloudflare Worker, which the network lets through."
        : this.#guest ? "Without a Mozilla account, Fox Knocks Hub's proxies go through your bridge, your own Cloudflare Worker: the network sees it, not them."
        : "This network blocks Firefox VPN's servers and the hub's proxies here. Foxhole reaches the hub's through your bridge, your own Cloudflare Worker, which the network lets through.";
      const note = wrap(why, w);
      return (note.length <= 2 ? [emoji("🌉 ") + "Why through the bridge?", ...note, ""] : note).slice(0, 3).map((l, i) => (i === 0 && note.length <= 2 ? purple(l) : dim(l)));
    }
    if (sel === RELAY_ROW || sel === RELAY_SETUP) {
      // the web through the user's own Apps Script at Google, not Firefox VPN (its setup in Settings → Relay)
      const note = wrap("Relay fetches web pages through your own Google script: your provider sees only a visit to Google, and sites can still see your IP. Apps set to use the proxy, with Foxhole's certificate trusted.", w);
      return [purple(emoji("🟣 ") + "Relay, through Google"), ...note].slice(0, 3).map((l, i) => (i ? dim(l) : l));
    }
    // The free locations' IPs are shared widely, so picky sites flag them.
    return [
      dim(emoji("💡 ") + "Claude, ChatGPT, Gemini, Netflix, YouTube Music, Spotify and banks"),
      // Each part dimmed on its own: an inner style's reset would end an outer dim.
      ["often block shared VPN IPs: pick a ", under("paid location"), " for them."].map(dim).join(""),
      ["Foxhole made the paid servers ", green("free")].map(dim).join("") + " for you" + emoji(" 🦊"),
    ];
  }

  /** The app picker, in the Split popup's place: a search, and the apps that have it. */
  #pickPopup(frameHeight: number): string[] {
    const pick = this.#pick!;
    const sp = this.#settings.split;
    const rows = this.#pickRows();
    const q = pick.query.trim().toLowerCase();
    const room = Math.max(3, frameHeight - 12);
    const { slice } = window(pick.sel, rows.length, room);
    const mark = (name: string) => {
      const i = q ? name.toLowerCase().indexOf(q) : -1;
      return i < 0 ? name : name.slice(0, i) + yellow(name.slice(i, i + q.length)) + name.slice(i + q.length);
    };
    const lines = slice.map((i) => {
      const r = rows[i];
      const label = r.typed ? `+ add “${fit(r.name, 30)}” as an app` : mark(fit(r.name, 54));
      return `${i === pick.sel ? cyan("❯") : " "} ${i === pick.sel ? bold(label) : label}`;
    });
    const count = !this.#apps.length ? "Looking for apps…" : `${rows.filter((r) => !r.typed).length} of ${this.#apps.length} apps`;
    return box(
      [
        "",
        `${dim("search:")} ${pick.query}${cyan("▏")}`,
        dim(count + (rows[0]?.typed ? " · none has it: not running now? add it by name" : "")),
        "",
        ...(lines.length ? lines : [dim("  No apps found.")]),
        "",
        dim(`The app you pick goes ${sp.default === "vpn" ? "direct" : "through the VPN"}: unlike the rest.`),
        this.#splitNote,
        "",
        dim("type to search · ↑↓ select · enter add · esc back"),
      ],
      { title: bold(cyan("⇄ Split tunneling · pick an app")), width: 66 },
    );
  }

  /**
   * Shield's popup: each list, on or off, and whether it's blocking yet; then Recently blocked, the sites it stopped
   * lately (blocker.ts recentBlocks), the newest first, each let through with enter. Those rows are held while one's
   * selected: they'd move under the cursor as sites are stopped.
   */
  #shieldPopup(frameHeight: number): string[] {
    const b = blockerOf(this.#settings.blocker);
    const fixed = LIST_IDS.length + 1;
    const on = blockerOn(b);
    if (this.#shieldSel < fixed || !on) this.#shieldRecent = on ? recentBlocks() : [];
    const recent = this.#shieldRecent;
    const pick = this.#shieldSel - fixed; // the site selected, if one is
    const { slice } = window(Math.max(0, pick), recent.length, Math.max(2, frameHeight - 25)); // what fits beside the rest
    const ago = (at: number) => {
      const min = Math.floor((Date.now() - at) / 60_000);
      return min < 1 ? "just now" : min < 60 ? `${min} min ago` : `${Math.floor(min / 60)} h ago`;
    };
    const stopped = !on
      ? []
      : [
          "",
          bold("Recently blocked") + (recent.length ? dim(` (${recent.length})`) : ""),
          ...(recent.length
            ? slice.map((i) => {
                const r = recent[i];
                const site = fit(r.site, 30);
                return `${i === pick ? cyan("❯") : " "} ${i === pick ? bold(site) : site}${" ".repeat(Math.max(1, 32 - vw(site)))}${dim(`${blockedBy(r.by)} · ${ago(r.at)}`)}`;
              })
            : [dim("  Nothing blocked yet: the sites Shield stops show here.")]),
        ];
    const rows = LIST_IDS.map((id, i) => {
      const here = i === this.#shieldSel;
      const on = b.lists.includes(id);
      const st = on ? listState(id).state : null;
      const status = !on ? dim("allowing") : st === "ready" ? green("blocking") : st === "failed" ? yellow("couldn't get the list: trying again") : dim("getting the list…");
      const name = LIST_NAMES[id].padEnd(25);
      return `${here ? cyan("❯") : " "} ${on ? green("✓") : dim("○")} ${here ? bold(name) : name}${status}`;
    });
    const yt = !!b.youtube;
    const ytHere = this.#shieldSel === LIST_IDS.length;
    const ytName = "YouTube ads".padEnd(25);
    rows.push(`${ytHere ? cyan("❯") : " "} ${yt ? green("✓") : dim("○")} ${ytHere ? bold(ytName) : ytName}${!yt ? dim("allowing") : this.#caOk ? green("blocking in your browsers") : yellow("needs the certificate: t")}`);
    const own = b.rules?.length ?? 0;
    return box(
      [
        "",
        ...rows,
        ...stopped,
        "",
        ...(pick >= 0
          ? [dim("A site that won't open may be here: enter lets it through, with an"), dim("Allow rule of your own. Kept only till foxhole quits.")]
          : ytHere
          ? [dim("YouTube's ads taken out of its pages in your browsers, with"), dim("foxhole's certificate trusted: it opens YouTube here to edit them.")]
          : [dim("Blocks the sites on the lists you turn on: in every app in Whole"), dim("system mode, else in apps using the proxy, and for TVs using"), dim("Smart DNS. Changes apply to new connections.")]),
        ...(own ? [dim(`And ${own} rule${own === 1 ? "" : "s"} of your own, from the desktop app or settings.json.`)] : []),
        this.#shieldNote,
        dim(pick >= 0 ? "↑↓ select · enter let it through · esc close" : "↑↓ select · enter on/off · esc close"),
      ],
      { title: bold(cyan("Shield")), width: 66 },
    );
  }

  /** The Split tunneling popup: everything else's way, then each rule's, with how many connections each took. */
  #splitPopup(frameHeight: number): string[] {
    if (this.#pick) return this.#pickPopup(frameHeight);
    const sp = this.#settings.split;
    const e = this.#splitEdit;
    const way = (v: Via) => (v === "vpn" ? green("VPN") : yellow("direct"));
    const took = (k: string) => (hits.get(k) ? dim(`${hits.get(k)} matched`) : "");
    const all = [
      { label: "Everything else", way: way(sp.default), took: took("") },
      ...sp.rules.map((r) => ({ label: r.match, way: way(r.via), took: took(r.match) })),
      { label: e !== null ? (e.length > 33 ? `…${e.slice(-32)}` : e) + cyan("▏") : dim("+ add a site or app"), way: "", took: "" }, // typing: its end shows
    ];
    // smart's line, with save data's under it for Iran's, or why there's none for Russia's
    const country = sp.default === "vpn" && e === null ? countryOf(sp) : null;
    const room = Math.max(3, frameHeight - 13 - (country ? 1 : 0) - Math.max(0, (this.#checkLines?.length ?? 0) - 3)); // what fits beside the popup's other lines
    const { start, slice } = window(this.#splitSel, all.length, room);
    this.#splitStart = start;
    this.#splitShown = slice.length;
    const pad = (str: string, w: number) => str + " ".repeat(Math.max(1, w - vw(str)));
    const rows = slice.map((i) => {
      const here = i === this.#splitSel;
      const label = fit(all[i].label, 34);
      return `${here ? cyan("❯") : " "} ${pad(here && i <= sp.rules.length ? bold(label) : label, 36)}${pad(all[i].way, 8)}${all[i].took}`;
    });
    const sel = this.#splitSel;
    const help =
      e !== null
        ? (this.#checkLines ?? [dim("A site: bbc.co.uk (and subdomains), *.co.uk, ir · ? checks it"), dim("or an app: Telegram · tab: seen lately · enter add · esc cancel")])
        : sel === 0
          ? [sp.default === "vpn" ? "Sites and apps not listed use the VPN: list the ones to bypass it." : "Sites and apps not listed go direct: list those needing the VPN.", dim("enter switches it")]
          : sel <= sp.rules.length && appOf(sp.rules[sel - 1].match) !== null
            ? [dim("An app's rule covers all its connections, whatever the site."), dim("Direct apps see your real IP. Applies to new connections.")]
            : sel <= sp.rules.length
              ? [dim("A site covers its subdomains; the most specific rule wins."), dim("Direct sites see your real IP. Applies to new connections.")]
              : [dim(`A new site or app goes ${sp.default === "vpn" ? "direct" : "through the VPN"}: unlike the rest.`), ""];
    const tick = (on: boolean | undefined, what: string, key: string) => `${on ? green("✓") : dim("○")} ${what} ${dim(`(${under(key)})`)}`;
    const pick = (on: boolean, what: string, key: string) => `${on ? green("●") : dim("○")} ${what} ${dim(`(${under(key)})`)}`;
    // smart (smart.ts) only decides with everything else through the VPN: a country's sites direct, one at most; save
    // data under Iran's, as its own; with Russia's, why there's none
    const lead = "Your country's sites direct  ";
    const smart =
      sp.default === "vpn" && e === null
        ? [
            `${lead}${pick(country === "ir", "Iran", "i")}  ${pick(country === "ru", "Russia", "r")}${country ? `  ${took(smartKey(country))}` : ""}`,
            ...(country === "ir"
              ? [" ".repeat(lead.length) + tick(sp.probe, "Save data", "s")]
              : country === "ru"
                ? [dim("No save data for Russia: it slows sites, which a try can't catch.")]
                : []),
          ]
        : [];
    return box(
      ["", ...rows, "", ...smart, ...help, this.#splitNote, "", dim("↑↓ select · enter VPN/direct · a add · p apps · x del · esc close")],
      { title: bold(cyan("⇄ Split tunneling")), width: 66 },
    );
  }

  /** The Logs popup: the newest lines that fit, updated live while open. */
  #logsPopup(width: number, frameHeight: number): string[] {
    const inner = width - 6; // box border + padding (4) and the overlay's margin (2)
    const rows = Math.max(3, frameHeight - 6); // box top/bottom, margin, footer
    const shown = logLines.slice(-rows);
    const body = shown.length
      ? shown.map((l) => fit(dim(l.slice(0, 8)) + l.slice(8), inner)) // dim the HH:MM:SS
      : [dim("Nothing logged yet. Proxy failures (e.g. ports the VPN refuses)"), dim("and tun2socks output in global mode appear here.")];
    const padded = [...body, ...Array<string>(Math.max(0, rows - body.length)).fill("")];
    const count = logLines.length > rows ? `newest ${rows} of ${logLines.length}` : `${logLines.length} lines`;
    const footer = `${dim(`c copy · esc close · ${count}`)}${this.#logsNote && `  ${this.#logsNote}`}`;
    return box([...padded, footer], { title: bold(cyan("Logs")), width: inner });
  }

  /** Copies every log line to the clipboard, not just the newest shown, and says how it went. */
  async #copyLogs(): Promise<void> {
    if (!logLines.length) this.#logsNote = dim("nothing to copy yet");
    else if (await copyText(logLines.join("\n") + "\n")) this.#logsNote = green(`✓ copied all ${logLines.length} lines to the clipboard`);
    else this.#logsNote = yellow(process.platform === "linux" ? "couldn't copy: install wl-clipboard or xclip" : "couldn't copy to the clipboard");
    this.#render();
  }

  /**
   * The Locations: the relay first (dimmed until one is set up), then "Fastest here" (once there are countries), then
   * the countries. The selection stays on its row; none picked before, it's on "Fastest here", which goes where it works.
   */
  #setList(list: Country[]): void {
    const at = this.#countries[this.#sel]?.code ?? loadLastCountry();
    this.#list = list;
    this.#countries = [...this.#heads(), ...this.#sorted()];
    const i = this.#countries.findIndex((c) => c.code === at);
    this.#sel = i >= 0 ? i : 0; // else the first: "Fastest here"
    if (i < 0) this.#selTop = true;
  }

  /**
   * The rows before the countries: "Fastest here" once there are countries; with Relay's switch on (Settings → Relay),
   * "Fox Knocks Hub" and then Relay (its setup's, till one's set up): Firefox VPN's own ways first. Signed out (#guest),
   * Fox Knocks Hub (its proxies through the bridge) and Relay where its switch is on, as the window's (controller.js
   * #shownRows, app.js): with it off, Relay's turned on in Settings.
   */
  #heads(): Country[] {
    const relay = this.#relayWay() ? RELAY_ROW : relayEnabled(this.#settings) ? RELAY_SETUP : null;
    if (this.#guest) return [hubAlone(), ...(relay ? [relay] : [])]; // Fox Knocks Hub (through the bridge: a connect says what it needs), Relay
    const fastest = this.#list.length ? [FASTEST_ROW] : [];
    return relay ? [...fastest, ...this.#list.filter((c) => c.code === HUB_CODE), relay] : fastest;
  }

  /** The countries (but those in #heads) in Settings' sort (servercheck.ts sortLocations), by their names as the list shows them. None while signed out. */
  #sorted(heads = this.#heads()): Country[] {
    if (this.#guest) return [];
    return sortLocations(this.#list.filter((c) => !heads.includes(c)), this.#settings.sort ?? "speed", (c) => this.#servers.of(c), (c) => countryName(c.code, c.name));
  }

  /** What the Relay row goes through, its switch on: { google: the relay }, the user's Apps Script; null: none set up. As the window's. */
  #relayWay(): RelayWay | null {
    const google = loadRelay(this.#settings);
    return google ? { google } : null;
  }

  /** A relay kept, whatever Relay's switch: its row can be turned on (the window's Settings → Relay). */
  #relayKept(): boolean {
    return relaysOf(this.#settings).length > 0;
  }

  /** Relay mode follows the relay's settings: through the new relay or the other way, or off without one (the window's #followRelay). */
  #followRelay(): void {
    if (this.#active !== RELAY_ROW || this.#busy) return;
    const way = this.#relayWay();
    if (!way) return void this.#disconnect();
    const conn = this.#conn;
    const same = !conn.relayWorker && JSON.stringify(way.google) === JSON.stringify(conn.relay); // its spares too
    if (!same) void this.#connect(RELAY_ROW);
  }

  /**
   * Settings → `way`'s Manage (the bridge's or Relay's), to set one up (the window's goSetUp): opened where none is kept
   * on its step by step.
   */
  #goSetUp(way: "bridge" | "relay"): void {
    this.#openSettings();
    this.#setSel = Math.max(0, this.#setRows().findIndex((it) => it.key === (way === "bridge" ? "bridges" : "relays")));
    this.#openManage(way);
  }

  /** Enter on Relay's row while none is set up (RELAY_SETUP, its switch on): its setup (Settings → Relay). */
  #relaySetupGo(): void {
    this.#goSetUp("relay");
  }

  /** The countries put in their sort again (the quickest's change as their servers are heard): the selection stays on its row. */
  #arrange(): void {
    const heads = this.#heads();
    const sorted = this.#sorted(heads);
    if (heads.every((c, i) => this.#countries[i] === c) && sorted.every((c, i) => this.#countries[i + heads.length] === c)) return;
    const at = this.#countries[this.#sel];
    this.#countries = [...heads, ...sorted];
    if (!this.#selTop) this.#sel = Math.max(0, this.#countries.indexOf(at)); // put on the top by itself: there it stays
  }

  /** Another sort (F): kept in settings.json, the window's too; the cursor on the first country, where it puts what's asked for. */
  #sortBy(by: LocSort): void {
    const next = { ...this.#settings, sort: by === "speed" ? undefined : by }; // the default: no key
    try {
      saveSettings(next);
    } catch {
      // only for next time: it's sorted so now all the same
    }
    this.#nowSet(next);
    if (by === "speed") this.#look(); // unless that's been done in the last 10 minutes
    this.#arrange();
    // on the first country, under the relay and "Fastest here"
    if (this.#list.length) (this.#sel = this.#countries.indexOf(FASTEST_ROW) + 1), (this.#selTop = true);
    this.#render();
  }

  /** Connected through the relay (relaymode.ts), Google's or Cloudflare's, not Firefox VPN. */
  #relayOn(): boolean {
    return this.#active === RELAY_ROW && !!(this.#conn.relay || this.#conn.relayWorker);
  }

  /**
   * What the update's ways go by (ways.ts): Firefox VPN while it's on (the proxy), the Connection (signed in: Firefox
   * VPN opened for it), the Apps Script relay (relay mode's own, its spares too, while it's what's on), the bridge.
   */
  #wayState(): WayState {
    const relay = loadRelay(this.#settings);
    const vpn = this.#proxy && this.#active && this.#active !== RELAY_ROW ? { host: dialHost(this.#host), port: this.#proxy.port } : null;
    return {
      vpn,
      conn: this.#guest ? null : this.#conn, // signed out: there's no pass for Firefox VPN to open with
      relay: this.#relayOn() && this.#conn.relay ? this.#conn : relay && { relay, server: null },
      bridge: bridgeInUse(),
    };
  }

  /**
   * The ways an update's looked for (ways.ts updateWays): through Firefox VPN while it's on; else directly, then
   * Firefox VPN opened for it, the bridge, then the relay. Relay mode isn't Firefox VPN: its proxy opens HTTPS with
   * foxhole's own certificate, which Node doesn't trust, so there the relay is called itself.
   */
  #updateWays(): Way[] {
    return updateWays(this.#wayState());
  }

  /**
   * The update popup's Enter: the new version's package, downloaded here by the ways a download takes (ways.ts
   * downloadWays, as the window's): those that don't take Firefox VPN's data first (the relay), then Firefox VPN,
   * directly last; then npm installs it, as the TUI quits. The bridge's own way can't carry it: its Worker reaches the
   * hosts it's for (bridge.ts BRIDGE_HOSTS), and npm's registry isn't one; Firefox VPN opened over it can.
   */
  async #startUpdate(): Promise<void> {
    if (this.#updating) return;
    this.#reports.did("update");
    if (!canDownload()) return void this.#quit("update"); // npm didn't say where it is: npm gets it itself
    const stop = new AbortController();
    const up = (this.#updating = { stop, way: null as Way | null, progress: 0, waiting: true as boolean });
    this.#updateError = "";
    this.#render();
    try {
      const ways = downloadWays(this.#wayState()).filter((w) => w.via !== "bridge");
      const file = await downloadUpdate(ways, {
        onWay: (way) => ((up.way = way), (up.waiting = true), this.#render()), // a new way: nothing's come by it yet
        progress: (p) => (up.waiting || p !== up.progress) && ((up.waiting = false), (up.progress = p), this.#render()),
        signal: stop.signal,
      });
      this.#updating = null;
      // esc (or a quit) as its last piece was written: not installed after all
      if (stop.signal.aborted) return void rmSync(dirname(file), { recursive: true, force: true });
      void this.#quit("update", file);
    } catch (err) {
      this.#updating = null;
      if (stop.signal.aborted) return; // esc: the popup's closed
      const tried = triedText((err as { tried?: Way[] }).tried);
      this.#reports.count({ name: "update", result: "failed" });
      this.#updateError = tried ? `Couldn't download it ${tried}: ${(err as Error).message}` : `Couldn't download it: ${(err as Error).message}`;
      this.#render();
    }
  }

  /** After a failure Firefox VPN can't get past: where a relay is set up, how to browse through it instead. */
  #relayHint(): string {
    return this.#countries.includes(RELAY_ROW) && !this.#relayOn() ? `${dim(` · R: browse through ${RELAY_NAME}`)} ${sosTag()}` : ""; // on its own: for emergencies
  }

  /**
   * A connect to Fox Knocks Hub signed out, with what it needs missing (serverlist.ts hubNeeds): said, and how to get it,
   * as the window's (controller.js #hubNeeds): the user's own Cloudflare bridge (n opens Manage at it), or the hub's list.
   */
  #hubNeeds(): void {
    const need = hubNeeds();
    log(`connect: Fox Knocks Hub without an account needs ${need === "bridge" ? "a bridge: its proxies go through the user's own Cloudflare bridge (or sign in)" : "the hub's list, which hasn't come (try again, or sign in)"}`);
    // short: the status line has some 44 columns (the log has it whole)
    if (need === "bridge") return this.#say(yellow("No account: Fox Knocks Hub needs your bridge"), { kind: "setupBridge" });
    void refreshHub();
    this.#say(yellow("Fox Knocks Hub's list hasn't come yet"));
  }

  /** The status line, and what n does while it's on screen (Offer): the window's toast and its button. */
  #say(text: string, offer: Offer | null = null): void {
    this.#message = text;
    this.#offer = offer && { ...offer, for: text };
    this.#render();
  }

  /** What n does now: the status line's offer, while it's still the one on screen; none while connecting. */
  #doOffer(): void {
    const o = this.#offer;
    if (!o || o.for !== this.#message || this.#busy) return;
    this.#offer = null;
    if (o.kind === "setupRelay") return void ((this.#relayIntro = true), this.#render());
    if (o.kind === "setupBridge") return this.#openManage("bridge"); // Firefox VPN blocked here, or Fox Knocks Hub signed out: a bridge of one's own
    // Relay, its switch off (a relay kept): on first, and its row back
    const on = o.kind === "relay" && !this.#relayWay() && !relayEnabled(this.#settings) && this.#relayKept() ? this.#changeSetting({ relayOn: true }) : Promise.resolve();
    void on.then(() => {
      const to = o.kind === "relay" ? this.#countries.find((c) => c === RELAY_ROW) : this.#list.find((c) => c.code === o.code);
      if (!to) return;
      this.#netPaused = null; // the user's choice from now on
      void this.#connect(to);
    });
  }

  /** None of the locations answers here, as the last look heard (not one under way). */
  #noneAnswer(): boolean {
    const sv = this.#servers.summary(this.#list);
    return !!sv?.looked && !sv.checking && sv.ok === 0;
  }

  /** Any bridge kept, whether it's reached or not: with none, what's blocked here offers one. */
  #bridgeKept(): boolean {
    return bridgesOf(this.#settings).length > 0;
  }

  /** With something of Mozilla's or Firefox VPN's blocked here: n's offer, a bridge's setup; null with one kept. */
  #bridgeAct(): Offer | null {
    return this.#bridgeKept() ? null : { kind: "setupBridge" };
  }

  /**
   * With Firefox VPN blocked here: n's offer, the way past it: the user's own Cloudflare bridge's setup, while there's
   * none. With one kept, and it doesn't get through either, Relay, for emergencies (a relay kept, its switch off too: n
   * turns it on), or its setup. As the window's (controller.js #wayAct).
   */
  #wayAct(): Offer {
    return this.#bridgeAct() ?? this.#relayOffer();
  }

  #relayOffer(): Offer {
    return this.#relayWay() || this.#relayKept() ? { kind: "relay" } : { kind: "setupRelay" };
  }

  /**
   * What n does now, in words for the line under the status (its label "n"): while the status line it came with is on
   * screen, and nothing's under way; null for none.
   */
  #offerLine(): string | null {
    const o = this.#offer;
    if (!o || o.for !== this.#message || this.#busy) return null;
    // Relay on its own, without Firefox VPN: for emergencies (the window's tag on its button)
    if (o.kind === "relay") return `${purple(`browse through ${RELAY_NAME}`)} ${sosTag()}`;
    if (o.kind === "setupRelay") return `${purple(`set up ${RELAY_NAME}: your own Google script`)} ${sosTag()}`;
    if (o.kind === "setupBridge") return orange("set up your Cloudflare bridge");
    const to = this.#list.find((c) => c.code === o.code);
    return to ? cyan(`${this.#active ? "switch" : "connect"} to ${flagged(to.code, countryName(to.code, to.name))}`) : null;
  }

  /** Where "Fastest here" goes: the one it's connected to, else the quickest that answers here now (null: none heard yet). */
  #fastestTo(): Country | null {
    return this.#viaFastest && this.#active ? this.#active : this.#servers.best(this.#list);
  }

  /**
   * The VPN's connections fail while the network's fine (proxy.ts onServerTrouble): the server in use is looked at, and
   * if it's silent, all of them (servercheck.ts trouble), as the window's and the phone's (controller.js #serverTrouble).
   * Another of the location's servers answers: connected to it. Blocked here now: "Fastest here" moves on by itself,
   * else the status line says so, n going to the quickest that answers, or to a bridge when none does. A hub proxy's
   * are looked at its own way (hubkeep.ts): it may answer still, and carry nothing.
   */
  async #serverTrouble(): Promise<void> {
    if (this.#hubKeep.trouble()) return;
    const country = this.#active;
    const server = this.#conn.server;
    if (!country || country === RELAY_ROW || !server || this.#busy || this.#lost || this.#troubleRun) return;
    this.#troubleRun = true;
    let found;
    try {
      found = await this.#servers.trouble(this.#looked() ?? [country], country, server);
    } finally {
      this.#troubleRun = false;
    }
    // moved meanwhile, or off: what was found is the table's, not the status line's
    if (!found || found.kind === "fine" || this.#active !== country || this.#busy || this.#conn.server !== server) return;
    const name = countryName(country.code, country.name);
    this.#reports.trouble("server_blocked");
    if (found.kind === "server") {
      log(`server: ${server.at ?? server.hostname} doesn't answer on this network now; another of ${country.code}'s does`);
      return void this.#connect(this.#viaFastest ? FASTEST_ROW : country);
    }
    if (found.to && this.#viaFastest) {
      log(`server: ${country.code} got blocked on this network; to the quickest that answers`);
      await this.#connect(FASTEST_ROW);
      if (this.#active && this.#active !== country) this.#say(green(`${name} got blocked on this network · moved to ${countryName(this.#active.code, this.#active.name)}`));
      return;
    }
    if (found.to) {
      const to = countryName(found.to.code, found.to.name);
      log(`${name} got blocked on this network`);
      log(`${name} got blocked on this network; ${to} works here`);
      return this.#say(yellow(`${name} got blocked on this network`), { kind: "connect", code: found.to.code });
    }
    log(`${name} got blocked on this network, as all of Firefox VPN's locations are`);
    this.#say(red(`${name} got blocked on this network, as all of Firefox VPN's locations are`), this.#wayAct());
  }

  /** Fox Knocks Hub on a hub proxy, looked after (hubkeep.ts): left for another once it carries nothing, and said, by a notification too, as the window does. */
  #hubKeep = new HubKeeper({
    conn: () => this.#conn,
    idle: () => !!this.#active && this.#active !== RELAY_ROW && !this.#busy && !this.#connectRun && !this.#lost,
    move: async (from) => {
      this.#stopped = false;
      await this.#connect(this.#viaFastest ? FASTEST_ROW : this.#active!, false, false, from);
      if (this.#stopped || !this.#active) return "stopped";
      return this.#conn.server === from ? "failed" : "moved";
    },
    moved: () => {
      const code = this.#conn.server?.hub?.country;
      this.#reports.trouble("server_blocked");
      this.#tellHub("moved", code ? countryName(code, code) : null);
    },
    lost: () => {
      this.#reports.trouble("server_blocked");
      this.#tellHub("lost");
    },
    back: () => this.#tellHub("back"),
    offline: (said) => this.#lose(said === NET_CUT ? "cut" : "offline"),
  });
  #stopped = false; // the last connect was: d or esc

  /** The hub's news on the status line, short, and by a notification, as the terminal may be behind other windows. */
  #tellHub(what: "moved" | "lost" | "back", place: string | null = null): void {
    const note = hubNote(what, place);
    log(note.title);
    this.#say(what === "lost" ? red(`${note.title}: looking for another proxy`) : green(`${note.title}${place ? ` (${place})` : ""}`));
    notify(note.title, note.body);
  }

  /**
   * After connecting to the relay: asks to trust foxhole's certificate, if this computer doesn't yet (sites won't open).
   * Through a Worker too, as the window does: the sites on Cloudflare are opened here (relaymode.ts viaWorker).
   */
  async #askTrust(): Promise<void> {
    this.#caOk = await caTrusted();
    this.#trustAsk = !this.#caOk && this.#relayOn() && "relay";
    if (this.#trustAsk) this.#trustFor = "relay";
    this.#render();
  }

  /** Trusts foxhole's certificate (`add`), or stops: macOS and Windows ask in a window of their own, Linux needs root. */
  async #trust(add: boolean, priv?: Priv): Promise<void> {
    if (this.#busy) return;
    if (process.platform === "linux" && !priv) {
      if (!(await isPrivileged())) return this.#askPassword(add ? "trust" : "untrust");
      priv = await adminPriv(true);
    }
    this.#busy = true;
    this.#message = dim(process.platform === "darwin" ? "macOS asks for your password…" : process.platform === "win32" ? "Windows asks you to confirm: choose Yes…" : add ? "trusting the certificate…" : "removing the certificate…");
    this.#render();
    try {
      await setCaTrust(add, priv);
      this.#caOk = await caTrusted();
      this.#message = !add ? dim("certificate removed")
        : !this.#caOk ? yellow("certificate added, but not trusted yet")
        : this.#trustFor === "youtube" ? green("✓ Certificate trusted. Restart your browser, then YouTube's ads are gone.")
        : purple("✓ Certificate trusted. Restart your browser, then sites open through the relay.");
    } catch (err) {
      this.#message = red(`certificate ${add ? "not trusted" : "not removed"}: ${(err as Error).message}`);
    } finally {
      this.#busy = false;
      if (this.#settingsOpen) this.#settingsNote = this.#message;
      this.#render();
    }
  }

  /** Usage reports (reports.ts), as anything changes: whether it's connected, and the question, once ever: on the screen itself, no other popup up nor any by itself in this run. */
  #followReports(): void {
    this.#reports.follow(!!this.#active, !!this.#active && !this.#relayOn());
    if (this.#reportsAsked) return;
    if (this.#blocked || this.#lowOpen || this.#offline || this.#trustAsk) return void (this.#reportsAsked = true);
    const popup = this.#restoring || this.#pwMode || this.#logsOpen || this.#wizard || this.#relayTest?.open || this.#relayIntro || this.#notesOpen || this.#post || this.#newsOpen || this.#acctOpen || this.#settingsOpen || this.#splitOpen || this.#shieldOpen || this.#dataOpen;
    if (popup || this.#busy || !this.#reports.state()?.ask) return;
    this.#reportsAsk = this.#reportsAsked = true;
  }

  /** The question (the window's #reports-modal): its two keys alike, neither the one to press. */
  #reportsPopup(): string[] {
    const said = (head: string, text: string) => [head, ...wrap(text, 56).map((l) => dim(`  ${l}`))];
    return box(
      [
        "",
        bold("Help improve Foxhole?"),
        "",
        ...wrap("Help us decide what to improve next. While you're connected, Foxhole can send small usage reports to Google Analytics, through the VPN.", 58),
        "",
        ...said(`${green("✓")} ${bold("What it sends")}`, "Foxhole's version, your device and system, which features you use, how often and for how long, and how well it works, such as failed connections or crashes."),
        "",
        ...said(`${red("✗")} ${bold("What it never sends")}`, "The sites you visit, your account or your real IP address."),
        "",
        `${bold("[N No thanks]")}   ${bold("[Y Share]")}`,
        "",
        dim("W see what's sent · change it anytime in Settings"),
      ],
      { title: bold(cyan(emoji("📊 ") + "Usage reports")) },
    );
  }

  #trustPopup(): string[] {
    const how = process.platform === "darwin" ? "macOS asks for your password once," : process.platform === "win32" ? "Windows asks you to confirm once," : "It takes your sudo password once,";
    const yt = this.#trustAsk === "youtube";
    return box(
      [
        "",
        bold(purple(yt ? "Trust foxhole's certificate for YouTube" : "Trust foxhole's certificate to browse")),
        "",
        ...(yt
          ? ["To take out YouTube's ads, foxhole opens YouTube's", "encryption on this computer, with certificates from", "its own authority: made on this computer, and never", "sent anywhere."]
          : ["The relay can only fetch pages, so foxhole opens", "each site's encryption on this computer to carry", "it, with certificates from its own authority: made", "on this computer, and never sent anywhere."]),
        "",
        how,
        "then restart your browser.",
        "",
        `${bold(purple("[⏎ Trust it]"))}   ${dim("[esc Not now]")}`,
        "",
      ],
      { title: bold(purple(emoji("🔐 ") + "One more step")) },
    );
  }

  /**
   * Whether err says Mozilla's blocked here (with no relay set); the popup with a bridge's setup then, but not with a
   * bridge kept, nor signed out, when nothing of Firefox VPN's is asked for yet.
   */
  #saysBlocked(err: unknown): boolean {
    if (!(err instanceof GuardianBlocked)) return false;
    if (this.#bridgeKept() || this.#guest) return true;
    this.#blocked = this.#blockedTold = true;
    this.#blockedRegion = err.region;
    this.#blockedHost = err.host;
    return true;
  }

  /** Enter with no internet: said so, and it connects by itself once it's back (#goOnline), or Enter looks again at once. */
  #offlinePopup(): string[] {
    const o = this.#offline!;
    const cut = o.why === "cut";
    const where = o.country === RELAY_ROW ? RELAY_NAME : flagged(o.country.code, countryName(o.country.code, o.country.name));
    const note = o.checking
      ? dim("Checking…")
      : yellow(cut ? (o.tries ? "Still cut off." : "Waiting for it to come back…") : o.tries ? "Still offline." : "Waiting for the internet…");
    return box(
      [
        "",
        bold(yellow(cut ? "International internet looks cut off" : "You're offline")),
        "",
        ...wrap(cut ? "Your country's own sites open, but nothing abroad does, so the VPN can't connect. It isn't your Wi-Fi, nor foxhole." : "foxhole can't reach the internet. Turn on Wi-Fi, or plug in a cable.", 54),
        "",
        note,
        ...wrap(`foxhole connects to ${where} as soon as ${cut ? "it's back" : "you're back online"}.`, 54),
        "",
        `${bold(cyan("[⏎ Try again]"))}  ${dim("[C Connect anyway]")}  ${dim("[L See logs]")}  ${dim("[esc Cancel]")}`,
        "",
      ],
      { title: bold(yellow(emoji("📡 ") + (cut ? "Cut off" : "No internet"))) },
    );
  }

  /** Logs, over what's open (the offline popup waits on under them): l or esc closes them, back to it. */
  #seeLogs(): void {
    this.#logsOpen = true;
    this.#reports.did("opened", ["logs"]);
    this.#logsNote = "";
    this.#render();
  }

  /** What Relay is, for emergencies, from its row before one is set up: a bridge first, while there's none, then its own setup. */
  #relayPopup(): string[] {
    const bridged = this.#bridgeKept();
    return box(
      [
        "",
        bold(purple("For emergencies")),
        "",
        ...wrap("For when Firefox VPN can't be used at all: a free script on your own Google account fetches web pages for you. It's slow, opens web pages only, sites still see your IP, and heavy use puts your Google account at risk.", 57),
        "",
        ...(bridged ? [] : [...wrap("Where Firefox VPN is blocked, set up your own Cloudflare bridge instead: it carries Firefox VPN itself, for every app.", 57), ""]),
        ...wrap(`Setting ${bridged ? "it" : "either"} up takes a few minutes, and foxhole shows you each click.`, 57),
        "",
        bridged
          ? `${bold(purple("[⏎ Set up step by step]"))}   ${dim("[esc Not now]")}`
          : `${bold(orange("[⏎ Set up a bridge]"))}   ${purple(`[${under("R")} Relay anyway]`)}   ${dim("[esc Not now]")}`,
        "",
      ],
      { title: bold(purple(emoji("🟣 ") + "Relay")) },
    );
  }

  #blockedPopup(): string[] {
    const region = this.#blockedRegion;
    const host = this.#blockedHost;
    return box(
      [
        "",
        bold(yellow(region ? "Firefox VPN isn't offered in your country" : "Mozilla's VPN service is blocked here")),
        "",
        ...(region
          ? ["Mozilla turns away the VPN's sign-ins from your", "country's addresses (vpn.mozilla.org answers 451)."]
          : host === GUARDIAN_HOST
            ? ["It seems your government or internet provider blocks", "Firefox's VPN service (vpn.mozilla.org) in your country."]
            : wrap(`It seems your government or internet provider blocks Mozilla's server for the VPN (${host}) in your country.`, 55)),
        "",
        // as the window's (#blocked-modal): a bridge; not the relay, which is for emergencies
        ...wrap("Your own Cloudflare bridge gets you through: a free Worker on your Cloudflare account that carries Firefox VPN, Mozilla's sign-in and foxhole's updates past the block. Setting it up takes a few minutes, and foxhole shows you each click.", 55),
        "",
        `${bold(orange("[⏎ Set up a bridge]"))}  ${dim("[L See logs]")}  ${dim("[esc Not now]")}`,
        "",
      ],
      { title: bold(yellow(region ? "vpn.mozilla.org refuses this country" : `${host} blocked`)) },
    );
  }

  #restoringPopup(): string[] {
    return box(
      [
        "",
        "Restoring networking…",
        "",
        emoji("🦊 ") + "The fox is putting your routes and DNS",
        emoji("   ") + "back exactly where it found them.",
        "",
        yellow("Please don't force quit: a half-tidied"),
        yellow("den means no internet until you reboot."),
        "",
        dim("Just a moment, then foxhole closes by itself."),
        "",
      ],
      { title: bold(yellow("Quitting")), width: 48 },
    );
  }

  /** The popup asking for the sudo password (sudo wants the user's own login password). */
  #passwordPopup(): string[] {
    const field = "•".repeat(this.#pw.length) + (this.#pwChecking ? "" : cyan("▏"));
    const note = this.#pwChecking ? dim("checking…") : this.#pwError ? red(this.#pwError) : "";
    return box(
      [
        "",
        ...(this.#pwFor === "global" || this.#pwFor === "router"
          ? [
              ...(this.#pwFor === "global" ? ["Global mode routes all of this computer's", "traffic through the VPN, which needs"] : ["Making this computer a device's router", "(Telegram on Smart DNS) needs"]),
              "administrator rights.", "", "Once: foxhole sets up a small network", "helper with it, so it won't ask again.",
            ]
          : [`${this.#pwFor === "trust" ? "Trusting" : "Removing"} foxhole's certificate for`, "the system and its browsers needs", "administrator rights."]),
        "",
        `Enter your ${bold("login password")} (used by sudo):`,
        "",
        `  ${field}`,
        `  ${note}`,
        "",
        dim("enter OK · esc cancel"),
      ],
      { title: bold(yellow(emoji("🔒 ") + "Administrator password")), width: 44 },
    );
  }
}

/** Returns the visible slice of indices centred on the selection. */
function window(sel: number, total: number, room: number): { start: number; slice: number[] } {
  if (total <= room) return { start: 0, slice: Array.from({ length: total }, (_, i) => i) };
  let start = Math.min(Math.max(0, sel - Math.floor(room / 2)), total - room);
  return { start, slice: Array.from({ length: room }, (_, i) => start + i) };
}
