// Foxhole's usage reports, on their way to Google Analytics: a Cloudflare Worker of the developer's own (README.md here
// says how it's put up). Foxhole, where its user tapped Share (src/reports.ts), sends it a report through the VPN; it
// checks the report and passes on what it knows, so that:
// - Google Analytics' keys are here alone (the Worker's secrets GA_ID and GA_SECRET), in no app and not in this repo;
// - nothing but what the privacy page lists can get through: every field is one of a list, or a number in a range. A
//   report with anything else in its head is refused, an event that isn't one of these is dropped;
// - Google doesn't hear from a user's device, only from here.
// Nothing is kept here: no report, no address, no log.
//
// An app newer than this code has events it doesn't know: they're dropped, the rest go on. So new ones are added here
// first (test/reports.test.mjs checks that the lists here are src/reports.ts's).
const VERSION = 1;
const GA = "https://www.google-analytics.com/mp/collect";
const PRIVACY = "https://diercohen.github.io/foxhole-vpn/privacy.html";
const MAX_BYTES = 16_384; // a report's, at most
const MAX_EVENTS = 100; // and its events
const GA_EVENTS = 25; // the most Google takes at once
// Floods: this many reports a minute from one address, as far as this copy of the Worker sees (Cloudflare runs many,
// and each forgets). Loose, as everyone on a location of the VPN has the one address.
const PER_MINUTE = 300;

// What a report may hold: src/reports.ts's own lists (test/reports.test.mjs checks they're the same)
export const PLATFORMS = ["desktop", "terminal", "android", "tv"];
export const SYSTEMS = ["windows", "mac", "linux", "android"];
export const FEATURES = [
  // screens
  "locations", "split", "shield", "data", "logs", "news", "settings",
  // how it connects
  "whole_system", "kill_switch", "relay", "check_servers", "sort_locations",
  // split tunneling
  "country_sites_direct", "push_direct", "site_rule", "app_rule", "site_check",
  // Shield: these two of its lists alone
  "block_ads", "block_malware", "youtube_ads", "block_rule",
  // sharing, and other devices
  "share_network", "smart_dns", "share_foxhole", "import_settings", "phone_app", "send_sign_in", "proxy_port", "proxy_login",
  // the rest of Settings
  "start_at_login", "language", "reduce_motion", "usage_monitor", "network_rule", "add_account", "switch_account", "update_button",
];
/** Each event's fields: one of a list, or a number from 1 to the one given. */
export const EVENTS = {
  active: {}, // Foxhole's in use now: every 25 minutes while connected
  feature: { feature: FEATURES, action: ["opened", "used", "on", "off"], times: 10_000 },
  connect: {
    result: ["ok", "failed"],
    way: ["vpn", "hub", "bridge", "relay"],
    reason: ["none", "no_internet", "server_blocked", "server_trouble", "mozilla_blocked", "region", "signed_out", "not_turned_on", "no_data_left", "port_in_use", "relay", "timeout", "other"],
    speed: ["none", "under_3s", "3_to_10s", "over_10s"],
    times: 10_000,
  },
  trouble: { kind: ["no_internet", "server_blocked", "whole_system_failed", "whole_system_stopped", "crash"], times: 10_000 },
  update: { result: ["installed", "failed"], times: 10_000 },
  connected_for: { length: ["under_1h", "1_to_4h", "over_4h"], times: 10_000 },
  setup: { setup: ["bridge", "relay"], step: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "done", "failed"], times: 10_000 },
};

const matches = (v, re) => typeof v === "string" && re.test(v);
const among = (v, list) => typeof v === "string" && list.includes(v);

/** A report's head as Google's parameters, or null if anything in it isn't as it should be. */
function headOf(r) {
  const ok = r && typeof r === "object" && r.v === 1
    && matches(r.id, /^\d{1,10}\.\d{1,10}$/) // random, and the user's to throw away (Settings)
    && matches(r.session, /^\d{1,10}$/) // random too, a run of Foxhole's
    && matches(r.version, /^\d{1,3}\.\d{1,3}\.\d{1,4}$/)
    && among(r.platform, PLATFORMS) && among(r.system, SYSTEMS)
    && matches(r.systemVersion, /^\d{0,3}$/);
  return ok
    ? { session_id: r.session, engagement_time_msec: 1000, platform: r.platform, system: r.system, system_version: r.systemVersion || "unknown", version: r.version }
    : null;
}

