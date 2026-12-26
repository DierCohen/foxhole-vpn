#!/usr/bin/env node
import net from "node:net";
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { bridgeInUse, codeNow, fetchServerList, hubAlone, hubNeeds, HUB_CODE, type Country, type Server } from "./serverlist.js";
import { findAccount, openBrowser, FULL_DISK_ACCESS, type AccountState, type ProfileAccessError } from "./profile.js";
import { FirefoxAuth, FxaError, StaticAuth, type Authenticator } from "./auth.js";
import { FIREFOX, authFor, loadAccounts, peekFirefox, saveAccounts, withFirefox, withOwn, without } from "./accounts.js";
import { desktopApp, signInWindow } from "./fxalogin.js";
import { deviceLogin } from "./devicelogin.js";
import { Connection, findCountry } from "./connection.js";
import { ServerCheck, FASTEST_CODE } from "./servercheck.js";
import { fetchEntitlement, useRelay, GuardianBlocked } from "./guardian.js";
import { loadRelay, relayEnabled } from "./httprelay.js";
import { startProxy, onServerTrouble, VpnCheckError } from "./proxy.js";
import { setCounting } from "./traffic.js";
import { firewallHint, lanIp, publicExit } from "./netinfo.js";
import { countryOf, useSplit, splitSummary, type Split } from "./split.js";
import { useBlocker, blockerOf, refreshBlocker } from "./blocker.js";
import { onUsage } from "./usage.js";
import { bridgeNeeds, bridgeOut, notify } from "./notify.js";
import { HubKeeper, HubTries, hubNote } from "./hubkeep.js";
import { useYoutube } from "./youtube.js";
import { runGlobal, adminPriv, isPrivileged, dialHost, type Priv, staleCleanupScript, parseDefaultRoute } from "./global.js";
import { bridgesOf, bridgesPatch, loadSettings, saveSettings, proxyHost, loginFor, type Settings } from "./settings.js";
import { askBridge, bridgeAccount, bridgeHost, bridgeKey, bridgeNamed, newBridgeKey, parseBridge, spareBridges } from "./bridge.js";
import { BridgeWatch } from "./bridgewatch.js";
import { restoreWindows, serveElevated, serveGuard, uacPriv, GUARD_CMD, HELPER_CMD } from "./global-win32.js";
import { KillSwitch, killSwitchOff, killSwitchScript } from "./killswitch.js";
import { planMacRestore, parseRouteGet, parseServices, dnsBefore, forgetDnsBack, macDnsServers } from "./global-darwin.js";
import { NET, UNINSTALL_CMD, winUninstall } from "./helper.js";
import { strandedDns, quietPriv, putDnsBack } from "./dnsback.js";
import { freePort } from "./restore.js";
import { NO_ACCOUNT, Tui, loadLastCountry } from "./tui.js";
import { envLines, caTrusted } from "./catrust.js";
import { loadCa } from "./mitm.js";
import { useFastlyFallback } from "./dns.js";
import { checkUpdate, updateNotice, versionLines } from "./update.js";
import { hot, refreshHot } from "./hot.js";
import { hubProxies, refreshHub } from "./hub.js";
import { needOf, onWorker, refreshWorker, workerFor, workerWhy } from "./worker.js";
import { TERMINAL, postUp, refreshNews } from "./news.js";
import { whereHere } from "./where.js";
import { startTokenReceiver, loadSavedToken, saveToken, forgetToken, tokenFile, tokenTtl, tokenProblem } from "./tokenserver.js";
import { bold, dim, green, red, yellow, cyan, under, code, emoji, flag, flagged, countryName, gb, shortDate, box, vw, centerIn, copyText, openUrl, hubOut } from "./ui.js";

// Node gives each server address only 250 ms before moving on; far VPN servers
// take 600-900 ms to answer, so every attempt failed with a blank AggregateError.
net.setDefaultAutoSelectFamilyAttemptTimeout(3000);
useFastlyFallback(); // where the network drops Fastly's addresses Mozilla's hosts get (dns.ts)

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : undefined;
}

const ENV_TOKEN = "FOXHOLE_ACCESS_TOKEN";

/** ensureAuth found Mozilla's account server blocked here (no relay set): the TUI says so as it opens, offering a bridge. */
let blockedAtStart: GuardianBlocked | null = null;
/** The TUI's start (cmdTui): with no account, the first sign-in offers Fox Knocks Hub without one too (h: tui.ts NO_ACCOUNT). */
let guestOffer = false;

/** The access token to use: the env var if set, else the one saved from Firefox. */
function tokenEnv(): { name: string; value: string } | null {
  const value = process.env[ENV_TOKEN];
  if (value) return { name: ENV_TOKEN, value };
  const saved = loadSavedToken();
  return saved ? { name: "saved token", value: saved } : null;
}

/** Warns about a pasted access token that is expired or short-lived. */
function noteTokenTtl(): void {
  const env = tokenEnv();
  if (!env) return;
  const ttl = tokenTtl(env.value);
  if (ttl === null) return;
  if (ttl <= 0) {
    console.log(red(`${env.name} has expired — fetch a fresh one (it can't be refreshed).`));
  } else {
    console.log(dim(`token valid for ${Math.floor(ttl / 60)}m ${ttl % 60}s (static tokens aren't refreshed)`));
  }
}

/** Picks an authenticator: the env token if set, else the Firefox session, else the saved token. */
function makeAuth(): Authenticator | null {
  const env = tokenEnv();
  if (env?.name === ENV_TOKEN) return new StaticAuth(env.value);
  const a = loadAccounts();
  if (a.current && a.current !== FIREFOX) return authFor(a, a.current);
  if (!a.current) return null;
  const account = findAccount();
  if (account?.signedIn) return new FirefoxAuth(account);
  return env ? new StaticAuth(env.value) : null;
}

/** The system won't let us read Firefox's profile: how to allow it (macOS: opens the Full Disk Access pane). */
function sayBlocked(err: ProfileAccessError): void {
  const [first, ...rest] = err.message.split("\n");
  console.error("\n" + red(first) + "\n" + rest.map((l) => (/^\d\./.test(l) ? "  " + l.replace(/(Full Disk Access|Allow)/g, (m) => bold(m)) : dim(l))).join("\n"));
  if (process.platform === "darwin") {
    openUrl(FULL_DISK_ACCESS);
    console.error(dim("\n(System Settings is opening on that page.)"));
  }
}

function blockedExit(err: ProfileAccessError): never {
  sayBlocked(err);
  process.exit(1);
}

function requireAuth(): Authenticator {
  const auth = makeAuth();
  if (!auth) {
    const blocked = findAccount()?.blocked;
    if (blocked) blockedExit(blocked);
    console.error(red("Not signed in to Firefox") + ` and no ${bold("FOXHOLE_ACCESS_TOKEN")} set.`);
    console.error(dim(`Run ${bold("foxhole login")}, or set FOXHOLE_ACCESS_TOKEN=<vpn access token>.`));
    process.exit(1);
  }
  return auth;
}

/**
 * Like requireAuth, but checks the token first, and when none works and we have a
 * terminal, waits for one instead of exiting: signed out, for the Firefox sign-in;
 * signed in, from the Browser Console window.
 */
