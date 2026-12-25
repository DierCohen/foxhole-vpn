# In place of Foxhole's proxy: SOCKS5 whose connections all go to one address, as the proxy's go to the VPN's server: the
# one the session pins around the tunnel. python3 socks.py IP: its port on the first line, then each connection asked
# for. Ends with its stdin.
import asyncio, os, socket, struct, sys, threading

server = sys.argv[1]


async def pipe(r, w):
    try:
        while data := await r.read(65536):
            w.write(data)
            await w.drain()
        w.write_eof()
    except (OSError, RuntimeError):
        w.close()


async def serve(r, w):
    up = None
    try:
        await r.readexactly((await r.readexactly(2))[1])
        w.write(b"\x05\x00")
        _, cmd, _, kind = await r.readexactly(4)
        host = socket.inet_ntoa(await r.readexactly(4)) if kind == 1 else (await r.readexactly((await r.readexactly(1))[0])).decode() if kind == 3 else None
        if cmd != 1 or not host:
            return w.write(b"\x05\x07\x00\x01" + bytes(6))
        port = struct.unpack(">H", await r.readexactly(2))[0]
        print(f"{host}:{port}", flush=True)
        ur, up = await asyncio.wait_for(asyncio.open_connection(server, port), 10)
        w.write(b"\x05\x00\x00\x01" + bytes(6))
        await asyncio.gather(pipe(r, up), pipe(ur, w))
    except (OSError, asyncio.IncompleteReadError, asyncio.TimeoutError):
        pass
    finally:
        for x in (w, up):
            if x:
                x.close()


async def main():
    srv = await asyncio.start_server(serve, "127.0.0.1", 0)
    print(srv.sockets[0].getsockname()[1], flush=True)
    await srv.serve_forever()


threading.Thread(target=lambda: (sys.stdin.read(), os._exit(0)), daemon=True).start()
asyncio.run(main())
