// Foxhole's news: what its developer has to tell every user, as posts written in the repo's news/ folder (a JSON file
// each: a title, a description in Markdown with pictures and videos, a button that opens a site or goes to a place in
// the app: PLACES), built into one file,
// news/feed.json, and signed with hot.json's key (sign-news.mjs) as the news (SIGNED_AS: it isn't taken for hot.json,
// nor hot.json for it). Each run gets it as it gets hot.json (hot.ts signedFile: from the mirrors, through the VPN
// when connected, else directly, else through the relay; never one older than what's kept) and keeps it in
// ~/.config/foxhole-vpn/news.json. The apps bring a post up once, in a dialog, till it's closed or its button's
// pressed: its id is kept in news-seen.json, and it isn't brought up again. All of them are listed in Settings → News.
// A post can be for some platforms alone, for some countries alone (where.ts: where the device itself says it is), and
// for some versions of Foxhole alone (inVersions).
// A post's pictures are files of the repo too, got when the post is to be shown, and only taken if they're the ones
// the signed feed has the SHA-256 of.
//
// FOXHOLE_NEWS=<folder>: the news from that folder (the repo's news/, its feed.json signed as ever) in place of the
// mirrors', and nothing kept of what's been shown, so its newest post comes up on each start: how a post is looked at
// before it's pushed.
import { createHash, type KeyObject } from "node:crypto";
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { KEY, mirrorsOf, signedData, signedFile } from "./hot.js";
import { httpsUrl, markdownBlocks } from "./markdown.js";
import { userHome } from "./profile.js";
import { fetchBytes } from "./smart.js";
import { newer, VERSION, type Block } from "./update.js";
import { COUNTRIES, whereHere } from "./where.js";

export { COUNTRIES };

export type Lang = "en" | "fa" | "ru";
const LANGS: readonly Lang[] = ["en", "fa", "ru"];
/** A text in the languages it's written in. A reader whose language isn't among them gets the English, else whichever there is. */
export type Texts = Partial<Record<Lang, string>>;
/** Who a post can be for: the desktop app, the terminal's foxhole, the phone app, the TV's; or a computer's system, app or terminal. */
export const PLATFORMS: readonly string[] = ["desktop", "terminal", "android", "tv", "windows", "mac", "linux"];
/**
 * Where a post's button can go in the app itself, its address written foxhole://<place>: Settings, one of the home
 * screen's sheets, or the bridge's or the relay's Manage (Settings → Bridge, Settings → Relay), and
 * with "/setup" that way's setup step by step where there's one (the window's, the terminal's: a phone gets either in
 * Manage). The button only goes there: it changes nothing. No app answers such an address but a post's button.
 */
export const PLACES: readonly string[] = ["settings", "locations", "split", "shield", "data", "logs", "news", "bridge", "bridge/setup", "relay", "relay/setup"];
/** The place (PLACES) a foxhole:// address goes to; null for any other address. Pure. */
export function placeOf(url: unknown): string | null {
  const m = typeof url === "string" ? /^foxhole:\/\/([a-z/]{1,20})$/.exec(url) : null;
  return m && PLACES.includes(m[1]) ? m[1] : null;
}
/**
 * The most a post's texts and pictures may be, and the feed of them all (its bytes): sign-news.mjs says so of one
 * that's more, and the apps skip it. `side`: a picture's width and height, in pixels (one of 4096 by 4096 is 64 MB
 * drawn, whatever its file's size).
 */
export const LIMITS = { title: 120, description: 6000, button: 40, posts: 200, picture: 600_000, side: 4096, feed: 1_000_000 };
/**
 * What the feed's signature begins with, before the data: it says the file is the news. hot.json is signed with the
 * same key, and each is taken if it's newer than the one kept: without this, a mirror could answer one's address with
 * the other, and it would verify (a hot.json with no fixes in it, in the versions before the news too; a feed with no
 * posts).
 */
export const SIGNED_AS = "foxhole-news\n";

