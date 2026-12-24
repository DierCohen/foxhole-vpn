// From one network to the next: another Wi-Fi, a cable plugged in, the same Wi-Fi back after a while. What was connected
// before gets no more answers, and nothing says so: a lookup waits its 10 s for one, a new connection its 15, an app for
// minutes. So the connections that leave this computer are noted here, and once whole-system mode has moved to the new
// network (global.ts), those left behind are closed: whoever waits on one starts again there and then.
import dgram from "node:dgram";
import { setMaxListeners } from "node:events";
import { log } from "./log.js";

/** A connection: a socket, or an HTTP/2 session. */
interface Closable {
  readonly destroyed: boolean;
  readonly connecting?: boolean;
  destroy(): unknown;
  once(event: "close", fn: () => void): unknown;
}
/** What tells which of this computer's addresses a connection leaves from. */
type On = { localAddress?: string };

const out = new Map<Closable, { own: boolean; on: On }>();

/**
 * Notes `s`, a connection out of this computer, and returns it. Foxhole's `own` (a lookup's, one made ahead of time) is
 * closed at any change of network, as any still being made is: another costs little. An app's only once its address
 * isn't the one in use, since back on the same network it goes on where it was. `on`: what has that address, if `s`
 * doesn't. Noted again, it's changed hands.
 */
export function leaves<T extends Closable>(s: T, own: boolean, on: On = s as On): T {
  if (s.destroyed) return s;
  if (!out.has(s)) s.once("close", () => out.delete(s));
  out.set(s, { own, on });
  return s;
}

function newNetwork(): AbortController {
  const c = new AbortController();
  setMaxListeners(0, c.signal); // a listener for each connection being made: a page asks for dozens at once
  return c;
}
let network = newNetwork();

/** The network in use, aborted once it's left: for a connection still being made on it. */
export const thisNetwork = (): AbortSignal => network.signal;

/** The address of this computer's that connections to `ip` leave from now (nothing's sent), or null: there's no way there. */
export function addressTo(ip: string): Promise<string | null> {
  return new Promise((resolve) => {
    const s = dgram.createSocket("udp4");
    const done = (address: string | null) => (s.close(), resolve(address));
    s.once("error", () => done(null));
    s.connect(443, ip, (err?: Error) => done(err ? null : s.address().address));
  });
}

/** Whole-system mode has moved to another network, or back to its own, where connections leave from `here` (addressTo). */
export function networkChanged(here: string | null): void {
  const left = network;
  network = newNetwork(); // first: what starts again does so on it
  let own = 0, apps = 0;
  for (const [s, c] of out) {
    const at = c.on.localAddress; // none: a bridge carries it, whose own connection is noted too
    if (!c.own && !s.connecting && (!here || !at || at === here)) continue;
    c.own ? own++ : apps++;
    s.destroy();
  }
  left.abort();
  if (own + apps) log(`network: changed, connections closed so they start again: ${apps} of apps, ${own} of Foxhole's own`);
}
