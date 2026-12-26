// The kill switch as Foxhole holds it (firewall.ts), its rules stood in for by what they're asked to let out: on with no
// session, Foxhole at work, a session's pins and direct sites, what's left as it goes, and one left on by a Foxhole killed.
// Not Windows', whose rules killswitch.test.mjs has: there it looks at Windows Firewall itself.
import assert from "node:assert/strict";
import dns from "node:dns";
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

if (process.platform === "win32") {
  console.log("ok - firewall (not on Windows)");
  process.exit(0);
}
process.env.HOME = mkdtempSync(join(tmpdir(), "foxhole-firewall-")); // userHome()
dns.promises.lookup = async (host) => { // the lookups' own, before useLetOut goes over it
  looked.push(host);
  return [{ address: "203.0.113.7", family: 4 }];
};
const looked = [];
const { Firewall, leftOn } = await import("../dist/firewall.js");
const { PROBE } = await import("../dist/proxy.js");
const { letOut, setLetOut, useLetOut } = await import("../dist/dns.js");

let rules = null; // what's let out now: { lan, ips }; null: off
let refuse = null; // the firewall won't have it: why
let closed = 0;
const sent = [];
const priv = {
  run: async () => assert.fail("through the helper"),
  killSwitch: async (ips, lan) => {
    await new Promise((r) => setTimeout(r, 5));
    if (refuse) throw new Error(refuse);
    rules = ips && { lan, ips };
    sent.push(rules);
  },
  killSwitchBoot: async (app, lan) => void sent.push(["boot", app, lan]),
  close: () => closed++,
};
let have = priv;
let said = 0;
const fw = new Firewall({ find: async () => have, changed: () => said++ });
const has = (ip) => !!rules?.ips.includes(ip);

// nothing to run its commands with: it isn't on, and that's not an error (it's to be asked for)
have = null;
assert.equal(await fw.turnOn(), false);
assert.deepEqual([fw.on, fw.error, rules], [false, null, null]);
have = priv;

// on by hand, with no VPN: the internet's blocked, Foxhole's own too
assert.equal(await fw.turnOn(), true);
assert.deepEqual([fw.on, fw.blocking, fw.shut], [true, true, true]);
assert.deepEqual(rules, { lan: true, ips: [PROBE.host] }, "nothing let out but the probe's address, and the local network");
assert.ok(said > 0, "said to the window");
assert.equal(fw.letOut(["1.1.1.1"]), null, "not at work: nothing let out");
await fw.setLan(false);
assert.equal(rules.lan, false, "the local network too");
await fw.setLan(true);

// Foxhole at work: what it looks up is let out before it's dialled, the resolvers before that; and no longer once it's done
setLetOut(fw.letOut);
useLetOut();
const work = fw.hold();
assert.equal(fw.shut, false);
const [{ address }] = await dns.promises.lookup("vpn.example", { all: true });
assert.deepEqual([looked, address], [["vpn.example"], "203.0.113.7"]);
assert.ok(has("203.0.113.7"), "a name looked up is let out by the time it's known");
await letOut(["203.0.113.8"]);
assert.ok(has("203.0.113.8"), "an address dialled as it is, too");
const before = sent.length;
await letOut(["203.0.113.8"]);
assert.equal(sent.length, before, "once");
const second = fw.hold();
work();
work(); // twice does nothing
await fw.setLan(true);
assert.ok(has("203.0.113.7"), "still at work on something else");
// a session comes up: its pins, let out before it dials them, then those alone
await fw.pin(["198.51.100.1"]);
assert.ok(has("198.51.100.1") && has("203.0.113.7"));
await fw.session(["198.51.100.1", "198.51.100.2"]);
assert.deepEqual([fw.blocking, has("198.51.100.2"), has("203.0.113.7")], [false, true, false], "a session's: its pins, not what Foxhole reached before it");
second();
await fw.direct("192.0.2.80");
assert.ok(has("192.0.2.80"), "a direct site, as it's dialled");

// it drops: still blocking, with what the next session needs let out
await fw.sessionOver();
assert.deepEqual([fw.on, fw.blocking, fw.shut], [true, true, true]);
assert.ok(has("198.51.100.1"), "the server's still let out, to reconnect");
assert.ok(await leftOn(), "a Foxhole killed now has left it on");

// off
await fw.turnOff();
assert.deepEqual([fw.on, fw.blocking, rules, closed], [false, false, null, 1]);
assert.equal(await leftOn(), false);
assert.equal(existsSync(join(process.env.HOME, ".config", "foxhole-vpn", "killswitch.json")), false);
const quiet = sent.length;
await fw.turnOff();
assert.equal(sent.length, quiet, "off already: nothing done");

// left on before the computer's last start: the rules went with it
await fw.turnOn();
const file = join(process.env.HOME, ".config", "foxhole-vpn", "killswitch.json");
const { started } = JSON.parse(readFileSync(file, "utf8"));
writeFileSync(file, JSON.stringify({ started: started - 3600 }));
assert.equal(await leftOn(), false, "another start of the computer");

// it won't come off: still said to be on, and why
refuse = "sudo: no";
await fw.turnOff();
assert.equal(fw.on, true);
assert.match(fw.error, /^couldn't take it off: sudo: no/);
refuse = null;
await fw.turnOff();
assert.deepEqual([fw.on, fw.error, rules], [false, null, null]);

// it won't go on: not on, and why
refuse = "no pf here";
assert.equal(await fw.turnOn(), false);
assert.deepEqual([fw.on, fw.error], [false, "no pf here"]);
refuse = null;
assert.equal(await fw.turnOn(), true);
assert.equal(fw.error, null);

// Always on: at the computer's start too
assert.equal(await fw.always("/Applications/Foxhole.app"), null);
assert.deepEqual(sent.at(-1), ["boot", "/Applications/Foxhole.app", true]);
await fw.turnOff();
have = null;
assert.equal(await fw.always("/x"), "no network helper");
console.log("ok - firewall: on without a session, at work, a session's, dropped, off, left on, refused");