/** An event with nothing in it but what EVENTS has of it, or null if it isn't one of them. */
function eventOf(e) {
  const fields = e && typeof e === "object" && typeof e.name === "string" && Object.hasOwn(EVENTS, e.name) ? EVENTS[e.name] : null;
  if (!fields) return null;
  const params = {};
  for (const [field, allowed] of Object.entries(fields)) {
    const v = e[field];
    if (typeof allowed === "number" ? !(Number.isInteger(v) && v >= 1 && v <= allowed) : !among(v, allowed)) return null;
    params[field] = v;
  }
  return { name: e.name, params };
}

/** What Google's sent for report `r`, in as many requests as it takes; null if the report isn't one. */
export function toGoogle(r) {
  const head = headOf(r);
  if (!head || !Array.isArray(r.events) || !r.events.length || r.events.length > MAX_EVENTS) return null;
  const events = r.events.map(eventOf).filter(Boolean).map((e) => ({ name: e.name, params: { ...head, ...e.params } }));
  const requests = [];
  for (let i = 0; i < events.length; i += GA_EVENTS) {
    requests.push({
      client_id: r.id,
      consent: { ad_user_data: "DENIED", ad_personalization: "DENIED" }, // for counting alone: never for ads
      events: events.slice(i, i + GA_EVENTS),
    });
  }
  return requests;
}

let minute = 0;
let seen = new Map(); // address → its reports in this minute: in memory, and gone with it
/** Whether `address` has sent too many reports this minute. */
function tooMany(address) {
  const now = Math.floor(Date.now() / 60_000);
  if (now !== minute) [minute, seen] = [now, new Map()];
  const n = (seen.get(address) ?? 0) + 1;
  seen.set(address, n);
  return n > PER_MINUTE;
}

const said = (status, text = "") => new Response(text || null, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

/** The request's body as text, or null once it's more than `max` bytes. */
async function bodyOf(req, max) {
  if (Number(req.headers.get("content-length")) > max) return null;
  const chunks = [];
  let n = 0;
  for (const reader = req.body?.getReader(); reader; ) {
    const { done, value } = await reader.read();
    if (done) break;
    if ((n += value.length) > max) {
      reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const all = new Uint8Array(n);
  let at = 0;
  for (const c of chunks) all.set(c, at), (at += c.length);
  return new TextDecoder().decode(all);
}

export default {
  async fetch(req, env) {
    const { pathname } = new URL(req.url);
    const ready = /^G-[A-Z0-9]{4,16}$/.test(env.GA_ID ?? "") && !!env.GA_SECRET;
    // opened in a browser: whether it's put up right (it says no key)
    if (req.method === "GET" && pathname === "/") {
      return said(200, `Foxhole's usage reports (${VERSION}): ${ready ? "ready" : "not set up yet, GA_ID and GA_SECRET are missing"}.\nWhat's in them: ${PRIVACY}\n`);
    }
    if (pathname !== "/report") return said(404);
    if (req.method !== "POST") return said(405);
    if (env.OFF === "1") return said(204); // the developer's switch: reports are taken and thrown away
    if (!ready) return said(503); // the app keeps its counts, and sends them later
    if (tooMany(req.headers.get("cf-connecting-ip") ?? "")) return said(429);
    let requests = null;
    try {
      const text = await bodyOf(req, MAX_BYTES);
      if (text === null) return said(413);
      requests = toGoogle(JSON.parse(text));
    } catch {
      // not JSON
    }
    if (!requests) return said(400);
    const url = `${GA}?measurement_id=${encodeURIComponent(env.GA_ID)}&api_secret=${encodeURIComponent(env.GA_SECRET)}`;
    // one after another: if one doesn't go through, the app sends the report again, and fewer of it are counted twice
    for (const body of requests) {
      const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }).catch(() => null);
      if (!res?.ok) return said(502);
    }
    return said(204);
  },
};