async function ensureAuth(): Promise<Authenticator> {
  const env = tokenEnv();
  const errors: string[] = [];
  if (env?.name === ENV_TOKEN) {
    const problem = await tokenProblem(env.value);
    if (!problem) return new StaticAuth(env.value);
    errors.push(`${ENV_TOKEN} ${problem}.`, "Unset it so the new token below is used next time.");
  }
  // The account in use (accounts.ts): one added in Foxhole's desktop app, or Firefox's sign-in (below), the
  // terminal's own way in; none yet (a first start, or all signed out): Firefox's
  const accounts = loadAccounts();
  if (!accounts.current) {
    const way = process.stdin.isTTY ? await firstSignIn(guestOffer) : "firefox";
    if (way === "signed") return ensureAuth(); // signed in with an email
    if (way === "guest") return NO_ACCOUNT; // the TUI without an account (Fox Knocks Hub, Relay): Accounts signs in later
    saveAccounts(withFirefox(accounts));
  }
  else if (accounts.current !== FIREFOX) {
    const auth = authFor(accounts, accounts.current)!;
    const email = accounts.own.find((x) => x.uid === accounts.current)?.email;
    try {
      await auth.getAccessToken(AbortSignal.timeout(15_000));
    } catch (err) {
      if (err instanceof GuardianBlocked) blockedAtStart = err; // the TUI offers a bridge at once
      if ((err as FxaError).errno !== 110) return auth; // Mozilla out of reach for now: the connect says so, and tries again
      console.log(red(`The sign-in to ${email} has ended (signed out elsewhere, or expired): sign in again in Foxhole's desktop app.`));
      console.log(dim("Using Firefox's sign-in meanwhile."));
      saveAccounts(withFirefox(accounts));
      return ensureAuth();
    }
    return auth;
  }
  // Signed in to Firefox: tokens come from its session and are renewed as they expire.
  const account = findAccount();
  let blocked: GuardianBlocked | null = null;
  let away = false, ended = false;
  if (account?.signedIn) {
    const auth = new FirefoxAuth(account);
    try {
      await auth.getAccessToken(AbortSignal.timeout(15_000)); // fail here, not on the first connect
      return auth;
    } catch (err) {
      if (err instanceof GuardianBlocked) blocked = err;
      // no answer, or the account server not taking it up (the relay turned away, too many tries, its own trouble): the
      // login may well be fine, and Firefox couldn't do better from here; an ended sign-in, Firefox can't make one from
      else if (["TypeError", "TimeoutError", "AbortError"].includes((err as Error).name) || (err instanceof FxaError && err.unanswered)) away = true;
      else if (err instanceof FxaError && err.errno === 110) ended = true;
      else errors.push("Couldn't get a token from your Firefox login:", (err as Error).message);
    }
  }
  // A token saved from the window below, e.g. when the Firefox account server can't be reached.
  if (env && env.name !== ENV_TOKEN) {
    const problem = await tokenProblem(env.value);
    if (!problem) return new StaticAuth(env.value);
    forgetToken();
    errors.push(`Your saved token ${problem}.`, "Get a new one below.");
  }
  // Mozilla's account server is blocked here, and no relay is set: not the window below (Firefox can't reach it
  // either), the TUI's popup, with a bridge's setup a key away; once it's set, the login's tokens come through it
  if (blocked) return (blockedAtStart = blocked), new FirefoxAuth(account!);
  // Mozilla out of reach for now, as with an account of Foxhole's own: the connect says so, and tries again
  if (away) return new FirefoxAuth(account!);
  if (ended) {
    console.log(red(`Firefox's sign-in${account?.email ? ` to ${account.email}` : ""} has ended (signed out elsewhere, or expired).`));
    console.log(`Sign in to Firefox again (Firefox is opening its ${bold("Sync")} settings), then run foxhole again.`);
    openBrowser("about:preferences#sync");
    process.exit(1);
  }
  // Firefox's profile can't be read (macOS privacy protection): signing in again wouldn't help, allowing it does, or
  // in a terminal Foxhole's own sign-in (e) or another device's (d), which need nothing allowed
  if (account?.blocked) {
    if (!process.stdin.isTTY) blockedExit(account.blocked);
    sayBlocked(account.blocked);
    console.log(dim(`\nOr press ${under("e")} to sign in in a window of its own, or ${under("d")} from another device: nothing to allow · ${under("q")} quits`));
    const keys = cancelKeys("e", "d");
    const pressed = await keys.cancelled;
    keys.stop();
    if (pressed && (await (pressed === "d" ? fromDevice() : windowLogin()))) return ensureAuth();
    process.exit(1);
  }
  const error = errors.join("\n");
  if (!process.stdin.isTTY) {
    if (error) {
      console.error(red(error));
      process.exit(1);
    }
    return requireAuth(); // non-interactive: keep the plain error
  }
  if (!account?.signedIn) {
    // Signed out: the sign-in is all it takes, as the token then comes from that login.
    if (error) console.log(red(error));
    if (!(await cmdLogin())) process.exit(130); // cancelled: the app can't connect without a token
    return ensureAuth(); // signed in now
  }
  const token = await captureToken(error);
  if (!token) process.exit(130); // cancelled or timed out: the app can't connect without a token
  saveToken(token);
  return new StaticAuth(token);
}

/**
 * Minimal JS syntax colors for the snippet. Each token sets only the foreground
 * and returns to the block's near-white, so the code block's background stays
 * unbroken. Strings are matched first, so words inside them aren't colored.
 */
function highlight(line: string): string {
  const fg = (n: number, t: string) => `\x1b[38;5;${n}m${t}\x1b[38;5;255m`;
  return line.replace(
    /("(?:[^"\\]|\\.)*")|\b(async|await|const)\b|\b(ChromeUtils|console|fetch|JSON)\b|(=>|\?\?|\?\.)/g,
    (_, str, kw, builtin, op) =>
      str ? fg(150, str) : kw ? fg(176, kw) : builtin ? fg(81, builtin) : fg(215, op),
  );
}

/** Resolves to null when the user presses q or Ctrl+C, or to the one of `keys` pressed; stop() releases the keyboard. */
function cancelKeys<K extends string = never>(...keys: K[]): { cancelled: Promise<K | null>; stop: () => void } {
  // Raw mode so q works without Enter; it also turns Ctrl+C into a 0x03 byte instead of SIGINT.
  let done: (k: K | null) => void = () => {};
  const cancelled = new Promise<K | null>((resolve) => (done = resolve));
  const cancel = () => done(null);
  const onKey = (b: Buffer) => {
    const k = String.fromCharCode(b[0]).toLowerCase();
    if (b[0] === 3 || k === "q") cancel(); // Ctrl+C, q, Q
    else if (keys.includes(k as K)) done(k as K);
  };
  process.once("SIGINT", cancel);
  process.stdin.on("data", onKey).setRawMode(true).resume();
  const stop = () => {
    process.removeListener("SIGINT", cancel);
    process.stdin.removeListener("data", onKey).setRawMode(false).pause();
  };
  return { cancelled, stop };
}

/**
 * Runs a loopback receiver and shows the steps to copy a snippet into Firefox's
 * Browser Console, which posts the VPN token straight back. Returns the token,
 * or null if the user cancels (Ctrl+C) or the wait times out.
 */
