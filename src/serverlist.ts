// The VPN server list is published openly via Mozilla Remote Settings, so it
// needs no authentication. Same collection Firefox reads (IPProtectionServerlist).
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { isIPv4 } from "node:net";
import { mozillaFetch } from "./guardian.js";
import { hot } from "./hot.js";
import { userHome } from "./profile.js";
import { bridgeFor, bridgeHost, parseBridge, useBridges } from "./bridge.js";
import { bridgesOf, loadSettings } from "./settings.js";
import { hubProxies, type HubProxy } from "./hub.js";

export const SERVERLIST_URL =
  "https://firefox.settings.services.mozilla.com/v1/buckets/main/collections/vpn-serverlist/records";

// Reserved code for the anycast "recommended" entry; not a real country: it's the "Fox Knocks Hub" location's own (withDoors).
const RECOMMENDED_CODE = "REC";

export interface Server {
  hostname: string;
  port: number;
  quarantined: boolean;
  /**
   * The address it's at, where that isn't its name's own: another of Firefox VPN's that goes to the same place (a door:
   * withDoors). Dialled as it is, SNI the hostname; never looked up.
   */
  at?: string;
  /**
   * The bridge it's reached through (bridge.ts: its link), where it is: the connection is made to the bridge, which
   * opens the server's (by its name, or a door's address) and carries it; TLS is the server's own, as ever.
   */
  via?: string;
  /** Pinned connect IP (global mode): dial this exact address, SNI the hostname. Through a bridge: the bridge's. */
  ip?: string;
  /**
   * A hub proxy's (hub.ts), where it's one: no server of Firefox VPN's, but an HTTPS proxy of the developer's list,
   * signed in with this login in place of Mozilla's pass. The "Fox Knocks Hub" location's last servers (withHub).
   */
  hub?: HubLogin;
}

/** A hub proxy's login, and where it is ("France, Paris"), for the log, and its country (hub.ts HubProxy). */
export interface HubLogin {
  username: string;
  password: string;
  place?: string;
  country?: string;
}

/** What `server`'s connection is made to, a name or an address: its bridge, a door's own address, else its name. Pure. */
export const dialled = (s: Pick<Server, "hostname" | "at" | "via">): string => (s.via ? bridgeHost(s.via) : (s.at ?? s.hostname));

export interface Country {
  code: string; // ISO 3166-1 alpha-2
  name: string;
  locked: boolean; // true = requires a paid upgrade; free tier cannot use it
  available: boolean; // has at least one usable (non-quarantined) server
  servers: Server[]; // flattened across the country's cities
}

interface RawServer {
  hostname?: string;
  port?: number;
  quarantined?: boolean;
}
interface RawCity {
  servers?: RawServer[];
}
interface RawCountry {
  code?: string;
  name?: string;
  locked?: boolean;
  cities?: RawCity[];
}

function toCountry(raw: RawCountry): Country {
  const servers: Server[] = (raw.cities ?? [])
    .flatMap((city) => city.servers ?? [])
    .map((s) => ({
      hostname: s.hostname ?? "",
      port: s.port ?? 443,
      quarantined: !!s.quarantined,
    }))
    .filter((s) => s.hostname);
  return {
    code: raw.code ?? "",
    name: raw.name ?? raw.code ?? "",
    locked: !!raw.locked,
    available: servers.some((s) => !s.quarantined),
    servers,
  };
}

type Body = { data?: RawCountry[] };

// ── Doors: Firefox VPN's addresses that no name of Mozilla's list has. Its servers are all in one block of Fastly's,
// 23.235.42.0/24, and every address of that block takes the VPN's connections on Mozilla's pass, whatever name the TLS
// hello has (seen from Iran, 2026-11-28, each with a page asked through it): those the list's names have, each pinned
// to its place; a few pinned ones no name has (.6 exits in the US, .41 in Hong Kong, six connections of six); and the
// rest, from .42 up, which go to Fastly's nearest place, as the list's own catch-all (p.m1…, .11) does: from Iran the
// Netherlands, one connection in seven Belgium. Where a connection exits is its address's alone: the hello's name doesn't
// move it, and no server takes a connection on to another's port (502 Destination IP Prohibited), so one can't be
// reached through another.
//
// Iran's networks drop a share of Fastly's addresses, each network its own, the same ones for hours: the TCP connection
// is taken, then nothing gets through, on any port, UDP neither; the names' DNS answers are right, on every resolver.
// That network dropped 188 of the block's 256: of the list's 34 servers only Thailand's answered, while 68 other
// addresses did, the US's .6 and Hong Kong's among them, and 58 of the nearest place's. So a location has these as
// more servers of its own, after the list's: its own address dropped, another of them may not be (servercheck.ts looks,
// a connect picks one that answers).

