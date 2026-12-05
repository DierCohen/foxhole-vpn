// Foxhole's bridge: a Cloudflare Worker that carries a connection to one of Firefox VPN's servers, to a site on the
// web's ports (80 and 443), or to one of the hub's proxies (on a port above 1023), and back, as it is. For a network
// that drops the servers' own addresses and not Cloudflare's (README: Bridge). Foxhole connects to this Worker as a
// WebSocket and asks for a server or a site; the Worker opens a TCP connection to it and passes the bytes both ways.
// Foxhole's are TLS made between it and the server, the VPN's own, the site's or the hub proxy's: this Worker can't read
// them (plain HTTP, on 80, it could), and never has the pass, the account's tokens or a hub proxy's login. And for a
// site on Cloudflare, which it can't open so, it fetches the page itself (fetchFor, below).
//
// Set up: at dash.cloudflare.com, Workers & Pages → Create → Start with Hello World → Deploy, then Edit code, paste
// this file over what's there, put a long key of your own in KEY (letters, digits, - and _: at least 8), and Deploy.
// The bridge's link is the Worker's address with the key after it: https://<name>.<you>.workers.dev/<KEY>
// Anyone with the link can open any site through your Worker, on your account and its daily requests (each connection
// is one), so keep it as a password.
import { connect } from "cloudflare:sockets";

const KEY = "YOUR_KEY";

// What it answers Foxhole's check with: a newer Foxhole asks for one that carries what it needs ("Update the Worker")
const VERSION = 2;
// Firefox VPN's servers: Fastly's names for them, or an address of their block, on the VPN's port
const VPN_PORT = 2499;
// How far ahead of Foxhole the server's bytes may get (see below): what one connection can hold of the Worker's memory
const WINDOW = 2 * 1024 * 1024;
const isServer = (host) => /^[a-z0-9-]{1,40}\.m1\.fastly-masque\.net$/i.test(host) || /^23\.235\.42\.(\d|[1-9]\d|1\d\d|2[0-4]\d|25[0-5])$/.test(host);
// And any site on the web's ports, by its name or its address ([…] around an IPv6 one): Mozilla's where they're blocked
// (the first pass, the VPN's token, the server list), GitHub's (Foxhole's news, its hot config, its updates), and any
// other, to browse through this Worker with no Firefox VPN. Not Cloudflare's own: a Worker isn't let open those. Its
// connect() fails on them in the same words as on a site that doesn't answer, so both are a 502 here, and Foxhole
// tells them apart by their addresses (Cloudflare publishes its ranges).
const WEB_PORTS = new Set([80, 443]);
// And any of those on a port above 1023: the hub's proxies (Foxhole's hub.json, which this Worker doesn't have), each on
// the port its provider gave it, for where the network blocks them as it does Firefox VPN's servers. Not the ports
// below, but the web's: mail's (25, which Cloudflare refuses anyway), SSH's and the like stay closed
const HIGH = (port) => port >= 1024 && port <= 65535;
const label = "[a-z0-9_](?:[a-z0-9_-]{0,61}[a-z0-9_])?";
const NAME = new RegExp(`^(?=.{1,253}$)${label}(?:\\.${label})*$`, "i"); // a name, or an IPv4 address
const isSite = (host) => NAME.test(host) || /^\[[0-9a-f:.]{2,45}\]$/i.test(host);
const carries = (host, port) => (port === VPN_PORT && isServer(host)) || ((WEB_PORTS.has(port) || HIGH(port)) && isSite(host));

// The fetch route, for a site this Worker can't open as a connection: one on Cloudflare (a Worker's connect() isn't let
// reach Cloudflare's own addresses; its fetch() is). Foxhole opens the site's HTTPS on its own device, with relay mode's
// certificate, and sends each request to <link>/fetch as it is: its method, headers and body, and the page's address in
// Foxhole-Url. The site's answer comes back as it is: a redirect not followed, every cookie, a WebSocket too. This
// Worker sees these requests whole, as the relay's script does. Cloudflare tells the site a Worker fetched it, and
// whose (its CF-Worker header). What Cloudflare puts on a request to this Worker is kept from the site: the caller's
// address above all.
const NOT_SENT = /^(cf-|x-forwarded-|x-real-ip$|true-client-ip$|forwarded$|via$|cdn-loop$|host$|connection$|keep-alive$|te$|trailer$|transfer-encoding$|proxy-|foxhole-)/i;
// What this Worker answers itself, not the site, says why in Foxhole-Error: refused, or unreachable
const own = (status, why, text) => new Response(text, { status, headers: { "Foxhole-Error": why } });