/** A post, as the feed has it. */
export interface Post {
  id: string; // what a device keeps once it's shown the post: another id is another post
  date: string; // its day, YYYY-MM-DD: the list has the newest first
  title: Texts;
  description: Texts; // Markdown (markdown.ts)
  submitText?: Texts; // its button's words, and…
  submitUrl?: string; // …the https address the button opens, or foxhole://<place> (PLACES): both, or the dialog has only its Close
  closeText?: Texts; // the other button's words, where "Close" isn't it
  platforms?: string[]; // who it's for (PLATFORMS); everyone, unless said
  countries?: string[]; // where it's for (COUNTRIES: "IR", "RU"), by where the device says it is (where.ts); everywhere, unless said
  versions?: string; // the versions of Foxhole it's for (inVersions: ">=2.3.0"); all of them, unless said
  expires?: string; // a day from which it no longer comes up by itself (it stays in the list)
  hideAfter?: string; // a day from which it's nowhere: it doesn't come up, and isn't in the list
  popup?: false; // it never comes up by itself: only in the list
}
/** A picture of a post's, a file under news/: what it must be (its SHA-256, in hex, and size), and how big it's drawn. */
export interface Picture {
  sha256: string;
  type: "png" | "jpeg" | "gif" | "webp";
  size: number;
  w: number;
  h: number;
}
/** What feed.json's "data" holds. */
export interface Feed {
  issued: string; // ISO time: a newer feed replaces an older one, never the reverse
  posts: Post[]; // its "posts", then its "newerPosts" and its "versionPosts" (feedOf)
  images: Record<string, Picture>; // by their path under news/, as a description writes it: media/x.png
}

const ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const PATH = /^media\/[A-Za-z0-9][A-Za-z0-9._-]{0,80}\.(png|jpe?g|gif|webp)$/;
const dayMs = (d: string): number => Date.parse(`${d}T00:00:00Z`);
const isDay = (d: unknown): d is string => typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && Number.isFinite(dayMs(d));

/** A text in each language it's in (a plain one is everyone's, kept as the English), none longer than `max`; null if there's none. Pure. */
function textsOf(v: unknown, max: number): Texts | null {
  const o = (typeof v === "string" ? { en: v } : v && typeof v === "object" ? v : {}) as Record<string, unknown>;
  const out: Texts = {};
  for (const l of LANGS) {
    const s = o[l];
    if (typeof s === "string" && s.trim() && s.trim().length <= max) out[l] = s.trim();
  }
  return Object.keys(out).length ? out : null;
}

const PART = /^(>=|<=|[<>=~^])?(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})\.(0|[1-9]\d{0,3})$/;
/**
 * Whether `version` is one of a post's `versions`, written as npm writes them: "2.3.0" that one alone, "~2.3.0" it and
 * its patches, "^2.3.0" any from it to the next major, ">=2.3.0" (>, <=, <) any from it on; several with spaces
 * between, all of them; with "||", any of them. null: it isn't written so. Pure.
 */
export function inVersions(versions: unknown, version: string): boolean | null {
  if (typeof versions !== "string" || versions.length > 100) return null;
  let is = false;
  for (const either of versions.split("||")) {
    let all = true;
    for (const part of either.trim().replace(/([<>=~^])\s+/g, "$1").split(/\s+/)) {
      const m = PART.exec(part);
      if (!m) return null;
      const [, op = "=", major, minor, patch] = m;
      const v = `${major}.${minor}.${patch}`;
      const from = !newer(v, version);
      const to = !newer(version, v);
      const fits: Record<string, boolean> = {
        "=": from && to, ">=": from, ">": !to, "<=": to, "<": !from,
        "~": from && newer(`${major}.${+minor + 1}.0`, version), "^": from && newer(`${+major + 1}.0.0`, version),
      };
      all &&= fits[op];
    }
    is ||= all;
  }
  return is;
}

/** A post with its fields as they should be (the others dropped); null for one without an id, a day, a title or a description. Pure. */
export function postOf(p: unknown): Post | null {
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  const title = textsOf(o.title, LIMITS.title);
  const description = textsOf(o.description, LIMITS.description);
  if (typeof o.id !== "string" || !ID.test(o.id) || !isDay(o.date) || !title || !description) return null;
  // a place in the app this version doesn't have: the post is a newer Foxhole's, its words likely about its button
  if (typeof o.submitUrl === "string" && /^foxhole:/i.test(o.submitUrl) && !placeOf(o.submitUrl)) return null;
  // versions not written as this version knows them: they can't be told to be this one
  if (o.versions !== undefined && inVersions(o.versions, VERSION) === null) return null;
  const submitText = textsOf(o.submitText, LIMITS.button);
  const submitUrl = typeof o.submitUrl === "string" ? (httpsUrl(o.submitUrl) ?? (placeOf(o.submitUrl) && o.submitUrl)) : null;
  const closeText = textsOf(o.closeText, LIMITS.button);
  return {
    id: o.id,
    date: o.date,
    title,
    description,
    ...(submitText && submitUrl && { submitText, submitUrl }),
    ...(closeText && { closeText }),
    // a platform this version doesn't know isn't this device's: a post for those alone is for no one here
    ...(Array.isArray(o.platforms) && { platforms: o.platforms.filter((x): x is string => PLATFORMS.includes(x as string)) }),
    // and a country it doesn't know isn't where this device is
    ...(Array.isArray(o.countries) && { countries: o.countries.filter((x): x is string => COUNTRIES.includes(x as string)) }),
    ...(o.versions !== undefined && { versions: o.versions as string }),
    ...(isDay(o.expires) && { expires: o.expires }),
    ...(isDay(o.hideAfter) && { hideAfter: o.hideAfter }),
    ...(o.popup === false && { popup: false as const }),
  };
}