/**
 * The "Fox Knocks Hub" location (it was "Firefox's pick", and "Nearest" before that): Fastly's nearest place, wherever
 * that is from here, so no country is promised. The list's catch-all, with the block's addresses that go the same way;
 * and after them, the hub's proxies (withHub), for when none of those answers.
 */
export const HUB_CODE = "HUB";
/**
 * Its code before (2.0.0 and older): a last location saved then, a hot config's doors (which apps of then read by it
 * alone) and the command line's --country may still say it. codeNow makes it HUB.
 */
export const OLD_HUB_CODE = "NEAREST";
/** `code` as the list has it now: the old code of "Fox Knocks Hub" is HUB (any case), the rest as they are. Pure. */
export const codeNow = (code: string): string => (code.toUpperCase() === OLD_HUB_CODE ? HUB_CODE : code);
/** Its name, the same in every language. */
const HUB_NAME = "Fox Knocks Hub";
const CATCH_ALL = "p.m1.fastly-masque.net";
const VPN_PORT = 2499;
const FASTLY = /\.fastly-masque\.net$/i; // the names of Fastly's servers for the VPN

/**
 * The doors, by location: an address, or a range of a block's last numbers ("23.235.42.42-254"). A hot config's
 * (hot.ts Hot.doors) replaces these whole, when Mozilla or Fastly moves them; its "Fox Knocks Hub" ones go under
 * NEAREST (OLD_HUB_CODE), which apps of before read, as well as HUB.
 */
export const DOORS: Record<string, string[]> = { US: ["23.235.42.6"], HK: ["23.235.42.41"], [HUB_CODE]: ["23.235.42.42-254"] };
/** The locations doors make that the list doesn't have, by name; another (a hot config's) is named by its code. */
const DOOR_NAMES: Record<string, string> = { HK: "Hong Kong", [HUB_CODE]: HUB_NAME };

/** The addresses `specs` name: each one, and each of a range's; what isn't an IPv4 address or a range of them, dropped. Pure. */
export function addressesIn(specs: string[]): string[] {
  const out: string[] = [];
  for (const spec of specs) {
    const range = /^(\d+\.\d+\.\d+\.)(\d+)-(\d+)$/.exec(spec);
    if (!range) out.push(spec);
    else for (let n = Number(range[2]); n <= Math.min(255, Number(range[3])); n++) out.push(range[1] + n);
  }
  return [...new Set(out.filter((a) => isIPv4(a)))];
}

