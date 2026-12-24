// From one network to the next (roam.ts): which connections are closed as it changes, and which go on.
import assert from "node:assert";
import net from "node:net";
import { addressTo, leaves, networkChanged, thisNetwork } from "../dist/roam.js";

const HERE = "192.0.2.10"; // this computer's address on the network in use
const AWAY = "192.0.2.77"; // the one it had on another

/** A connection, as far as roam.ts looks at one. */
const connection = (localAddress, more = {}) => ({ localAddress, destroyed: false, destroy() { this.destroyed = true; }, once() {}, ...more });

{
  const own = leaves(connection(HERE), true);
  const app = leaves(connection(HERE), false);
  const left = leaves(connection(AWAY), false);
  const making = leaves(connection(undefined, { connecting: true }), false);
  const bridged = leaves(connection(undefined), false);
  const held = leaves(connection("127.0.0.1"), false, { localAddress: AWAY }); // a client's, with a socket of its own out of here
  const taken = leaves(leaves(connection(HERE), true), false);
  const before = thisNetwork();
  assert.equal(before.aborted, false);
  networkChanged(HERE);
  assert.deepEqual(
    Object.entries({ own, app, left, making, bridged, held, taken }).filter(([, c]) => c.destroyed).map(([name]) => name),
    ["own", "left", "making", "held"],
    "Foxhole's own, those still being made and those of another address are closed; an app's on the address in use goes on, and one a bridge carries is its bridge's to end",
  );
  assert.equal(before.aborted, true, "what's being connected on the network left is told");
  assert.equal(thisNetwork().aborted, false, "and what starts again is on the new one");
}

// No way to the VPN's server found (off again already): apps' are left be till it's back
{
  const app = leaves(connection(AWAY), false);
  const own = leaves(connection(AWAY), true);
  networkChanged(null);
  assert.deepEqual([app.destroyed, own.destroyed], [false, true]);
  networkChanged(HERE);
  assert.equal(app.destroyed, true);
}

// Real ones: the address a connection has is the one asked about, and one that's closed is forgotten
{
  const server = net.createServer((s) => s.on("error", () => {}));
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const open = async (own) => {
    const s = net.connect(server.address().port, "127.0.0.1");
    await new Promise((r) => s.once("connect", r));
    return leaves(s, own);
  };
  const closed = (s) => new Promise((r) => s.once("close", () => r(true)));
  const [app, own] = [await open(false), await open(true)];
  const here = await addressTo("127.0.0.1");
  assert.equal(here, app.localAddress, "the address connections there leave from");
  const gone = closed(own);
  networkChanged(here);
  assert.ok(await gone, "Foxhole's own closed");
  assert.equal(app.destroyed, false, "the app's goes on");
  const left = closed(app);
  networkChanged(HERE);
  assert.ok(await left, "its address left: closed");
  assert.equal(leaves(app, false), app, "one already closed isn't noted");
  server.close();
}

assert.equal(await addressTo("127.0.0.1"), "127.0.0.1");
if (process.platform === "linux") assert.equal(await addressTo("255.255.255.255"), null, "no way there"); // refused there, not everywhere

console.log("ok - a change of network closes what was left behind on the old one, and nothing else");
process.exit(0);