/** A feed's data with its posts and pictures as they should be (what isn't is dropped; a second post with an id too); null without its time. Pure. */
export function feedOf(data: unknown): Feed | null {
  const o = (data && typeof data === "object" ? data : {}) as Record<string, unknown>;
  if (typeof o.issued !== "string" || !Number.isFinite(Date.parse(o.issued))) return null;
  const posts: Post[] = [];
  const add = (list: unknown): void => {
    for (const raw of Array.isArray(list) ? list : []) {
      const p = posts.length < LIMITS.posts ? postOf(raw) : null;
      if (p && !posts.some((x) => x.id === p.id)) posts.push(p);
    }
  };
  add(o.posts);
  // the posts a Foxhole from before them can't show as they're written, apart from the rest (sign-news.mjs feedData):
  // 2.0.0 and older read only "posts", and would show one for some countries everywhere, one with a foxhole:// button
  // without its button
  add(o.newerPosts);
  // and those 2.1.0 and 2.2.0 would show too, though they're for later versions alone: they don't read "versions"
  add(o.versionPosts);
  const images: Feed["images"] = {};
  const whole = (n: unknown, max: number): n is number => Number.isInteger(n) && (n as number) > 0 && (n as number) <= max;
  for (const [path, v] of Object.entries(o.images && typeof o.images === "object" ? o.images : {})) {
    const i = (v && typeof v === "object" ? v : {}) as Partial<Picture>;
    if (!PATH.test(path) || typeof i.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(i.sha256)) continue;
    if (!["png", "jpeg", "gif", "webp"].includes(i.type as string) || !whole(i.size, LIMITS.picture) || !whole(i.w, LIMITS.side) || !whole(i.h, LIMITS.side)) continue;
    images[path] = { sha256: i.sha256, type: i.type!, size: i.size, w: i.w, h: i.h };
  }
  return { issued: o.issued, posts, images };
}

/** feed.json's data if its "sig" signs it with `key`, as feedOf has it; else null. Pure. */
export const parseFeed = (text: string | null, key = KEY): Feed | null => {
  const data = signedData(text, key, SIGNED_AS);
  return data && feedOf(data);
};

/** A feed as Foxhole `version` has it: without the posts for other versions. Pure. */
export const feedFor = (feed: Feed | null, version = VERSION): Feed | null =>
  feed && { ...feed, posts: feed.posts.filter((p) => p.versions === undefined || inVersions(p.versions, version)) };

/** `t` in `lang`, else in English, else in whichever language it's in, and which that is (its direction); null if there's none. Pure. */
export function textIn(t: Texts | undefined, lang: Lang): { text: string; lang: Lang } | null {
  for (const l of [lang, ...LANGS]) if (t?.[l]) return { text: t[l]!, lang: l };
  return null;
}

/**
 * The posts for someone on `on` (PLATFORMS: the desktop app on Linux is "desktop" and "linux") in `where` (the
 * countries the device is in: where.ts) at `now`, the newest first; without those past their `hideAfter`. Pure.
 */
export const postsFor = (feed: Feed, on: readonly string[], where: readonly string[] = [], now = Date.now()): Post[] =>
  feed.posts
    .filter((p) => (!p.platforms || p.platforms.some((x) => on.includes(x))) && (!p.countries || p.countries.some((c) => where.includes(c))) && !(p.hideAfter && dayMs(p.hideAfter) <= now))
    .sort((a, b) => dayMs(b.date) - dayMs(a.date));