/** `list` in another order, by chance. */
function shuffled<T>(list: T[]): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * `list` with the doors: each location's, as more servers of it after its own, under its own server's name (the
 * catch-all's, where it has none); and a location the list doesn't have, made of its doors, after the list's: Hong Kong
 * (not on the free tier's list: paid, as the list's others are), and "Fox Knocks Hub", whose own server is the catch-all's
 * (`catchAll`: the list's, when it had one), free as that is. A location with many doors has them in another order
 * each time (`order`), so no address is every device's first. The doors are Fastly's: a list with no server of
 * Fastly's (Mozilla's moved the VPN elsewhere) is left as it is. Pure, but for the order.
 */
export function withDoors(list: Country[], doors: Record<string, string[]> = hot()?.doors ?? DOORS, catchAll: Server | null = null, order: <T>(l: T[]) => T[] = shuffled): Country[] {
  if (![...list.flatMap((c) => c.servers), ...(catchAll ? [catchAll] : [])].some((s) => FASTLY.test(s.hostname))) return list;
  const out = list.map((c) => ({ ...c, servers: [...c.servers] }));
  const by = new Map<string, string[]>(); // NEAREST's are HUB's (codeNow): a hot config may have either, or both
  for (const [code, specs] of Object.entries(doors)) by.set(codeNow(code), [...(by.get(codeNow(code)) ?? []), ...specs]);
  for (const [code, specs] of by) {
    const at = order(addressesIn(specs));
    if (!at.length) continue;
    let c = out.find((x) => x.code === code);
    if (!c) {
      const hub = code === HUB_CODE;
      c = { code, name: DOOR_NAMES[code] ?? code, locked: !hub, available: true, servers: hub ? [catchAll ?? { hostname: CATCH_ALL, port: VPN_PORT, quarantined: false }] : [] };
      out.push(c);
    }
    const own = c.servers.find((s) => !s.quarantined) ?? c.servers[0];
    for (const address of at) c.servers.push({ hostname: own?.hostname ?? CATCH_ALL, port: own?.port ?? VPN_PORT, quarantined: false, at: address });
    c.available = true;
  }
  return out;
}

// ── A bridge (bridge.ts): where the user has one, each location has one more server, its own reached through it. For
// the locations whose every address a network drops (there, all but four): Cloudflare's it doesn't, and the Worker
// opens the server's from there. After the location's own and its doors, and used only when none of those answers
// (servercheck.ts looks at it then; pickServer): each connection through it is one of the Worker's requests of the day.

let bridges: string[] | undefined; // undefined: as the settings have them, read as they're asked for
/** The user's bridges to use from now on, in their order (Settings changed them: at once, no restart); null for none. */
export function useBridge(links: string | readonly string[] | null): void {
  bridges = (typeof links === "string" ? [links] : (links ?? [])).map(parseBridge).filter((l): l is string => !!l);
  useBridges(bridges);
}
/**
 * The bridge in use: FOXHOLE_BRIDGE's, else the first of the user's (useBridge, else the settings') that isn't spent
 * today (bridge.ts bridgeFor); null for none.
 */
export const bridgeInUse = (): string | null => {
  const env = parseBridge(process.env.FOXHOLE_BRIDGE?.trim());
  if (env) return env;
  const list = bridges ?? bridgesOf(loadSettings());
  if (!bridges) useBridges(list);
  return list.length ? bridgeFor(list[0]) : null;
};

/**
 * A location's servers through `link` (none, with no `link`), from those it has as they are (`direct`): one of Fastly's,
 * its own by its name or its door where it has only those; and each hub proxy (hub.ts), which the Worker carries too.
 * Pure.
 */
function bridgedOf(direct: Server[], link: string | null): Server[] {
  if (!link) return [];
  const usable = direct.filter((s) => !s.quarantined && !s.hub && FASTLY.test(s.hostname));
  const own = usable.find((s) => !s.at) ?? usable[0];
  return [
    ...(own ? [{ hostname: own.hostname, port: own.port, quarantined: false, ...(own.at && { at: own.at }), via: link }] : []),
    ...direct.filter((s) => s.hub && !s.quarantined).map((s) => ({ ...s, via: link })),
  ];
}

/** Two lists of servers through a bridge alike: the same ones, through the same link. Pure. */
const sameVia = (a: Server[], b: Server[]): boolean => a.length === b.length && a.every((s, i) => s.hostname === b[i].hostname && s.port === b[i].port && s.at === b[i].at && s.via === b[i].via);

/**
 * `list` with servers through `link` for each location that has one to use (bridgedOf): last of its servers. A list
 * that has servers through a bridge already has them through this one after (none, with no `link`): one made before the
 * bridge was set, changed or removed is brought up to it, with no wait for Mozilla's. Pure.
 */
export function withBridge(list: Country[], link: string | null = bridgeInUse()): Country[] {
  if (!link && !list.some((c) => c.servers.some((s) => s.via))) return list;
  return list.map((c) => {
    const direct = c.servers.filter((s) => !s.via);
    const across = bridgedOf(direct, link);
    return sameVia(c.servers.filter((s) => s.via), across) ? c : { ...c, servers: [...direct, ...across] };
  });
}

// ── The hub (hub.ts): the developer's HTTPS proxies, for where none of Firefox VPN's gateways answer. The "Fox Knocks
// Hub" location has them after its own servers: looked at only once none of those answers (servercheck.ts), and picked
// only then (pickServer). Through the user's bridge, they come last of all (tierOf).

/** `p` as a server of the location's. Pure. */
const hubServer = (p: HubProxy): Server => ({ hostname: p.host, port: p.port, quarantined: false, hub: { username: p.username, password: p.password, ...(p.place && { place: p.place }), ...(p.country && { country: p.country }) } });

/**
 * `list` with the hub's proxies (hub.ts hubProxies, the newest hub.json kept, in another order each time: the server
 * check's first few, and so the pick, aren't always hub.json's first) as the "Fox Knocks Hub" location's last
 * servers, in place of the ones it had, and each through `link` after them too (bridgedOf): a list made before hub.json
 * came, or changed, brought up to it, with no wait for Mozilla's. None with no Mozilla list: the location's Firefox
 * VPN's first (hubAlone, signed out). Pure.
 */
export function withHub(list: Country[], proxies: HubProxy[] = shuffled(hubProxies()), link: string | null = bridgeInUse()): Country[] {
  const servers = proxies.map(hubServer);
  const at = list.findIndex((c) => c.code === HUB_CODE);
  if (at < 0) return servers.length && list.length ? [{ code: HUB_CODE, name: HUB_NAME, locked: false, available: true, servers: [...servers, ...bridgedOf(servers, link)] }, ...list] : list;
  const c = list[at];
  if (!servers.length && !c.servers.some((s) => s.hub)) return list;
  const direct = [...c.servers.filter((s) => !s.hub && !s.via), ...servers];
  const next = { ...c, servers: [...direct, ...bridgedOf(direct, link)], available: direct.some((s) => !s.quarantined) };
  return list.map((x, i) => (i === at ? next : x));
}

/**
 * "Fox Knocks Hub" for one with no Mozilla account, who has no pass for Firefox VPN's servers: the hub's proxies, and
 * only through the user's bridge (`link`), in another order each time (withHub), whose Worker is theirs: the network
 * sees the bridge, not the proxies, and the hub's list isn't given to anyone with Foxhole alone. Always the location, so its row's there to be picked: with no
 * bridge, or while hub.json has none, it has no servers, and a connect says what it needs (hubNeeds). Pure.
 */
export function hubAlone(proxies: HubProxy[] = shuffled(hubProxies()), link: string | null = bridgeInUse()): Country {
  const servers = link ? proxies.map((p) => ({ ...hubServer(p), via: link })) : [];
  return { code: HUB_CODE, name: HUB_NAME, locked: false, available: true, servers };
}

/**
 * What Fox Knocks Hub needs before one with no Mozilla account can connect through it (hubAlone): "bridge", the user's
 * Cloudflare bridge; "list", hub.json's proxies (none came yet, or this build has no key for them); null: nothing.
 */
export const hubNeeds = (proxies: HubProxy[] = hubProxies(), link: string | null = bridgeInUse()): "bridge" | "list" | null => (!link ? "bridge" : !proxies.length ? "list" : null);

// The list last fetched, kept in serverlist.json for when it can't be: where the network drops most of Fastly's
// addresses (Iran, in the evening), Remote Settings' answer often doesn't come, and without a relay 2 of 6 starts
// failed there on it alone, the VPN's token being kept (auth.ts) and Guardian answering. The list changes seldom.
const keptFile = () => join(userHome(), ".config", "foxhole-vpn", "serverlist.json");

/** The list kept, or null if there's none (or the file isn't one). */
function keptList(): Body | null {
  try {
    const kept = JSON.parse(readFileSync(keptFile(), "utf8")) as Body;
    return Array.isArray(kept?.data) && kept.data.length ? kept : null;
  } catch {
    return null;
  }
}

/** Remote Settings' answer, kept for next time; through the relay where it's blocked. */
async function fetchBody(signal?: AbortSignal): Promise<Body> {
  const res = await mozillaFetch(SERVERLIST_URL, {}, signal);
  if (!res.ok) {
    throw new Error(`Server list fetch failed: HTTP ${res.status}`);
  }
  const body = (await res.json()) as Body;
  if (body.data?.length) {
    try {
      mkdirSync(dirname(keptFile()), { recursive: true, mode: 0o700 });
      writeFileSync(`${keptFile()}.tmp`, JSON.stringify(body));
      renameSync(`${keptFile()}.tmp`, keptFile());
    } catch {} // unwritten: fetched again next time
  }
  return body;
}

/**
 * Fetches the public country/server list; failing, the one kept from before (`orKept`: the doctor asks for the fetch's
 * own result). The reserved anycast entry isn't a country of it: its server is the "Fox Knocks Hub" location's own
 * (withDoors, which adds the doors; withHub, the hub's proxies). Picks the first record per country code (the
 * collection ships duplicates for the anycast catch-all). By name, "Fox Knocks Hub" first.
 */
export async function fetchServerList(signal?: AbortSignal, orKept = true): Promise<Country[]> {
  let body: Body;
  try {
    body = await fetchBody(signal);
  } catch (err) {
    const kept = orKept ? keptList() : null;
    if (!kept) throw err;
    body = kept;
  }
  return countriesOf(body);
}

/**
 * The list kept from the last fetch, at once, with nothing asked of the network: what to show while fetchServerList
 * asks, which on a bad network can take a minute to fail. Null if there's none.
 */
export function keptServerList(): Country[] | null {
  try {
    const kept = keptList();
    return kept && countriesOf(kept);
  } catch {
    return null; // a list, but not one of countries: the fetch brings a good one
  }
}

/** Remote Settings' answer as the Locations (fetchServerList). */
function countriesOf(body: Body): Country[] {
  const seen = new Set<string>();
  const list: Country[] = [];
  let catchAll: Server | null = null;
  for (const raw of body.data ?? []) {
    if (raw.code === RECOMMENDED_CODE) catchAll ??= toCountry(raw).servers.find((s) => !s.quarantined) ?? null;
    if (raw.code === RECOMMENDED_CODE || !raw.code) continue;
    if (seen.has(raw.code)) continue;
    seen.add(raw.code);
    list.push(toCountry(raw));
  }
  const out = withHub(withBridge(withDoors(list, undefined, catchAll)));
  out.sort((a, b) => Number(b.code === HUB_CODE) - Number(a.code === HUB_CODE) || a.name.localeCompare(b.name));
  return out;
}

/**
 * How far down a server comes, of a location's: Firefox VPN's own (0), reached as it is; a hub proxy (1), no server of
 * Firefox's, for when none of those answers; then, for when this network blocks them all, through the user's bridge,
 * whose connections are counted, and a step longer: Firefox VPN's own (2), and a hub proxy (3). A country has no hub
 * proxies: its own, then through the bridge. Pure.
 */
export const tierOf = (s: Pick<Server, "via" | "hub">): number => (s.via ? 2 : 0) + (s.hub ? 1 : 0);

/**
 * Picks a random non-quarantined server for a country, or null if none: by `answers` (servercheck.ts: whether it
 * answers on this network, undefined when not known), one that does, else one not known not to, else any. Of those,
 * one of the first tier there is (tierOf): Firefox VPN's own, else a hub proxy, else Firefox VPN's through the bridge,
 * else a hub proxy through it.
 */
export function pickServer(country: Country, answers?: (s: Server) => boolean | undefined): Server | null {
  const usable = country.servers.filter((s) => !s.quarantined);
  if (usable.length === 0) return null;
  const heard = answers ? usable.map((s) => answers(s)) : [];
  const best = heard.includes(true) ? usable.filter((_, i) => heard[i]) : heard.includes(undefined) ? usable.filter((_, i) => heard[i] === undefined) : usable;
  const top = Math.min(...best.map(tierOf));
  const from = best.filter((s) => tierOf(s) === top);
  return from[Math.floor(Math.random() * from.length)];
}