async function captureToken(error: string): Promise<string | null> {
  // Mouse reports off, in case an earlier run was killed with them on: the user
  // must be able to select and copy the snippet.
  process.stdout.write("\x1b[?1000l\x1b[?1006l");
  const rec = await startTokenReceiver();
  const copied = await copyText(rec.snippet);
  // only shown when signed in (signed out, ensureAuth asks for the sign-in instead)
  const email = findAccount()?.email ?? null;
  const status = bold(green("✓ You are signed in to Firefox"));
  const steps = [
    // one box line per sentence, so the window stays narrow enough for an 80-column terminal
    status,
    ...(email ? [email] : []),
    "",
    ...error.split("\n").map((l, i) => red(`${i ? " " : "✗"} ${l}`)),
    "",
    bold("Let's grab a new token from Firefox."),
    "",
    `${bold("1.")} In Firefox open ${cyan("about:config")} and set`,
    `   ${cyan("devtools.chrome.enabled")} to ${bold("true")}. ${dim("(first time only)")}`,
    "",
    `${bold("2.")} Open the ${bold("Browser Console")}: ${cyan(process.platform === "darwin" ? "⌘ ⇧ J" : "Ctrl+Shift+J")}.`,
    `   ${dim("(the Browser Console, not the page's web console)")}`,
    "",
    copied
      ? `${bold("3.")} Paste it (${green("it's already in your clipboard")}) and press ${bold("Enter")}.`
      : `${bold("3.")} Paste the snippet printed below and press ${bold("Enter")}.`,
    "",
    dim("The token comes back over localhost only and is saved to"),
    dim(`${tokenFile()} (readable only by you) for next time.`),
  ];
  const title = cyan(emoji("🦊 ") + "foxhole-vpn");
  // centered in the box's inner width (row width minus "│ " and " │")
  const inner = vw(box(steps, { title })[0]) - 4;
  steps[0] = centerIn(status, inner);
  if (email) steps[1] = centerIn(green(`(${email})`), inner);
  const boxed = box(steps, { title });
  // No border around the code: box characters would end up in what the user copies.
  const lines = rec.snippet.split("\n");
  const w = Math.max(...lines.map((l) => l.length));
  const out = [
    ...boxed,
    "",
    copied
      ? `${bold(green("✓ Copied to your clipboard"))} ${dim("— just paste it into the Browser Console:")}`
      : bold("Paste this into the Browser Console:"),
    ...(!copied && process.platform === "linux" ? [dim("(with wl-clipboard or xclip installed, foxhole copies it for you)")] : []),
    "",
    ...lines.map((l) => code(`  ${highlight(l)}${" ".repeat(w - l.length)}  `)),
    "",
    dim(`Waiting for the token from Firefox (up to 2 minutes) · press ${under("q")} or ${under("Ctrl+C")} to cancel`),
  ];
  process.stdout.write("\n" + out.join("\n") + "\n");

  const keys = cancelKeys();
  const timedOut = Symbol();
  const token = await Promise.race([rec.token.catch(() => timedOut), keys.cancelled]);
  keys.stop();
  rec.close();
  if (typeof token === "string") {
    console.log(green("✓ token received — saved for next time."));
    return token;
  }
  const why = token === timedOut ? "No token arrived within 2 minutes, so foxhole closed." : "Cancelled.";
  console.log(yellow(`${why} foxhole needs a token to connect — run it again when you're ready.`));
  return null;
}

function handleAuthError(err: unknown): never {
  console.error(red(`\nError: ${(err as Error).message}`));
  offlineHint();
  process.exit(1);
}

/** Offline because a killed global session's tun still takes all traffic? Then say how to fix it. */
function offlineHint(): void {
  if (existsSync("/sys/class/net/foxhole0")) console.error(yellow(`A killed global session's routes are still on, which keeps this computer offline: run  ${bold("foxhole restore")}`));
}

/**
 * A whole-system session that never stopped (the computer went off with it on, Foxhole killed) left this computer's DNS
 * pointing at it, so nothing opens (dnsback.ts): put back where nothing has to be asked for that; else, with `ask` and
 * someone at this terminal, asked for here, before the TUI takes the screen (as the desktop app asks in its window);
 * else said how. False while it's still left.
 */
async function dnsBack(ask = false): Promise<boolean> {
  const left = await strandedDns().catch(() => null);
  if (!left) return true;
  const priv = await quietPriv().catch(() => null);
  if (priv && (await putDnsBack(priv).catch(() => false))) {
    console.error(dim("DNS still pointed at Foxhole, from a whole-system session that didn't end: it's back as it was."));
    return true;
  }
  const why = "This computer's DNS still points at Foxhole, from a whole-system session that didn't end, so nothing opens";
  if (ask && process.stdin.isTTY && (await askDnsBack(why))) {
    console.error(green("DNS is back as it was."));
    return true;
  }
  console.error(yellow(`${why}: run  ${bold("foxhole restore")}${process.platform === "win32" ? `  in ${bold("Terminal (Admin)")}` : ""}`));
  return false;
}

/** Puts the DNS back with what's asked for in this terminal: Windows' admin prompt, or sudo's password (Touch ID where it takes it), once. */
async function askDnsBack(why: string): Promise<boolean> {
  if (process.platform === "win32") {
    console.error(yellow(`${why}. Putting it back: allow Windows' prompt.`));
    const priv = await uacPriv().catch((err: Error) => (console.error(red(err.message)), null));
    return !!priv && (await putDnsBack(priv).catch(() => false));
  }
  console.error(yellow(`${why}. Putting it back: sudo asks for your password.`));
  if (spawnSync("sudo", ["-v"], { stdio: "inherit" }).status !== 0) return false;
  // then each command with what sudo keeps for a few minutes, so nothing more is asked
  return putDnsBack({ run: async (argv) => void spawnSync("sudo", ["-n", ...argv], { stdio: "ignore" }) }).catch(() => false);
}

async function cmdCountries() {
  const list = await fetchServerList();
  const free = list.filter((c) => !c.locked);
  console.log(bold(`\n${list.length} countries (${free.length} on the free tier):\n`));
  const wide = Math.max(...list.map((c) => c.code.length)); // "Fox Knocks Hub"'s code is a word, HUB (serverlist.ts)
  for (const c of list) {
    const name = countryName(c.code, c.name);
    const tier = c.locked ? dim("paid") : green("free");
    const status = c.available ? "" : red(" (no servers)");
    console.log(`  ${emoji(`${flag(c.code)}  `)}${c.code.padEnd(wide)}  ${name.padEnd(22)} ${tier}${status}`);
  }
  console.log();
}

async function cmdUsage() {
  const conn = new Connection(requireAuth());
  try {
    const usage = await conn.refreshUsage();
    if (!usage) {
      console.log(dim("No usage information available."));
      return;
    }
    if (usage.unlimited) {
      console.log(green("Unlimited data."));
      return;
    }
    const used = usage.max - usage.remaining;
    const pct = Number((used * 100n) / usage.max);
    const resetStr = usage.reset ? `, resets ${shortDate(usage.reset)}` : "";
    console.log(
      `${bold(gb(usage.remaining))} of ${gb(usage.max)} left ` +
        dim(`(${pct}% used${resetStr})`),
    );
  } catch (err) {
    handleAuthError(err);
  }
}