/** What a device has shown: the posts' ids, and when the last that came up by itself was closed (ms since 1970; 0: none yet). */
export interface Seen {
  ids: string[];
  at: number;
}
/** After a post that came up is closed, the next one waits this long: one at a time, not one after the other. */
export const GAP_MS = 6 * 3600_000;

/**
 * The post to bring up by itself at `now`: the newest for this reader that hasn't been shown here, isn't past its
 * `expires`, and may come up at all; none within GAP_MS of the last one's closing. Pure.
 */
export function popupOf(feed: Feed, on: readonly string[], seen: Seen, now: number, where: readonly string[] = []): Post | null {
  if (now >= seen.at && now - seen.at < GAP_MS) return null;
  return postsFor(feed, on, where, now).find((p) => p.popup !== false && !seen.ids.includes(p.id) && !(p.expires && dayMs(p.expires) <= now)) ?? null;
}

/**
 * What's kept of it (news-seen.json), for every Foxhole on the device (a computer's app and its terminal's foxhole
 * keep one file): `ids` and `at` are theirs together, so a post closed in one doesn't come up in the other. `first`:
 * for each of them (readerKey), the posts that were there before its first look (firstLook); and for each country it
 * has been in (countryKey), the posts for there that were there before it first was. Those count as shown to it
 * alone: the newest for one reader may be an older one for another, which mustn't lose it.
 */
export interface Kept extends Seen {
  first: Record<string, string[]>;
}
/** Which reader `on` is, in what's kept: "desktop+linux", "terminal+linux", "android", "tv". Pure. */
export const readerKey = (on: readonly string[]): string => on.join("+");
/** `on`'s reader in country `c` (COUNTRIES), in what's kept: "android+ir" (as a Foxhole from before it reads the file too). Pure. */
export const countryKey = (on: readonly string[], c: string): string => `${readerKey(on)}+${c.toLowerCase()}`;
/** What `on`'s reader has been shown, of what's kept, in `where` (the countries it's in). Pure. */
export const shownTo = (kept: Kept, on: readonly string[], where: readonly string[] = []): Seen => ({
  ids: [...kept.ids, ...[readerKey(on), ...where.map((c) => countryKey(on, c))].flatMap((k) => kept.first[k] ?? [])],
  at: kept.at,
});

/**
 * A reader's first look at the news (a new install, or the first version that has them): only the newest post for it
 * comes up, and its others count as shown to it; they're in the list. Those others' ids (`shown`: the ids the device
 * has shown already, in another Foxhole). Pure.
 */
export function firstLook(feed: Feed, on: readonly string[], shown: readonly string[], now: number, where: readonly string[] = []): string[] {
  const first = popupOf(feed, on, { ids: [...shown], at: 0 }, now, where);
  return postsFor(feed, on, where, now).map((p) => p.id).filter((id) => id !== first?.id);
}

/**
 * A reader's first look at country `c`'s posts, as it's there for the first time (a new install too, or the phone
 * went there, or Iran was picked for split tunneling): as at a first look, only the newest of them comes up, and the
 * ones before it count as shown to it. Their ids (`shown`: what it has been shown already). Pure.
 */
export const countryLook = (feed: Feed, on: readonly string[], c: string, shown: readonly string[], now: number): string[] =>
  firstLook({ ...feed, posts: feed.posts.filter((p) => p.countries?.includes(c)) }, on, shown, now, [c]);

/** `seen` with post `id` shown at `now`; `cameUp`: it's the one that came up by itself, so the next waits. Pure. */
export const withSeen = <T extends Seen>(seen: T, id: string, now: number, cameUp: boolean): T => ({
  ...seen,
  ids: (seen.ids.includes(id) ? seen.ids : [...seen.ids, id]).slice(-1000),
  at: cameUp ? now : seen.at,
});

/** What a file holds of what's been shown; null if it isn't that. Pure. */
export function parseSeen(text: string | null): Kept | null {
  try {
    const o = JSON.parse(text ?? "") as Partial<Kept> | null;
    if (!o || !Array.isArray(o.ids)) return null;
    const ids = (a: unknown[]): string[] => a.filter((x): x is string => typeof x === "string" && ID.test(x)).slice(-1000);
    const first: Kept["first"] = {};
    for (const [k, v] of Object.entries(o.first && typeof o.first === "object" ? o.first : {}).slice(0, 16)) if (/^[a-z+]{1,40}$/.test(k) && Array.isArray(v)) first[k] = ids(v);
    return { ids: ids(o.ids), at: Number.isFinite(o.at) && (o.at as number) > 0 ? (o.at as number) : 0, first };
  } catch {
    return null;
  }
}

