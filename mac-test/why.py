# why.py FROM TO: a copy of a build (TO/dist) that notes what becomes of each lookup, in /tmp/fx-why.log: "ms pid what"
import shutil, sys, os
src, to = sys.argv[1], sys.argv[2]
shutil.rmtree(to, ignore_errors=True); shutil.copytree(src, to, symlinks=True)
def edit(name, pairs):
    p = f"{to}/dist/{name}"; t = open(p).read()
    for a, b in pairs:
        assert t.count(a) == 1, (name, t.count(a), a); t = t.replace(a, b)
    if "__w(" in t: t = 'import { appendFileSync as __a } from "node:fs";\nconst __w = (s) => { try { __a("/tmp/fx-why.log", `${Date.now()} ${process.pid} ${s}\\n`); } catch {} };\n' + t
    open(p, "w").write(t)
edit("dns.js", [
  ('''            query(msg)
                .then((ans) => udp.send(ans, rinfo.port, rinfo.address))
                .catch(() => { });''',
   '''            const __n = question(msg)?.name, __i = `${__n} #${msg.readUInt16BE(0).toString(16)}:${rinfo.port}`, __t = Date.now(); __w(`ask    ${__i}`);
            query(msg)
                .then((ans) => (__w(`answer ${__i} after ${Date.now() - __t} code ${ans.readUInt16BE(2) & 15}`), udp.send(ans, rinfo.port, rinfo.address)))
                .catch((e) => __w(`LOST   ${__i} after ${Date.now() - __t}: ${e.message}`));'''),
  ('''                this.#sock?.destroy();
                this.#sock = null;
                if (attempt === 1)''', '''                __w(`tried  ${question(q)?.name} ${attempt + 1}: ${err.message}`);
                this.#sock?.destroy();
                this.#sock = null;
                if (attempt === 1)'''),
  ('''        const raw = await socksConnect(this.#socksHost, this.#socksPort, this.#dohHost, 443);''',
   '''        const __t = Date.now(), raw = await socksConnect(this.#socksHost, this.#socksPort, this.#dohHost, 443).catch((e) => { __w(`doh connection: none after ${Date.now() - __t}: ${e.message}`); throw e; }); __w(`doh connection: tunnel after ${Date.now() - __t}`);'''),
  ('''        this.#sock = sock;
        return sock;''', '''        __w(`doh connection: ready after ${Date.now() - __t}`); sock.once("close", () => __w("doh connection: closed"));
        this.#sock = sock;
        return sock;'''),
])
edit("proxy.js", [
  ('''            const up = await openUpstreamWithRetry(server, token, target, openUpstream, () => hubFailed(conn, server));''',
   '''            const __t = Date.now(), up = await openUpstreamWithRetry(server, token, target, openUpstream, () => hubFailed(conn, server)).catch((e) => { __w(`proxy ${target.host}: failed after ${Date.now() - __t}: ${e.message}`); throw e; }); if (target.host === DOH_HOST || Date.now() - __t > 1500) __w(`proxy ${target.host}: open after ${Date.now() - __t}`);'''),
])
edit("roam.js", [('''    const left = network;
''', '''    const left = network; __w(`network changed, from ${here}`);
''')])
edit("relay.js", [('''            else if (cmd === "via")
''', '''            else if (cmd === "via" && (__w(`relay told ${line}`), true))
''')])
edit("global-darwin.js", [('''        const { priv } = this.#o;
        // Stale pins may survive''', '''        const { priv } = this.#o; __w("repin begins");
        // Stale pins may survive'''), ('''        await this.#flushDns(); // answers cached while offline
''', '''        __w("pins in"); await this.#flushDns(); __w("DNS cache flushed"); // answers cached while offline
''')])
