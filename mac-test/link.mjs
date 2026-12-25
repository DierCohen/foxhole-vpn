// The computer's network taken away and brought back, and what its routes say. The Mac's: its network service turned off
// and on, as in System Settings (the same service after, as when a Wi-Fi's back); "link": the interface itself down and up.
// "other": back with another address, as on another Wi-Fi. (Linux: the same, to try these scripts there.)
import { execFile, spawn } from "node:child_process"; import { networkInterfaces } from "node:os"; import { promisify } from "node:util";
export const MAC = process.platform === "darwin", DEV = MAC ? "en0" : "eth0";
export const exec = promisify(execFile), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), out = (cmd, ...args) => exec(cmd, args).then((r) => r.stdout, (e) => e.stdout ?? "");
const sudo = (...args) => exec("sudo", ["-n", ...args]).catch((e) => console.log(`FAIL ${args.join(" ")}: ${(e.stderr || e.message).trim()}`));
export const SERVICE = MAC && new RegExp(`^\\(\\d+\\)\\s+(.+)\\n\\(Hardware Port: .*, Device: ${DEV}\\)`, "m").exec(await out("networksetup", "-listnetworkserviceorder"))?.[1];
const service = (...args) => sudo("networksetup", args[0], SERVICE, ...args.slice(1)), ip = (args) => sudo("ip", ...args.split(" "));
const scutil = (text) => new Promise((r) => { const p = spawn("sudo", ["-n", "scutil"], { stdio: ["pipe", "pipe", "inherit"] }); let o = ""; p.stdout.on("data", (d) => (o += d)); p.on("close", () => r(o.trim())); p.stdin.end(`${text}\nquit\n`); });
const home = MAC && /PrimaryService : (\S+)/.exec(await scutil("show State:/Network/Global/IPv4"))?.[1]; // the network service's id, as it's on
const gone = MAC ? () => service("-setnetworkserviceenabled", "off") : async () => { await ip("addr flush dev eth0"); await ip("link set eth0 down"); };
const linux = (addr, gw) => async () => { await ip(`addr add ${addr}/24 dev eth0`); await ip("link set eth0 up"); await ip(`route add default via ${gw} dev eth0 proto dhcp metric 600`); };
export const link = {
  none: [async () => {}, async () => {}], // the network left alone, to compare
  same: [gone, MAC ? () => service("-setnetworkserviceenabled", "on") : linux("192.168.9.2", "192.168.9.1")],
  // macOS gives an address set by hand no default route till its router answers, and there's none: configd is told it's there
  other: [gone, MAC ? async () => { const id = /PrimaryService : (\S+)/.exec(await scutil("show State:/Network/Global/IPv4"))?.[1] ?? home; await service("-setmanual", "10.77.0.5", "255.255.255.0", "10.77.0.1"); await service("-setnetworkserviceenabled", "on"); for (let i = 0; i < 100 && here() !== "10.77.0.5"; i++) await sleep(100);
    await scutil(["d.init", "d.add Addresses * 10.77.0.5", "d.add SubnetMasks * 255.255.255.0", "d.add InterfaceName en0", "d.add Router 10.77.0.1", "d.add ServerAddress 10.77.0.1", `set State:/Network/Service/${id}/IPv4`].join("\n")); } : linux("10.77.0.5", "10.77.0.1")],
  link: MAC ? [() => sudo("ifconfig", DEV, "down"), () => sudo("ifconfig", DEV, "up")] : [() => ip("link set eth0 down"), async () => { await ip("link set eth0 up"); await ip("route add default via 192.168.9.1 dev eth0 proto dhcp metric 600"); }],
};
export const routes = () => (MAC ? out("netstat", "-rn", "-f", "inet") : out("ip", "route"));
export const here = () => networkInterfaces()[DEV]?.find((a) => a.family === "IPv4")?.address ?? null;
/** The default route's gateway, the tunnel's apart. */
export const uplink = (table) => (MAC ? table.split("\n").map((l) => l.trim().split(/\s+/)).find((f) => f[0] === "default" && !/utun/.test(f[3]) && /^\d/.test(f[1]))?.[1] : /^default via (\S+)/m.exec(table)?.[1]) ?? null;
export const has = (table, addr) => new RegExp(`^${addr.replaceAll(".", "\\.")}(/32)?\\s`, "m").test(table);
/** Till there's a default route again, 30 s at most. */
export async function backAgain() { for (const end = performance.now() + 30_000; performance.now() < end; await sleep(40)) if (uplink(await routes())) return true; return false; }