/** A post as a screen shows it, in the reader's language. */
export interface PostView {
  id: string;
  date: string;
  lang: Lang; // the language its words are in: they read right to left in Persian
  title: string;
  blocks: Block[]; // its description; a picture's or poster's `src` is its SHA-256, what postImages answers by
  submit: string | null; // its button's words, and…
  url: string | null; // …the site the button opens, or…
  place: string | null; // …where it goes in the app (PLACES)
  close: string | null; // the other button's words, where "Close" isn't it
  fresh: boolean; // not shown here yet
}

/** A description's blocks: each picture by the SHA-256 the feed has for it, with its size; one the feed doesn't have isn't shown (a video keeps its place, without the poster). Pure. */
function blocksOf(feed: Feed, md: string): Block[] {
  const out: Block[] = [];
  for (const b of markdownBlocks(md)) {
    if (b.kind !== "img" && b.kind !== "video") out.push(b);
    else {
      const { src, ...rest } = b;
      const pic = src === undefined ? undefined : feed.images[src];
      if (pic) out.push({ ...rest, src: pic.sha256, w: pic.w, h: pic.h });
      else if (b.kind === "video") out.push(rest);
    }
  }
  return out;
}

/** `post` as `lang`'s reader sees it: its words in the language the description is in for them, the buttons' beside. Pure. */
export function viewOf(feed: Feed, post: Post, lang: Lang, fresh: boolean): PostView {
  const body = textIn(post.description, lang)!;
  const submit = post.submitUrl ? (textIn(post.submitText, body.lang)?.text ?? null) : null;
  const place = submit ? placeOf(post.submitUrl) : null;
  return {
    id: post.id,
    date: post.date,
    lang: body.lang,
    title: textIn(post.title, body.lang)!.text,
    blocks: blocksOf(feed, body.text),
    submit,
    url: submit && !place ? post.submitUrl! : null,
    place,
    close: textIn(post.closeText, body.lang)?.text ?? null,
    fresh,
  };
}

/** Every address a feed's posts link: their buttons' (but a place in the app), their words' links, their videos' pages. Pure. */
export function linksOf(feed: Feed): Set<string> {
  const out = new Set<string>();
  for (const p of feed.posts) {
    if (p.submitUrl && !placeOf(p.submitUrl)) out.add(p.submitUrl);
    for (const md of Object.values(p.description))
      for (const b of markdownBlocks(md)) {
        if (b.href) out.add(b.href);
        for (const s of b.spans) if (s.href) out.add(s.href);
      }
  }
  return out;
}

// ── The feed kept here, and what's been shown ─────────────────────────────────────────────────────────────────────

const folder = () => join(userHome(), ".config", "foxhole-vpn");
const seenFile = () => join(folder(), "news-seen.json");
const cache = () => join(folder(), "news"); // the pictures got, each a file named by its SHA-256
/** The folder the news are read from in place of the mirrors (FOXHOLE_NEWS), to look at a post before it's pushed; null: the mirrors. */
const local = (): string | null => process.env.FOXHOLE_NEWS || null;

let key: KeyObject = KEY;
/** Where feed.json is got from; a post's pictures are beside it there. */
export const NEWS_MIRRORS = mirrorsOf("news/feed.json");
const feedFile = signedFile<Feed>({ name: "news.json", urls: NEWS_MIRRORS, parse: (text) => feedFor(parseFeed(text, key)), what: "news", max: LIMITS.feed, optional: true });
let localFeed: Feed | null | undefined; // FOXHOLE_NEWS's feed, read once

/** A test's own key in place of the developer's, before anything's read: only a test calls it. */
export function trustForTest(k: KeyObject): void {
  key = k;
}

/** The news in hand: the newest feed that verified, its posts for this version (feedFor); null if none has come yet. */
export function news(): Feed | null {
  const from = local();
  if (!from) return feedFile.kept();
  if (localFeed === undefined) {
    try {
      localFeed = feedFor(parseFeed(readFileSync(join(from, "feed.json"), "utf8"), key));
    } catch {
      localFeed = null;
    }
  }
  return localFeed;
}