async function cmdDoctor() {
  const account = findAccount();
  console.log(bold("\nfoxhole-vpn doctor\n"));
  console.log(`  Firefox profile : ${account?.blocked ? red(`can't be read (${account.blocked.code})`) : account ? green("found") : red("not found")}`);
  if (account?.blocked) console.log(dim(account.blocked.message.replace(/^/gm, "    ")));
  else if (account) {
    console.log(`  Signed in       : ${account.signedIn ? green("yes") : red("no")}`);
    console.log(`  Account         : ${account.email ?? dim("unknown")}`);
  }
  const env = tokenEnv();
  const auth = makeAuth();
  if (auth instanceof FirefoxAuth) {
    console.log(`  Token source    : ${green("Firefox login")}`);
  } else if (env) {
    console.log(`  Token source    : ${green(env.name)}`);
  }
  try {
    const list = await fetchServerList(undefined, false); // fetched now, not the one kept
    console.log(`  Server list     : ${green(`ok (${list.length} countries)`)}`);
  } catch (err) {
    console.log(`  Server list     : ${red((err as Error).message)}`);
  }
  if (!auth) {
    console.log(`  VPN token       : ${dim("no auth — sign in or set FOXHOLE_ACCESS_TOKEN")}`);
  } else {
    const conn = new Connection(auth);
    try {
      const ent = await fetchEntitlement(await auth.getAccessToken());
      console.log(`  Entitlement     : ${ent ? green("active") : yellow("none")}`);
      const usage = await conn.refreshUsage();
      if (usage?.unlimited) {
        console.log(`  Data remaining  : ${green("unlimited")}`);
      } else if (usage) {
        console.log(`  Data remaining  : ${green(`${gb(usage.remaining)} of ${gb(usage.max)}`)}`);
      }
    } catch (err) {
      console.log(`  VPN token       : ${red((err as Error).message)}`);
    }
  }
  console.log();
}

/** Opens the browser's own sign-in and waits for it, or for Foxhole's own (e) or another device's (d). True once signed in. */
async function cmdLogin(): Promise<boolean> {
  const account = findAccount();
  if (account?.blocked) blockedExit(account.blocked);
  if (account?.signedIn) {
    console.log(green(`Already signed in to Firefox as ${account.email ?? "your account"}.`));
    return true;
  }
  // The browser itself must be signed in (that's what its VPN uses); signing in on
  // accounts.firefox.com only signs in the website, so open the browser's own sign-in page.
  openBrowser("about:preferences#sync");
  console.log(
    "\n" +
      box(
        [
          bold("Sign in inside the Firefox browser, not on a website."),
          "",
          `Firefox is opening its ${bold("Sync")} settings: click ${bold("Sign in")} there.`,
          dim(`(didn't open? In Firefox: menu ${bold("☰")} → ${bold("Sign in")})`),
          "",
          `${bold("Sync is optional")}: foxhole only needs the sign-in, so you can`,
          `turn off everything on the ${bold("Choose what to sync")} screen.`,
          ...(process.stdin.isTTY ? ["", `Or press ${bold(cyan("e"))} to sign in in a window of its own instead (not this Firefox),`, `or ${bold(cyan("d"))} from another device where Foxhole is signed in.`] : []),
        ],
        { title: cyan(emoji("🦊 ") + "foxhole login") },
      ).join("\n") +
      "\n",
  );
  if (!process.stdin.isTTY) {
    console.log(dim("After signing in, re-run your command."));
    return false;
  }

  console.log(dim(`Waiting for Firefox to sign in (up to 5 minutes) · press ${under("q")} or ${under("Ctrl+C")} to cancel`));
  const keys = cancelKeys("e", "d");
  let timer: NodeJS.Timeout | undefined;
  let ticks = 0;
  const found = new Promise<AccountState | "timeout">((resolve) => {
    timer = setInterval(() => {
      const a = findAccount();
      if (a?.signedIn) resolve(a);
      else if (++ticks >= 300) resolve("timeout");
    }, 1000);
  });
  const result = await Promise.race([found, keys.cancelled]);
  clearInterval(timer);
  keys.stop();
  if (result === "e") return windowLogin();
  if (result === "d") return fromDevice();
  if (result === null) {
    console.log(yellow("Cancelled."));
    return false;
  }
  if (result === "timeout") {
    console.log(yellow("Firefox still isn't signed in. Signed in on a website instead? Sign in inside the browser, then run foxhole login again."));
    process.exit(1);
  }
  console.log(green(`✓ Firefox is signed in as ${result.email ?? "your account"}.`));
  return true;
}

/**
 * A first start (no account yet): how to sign in, asked as the desktop app does, before Firefox is opened or read
 * (macOS would ask first). "signed" once signed in with an email, or from another device; "firefox": Firefox's sign-in
 * it is. `ways` (the TUI's start): Fox Knocks Hub without an account is offered too, as the window's sign-in screen
 * does (h, "guest": the TUI starts signed out, on it and Relay).
 */
async function firstSignIn(ways = false): Promise<"signed" | "firefox" | "guest"> {
  const ff = peekFirefox(); // Firefox's account, where reading it asks nothing
  const firefoxWhat = ff ? "Firefox is signed in to it on this computer." : process.platform === "darwin" ? "macOS asks you to let foxhole read Firefox's data." : "Firefox signs in to your account, on this computer.";
  const bridged = bridgesOf(loadSettings()).length > 0;
  console.log(
    "\n" +
      box(
        [
          bold("Sign in to your Mozilla account"),
          "",
          "Foxhole uses Firefox's free VPN, which comes with a Mozilla account.",
          "",
          `${bold(cyan("e"))}  Sign in in a window of its own: your Firefox stays as it is`,
          dim(desktopApp() ? "   the desktop app's sign-in window" : "   a Firefox of its own, without Sync"),
          `${bold(cyan("f"))}  ${ff ? `Use Firefox's account, ${ff}` : "Use Firefox's sign-in"}`,
          dim(`   ${firefoxWhat}`),
          `${bold(cyan("d"))}  Sign in from another device, where Foxhole is signed in`,
          dim("   a phone, computer or TV on this network: no window, no Firefox"),
          ...(ways
            ? [
                "",
                `${bold(cyan("h"))}  Fox Knocks Hub, without an account`,
                dim(bridged ? "   browse now, through your own Cloudflare bridge" : "   through your own Cloudflare bridge: free, on your own account"),
              ]
            : []),
        ],
        { title: cyan(emoji("🦊 ") + "foxhole login") },
      ).join("\n"),
  );
  for (;;) {
    console.log(dim(`\npress ${under("e")}, ${under("f")}${ways ? `, ${under("d")} or ${under("h")}` : ` or ${under("d")}`} · ${under("q")} or ${under("Ctrl+C")} to cancel`));
    const keys = ways ? cancelKeys("e", "f", "d", "h") : cancelKeys("e", "f", "d");
    const key = await keys.cancelled;
    keys.stop();
    if (key === null) {
      console.log(yellow("Cancelled."));
      process.exit(130); // the app can't connect without a sign-in
    }
    if (key === "f") return "firefox";
    if (key === "h") return "guest"; // Fox Knocks Hub (and Relay) without one: Accounts signs in later, for Firefox VPN's locations
    if (await (key === "d" ? fromDevice() : windowLogin())) return "signed"; // cancelled, or no window here: asked again
  }
}

/**
 * Foxhole's own sign-in (fxalogin.ts), in place of Firefox's, as in the TUI's Accounts: in a window of its own (the
 * desktop app's, or a Firefox of its own). Signed in, it's the account in use, and Firefox's sign-in (signed out, or unreadable) leaves the list:
 * Accounts adds it back. False when cancelled, or where the window can't open (said).
 */
async function windowLogin(): Promise<boolean> {
  const where = desktopApp() ? `${bold("Sign in on Mozilla's page")}, in the window that opens` : `${bold("Sign in in the Firefox window that opens")}: its ${bold("Sign in")} (no Sync)`;
  console.log(`\n${where}  ${dim(`${under("q")} or ${under("Ctrl+C")} stops waiting`)}`);
  const stop = new AbortController();
  const keys = cancelKeys();
  void keys.cancelled.then(() => stop.abort());
  try {
    const s = await signInWindow(stop.signal);
    if (!s) {
      console.log(yellow("Cancelled."));
      return false;
    }
    saveAccounts(withOwn(without(loadAccounts(), FIREFOX), { uid: s.uid, email: s.email, sessionToken: s.sessionToken }));
    console.log(green(`✓ Signed in with ${s.email}.`));
    return true;
  } catch (err) {
    console.log(red((err as Error).message));
    return false;
  } finally {
    keys.stop();
  }
}

/**
 * "Sign in from another device" (devicelogin.ts), as the TUI's Accounts has it: this computer's code and QR code
 * here, till a phone, computer or TV where Foxhole is signed in sends its sign-in, which is then the account in use.
 * False when cancelled, or where it can't wait (said).
 */
async function fromDevice(): Promise<boolean> {
  const stop = new AbortController();
  const keys = cancelKeys();
  void keys.cancelled.then(() => stop.abort());
  try {
    const email = await deviceLogin({ signal: stop.signal, say: (text) => console.log(text) });
    if (!email) console.log(yellow("Cancelled."));
    return !!email;
  } catch (err) {
    console.log(red((err as Error).message));
    return false;
  } finally {
    keys.stop();
  }
}

/** Which servers answer on this network, as this run has heard: "fastest"'s look, and a location's doors' (selectHere). */
const here = new ServerCheck(() => {});

/**
 * `country`'s server for `conn`: of its several (its doors: serverlist.ts), one that answers on this network, looked for
 * now where "fastest"'s look hasn't heard one; with none known to, one by chance, as before. Null (no --country):
 * Firefox's recommended, its nearest place, which is the "Fox Knocks Hub" location: the catch-all's own server or another of
 * its addresses, where this network drops that one, or a hub proxy where it drops them all (hub.ts); the catch-all by
 * its name when there's no list. A hub proxy's looked through first, another taken where it carries nothing (hubkeep.ts);
 * where none does, one by chance all the same, for it may yet. `from`: the one in use, which carries nothing any more
 * (keepHub): another, looked through, or it throws, staying on it; `pin`: global mode's, of the one picked.
 */
async function selectHere(conn: Connection, country: Awaited<ReturnType<typeof findCountry>>, from: Server | null = null, pin?: (s: Server) => Promise<void>) {
  if (!country) await hubFirst();
  const to = country ?? (await fetchServerList().catch(() => [])).find((c) => c.code === HUB_CODE) ?? null;
  const hubs = new HubTries((s) => here.answers(s), from, to);
  for (;;) {
    const only = to && hubs.next ? { ...to, servers: [hubs.next] } : to;
    try {
      if (to && !hubs.next) await here.sure(to);
      return await conn.selectServer(only, async (s) => (await pin?.(s), s.hub || from ? hubs.check(conn, s) : undefined), hubs.answers);
    } catch (err) {
      if (to && hubs.again(err, to)) continue;
      if (from || !(err instanceof VpnCheckError)) throw err;
      return conn.selectServer(to, pin, (s) => here.answers(s));
    }
  }
}

/**
 * foxhole proxy's and foxhole global's hub proxy in use (hubkeep.ts): left for another of `country`'s (selectHere) once
 * it carries nothing, and said, by a notification too, as the terminal may be behind other windows. `reset` drops the
 * connections open through the one left.
 */
function keepHub(conn: Connection, country: Awaited<ReturnType<typeof findCountry>>, reset: () => void, pin?: (s: Server) => Promise<void>): void {
  const tell = (what: "moved" | "lost" | "back", place: string | null = null) => {
    const note = hubNote(what, place);
    console.error((what === "lost" ? red : green)(`${note.title}${what === "lost" ? `: ${note.body}` : place ? ` (${place})` : ""}`));
    notify(note.title, note.body);
  };
  const keep = new HubKeeper({
    conn: () => conn,
    idle: () => true,
    move: (from) => selectHere(conn, country, from, pin).then(() => (reset(), "moved" as const), () => "failed" as const),
    moved: () => {
      const code = conn.server?.hub?.country;
      tell("moved", code ? countryName(code, code) : null);
    },
    lost: () => tell("lost"),
    back: () => tell("back"),
    offline: () => {}, // its connections fail, and say so
  });
  onServerTrouble(() => void keep.trouble());
}

/**
 * --country hub with no Mozilla account (none signed in, no token): Fox Knocks Hub as the apps have it signed out, its
 * proxies through the user's own Cloudflare bridge alone (serverlist.ts hubAlone), no sign-in asked for. Without a
 * bridge, or with no hub list come, it's said, and it ends. Null for any other: a sign-in as ever.
 */
async function hubWithoutAccount(code: string | undefined): Promise<Country | null> {
  if (!code || codeNow(code).toUpperCase() !== HUB_CODE || tokenEnv() || loadAccounts().current) return null;
  if (hubNeeds() === "bridge") {
    console.error(red("Fox Knocks Hub without a Mozilla account goes through your own Cloudflare bridge") + dim(": keep one with foxhole bridge <its link> (foxhole bridge new gives its code), or sign in (foxhole login)"));
    process.exit(1);
  }
  await hubFirst();
  const hub = hubAlone();
  if (!hub.servers.length) {
    console.error(red("Fox Knocks Hub's list hasn't come yet") + dim(": try again in a minute, or sign in (foxhole login)"));
    process.exit(1);
  }
  console.error(dim("no Mozilla account: Fox Knocks Hub's proxies, through your bridge"));
  return hub;
}

/**
 * Before "Fox Knocks Hub" is picked from (--country hub, or none): where no hub proxies are kept yet (hub.ts: the first
 * start), hub.json's looked for now, for a network that blocks Firefox VPN's servers; a while, not the mirrors' every
 * wait: one that comes later is kept for the next start.
 */
async function hubFirst(): Promise<void> {
  if (!hubProxies().length) await Promise.race([refreshHub(), new Promise((r) => setTimeout(r, 8000).unref())]);
}

/**
 * `--country`'s location: its code, or "fastest" (the apps' "Fastest here"): the quickest of them that answers on this
 * network, looked at now (servercheck.ts). None answering, that's said, and it ends.
 */
async function pickCountry(code: string): Promise<Awaited<ReturnType<typeof findCountry>>> {
  if (codeNow(code).toUpperCase() === HUB_CODE) await hubFirst();
  if (code.toUpperCase() !== FASTEST_CODE) return findCountry(code);
  console.error(dim("finding the quickest location here…"));
  const pick = await here.quickest(await fetchServerList());
  if (!pick) {
    console.error(red("none of Firefox VPN's locations answer on this network") + dim(bridgeInUse() ? " · through your bridge neither: foxhole bridge checks it" : " · a bridge gets through: foxhole bridge says how to set one up"));
    process.exit(1);
  }
  console.error(dim(`the quickest here: ${countryName(pick.code, pick.name)}`));
  return pick;
}

/**
 * `foxhole bridge`: the user's bridges (bridge.ts), Cloudflare Workers of their own that carry the VPN's connection
 * to the servers this network drops, and Mozilla's and GitHub's hosts where they're blocked. Alone: those kept (each
 * asked whether it answers, and whether its Worker is an older one), and how one's made. `new`: the Worker's code to
 * paste, a key made for it put in (the code on stdout, to copy or keep; what to do with it beside it). `update`: the
 * code with a kept link's own key, to paste over its Worker's old code: the link stays. A link: checked, and kept in
 * the settings, after those there, which the apps read as they start. `off`: forgotten. Where several are kept,
 * `update` and `off` say which (whichBridge).
 */
async function cmdBridge() {
  const [, what, which] = process.argv.slice(2).filter((a) => a !== "--verbose");
  const settings = loadSettings();
  const links = bridgesOf(settings);
  const terms = dim("Cloudflare's terms don't allow a VPN or proxy on its services: the account is yours, and so is the call.");
  if (what === "new") {
    const key = newBridgeKey();
    await newestWorker();
    process.stdout.write(workerFor(key));
    console.error(
      [
        "",
        bold("Your bridge's code is above") + dim(" (foxhole bridge new > worker.js keeps it in a file)."),
        "1. dash.cloudflare.com → Workers & Pages → Create → Start with Hello World → Deploy",
        "2. Edit code: paste this over what's there → Deploy",
        `3. foxhole bridge https://${under("<the worker's name>.<yours>")}.workers.dev/${key}`,
        terms,
      ].join("\n"),
    );
    return;
  }
  if (what === "update") {
    if (!links.length) {
      console.error(red("There's no bridge to update") + dim(": foxhole bridge new makes one"));
      process.exit(1);
    }
    const link = whichBridge(links, "update", which);
    await newestWorker();
    process.stdout.write(workerFor(bridgeKey(link)));
    console.error(
      [
        "",
        bold("Your bridge's new code is above") + dim(`, with its own key: ${bridgeHost(link)}'s link stays the same.`),
        `1. dash.cloudflare.com → Workers & Pages → ${links.length > 1 ? `the Worker of ${bridgeHost(link)}` : "your bridge's Worker"} → Edit code`,
        "2. Paste this over what's there → Deploy",
        "3. foxhole bridge: it says whether it's the new one",
      ].join("\n"),
    );
    return;
  }
  if (what === "off") {
    if (!links.length) return void console.log("There was no bridge.");
    const gone = which === "all" ? links : [whichBridge(links, "off", which)];
    const left = links.filter((l) => !gone.includes(l));
    saveSettings({ ...settings, ...bridgesPatch(left) });
    return void console.log(
      gone.length > 1 ? "The bridges are forgotten."
      : !left.length ? "The bridge is forgotten."
      : `The bridge is forgotten: ${bridgeHost(gone[0])}` + dim(` · still kept: ${left.map(bridgeHost).join(", ")}`),
    );
  }
  if (!what) {
    if (!links.length) console.log(`${dim("○")} No bridge.`);
    else {
      const [answers] = await Promise.all([Promise.all(links.map((l) => askBridge(l))), newestWorker()]);
      const many = links.length > 1;
      const spares = spareBridges(links);
      const needs = answers.map((a) => (a.ok ? needOf(a.version) : null));
      for (const [i, a] of answers.entries()) {
        const name = `${many ? `Bridge ${i + 1}` : "A bridge"} is kept`;
        const host = bridgeHost(links[i]) + (spares.includes(links[i]) ? dim(" · the spare, for when the others run out") : "");
        const update = `foxhole bridge update${many ? ` ${i + 1}` : ""}`;
        console.log(
          !a.ok ? `${yellow("●")} ${name}: ${host}${dim(` · but ${a.why}${a.fault === "code" ? ` (${update})` : ""}`)}`
          : needs[i] === "stop" ? `${red("●")} ${name}: ${host}${dim(` · its Worker is too old to use: ${update}`)}`
          : needs[i] === "urgent" ? `${yellow("●")} ${name}, and answers: ${host}${dim(` · its Worker needs an update now: ${update}`)}`
          : needs[i] ? `${yellow("●")} ${name}, and answers: ${host}${dim(` · its Worker is an older one: ${update}`)}`
          : `${green("●")} ${name}, and answers: ${host}`,
        );
      }
      if (needs.some((n) => n === "stop" || n === "urgent")) console.log(yellow(workerWhy() ?? "Its Worker needs new code to keep working.") + dim(" Its link stays the same."));
    }
    console.log(
      dim(
        [
          "A bridge is a Cloudflare Worker of your own that carries the VPN's connection to the locations",
          "this network blocks, and Mozilla's sign-in and Foxhole's updates where they're blocked: Foxhole",
          "uses it only for those. Each connection is one of its 100,000 requests a day. Several, each on",
          "its own Cloudflare account, share the work.",
          "  foxhole bridge new      its code to paste, and the three steps",
          "  foxhole bridge update   its new code, with its own key, to paste over the old",
          "  foxhole bridge <link>   keep it, or one more (checked first)",
          "  foxhole bridge off      forget it",
          ...(links.length > 1 ? ["With several, update and off take its number above, or its address; off all forgets them all."] : []),
        ].join("\n"),
      ),
    );
    return;
  }
  const link = parseBridge(what);
  if (!link) {
    console.error(red("That isn't a bridge's link") + dim(": https://<the worker's name>.<yours>.workers.dev/<its key>"));
    process.exit(1);
  }
  // one more after those kept, or in its own place (the same Worker), as the TUI's #addBridge
  const host = bridgeHost(link);
  const account = bridgeAccount(link);
  const mate = account && links.find((l) => bridgeHost(l) !== host && bridgeAccount(l) === account);
  if (mate) {
    console.error(
      red(`Not kept: your bridge ${bridgeHost(mate)} is on this Cloudflare account already, ${account}`) +
        dim(`: its Workers share its 100,000 requests a day, so a second one there adds none. Make this one on another account, or run foxhole bridge off ${bridgeHost(mate)} first.`),
    );
    process.exit(1);
  }
  const [a] = await Promise.all([askBridge(link), newestWorker()]);
  if (!a.ok) {
    console.error(red(`Not kept: ${a.why}`));
    process.exit(1);
  }
  const list = links.some((l) => bridgeHost(l) === host) ? links.map((l) => (bridgeHost(l) === host ? link : l)) : [...links, link];
  saveSettings({ ...settings, ...bridgesPatch(list) });
  console.log(
    green(`The bridge answers, and is kept: ${host}`) +
      dim(`${list.length > 1 ? ` · Foxhole shares the work between your ${list.length}` : ""} · Foxhole uses it where something this network blocks doesn't answer (restart the app if it's open)`),
  );
  if (needOf(a.version)) console.log(yellow("Its Worker is an older one") + dim(`: foxhole bridge update${list.length > 1 ? ` ${host}` : ""} gives its new code, and Mozilla's sign-in and Foxhole's updates go through it too`));
}

/** The bridge `foxhole bridge <what>` is for, of `links`: the only one, or the one `which` names; else it's asked for, and that's all. */
function whichBridge(links: readonly string[], what: "update" | "off", which: string | undefined): string {
  if (which === undefined && links.length === 1) return links[0];
  const link = which === undefined ? null : bridgeNamed(links, which);
  if (link) return link;
  console.error(which === undefined ? yellow(`Which of your ${links.length} bridges?`) : red(`None of your bridges is ${JSON.stringify(which)}`) + dim(":"));
  for (const [i, l] of links.entries()) console.error(`  foxhole bridge ${what} ${i + 1}   ${dim(bridgeHost(l))}`);
  if (what === "off") console.error(`  foxhole bridge off all ${dim(links.length > 1 ? "all of them" : "it")}`);
  process.exit(1);
}

/** The newest Worker's code there is (worker.ts): looked for, for a few seconds at most; else what's here. */
const newestWorker = (): Promise<void> => Promise.race([refreshWorker(), new Promise<void>((r) => setTimeout(r, 8000).unref())]);

async function cmdProxy() {
  tellBridgeOut();
  tellBridgeNeed();
  const portArg = arg("port");
  if (portArg !== undefined && !(/^\d+$/.test(portArg) && Number(portArg) >= 1 && Number(portArg) <= 65535)) {
    console.error(red(`--port must be a number from 1 to 65535, not ${JSON.stringify(portArg ?? "")}`));
    process.exit(1);
  }
  const code = arg("country");
  const alone = await hubWithoutAccount(code);
  const auth = alone ? NO_ACCOUNT : await ensureAuth();
  const conn = new Connection(auth);
  const country = alone ?? (code ? await pickCountry(code) : null);
  if (code && !country) {
    console.error(red(`Unknown country code: ${code}`));
    process.exit(1);
  }
  const server = await selectHere(conn, country);
  if (auth instanceof StaticAuth) noteTokenTtl();
  const where = country ? flagged(country.code, countryName(country.code, country.name)) : "recommended";
  const settings = loadSettings();
  useSplit(() => settings.split); // the rules set in the TUI's Split tunneling popup
  useShield(settings);
  const host = arg("host") ?? proxyHost(settings);
  const port = Number(arg("port") ?? settings.port);
  const handle = await startProxy(conn, host, port, (address) => loginFor(settings, address));
  keepHub(conn, country, () => handle.reset(true));
  console.log(green(`\nProxy on ${bold(`${host}:${handle.port}`)} (SOCKS5 and HTTP)  →  ${where}`));
  splitNote(settings.split);
  // a hub proxy: where it is, through the bridge if so, and why it's the one: no account, or Firefox VPN's blocked here
  const why = auth === NO_ACCOUNT ? "no Mozilla account" : "Firefox VPN's servers don't answer here";
  console.log(dim(`upstream ${server.hostname}${server.at ? ` at ${server.at}` : ""}:${server.port}${server.hub ? ` (the hub's proxy${server.hub.place ? `, ${server.hub.place}` : ""}${server.via ? ", through your bridge" : ""}: ${why})` : ""}`));
  if (host === "0.0.0.0") {
    // listening on all addresses: other devices use this computer's LAN address
    console.log(`Other devices on this network: ${bold(cyan(`${lanIp() ?? "this computer's IP"}:${handle.port}`))}`);
    const firewall = await firewallHint(handle.port);
    if (firewall) console.log(yellow(`A firewall is on: if other devices can't connect, run  ${firewall.join(" && ")}`));
  }
  const here = `${dialHost(host)}:${handle.port}`; // 0.0.0.0 is where it listens, not an address to dial
  console.log(dim(`e.g.  export ALL_PROXY=socks5://${here}`));
  console.log(dim(`  or  export HTTPS_PROXY=http://${here} HTTP_PROXY=http://${here}\n`));
  // Warm the pass so auth errors surface immediately, not on first request. A hub proxy (hub.ts) needs none: its own login.
  try {
    if (!server.hub) await conn.currentPass();
    console.log(green("Connected. Press Ctrl+C to stop."));
    // Fox Knocks Hub (none given is it too: selectHere), which has no country of its own: where it comes out, asked
    // through it (Cloudflare's trace, as the apps ask), else its hub proxy's own country (hub.json's)
    if (!country || country.code === HUB_CODE)
      void publicExit({ host: dialHost(host), port: handle.port }).then((exit) => {
        const out = exit?.country ?? server.hub?.country;
        if (out) console.log(green(hubOut(out)));
      });
  } catch (err) {
    await handle.close();
    handleAuthError(err);
  }
  await notice();
  const stop = async () => {
    await handle.close();
    process.exit(0);
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

async function cmdTui() {
  const s = loadSettings();
  const host = arg("host") ?? proxyHost(s);
  const port = Number(arg("port") ?? s.port);
  // No account, and Relay set up and on, or Fox Knocks Hub last used without one (through the bridge): the TUI
  // opens on what needs none, as the window does (Accounts signs in for Firefox VPN's locations); else the first sign-in
  // offers Fox Knocks Hub (h)
  const guest = !process.env[ENV_TOKEN] && !loadAccounts().current && ((relayEnabled(s) && !!loadRelay(s)) || (loadLastCountry() === HUB_CODE && !hubNeeds()));
  guestOffer = true;
  const auth = guest ? NO_ACCOUNT : await ensureAuth();
  // "logout": the last account signed out in the TUI's Accounts popup (the next start uses Firefox's sign-in again)
  if ((await new Tui(new Connection(auth), host, port, blockedAtStart, guest || auth === NO_ACCOUNT).run()) === "logout") console.log(green("\n✓ Signed out."));
}

async function cmdGlobal() {
  tellBridgeOut();
  tellBridgeNeed();
  if (WIN && !(await isPrivileged())) {
    // Say so before the token steps, not after them.
    console.error(red("Global mode needs Administrator rights.") + ` Open ${bold("Terminal (Admin)")} and run ${bold("foxhole global")} there.`);
    process.exit(1);
  }
  const code = arg("country");
  const alone = await hubWithoutAccount(code);
  const conn = new Connection(alone ? NO_ACCOUNT : await ensureAuth());
  const country = alone ?? (code ? await pickCountry(code) : null);
  if (code && !country) {
    console.error(red(`Unknown country code: ${code}`));
    process.exit(1);
  }
  await selectHere(conn, country);
  await notice();
  const settings = loadSettings();
  useSplit(() => settings.split); // the rules set in the TUI's Split tunneling popup
  useShield(settings);
  splitNote(settings.split);
  try {
    await runGlobal(conn, {
      host: arg("host") ?? proxyHost(settings),
      port: Number(arg("port") ?? settings.port),
      force: process.argv.includes("--force"),
      login: (address) => loginFor(settings, address),
      hub: !country || country.code === HUB_CODE, // none given is it too (selectHere)
      started: (session, proxy) => keepHub(conn, country, () => proxy.reset(true), (s) => session.addServer(s)),
    });
  } catch (err) {
    handleAuthError(err);
  }
}

/** Shield's lists as set in foxhole's Settings: used, and got now and every 6 hours (through the VPN once it's up). */
function useShield(settings: Settings): void {
  useBlocker(() => blockerOf(settings.blocker));
  void refreshBlocker();
  setInterval(() => void refreshBlocker(), 6 * 3600_000).unref();
  // YouTube's ads, where this computer trusts foxhole's certificate (checked once)
  void caTrusted().then((ok) => useYoutube(() => !!blockerOf(settings.blocker).youtube, () => ok), () => {});
}

/** A bridge's requests run out for the day, while it runs: said here, and by a notification, as the terminal may be behind other windows. */
function tellBridgeOut(): void {
  onUsage(({ key, kind }) => {
    const out = kind === "spent" ? bridgeOut(key) : null;
    if (!out) return;
    console.error((out.left ? yellow : red)(out.body));
    notify(out.title, out.body);
  });
}

/** Bridges whose Workers must be updated now (worker.ts), found as it starts or while it runs: said here, and by a notification, once each. */
function tellBridgeNeed(): void {
  const links = () => bridgesOf(loadSettings());
  const watch = new BridgeWatch(links, () => {});
  const look = () =>
    watch.look().then(() => {
      const fresh = watch.news();
      if (!fresh.length) return;
      const many = fresh.length > 1;
      // each one's own code: which, where more than one's kept
      const run = fresh.map((l) => `foxhole bridge update${links().length > 1 ? ` ${bridgeHost(l)}` : ""}`).join(", then ");
      const body = `${bridgeNeeds(fresh)} Run ${run}: ${many ? "their links stay" : "its link stays"} the same.`;
      console.error((fresh.some((l) => watch.need(l) === "stop") ? red : yellow)(body));
      notify(many ? "Update your bridges" : "Update your bridge", body);
    });
  onWorker(() => void look());
  void look();
  // till it's updated at Cloudflare, it's asked again now and then: one that isn't used till it is (stop) then is, with
  // no need to start this again
  const again = () =>
    watch.updated().then((done) => {
      for (const link of done) console.error(green(`Your bridge ${bridgeHost(link)} is up to date.`));
    });
  setInterval(() => void again(), 2 * 60_000).unref();
}

/** Says when split tunneling sends some sites another way, so the CLI's routing isn't a surprise. */
function splitNote(split: Split): void {
  const summary = splitSummary(split);
  if (summary) console.log(yellow(`Split tunneling: ${summary} (change it with ${bold("t")} in ${bold("foxhole")})`));
}

/**
 * Puts the network back as it was before Foxhole, whatever a killed or stuck one left (global mode's routes, DNS,
 * tun2socks), and frees the proxy's port (settings: 1080 unless changed), stopping a Foxhole that holds it.
 */
async function cmdRestore() {
  const port = Number(arg("port") ?? loadSettings().port);
  // Windows asks first, before anything's stopped: a no leaves all as it is
  let priv: Priv | null = null;
  if (WIN) {
    if (!(await isPrivileged())) console.log(dim("Windows asks for Administrator: restoring the network needs it."));
    try {
      priv = await adminPriv();
    } catch (err) {
      console.error(red(`Network not restored: ${(err as Error).message}.`) + ` Or run foxhole restore in ${bold("Terminal (Admin)")}.`);
      process.exit(1);
    }
  }
  // the port next: a Foxhole asked to quit puts its own whole-system mode back as it goes
  const portFree = await freePort(port, (line) => console.log(line));
  let ok: boolean;
  if (priv) {
    await restoreWindows(priv);
    await new KillSwitch(priv).always(null);
    await killSwitchOff(priv);
    priv.close?.();
    ok = true;
  } else {
    // What a killed global session leaves, removed in one shell so sudo asks for the password once, here;
    // elevating itself spares `sudo foxhole`, which nvm's PATH doesn't survive. The kill switch too, last.
    const script = (process.platform === "darwin" ? await macRestoreScript() : staleCleanupScript(parseDefaultRoute(spawnSync("ip", ["route"]).stdout?.toString() ?? "", "foxhole0"))) + `\n[ ! -x ${NET} ] || ${NET} killswitch boot off 2>/dev/null\n` + killSwitchScript(null);
    const root = process.getuid?.() === 0;
    if (!root) console.log(dim("sudo asks for your password: restoring the network needs it."));
    ok = spawnSync(root ? "sh" : "sudo", [...(root ? [] : ["sh"]), "-c", script], { stdio: "inherit" }).status === 0;
    if (ok && process.platform === "darwin") forgetDnsBack(await macDnsServers()); // the DNS kept from before is back
  }
  console.log(ok ? green("Network restored: Foxhole's routes, DNS, kill switch and tun2socks are gone.") : red("Network not restored: sudo was refused."));
  console.log(portFree ? green(`Port ${port} is free for the proxy.`) : yellow(`Port ${port} is still taken (above).`));
  if (!ok || !portFree) process.exit(1);
}

/** macOS: planMacRestore from the routing tables and each network service's DNS (and what it was before), as one shell script. */
async function macRestoreScript(): Promise<string> {
  const read = (cmd: string, args: string[]) => spawnSync(cmd, args).stdout?.toString() ?? "";
  const services = parseServices(read("networksetup", ["-listallnetworkservices"]));
  const dns = Object.fromEntries(services.map((s) => [s, read("networksetup", ["-getdnsservers", s])]));
  const plan = planMacRestore(read("netstat", ["-rn", "-f", "inet"]), read("netstat", ["-rn", "-f", "inet6"]), parseRouteGet(read("route", ["-n", "get", "default"])), dns, dnsBefore());
  return plan.map((argv) => `${argv.map((a) => `'${a.replace(/'/g, `'\\''`)}'`).join(" ")} 2>/dev/null`).join("; ") + "; true";
}

const WIN = process.platform === "win32";

const HELP = `${bold("foxhole-vpn")} — use Firefox's built-in VPN system-wide

${bold("Usage:")} foxhole [command] [options]

${bold("Commands:")}
  ${dim("(no command)")}         Launch the interactive TUI
  countries            List available countries (free vs paid)
  usage                Show remaining data this month
  status | doctor      Check Firefox login, server list, entitlement, data
  login                Sign in to the Firefox browser (its VPN needs it)
  proxy [--country XX] [--port N] [--host H]
                       Run a local SOCKS5 + HTTP proxy through the VPN
                       (--country fastest: the quickest that answers on this network;
                        hub: Fox Knocks Hub, the place Firefox VPN chooses, or the
                        hub's proxies where this network blocks Firefox VPN; with no
                        account, the hub's proxies through your bridge)
  global [--country XX] [--force]
                       Route ALL system traffic through the VPN
                       (${WIN ? "Administrator" : "asks for your password once, for the network helper"})
  bridge [new|update|<link>|off]
                       Your own Cloudflare Worker that carries the VPN to the locations
                       this network blocks, and Mozilla and updates where they're blocked:
                       its code to paste (new, or over the old), keep its link, forget it
  restore [--port N]   Put the network back as before Foxhole (routes, DNS, tun2socks)
                       and free the proxy's port, stopping a Foxhole that holds it
                       (${WIN ? "Windows asks for Administrator" : "asks for your password"})
  env                  Print settings that make terminal tools trust relay mode's
                       certificate and use the proxy: ${WIN ? "foxhole env | iex" : 'eval "$(foxhole env)"'}
  -v, --version        Show the version and whether an update is available
  help                 Show this help

${bold("Options:")}
  --verbose            Also show per-connection errors (e.g. ports the VPN
                       refuses) and tun2socks logs

${dim(WIN ? "global: run  foxhole global  in Terminal (Admin)  · Ctrl+C restores networking." : "global: Ctrl+C restores networking.")}
${dim("Stop any other active VPN first (or pass --force).")}

${bold("Environment:")}
  FOXHOLE_ACCESS_TOKEN   Use this VPN access token instead of the saved one (~/.config/foxhole-vpn/token)
`;

/**
 * After a quick command, print the yellow update notice if a newer version is out, the hot config's notice, and that
 * there's a post of Foxhole's news to read (news.ts: the last feed a long-running command got; the TUI's e reads it).
 */
async function notice() {
  await checkUpdate();
  if (updateNotice()) console.error("\n" + versionLines().join("\n"));
  const news = hot()?.notice;
  if (news) console.error("\n" + yellow(news));
  // where it is (where.ts) by split tunneling's country too, as saved: as the TUI has it, though a quick command takes up no rules
  const post = postUp({ ...TERMINAL, where: whereHere({}, countryOf(loadSettings().split)) });
  // each part colored on its own: an inner style's reset would end an outer one
  if (post) console.error("\n" + [`news: ${post.title.replace(/[\x00-\x1f\x7f-\x9f]/g, "")} · run `, bold("foxhole"), " and press ", bold("e"), " to read it"].map(yellow).join(""));
}

async function main() {
  // Windows: global mode's helper, started as Administrator through Windows' admin prompt (global-win32.ts's uacPriv)
  if (process.argv[2] === HELPER_CMD) return serveElevated(process.argv[3]);
  // Windows: what undoes a whole-system session that never stopped, where Foxhole runs as Administrator itself (winGuard)
  if (process.argv[2] === GUARD_CMD) return process.platform === "win32" ? serveGuard() : undefined;
  // Windows: Foxhole's uninstaller (gui/build/installer.nsh), for what whole-system mode left and the network helper
  if (process.argv[2] === UNINSTALL_CMD) {
    setTimeout(() => process.exit(0), 150_000).unref(); // the uninstaller waits for this: never for good
    return process.platform === "win32" ? winUninstall() : undefined;
  }
  if (process.argv[2] === "env") {
    // for a shell to read, at once: no update check
    loadCa(); // the files it names must be there: a missing SSL_CERT_FILE breaks every tool that reads it
    return void console.log(envLines(`127.0.0.1:${loadSettings().port}`).join("\n"));
  }
  checkUpdate(); // fire while the command runs; shown afterwards
  useRelay(loadRelay(loadSettings())); // where vpn.mozilla.org is blocked, relay Guardian's control calls (httprelay.ts)
  setCounting(loadSettings().countSites !== false); // Data's "Usage monitor", unless it's off for good
  const cmd = process.argv.slice(2).find((a) => a !== "--verbose") ?? "tui"; // --verbose can go anywhere
  if (cmd === "-v" || cmd === "--version" || cmd === "version") {
    await checkUpdate();
    console.log(versionLines().join("\n"));
    return;
  }
  // the DNS a whole-system session that never stopped left pointing at it: nothing below works without lookups
  if (["tui", "up", "proxy", "global"].includes(cmd) && !(await dnsBack(true))) process.exit(1);
  if (cmd === "status" || cmd === "doctor") await dnsBack();
  // the network's newest fixes (hot.ts), Foxhole's news (news.ts), the hub's proxies (hub.ts) and a bridge's newest code (worker.ts): a quick command would wait for them
  if (["tui", "up", "proxy", "global"].includes(cmd)) void refreshHot(), void refreshNews(), void refreshHub(), void refreshWorker();
  loadAccounts(); // a first start's known as one before anything's kept (a bridge's link, the last location)
  switch (cmd) {
    // Long-running commands show the update notice themselves.
    case "tui":
    case "up":
      await cmdTui();
      // All closed: a dial or IP check still in flight (one the tunnel's teardown cut
      // off waits for its timeout) must not keep the prompt from coming back.
      process.exit(0);
    case "proxy":
      return cmdProxy();
    case "global":
      return cmdGlobal();
    // Quick commands: run, then show the notice.
    case "countries":
      await cmdCountries();
      break;
    case "usage":
      await cmdUsage();
      break;
    case "status":
    case "doctor":
      await cmdDoctor();
      break;
    case "login":
      // Firefox's sign-in, in use from now on (accounts added in the desktop app stay listed in the TUI)
      saveAccounts(withFirefox(loadAccounts()));
      await cmdLogin();
      break;
    case "restore":
      await cmdRestore();
      break;
    case "bridge":
      await cmdBridge();
      await notice();
      return void process.stdout.write("", () => process.exit()); // a look for a newer Worker's code still under way isn't waited for (newestWorker)
    case "help":
    case "--help":
    case "-h":
      console.log(HELP);
      break;
    default:
      console.error(red(`Unknown command: ${cmd}\n`));
      console.log(HELP);
      process.exit(1);
  }
  await notice();
}

main().catch(async (err) => {
  console.error(red(`Error: ${(err as Error).message}`));
  offlineHint();
  if (![HELPER_CMD, GUARD_CMD, UNINSTALL_CMD].includes(process.argv[2])) await dnsBack().catch(() => {}); // a quick command's lookups failed for it, maybe
  process.exit(1);
});
