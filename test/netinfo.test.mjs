// Wi-Fi name parsing for each OS's tool output, and the network row. No network.
import assert from "node:assert";
import http from "node:http";
import { parseIwDev, parseSsid, parseNmcliWifi, unescapeIw, describeNetwork, firewallCommands, ipIn, locIn, publicExit, publicIp, quickestIp, windowsHidesWifi } from "../dist/netinfo.js";

// Sharing the proxy: the command that opens its port in whichever firewall is on.
assert.deepEqual(firewallCommands(true, null, 1080), ["sudo firewall-cmd --permanent --add-port=1080/tcp", "sudo firewall-cmd --reload"], "firewalld (Fedora)");
assert.deepEqual(firewallCommands(false, "# comment\nENABLED=yes\nLOGLEVEL=low\n", 2080), ["sudo ufw allow 2080/tcp"], "ufw turned on");
assert.equal(firewallCommands(false, "ENABLED=no\n", 1080), null, "ufw installed but off (Ubuntu's default)");
assert.equal(firewallCommands(false, null, 1080), null, "no firewall");

// NetworkManager (Ubuntu): the in-use network is starred; terse mode escapes ":" and "\".
assert.equal(parseNmcliWifi(" :Neighbor\n*:Home 5G\n :\n"), "Home 5G", "nmcli: the starred one");
assert.equal(parseNmcliWifi("*:Cafe\\:Guest\\\\2\n"), "Cafe:Guest\\2", "nmcli: escapes undone");
assert.equal(parseNmcliWifi("*:خانه\n"), "خانه", "nmcli: a Persian name, as is");
assert.equal(parseNmcliWifi(" :Neighbor\n"), null, "nmcli: not connected");
assert.equal(parseNmcliWifi(""), null, "no nmcli");
// iw escapes every non-ASCII byte: a Persian name comes back readable.
assert.equal(unescapeIw("\\xd8\\xae\\xd8\\xa7\\xd9\\x86\\xd9\\x87"), "خانه", "iw: UTF-8 bytes");
assert.equal(unescapeIw("Home 5G"), "Home 5G", "iw: plain ASCII untouched");
assert.equal(unescapeIw("\\x20Lab\\x5c1"), " Lab\\1", "iw: edge space and backslash");

assert.deepEqual(parseIwDev("phy#0\n\tInterface wlo1\n\t\tifindex 2\nphy#1\n\tInterface wlan1\n"), ["wlo1", "wlan1"], "iw dev");
assert.equal(parseSsid("Connected to 2c:97:b1:a9:06:60 (on wlo1)\n\tSSID: Home 5G\n\tfreq: 5745.0\n"), "Home 5G", "iw link");
assert.equal(parseSsid("Not connected.\n"), null, "iw: not connected");
assert.equal(
  parseSsid("    Name                   : Wi-Fi\n    State                  : connected\n    SSID                   : Cafe\n    BSSID                  : 2c:97:b1:a9:06:60\n"),
  "Cafe",
  "netsh: SSID, not BSSID",
);
assert.equal(parseSsid("    BSSID                  : 2c:97:b1:a9:06:60\n"), null, "netsh: BSSID alone isn't a name");
assert.equal(parseSsid("<dictionary> {\n  SSID : Office\n  Security : WPA2\n"), "Office", "macOS ipconfig getsummary");
assert.equal(parseSsid("  SSID : <redacted>\n"), null, "macOS without location access");
// Windows 11 24H2 without Location (netsh's own words, which vary with the language; the address doesn't)
assert.ok(windowsHidesWifi("Network shell commands need location permission to access WLAN information. Turn on Location services on the Location page in Privacy & security settings.\n\nHere is the URI for the Location page in the Settings app:\nms-settings:privacy-location\n"), "netsh: hidden");
assert.ok(!windowsHidesWifi("    SSID                   : Cafe\n"), "netsh: shown");
assert.ok(!windowsHidesWifi(""), "netsh: no Wi-Fi");
assert.equal(parseSsid("Current Wi-Fi Network: Office\n"), "Office", "macOS networksetup");