// what's made of a feed, for as long as it's the one in hand
let made: { feed: Feed; views: Map<string, PostView>; links: Set<string> | null } | null = null;
function madeOf(feed: Feed): NonNullable<typeof made> {
  if (made?.feed !== feed) made = { feed, views: new Map(), links: null };
  return made;
}
const view = (feed: Feed, post: Post, lang: Lang, fresh: boolean): PostView => {
  const views = madeOf(feed).views;
  const k = `${post.id} ${lang}`;
  if (!views.has(k)) views.set(k, viewOf(feed, post, lang, false));
  return { ...views.get(k)!, fresh };
};

const listeners: (() => void)[] = [];
/** Calls `cb` when a newer feed comes in. */
export const onNews = (cb: () => void): void => void listeners.push(cb);
feedFile.on(() => {
  tidy();
  for (const cb of listeners) cb();
});

/**
 * Keeps the newest feed.json, if it's newer than the one here (hot.ts signedFile's refresh: each start, then every 6
 * hours, or 10 minutes after one didn't come). In the background: it never throws.
 */
export const refreshNews = (): Promise<void> => (local() ? Promise.resolve() : feedFile.refresh());

/** The pictures kept that the feed in hand no longer has: deleted. */
function tidy(): void {
  const feed = feedFile.kept();
  if (!feed) return;
  const has = new Set(Object.values(feed.images).map((i) => i.sha256));
  try {
    for (const f of readdirSync(cache())) if (!has.has(f)) rmSync(join(cache(), f), { force: true });
  } catch {
    /* none kept yet */
  }
}

let seen: Kept | null | undefined; // what this device has shown; null: nothing kept yet (its first look is to come); undefined till read
let seenRead = 0; // when its file was last read
/** What the file has of what's been shown; null: nothing yet (or FOXHOLE_NEWS: nothing's kept of a post being looked at). */
function readSeen(): Kept | null {
  seenRead = Date.now();
  try {
    return local() ? null : parseSeen(readFileSync(seenFile(), "utf8"));
  } catch {
    return null; // none yet
  }
}
/**
 * `mine` with what the file has by now too: another Foxhole on this computer (the app beside the terminal's) keeps
 * what it shows in the same file, and a post closed in one mustn't come up in the other, nor be forgotten as the
 * other keeps its own. Pure.
 */
export function withKept(mine: Kept | null, kept: Kept | null): Kept | null {
  if (!mine || !kept) return mine ?? kept;
  const both = (a: string[] = [], b: string[] = []): string[] => [...new Set([...a, ...b])].slice(-1000);
  const first: Kept["first"] = {};
  for (const k of new Set([...Object.keys(kept.first), ...Object.keys(mine.first)])) first[k] = both(kept.first[k], mine.first[k]);
  return { ids: both(kept.ids, mine.ids), at: Math.max(mine.at, kept.at), first };
}
/**
 * `next` kept, here and in the file, with what another Foxhole here has put in the file since (not FOXHOLE_NEWS's: a
 * post being looked at comes up again). Written beside it and put in its place: a file half written isn't read as
 * nothing shown yet. One that can't be written is only kept for this run.
 */
function keep(next: Kept): void {
  seen = local() ? next : withKept(next, readSeen());
  if (local()) return;
  try {
    mkdirSync(folder(), { recursive: true, mode: 0o700 });
    const part = `${seenFile()}.${process.pid}.new`;
    writeFileSync(part, JSON.stringify(seen) + "\n");
    renameSync(part, seenFile());
  } catch {
    /* kept for this run */
  }
}
/**
 * What `on`'s reader in `where` has been shown (the file read again every quarter of a minute: withKept); at its
 * first look at `feed`, all its posts but the newest (firstLook); and in a country for the first time, all its posts
 * for there but the newest (countryLook).
 */
function seenOf(feed: Feed, on: readonly string[], where: readonly string[], now: number): Seen {
  if (seen === undefined || Date.now() - seenRead > 15_000) seen = withKept(seen ?? null, readSeen());
  const k = readerKey(on);
  if (!seen?.first[k]) {
    const had = seen ?? { ids: [], at: 0, first: {} };
    keep({ ...had, first: { ...had.first, [k]: firstLook(feed, on, had.ids, now, where) } });
  }
  for (const c of where) {
    if (seen!.first[countryKey(on, c)]) continue;
    const had = seen!;
    keep({ ...had, first: { ...had.first, [countryKey(on, c)]: countryLook(feed, on, c, shownTo(had, on, where).ids, now) } });
  }
  return shownTo(seen!, on, where);
}

