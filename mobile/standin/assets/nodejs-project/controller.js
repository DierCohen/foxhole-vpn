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
// a TV's link as tvpair.ts makes it, in a QR code as the core's qr.ts draws it (a phone's camera reads it off the screen)
const TV_QR = {"size":41,"path":"M4,4h1v1h-1zM5,4h1v1h-1zM6,4h1v1h-1zM7,4h1v1h-1zM8,4h1v1h-1zM9,4h1v1h-1zM10,4h1v1h-1zM17,4h1v1h-1zM19,4h1v1h-1zM20,4h1v1h-1zM23,4h1v1h-1zM26,4h1v1h-1zM27,4h1v1h-1zM28,4h1v1h-1zM30,4h1v1h-1zM31,4h1v1h-1zM32,4h1v1h-1zM33,4h1v1h-1zM34,4h1v1h-1zM35,4h1v1h-1zM36,4h1v1h-1zM4,5h1v1h-1zM10,5h1v1h-1zM17,5h1v1h-1zM18,5h1v1h-1zM19,5h1v1h-1zM25,5h1v1h-1zM28,5h1v1h-1zM30,5h1v1h-1zM36,5h1v1h-1zM4,6h1v1h-1zM6,6h1v1h-1zM7,6h1v1h-1zM8,6h1v1h-1zM10,6h1v1h-1zM12,6h1v1h-1zM13,6h1v1h-1zM14,6h1v1h-1zM15,6h1v1h-1zM17,6h1v1h-1zM19,6h1v1h-1zM24,6h1v1h-1zM25,6h1v1h-1zM27,6h1v1h-1zM30,6h1v1h-1zM32,6h1v1h-1zM33,6h1v1h-1zM34,6h1v1h-1zM36,6h1v1h-1zM4,7h1v1h-1zM6,7h1v1h-1zM7,7h1v1h-1zM8,7h1v1h-1zM10,7h1v1h-1zM12,7h1v1h-1zM14,7h1v1h-1zM15,7h1v1h-1zM16,7h1v1h-1zM18,7h1v1h-1zM21,7h1v1h-1zM22,7h1v1h-1zM26,7h1v1h-1zM28,7h1v1h-1zM30,7h1v1h-1zM32,7h1v1h-1zM33,7h1v1h-1zM34,7h1v1h-1zM36,7h1v1h-1zM4,8h1v1h-1zM6,8h1v1h-1zM7,8h1v1h-1zM8,8h1v1h-1zM10,8h1v1h-1zM12,8h1v1h-1zM13,8h1v1h-1zM14,8h1v1h-1zM16,8h1v1h-1zM17,8h1v1h-1zM19,8h1v1h-1zM23,8h1v1h-1zM24,8h1v1h-1zM30,8h1v1h-1zM32,8h1v1h-1zM33,8h1v1h-1zM34,8h1v1h-1zM36,8h1v1h-1zM4,9h1v1h-1zM10,9h1v1h-1zM12,9h1v1h-1zM13,9h1v1h-1zM16,9h1v1h-1zM18,9h1v1h-1zM19,9h1v1h-1zM21,9h1v1h-1zM24,9h1v1h-1zM25,9h1v1h-1zM28,9h1v1h-1zM30,9h1v1h-1zM36,9h1v1h-1zM4,10h1v1h-1zM5,10h1v1h-1zM6,10h1v1h-1zM7,10h1v1h-1zM8,10h1v1h-1zM9,10h1v1h-1zM10,10h1v1h-1zM12,10h1v1h-1zM14,10h1v1h-1zM16,10h1v1h-1zM18,10h1v1h-1zM20,10h1v1h-1zM22,10h1v1h-1zM24,10h1v1h-1zM26,10h1v1h-1zM28,10h1v1h-1zM30,10h1v1h-1zM31,10h1v1h-1zM32,10h1v1h-1zM33,10h1v1h-1zM34,10h1v1h-1zM35,10h1v1h-1zM36,10h1v1h-1zM12,11h1v1h-1zM14,11h1v1h-1zM16,11h1v1h-1zM20,11h1v1h-1zM24,11h1v1h-1zM25,11h1v1h-1zM27,11h1v1h-1zM4,12h1v1h-1zM6,12h1v1h-1zM7,12h1v1h-1zM8,12h1v1h-1zM9,12h1v1h-1zM10,12h1v1h-1zM13,12h1v1h-1zM17,12h1v1h-1zM18,12h1v1h-1zM19,12h1v1h-1zM20,12h1v1h-1zM21,12h1v1h-1zM22,12h1v1h-1zM24,12h1v1h-1zM27,12h1v1h-1zM30,12h1v1h-1zM31,12h1v1h-1zM32,12h1v1h-1zM33,12h1v1h-1zM34,12h1v1h-1zM4,13h1v1h-1zM8,13h1v1h-1zM16,13h1v1h-1zM18,13h1v1h-1zM23,13h1v1h-1zM25,13h1v1h-1zM27,13h1v1h-1zM28,13h1v1h-1zM29,13h1v1h-1zM30,13h1v1h-1zM31,13h1v1h-1zM33,13h1v1h-1zM34,13h1v1h-1zM35,13h1v1h-1zM36,13h1v1h-1zM6,14h1v1h-1zM7,14h1v1h-1zM8,14h1v1h-1zM10,14h1v1h-1zM11,14h1v1h-1zM14,14h1v1h-1zM16,14h1v1h-1zM19,14h1v1h-1zM20,14h1v1h-1zM22,14h1v1h-1zM29,14h1v1h-1zM30,14h1v1h-1zM32,14h1v1h-1zM34,14h1v1h-1zM35,14h1v1h-1zM6,15h1v1h-1zM7,15h1v1h-1zM9,15h1v1h-1zM11,15h1v1h-1zM14,15h1v1h-1zM16,15h1v1h-1zM18,15h1v1h-1zM19,15h1v1h-1zM23,15h1v1h-1zM25,15h1v1h-1zM26,15h1v1h-1zM28,15h1v1h-1zM29,15h1v1h-1zM32,15h1v1h-1zM33,15h1v1h-1zM34,15h1v1h-1zM35,15h1v1h-1zM36,15h1v1h-1zM5,16h1v1h-1zM7,16h1v1h-1zM8,16h1v1h-1zM10,16h1v1h-1zM11,16h1v1h-1zM12,16h1v1h-1zM13,16h1v1h-1zM15,16h1v1h-1zM16,16h1v1h-1zM19,16h1v1h-1zM21,16h1v1h-1zM23,16h1v1h-1zM24,16h1v1h-1zM28,16h1v1h-1zM29,16h1v1h-1zM31,16h1v1h-1zM32,16h1v1h-1zM33,16h1v1h-1zM4,17h1v1h-1zM6,17h1v1h-1zM7,17h1v1h-1zM8,17h1v1h-1zM9,17h1v1h-1zM12,17h1v1h-1zM13,17h1v1h-1zM17,17h1v1h-1zM18,17h1v1h-1zM20,17h1v1h-1zM24,17h1v1h-1zM26,17h1v1h-1zM27,17h1v1h-1zM28,17h1v1h-1zM29,17h1v1h-1zM33,17h1v1h-1zM34,17h1v1h-1zM35,17h1v1h-1zM36,17h1v1h-1zM4,18h1v1h-1zM5,18h1v1h-1zM7,18h1v1h-1zM10,18h1v1h-1zM11,18h1v1h-1zM14,18h1v1h-1zM18,18h1v1h-1zM19,18h1v1h-1zM24,18h1v1h-1zM26,18h1v1h-1zM28,18h1v1h-1zM31,18h1v1h-1zM32,18h1v1h-1zM35,18h1v1h-1zM4,19h1v1h-1zM5,19h1v1h-1zM6,19h1v1h-1zM7,19h1v1h-1zM8,19h1v1h-1zM14,19h1v1h-1zM18,19h1v1h-1zM19,19h1v1h-1zM20,19h1v1h-1zM25,19h1v1h-1zM27,19h1v1h-1zM28,19h1v1h-1zM29,19h1v1h-1zM31,19h1v1h-1zM34,19h1v1h-1zM4,20h1v1h-1zM6,20h1v1h-1zM8,20h1v1h-1zM10,20h1v1h-1zM11,20h1v1h-1zM17,20h1v1h-1zM19,20h1v1h-1zM20,20h1v1h-1zM21,20h1v1h-1zM22,20h1v1h-1zM23,20h1v1h-1zM24,20h1v1h-1zM27,20h1v1h-1zM31,20h1v1h-1zM32,20h1v1h-1zM33,20h1v1h-1zM36,20h1v1h-1zM6,21h1v1h-1zM7,21h1v1h-1zM8,21h1v1h-1zM9,21h1v1h-1zM12,21h1v1h-1zM13,21h1v1h-1zM14,21h1v1h-1zM16,21h1v1h-1zM18,21h1v1h-1zM20,21h1v1h-1zM23,21h1v1h-1zM25,21h1v1h-1zM26,21h1v1h-1zM27,21h1v1h-1zM28,21h1v1h-1zM29,21h1v1h-1zM30,21h1v1h-1zM31,21h1v1h-1zM33,21h1v1h-1zM34,21h1v1h-1zM35,21h1v1h-1zM36,21h1v1h-1zM5,22h1v1h-1zM7,22h1v1h-1zM10,22h1v1h-1zM14,22h1v1h-1zM15,22h1v1h-1zM17,22h1v1h-1zM19,22h1v1h-1zM20,22h1v1h-1zM21,22h1v1h-1zM22,22h1v1h-1zM26,22h1v1h-1zM28,22h1v1h-1zM29,22h1v1h-1zM32,22h1v1h-1zM34,22h1v1h-1zM4,23h1v1h-1zM5,23h1v1h-1zM6,23h1v1h-1zM7,23h1v1h-1zM9,23h1v1h-1zM14,23h1v1h-1zM18,23h1v1h-1zM25,23h1v1h-1zM26,23h1v1h-1zM27,23h1v1h-1zM32,23h1v1h-1zM33,23h1v1h-1zM34,23h1v1h-1zM35,23h1v1h-1zM36,23h1v1h-1zM4,24h1v1h-1zM5,24h1v1h-1zM7,24h1v1h-1zM9,24h1v1h-1zM10,24h1v1h-1zM12,24h1v1h-1zM14,24h1v1h-1zM17,24h1v1h-1zM19,24h1v1h-1zM24,24h1v1h-1zM26,24h1v1h-1zM27,24h1v1h-1zM32,24h1v1h-1zM33,24h1v1h-1zM35,24h1v1h-1zM4,25h1v1h-1zM5,25h1v1h-1zM6,25h1v1h-1zM13,25h1v1h-1zM14,25h1v1h-1zM15,25h1v1h-1zM19,25h1v1h-1zM20,25h1v1h-1zM22,25h1v1h-1zM23,25h1v1h-1zM24,25h1v1h-1zM25,25h1v1h-1zM29,25h1v1h-1zM30,25h1v1h-1zM31,25h1v1h-1zM36,25h1v1h-1zM4,26h1v1h-1zM7,26h1v1h-1zM8,26h1v1h-1zM9,26h1v1h-1zM10,26h1v1h-1zM15,26h1v1h-1zM17,26h1v1h-1zM18,26h1v1h-1zM19,26h1v1h-1zM20,26h1v1h-1zM21,26h1v1h-1zM22,26h1v1h-1zM25,26h1v1h-1zM28,26h1v1h-1zM30,26h1v1h-1zM32,26h1v1h-1zM33,26h1v1h-1zM34,26h1v1h-1zM35,26h1v1h-1zM4,27h1v1h-1zM9,27h1v1h-1zM12,27h1v1h-1zM14,27h1v1h-1zM18,27h1v1h-1zM19,27h1v1h-1zM24,27h1v1h-1zM25,27h1v1h-1zM26,27h1v1h-1zM28,27h1v1h-1zM29,27h1v1h-1zM31,27h1v1h-1zM32,27h1v1h-1zM33,27h1v1h-1zM34,27h1v1h-1zM4,28h1v1h-1zM6,28h1v1h-1zM7,28h1v1h-1zM8,28h1v1h-1zM10,28h1v1h-1zM12,28h1v1h-1zM13,28h1v1h-1zM15,28h1v1h-1zM17,28h1v1h-1zM18,28h1v1h-1zM19,28h1v1h-1zM21,28h1v1h-1zM22,28h1v1h-1zM24,28h1v1h-1zM28,28h1v1h-1zM29,28h1v1h-1zM30,28h1v1h-1zM31,28h1v1h-1zM32,28h1v1h-1zM33,28h1v1h-1zM34,28h1v1h-1zM35,28h1v1h-1zM36,28h1v1h-1zM12,29h1v1h-1zM17,29h1v1h-1zM21,29h1v1h-1zM23,29h1v1h-1zM28,29h1v1h-1zM32,29h1v1h-1zM34,29h1v1h-1zM35,29h1v1h-1zM4,30h1v1h-1zM5,30h1v1h-1zM6,30h1v1h-1zM7,30h1v1h-1zM8,30h1v1h-1zM9,30h1v1h-1zM10,30h1v1h-1zM14,30h1v1h-1zM18,30h1v1h-1zM19,30h1v1h-1zM20,30h1v1h-1zM21,30h1v1h-1zM22,30h1v1h-1zM26,30h1v1h-1zM27,30h1v1h-1zM28,30h1v1h-1zM30,30h1v1h-1zM32,30h1v1h-1zM34,30h1v1h-1zM35,30h1v1h-1zM4,31h1v1h-1zM10,31h1v1h-1zM12,31h1v1h-1zM14,31h1v1h-1zM15,31h1v1h-1zM16,31h1v1h-1zM17,31h1v1h-1zM18,31h1v1h-1zM20,31h1v1h-1zM22,31h1v1h-1zM24,31h1v1h-1zM25,31h1v1h-1zM28,31h1v1h-1zM32,31h1v1h-1zM34,31h1v1h-1zM4,32h1v1h-1zM6,32h1v1h-1zM7,32h1v1h-1zM8,32h1v1h-1zM10,32h1v1h-1zM12,32h1v1h-1zM13,32h1v1h-1zM15,32h1v1h-1zM16,32h1v1h-1zM17,32h1v1h-1zM18,32h1v1h-1zM21,32h1v1h-1zM22,32h1v1h-1zM24,32h1v1h-1zM25,32h1v1h-1zM26,32h1v1h-1zM28,32h1v1h-1zM29,32h1v1h-1zM30,32h1v1h-1zM31,32h1v1h-1zM32,32h1v1h-1zM33,32h1v1h-1zM36,32h1v1h-1zM4,33h1v1h-1zM6,33h1v1h-1zM7,33h1v1h-1zM8,33h1v1h-1zM10,33h1v1h-1zM12,33h1v1h-1zM13,33h1v1h-1zM15,33h1v1h-1zM18,33h1v1h-1zM20,33h1v1h-1zM23,33h1v1h-1zM31,33h1v1h-1zM32,33h1v1h-1zM34,33h1v1h-1zM35,33h1v1h-1zM36,33h1v1h-1zM4,34h1v1h-1zM6,34h1v1h-1zM7,34h1v1h-1zM8,34h1v1h-1zM10,34h1v1h-1zM12,34h1v1h-1zM13,34h1v1h-1zM14,34h1v1h-1zM17,34h1v1h-1zM19,34h1v1h-1zM21,34h1v1h-1zM22,34h1v1h-1zM26,34h1v1h-1zM28,34h1v1h-1zM29,34h1v1h-1zM30,34h1v1h-1zM31,34h1v1h-1zM4,35h1v1h-1zM10,35h1v1h-1zM18,35h1v1h-1zM20,35h1v1h-1zM23,35h1v1h-1zM25,35h1v1h-1zM27,35h1v1h-1zM31,35h1v1h-1zM32,35h1v1h-1zM33,35h1v1h-1zM34,35h1v1h-1zM4,36h1v1h-1zM5,36h1v1h-1zM6,36h1v1h-1zM7,36h1v1h-1zM8,36h1v1h-1zM9,36h1v1h-1zM10,36h1v1h-1zM12,36h1v1h-1zM19,36h1v1h-1zM21,36h1v1h-1zM22,36h1v1h-1zM24,36h1v1h-1zM27,36h1v1h-1zM28,36h1v1h-1zM31,36h1v1h-1zM32,36h1v1h-1zM35,36h1v1h-1z"};
/** What a device waiting for a sign-in (or a relay) from another device shows: its code, its address, the QR code. */
const tvWaiting = (want) => ({ code: "K7Q9XP", host: "192.168.1.40", qr: TV_QR, want, fw: null, error: null });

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
  tvwait: { tv: true, auth: { stage: "choose", firefox: null }, email: null, usage: null, accounts: [], tvWait: tvWaiting("signin") },
  // signing in, no internet, or Mozilla's out of reach (controller.js #netOff, guardian.ts mozillaFetch): the token's
  // asked for again by itself
  signinoffline: { auth: { stage: "offline", email: ACCOUNT, id: "a1", net: "offline", error: null }, usage: null },
  signincut: { auth: { stage: "offline", email: ACCOUNT, id: "a1", net: "cut", error: null }, usage: null },
  signinblocked: { auth: { stage: "offline", email: ACCOUNT, id: "a1", blocked: "vpn.mozilla.org", error: null }, usage: null },
  cantreach: { auth: { stage: "offline", email: ACCOUNT, id: "a1", error: "Mozilla's server answered 503 (Service Unavailable)" }, usage: null },
  // an error with the sign-in: Mozilla refused it
  signinerror: { auth: { stage: "choose", firefox: null, error: "Mozilla says that account's sign-in is no longer good: sign in again." }, email: null, usage: null, accounts: [] },
  // the account's other accounts, to use one of them instead (expired and offline list them)
  noothers: { accounts: [{ id: "a1", current: true, firefox: false, send: true, email: ACCOUNT, usage: null, error: null }] },
  hiddennet: { net: "Wi-Fi, name hidden" },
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
  #openSignIn;

  /** `android.openSignIn`: the app's sign-in page opens (mobile/node/main.mjs), as the core's addAccount("mozilla") does. */
  constructor({ android = null } = {}) {
    super();
    this.#openSignIn = android?.openSignIn ?? null;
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
    const named = new Set(); // the keys the states named set
    for (const name of (json < 0 ? line : line.slice(0, json)).split(/\s+/).filter(Boolean)) {
      if (!STATES[name]) return `no such state: ${name} (${Object.keys(STATES).join(", ")})`;
      lay(s, STATES[name]);
      for (const k of Object.keys(STATES[name])) named.add(k);
      names.push(name);
    }
    if (json >= 0) {
      try {
        const over = JSON.parse(line.slice(json));
        lay(s, over);
        for (const k of Object.keys(over)) named.add(k);
      } catch (err) {
        return `that's not JSON: ${err.message}`;
      }
    }
    // a wait for a sign-in from another device is the controller's own, as the real one's: it stays, unless a state has one
    if (!named.has("tvWait")) s.tvWait = this.#s.tvWait;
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

  /** Mozilla's page, in the app (its session comes back as signedIn, which the stand-in takes as it is). */
  async addAccount(how) {
    this.#log(`stand-in: addAccount ${how}`);
    if (how === "mozilla") this.#openSignIn?.();
  }

  /** What Mozilla's page handed over, as PageSignIn would once Mozilla's confirmed it: the account, added and in use. */
  async signedIn(account) {
    this.#log(`stand-in: signed in as ${account?.email}`);
    const others = this.#s.accounts.filter((a) => a.email !== account?.email).map((a) => ({ ...a, current: false }));
    const usage0 = usage("50 GB", "50 GB", 1);
    this.#set({
      auth: { stage: "ready" }, email: account?.email ?? ACCOUNT, usage: usage0,
      accounts: [{ id: "a9", current: true, firefox: false, send: true, email: account?.email ?? ACCOUNT, usage: usage0, error: null }, ...others],
    });
  }

  /** Waiting for a sign-in (or a relay) from another device on the network: its code and QR code, as tvpair.ts gives. */
  async tvWait(on, want = "signin") {
    this.#log(`stand-in: tvWait ${on} ${want}`);
    this.#set({ tvWait: on ? tvWaiting(want === "relay" ? "relay" : "signin") : null });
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