assert.equal(describeNetwork("Home 5G", "en0"), "Wi-Fi · Home 5G", "on Wi-Fi");
assert.equal(describeNetwork(null, "en5"), "Ethernet (wired)", "macOS USB Ethernet");
assert.equal(describeNetwork(null, "enp3s0"), "Ethernet (wired)", "Linux Ethernet");
assert.equal(describeNetwork(null, "wlp2s0"), "Wi-Fi", "Linux Wi-Fi, no iw to name it");
assert.equal(describeNetwork(null, "Wi-Fi"), "Wi-Fi", "Windows Wi-Fi, name needs location access");
assert.equal(describeNetwork(null, undefined), null, "offline");

// The exit IP: ipify answers with it alone; relay mode reads it from Cloudflare's trace
assert.equal(ipIn("1.2.3.4\n", false), "1.2.3.4");
assert.equal(ipIn("fl=1\nh=www.cloudflare.com\nip=34.116.28.199\nts=1\nloc=US\n", true), "34.116.28.199");
assert.equal(ipIn("<html>blocked</html>", true), null, "not a trace");
// where it is, from the trace's loc= (Fox Knocks Hub's exit): none where Cloudflare doesn't know (XX) or it's Tor (T1)
assert.equal(locIn("fl=1\nip=34.116.28.199\nts=1\nloc=NL\ntls=off\n"), "NL");
assert.equal(locIn("ip=1.2.3.4\r\nloc=BE\r\n"), "BE", "CRLF");
for (const bad of ["ip=1.2.3.4\nloc=XX\n", "loc=T1\n", "loc=nl\n", "loc=NLD\n", "colo=AMS\n", "<html>loc=NL</html>", ""]) assert.equal(locIn(bad), null, JSON.stringify(bad));

// publicExit asks Cloudflare's trace through foxhole's proxy (a stand-in here), as an absolute-form GET over HTTP
{
  const asked = [];
  let answer = "fl=1\nh=www.cloudflare.com\nip=203.0.113.7\nts=1\nloc=NL\n";
  const proxy = http.createServer((req, res) => (asked.push(req.url), res.end(answer)));
  await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
  const at = { host: "127.0.0.1", port: proxy.address().port };
  assert.deepEqual(await publicExit(at, 1), { ip: "203.0.113.7", country: "NL" });
  assert.deepEqual(asked, ["http://www.cloudflare.com/cdn-cgi/trace"]);
  answer = "ip=203.0.113.7\nloc=XX\n";
  assert.deepEqual(await publicExit(at, 1), { ip: "203.0.113.7", country: null }, "where Cloudflare doesn't know: the IP alone");
  answer = "<html>blocked</html>";
  assert.equal(await publicExit(at, 1), null, "no trace: none");
  answer = "198.51.100.1";
  assert.equal(await publicIp(at, 1), "198.51.100.1", "publicIp still asks ipify");
  assert.equal(asked.at(-1), "http://api.ipify.org/");
  proxy.close();
}

// quickestIp asks ipify and Cloudflare's trace at once (stand-ins here): the first to say an address is taken, the other left off
{
  const real = globalThis.fetch;
  let leftOff = 0;
  const says = (text) => async () => new Response(text);
  const silent = (signal) => new Promise((_, reject) => signal.addEventListener("abort", () => (leftOff++, reject(signal.reason))));
  const down = () => Promise.reject(new TypeError("fetch failed"));
  const given = (ipify, trace) => {
    leftOff = 0;
    globalThis.fetch = (url, { signal }) => {
      const ask = { "https://api.ipify.org/": ipify, "http://www.cloudflare.com/cdn-cgi/trace": trace }[url];
      assert.ok(ask, `asked: ${url}`);
      return ask(signal);
    };
  };
  given(silent, says("fl=1\nip=203.0.113.7\nloc=NL\n"));
  assert.equal(await quickestIp(1), "203.0.113.7", "ipify doesn't answer: the trace's");
  assert.equal(leftOff, 1, "ipify's left off");
  given(says("203.0.113.9"), silent);
  assert.equal(await quickestIp(1), "203.0.113.9", "the trace doesn't: ipify's");
  assert.equal(leftOff, 1);
  given(down, says("ip=203.0.113.7\n"));
  assert.equal(await quickestIp(1), "203.0.113.7", "one down doesn't settle it");
  given(says("<html>sign in to this Wi-Fi</html>"), says("ip=203.0.113.7\n"));
  assert.equal(await quickestIp(1), "203.0.113.7", "nor an answer without an address");
  given(down, down);
  assert.equal(await quickestIp(1), null, "neither: null");
  globalThis.fetch = real;
}

console.log("ok - Wi-Fi name parsers, network row");