async function fetchFor(request) {
  let url;
  try {
    url = new URL(request.headers.get("Foxhole-Url") ?? "");
  } catch {
    return own(400, "refused", "No page asked for");
  }
  const port = Number(url.port || (url.protocol === "https:" ? 443 : 80));
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || !WEB_PORTS.has(port) || !isSite(url.hostname) || url.hostname === new URL(request.url).hostname)
    return own(403, "refused", "Not a page this bridge fetches");
  url.hash = "";
  const headers = new Headers();
  for (const [name, value] of request.headers) if (!NOT_SENT.test(name)) headers.append(name, value);
  try {
    return await fetch(url, { method: request.method, headers, body: request.body, redirect: "manual" });
  } catch {
    return own(502, "unreachable", "The site can't be reached");
  }
}

export default {
  async fetch(request) {
    const [, key, to = "", ...more] = new URL(request.url).pathname.split("/");
    if (KEY === "YOUR_KEY" || key !== KEY || more.length) return new Response("Not found", { status: 404 });
    if (to === "fetch") return fetchFor(request);
    if (request.headers.get("Upgrade")?.toLowerCase() !== "websocket") return new Response(`foxhole bridge ${VERSION}\n`); // Foxhole's check of the link
    let asked = "";
    try {
      asked = decodeURIComponent(to);
    } catch {} // not a name: refused as any other
    const at = /^(.+):(\d{1,5})$/.exec(asked);
    if (!at || !carries(at[1], Number(at[2]))) return new Response("Not a place this bridge carries to", { status: 403 });

    // the server first: the WebSocket is given only once it's there, so Foxhole's "connected" means all the way
    let server;
    try {
      server = connect({ hostname: at[1], port: Number(at[2]) }); // an IPv6 address with its […]: connect() takes it so
      await server.opened;
    } catch {
      return new Response("The server can't be reached", { status: 502 });
    }

    const [client, ours] = Object.values(new WebSocketPair());
    ours.binaryType = "arraybuffer";
    ours.accept();
    const writer = server.writable.getWriter();
    // A WebSocket takes all it's given, so the server's bytes would pile up in this Worker whenever Foxhole's line is
    // the slower one (a big download). Foxhole says how many it has taken (a text message: the count so far), and no
    // more is read from the server while it's WINDOW behind.
    let given = 0; // the server's bytes sent on to Foxhole
    let taken = 0; // of them, what it says it has
    let room = null; // the server's next bytes wait for this
    let over = false;
    const end = (code = 1000) => {
      if (over) return;
      over = true;
      room?.();
      writer.close().catch(() => {});
      server.close().catch(() => {});
      try {
        ours.close(code);
      } catch {} // closed already
    };
    // Foxhole's bytes to the server, in the order they came
    let sent = Promise.resolve();
    ours.addEventListener("message", ({ data }) => {
      if (typeof data === "string") {
        const n = Number(data);
        if (n > taken && n <= given) taken = n;
        if (room && given - taken < WINDOW) room(), (room = null);
        return;
      }
      const bytes = new Uint8Array(data);
      sent = sent.then(() => writer.write(bytes)).catch(() => end(1011));
    });
    ours.addEventListener("close", () => end());
    ours.addEventListener("error", () => end(1011));
    // the server's bytes to Foxhole; its end is the WebSocket's
    server.readable
      .pipeTo(
        new WritableStream({
          async write(chunk) {
            ours.send(chunk);
            given += chunk.byteLength;
            if (given - taken >= WINDOW && !over) await new Promise((go) => (room = go));
          },
        }),
      )
      .then(() => end(), () => end(1011));

    return new Response(null, { status: 101, webSocket: client });
  },
};