/** Who reads the news: in which language (Settings'), on what (PLATFORMS), and where (COUNTRIES: where.ts whereHere; none if left out). */
export interface Reader {
  lang: Lang;
  on: readonly string[];
  where?: readonly string[];
}
/** The terminal's foxhole as a reader: in English, as all of it is, on this computer's system, where it says it is. */
export const TERMINAL: Reader = {
  lang: "en",
  on: ["terminal", ({ win32: "windows", darwin: "mac" } as Record<string, string>)[process.platform] ?? "linux"],
  get where() {
    return whereHere();
  },
};
/** The news as an app's state has them: the feed's time, how many posts there are for the reader, how many of them not shown yet, the newest (what Settings' card says of them), and the one to bring up now. */
export interface NewsState {
  at: string;
  count: number;
  fresh: number;
  latest: { id: string; date: string; lang: Lang; title: string };
  popup: PostView | null;
}

const asked = new Map<string, boolean>(); // a post's pictures (in a language), asked for before it comes up: true once they're here, or didn't come
// The posts given as the one to bring up (newsState's popup, postUp), till they're closed: the wait for the next one
// starts as such a post closes, whichever is the one to bring up by then (a newer feed may have come while it was open).
const handed = new Set<string>();

/**
 * The news for `reader` at `now`; null while there are none for them. The post to bring up waits for its pictures (it
 * comes up whole): `changed` is called once they're here, or didn't come.
 */
export function newsState(reader: Reader, changed: () => void = () => {}, now = Date.now()): NewsState | null {
  const feed = news();
  const where = reader.where ?? [];
  const mine = feed ? postsFor(feed, reader.on, where, now) : [];
  if (!feed || !mine.length) return null;
  const shown = seenOf(feed, reader.on, where, now);
  let up = popupOf(feed, reader.on, shown, now, where);
  if (up) {
    // (by its pictures, not the feed: a newer feed with the same post in it doesn't take the post off the screen to ask again)
    const pics = view(feed, up, reader.lang, true).blocks.map((b) => b.src).filter(Boolean);
    const k = `${up.id} ${reader.lang} ${pics.join(" ")}`;
    if (!asked.has(k)) {
      asked.set(k, !pics.length); // one of words alone comes up at once
      if (pics.length) void postImages(up.id, reader.lang).finally(() => (asked.set(k, true), changed()));
    }
    if (!asked.get(k)) up = null;
  }
  if (up) handed.add(up.id);
  const { id, date, lang, title } = view(feed, mine[0], reader.lang, false);
  return { at: feed.issued, count: mine.length, fresh: mine.filter((p) => !shown.ids.includes(p.id)).length, latest: { id, date, lang, title }, popup: up && view(feed, up, reader.lang, true) };
}

/** Every post for `reader`, the newest first: Settings → News. */
export function postList(reader: Reader, now = Date.now()): PostView[] {
  const feed = news();
  if (!feed) return [];
  const where = reader.where ?? [];
  const shown = seenOf(feed, reader.on, where, now);
  return postsFor(feed, reader.on, where, now).map((p) => view(feed, p, reader.lang, !shown.ids.includes(p.id)));
}

/** Post `id` has been shown to `reader` (its dialog closed, or its button pressed): it doesn't come up again. */
export function postSeen(id: unknown, reader: Reader, now = Date.now()): void {
  const feed = news();
  if (typeof id !== "string" || !feed?.posts.some((p) => p.id === id)) return;
  const where = reader.where ?? [];
  const shown = seenOf(feed, reader.on, where, now);
  const cameUp = handed.delete(id) || popupOf(feed, reader.on, shown, now, where)?.id === id;
  keep(withSeen(seen!, id, now, cameUp));
}

/**
 * The post to tell `reader` of at `now`, as it is, its pictures here or not: the terminal's, which shows none and
 * says there's a post where the apps bring it up. null: none (popupOf).
 */
export function postUp(reader: Reader, now = Date.now()): PostView | null {
  const feed = news();
  if (!feed) return null;
  const where = reader.where ?? [];
  const up = popupOf(feed, reader.on, seenOf(feed, reader.on, where, now), now, where);
  if (up) handed.add(up.id);
  return up && view(feed, up, reader.lang, true);
}

/** Whether `url` is an address a post in hand links (its button's, a link in its words, a video's page): all of the news the apps open. */
export function newsLink(url: unknown): boolean {
  const feed = news();
  if (!feed || typeof url !== "string") return false;
  const m = madeOf(feed);
  return (m.links ??= linksOf(feed)).has(url);
}

// ── A post's pictures ─────────────────────────────────────────────────────────────────────────────────────────────

/** The first of `tries`' answers that's `ok`: each begins `wait` ms after the one before, or as that one fails; null if none is. */
export function firstOf<T>(tries: (() => Promise<T | null>)[], ok: (v: T | null) => boolean, wait = 3000): Promise<T | null> {
  return new Promise((resolve) => {
    let next = 0;
    let left = tries.length;
    let done = left === 0;
    let timer: NodeJS.Timeout | undefined;
    const begin = (): void => {
      clearTimeout(timer);
      if (done || next >= tries.length) return;
      const tryIt = tries[next++];
      timer = setTimeout(begin, wait);
      void tryIt().catch(() => null).then((v) => {
        if (done) return;
        if (ok(v)) return void ((done = true), clearTimeout(timer), resolve(v));
        if (--left === 0) return void ((done = true), clearTimeout(timer), resolve(null));
        begin();
      });
    };
    if (done) resolve(null);
    else begin();
  });
}

// A picture by its SHA-256, on its way or just got (null: it didn't come), for a minute: asked for again then, one
// that didn't come is tried anew, and one that did is read from its file (its bytes aren't held for the whole run).
const pictures = new Map<string, Promise<Buffer | null>>();

/** A picture's bytes: the file kept of it, else from FOXHOLE_NEWS's folder or the mirrors (then the relay), if they're what the feed says; kept then. */
async function load(path: string, pic: Picture): Promise<Buffer | null> {
  const is = (b: Buffer | null): boolean => !!b && b.length === pic.size && createHash("sha256").update(b).digest("hex") === pic.sha256;
  const file = join(cache(), pic.sha256);
  const read = (f: string): Buffer | null => {
    try {
      return readFileSync(f);
    } catch {
      return null;
    }
  };
  const had = read(file);
  if (is(had)) return had;
  const from = local();
  let got: Buffer | null;
  if (from) got = read(join(from, path));
  else {
    const urls = NEWS_MIRRORS.map((feed) => new URL(path, feed).href); // beside the feed, on each mirror
    got = await firstOf(urls.map((url) => () => fetchBytes(url, { max: pic.size, within: 60_000 })), is);
    if (!got) {
      const [{ relayInUse }, { relayRequest }] = await Promise.all([import("./guardian.js"), import("./httprelay.js")]);
      const relay = relayInUse();
      for (const url of relay ? urls : []) {
        got = await relayRequest(relay!, { method: "GET", url }).then(async (r) => (r.ok ? Buffer.from(await r.arrayBuffer()) : null), () => null);
        if (is(got)) break;
      }
    }
  }
  if (!is(got)) return null;
  try {
    mkdirSync(cache(), { recursive: true, mode: 0o700 });
    writeFileSync(file, got!);
  } catch {
    /* got again the next time */
  }
  return got;
}

/**
 * Post `id`'s pictures as `lang`'s reader has them (its posters too), as data: URLs by their SHA-256 (a PostView's
 * `src`): those kept, and the rest got now. One that doesn't come isn't in the answer, and is asked for again after a
 * minute.
 */
export async function postImages(id: unknown, lang: Lang): Promise<Record<string, string>> {
  const feed = news();
  const post = feed?.posts.find((p) => p.id === id);
  if (!feed || !post) return {};
  const wanted = new Set(view(feed, post, lang, false).blocks.map((b) => b.src).filter((s): s is string => !!s));
  const out: Record<string, string> = {};
  await Promise.all(
    Object.entries(feed.images).filter(([, pic]) => wanted.has(pic.sha256)).map(async ([path, pic]) => {
      let p = pictures.get(pic.sha256);
      if (!p) {
        pictures.set(pic.sha256, (p = load(path, pic).catch(() => null)));
        const mine = p;
        void p.then(() => setTimeout(() => pictures.get(pic.sha256) === mine && pictures.delete(pic.sha256), 60_000).unref());
      }
      const bytes = await p;
      if (bytes) out[pic.sha256] = `data:image/${pic.type};base64,${bytes.toString("base64")}`;
    }),
  );
  return out;
}
