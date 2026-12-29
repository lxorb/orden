from __future__ import annotations
import argparse
import json
import socket
import struct
import sys
import threading
from native_app import PRESS, Driven, Hand, box, middle, run, to_screen, waited

PAGE = "<!doctype html><title>%s</title><h1>%s</h1>"
HUNG = "<script>fetch('/go').then(() => { for (;;); })</script>"
OPENS = "<script>onclick = () => window.open('/window', 'one', 'width=300,height=300')</script>"
MOVES = "<script>history.pushState(null, '', '#there')</script>"
STAYS = "<script>onbeforeunload = (event) => event.preventDefault(); onclick = () => fetch('/pressed')</script>"
LONG = b"HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: 90000\r\n\r\n"
SLOW = 12.0
QUICK = 15.0
class Blocker:
    def __init__(self) -> None:
        self.mode: dict[str, str] = {}
        self.go = threading.Event()
        self.asked: set[str] = set()
        self.listener = socket.create_server(("127.0.0.1", 0), backlog=64)
        self.url = f"http://127.0.0.1:{self.listener.getsockname()[1]}/"
        threading.Thread(target=self.serve, daemon=True).start()
    def serve(self) -> None:
        while True:
            one, _ = self.listener.accept()
            threading.Thread(target=self.talk, args=(one,), daemon=True).start()
    def talk(self, one: socket.socket) -> None:
        asked, answered = b"", 0
        with one:
            while b"\r\n\r\n" in asked or (more := one.recv(65536)):
                asked = asked if b"\r\n\r\n" in asked else asked + more
                if b"\r\n\r\n" not in asked:
                    continue
                name = asked.split(b" ")[1].decode().strip("/").split("?")[0]
                asked = b""
                if not self.answer(one, name, self.mode.get(name, "fine"), answered):
                    return
                answered += 1
    def answer(self, one: socket.socket, name: str, mode: str, answered: int) -> bool:
        if mode == "half-dead" and answered:
            self.mode[name], mode = "fine", "silent"
        if mode == "silent":
            while one.recv(65536):
                pass
            return False
        self.asked.add(name)
        if name == "go":
            self.go.wait(60)
        if mode == "headers":
            one.sendall(LONG)
            while one.recv(65536):
                pass
            return False
        if mode == "short":
            one.sendall(LONG)
            return False
        if mode == "reset":
            one.setsockopt(socket.SOL_SOCKET, socket.SO_LINGER, struct.pack("hh" if sys.platform == "win32" else "ii", 1, 0))
            return False
        if mode == "nothing":
            one.sendall(b"HTTP/1.1 204 No Content\r\n\r\n")
        elif mode == "download":
            one.sendall(b'HTTP/1.1 200 OK\r\ncontent-type: application/octet-stream\r\ncontent-disposition: attachment; filename="a.bin"\r\ncontent-length: 5\r\n\r\nabcde')
        elif mode == "loop":
            one.sendall(b"HTTP/1.1 302 Found\r\nlocation: /loop?%d\r\ncontent-length: 0\r\n\r\n" % answered)
        else:
            body = (PAGE % (name, name) + {"hangs": HUNG, "opens": OPENS, "moves": MOVES, "stays": STAYS}.get(mode, "")).encode()
            one.sendall(b"HTTP/1.1 200 OK\r\ncontent-type: text/html\r\ncontent-length: %d\r\n\r\n%s" % (len(body), body))
        return True
STANDS = "shown, all of it"
CASES = {
    "silent": ("slow, beside the page", "slow", STANDS, "stopped"),
    "half-dead": ("slow, beside the page", None, None, None),
    "headers": ("slow", "slow", "stopped", "stopped"),
    "short": ("broken", "broken", None, None),
    "reset": ("broken", "broken", None, None),
    "nothing": (STANDS, "empty", None, None),
    "download": (STANDS, "download", None, None),
    "loop": ("loops", "loops", None, None),
}
SAID = "const load = orden.pages.of(%s).load; return load && ({ failed: load.why, slow: load.over ? 'slow, beside the page' : 'slow', shown: load.more ? 'shown' : 'shown, all of it' }[load.at] ?? load.at)"
def walk(app: Driven, _: argparse.Namespace) -> None:
    blocker = Blocker()
    app.start()
    def comes(what: str, tab: str, wanted: str, seconds: float) -> None:
        said = [None]
        def there() -> bool:
            said[0] = app.eval(SAID % json.dumps(tab))
            return said[0] == wanted
        ok = waited(there, seconds)
        print(f"{what}: {said[0]}", flush=True)
        if not ok:
            app.wrong.append(f"{what}: {said[0]} after {seconds:.0f} s, not {wanted}")
    def press(what: str, label: str) -> None:
        if app.until(f"return {PRESS}('button', {json.dumps(label)}) === true || null", 5) is not True:
            app.wrong.append(f"{what}: no button {label}")
    def fine(name: str, mode: str = "fine") -> str:
        blocker.mode[name] = mode
        tab = app.opened(blocker.url + name)
        comes(f"{name}, first load", tab, STANDS, QUICK)
        return tab
    for name, (reloaded, opened, stopped, unopened) in CASES.items():
        tab = fine(name)
        blocker.mode[name] = name
        app.eval(f"void orden.pages.step({json.dumps(tab)}, 'reload'); return true")
        comes(f"{name}, reload", tab, reloaded, SLOW)
        if stopped:
            press(f"{name}, reload", "Stop")
            comes(f"{name}, reload stopped", tab, stopped, 5)
        if opened:
            fresh = app.opened(blocker.url + name)
            comes(f"{name}, new tab", fresh, opened, SLOW)
            if unopened:
                blocker.mode[name] = "fine"
                press(f"{name}, new tab", "Try again")
                comes(f"{name}, new tab tried again", fresh, STANDS, QUICK)
                blocker.mode[name] = name
                fresh = app.opened(blocker.url + name)
                comes(f"{name}, another new tab", fresh, opened, SLOW)
                press(f"{name}, new tab", "Stop")
                comes(f"{name}, new tab stopped", fresh, unopened, 5)
                blocker.mode[name] = "fine"
                press(f"{name}, new tab stopped", "Try again")
                comes(f"{name}, new tab stopped, tried again", fresh, STANDS, QUICK)
        else:
            press(f"{name}, reload", "Try again")
            comes(f"{name}, tried again", tab, STANDS, QUICK)
    tab = fine("moves", "moves")
    for what, end in (("step(%s, 'back')", "moves"), ("step(%s, 'forward')", "#there"), (f"go(%s, {json.dumps(blocker.url + 'moves#here')})", "#here")):
        app.eval(f"await orden.pages.{what % json.dumps(tab)}; return true")
        if not app.until(f"return (await orden.pages.whereIs({json.dumps(tab)}))?.url.endsWith({json.dumps(end)}) || null", 5):
            app.wrong.append(f"within a page, {what}: the page did not move")
        comes(f"within a page, {what}", tab, STANDS, 3)
    def click(tab: str, asks: str) -> None:
        app.front()
        Hand().click(*to_screen(app)(*middle(box(app, tab))))
        if not waited(lambda: asks in blocker.asked, 10):
            app.wrong.append(f"a click on the page did not ask for {asks}")
    tab = fine("stays", "stays")
    click(tab, "pressed")
    app.eval(f"void orden.pages.step({json.dumps(tab)}, 'reload'); return true")
    press("a page that asks before it goes", "Stay")
    comes("a page that stays", tab, STANDS, 3)
    tab = fine("opens", "opens")
    blocker.mode["window"] = "headers"
    click(tab, "window")
    comes("a page beside a window of its own that never fills", tab, STANDS, 0.5)
    tab = fine("hangs", "hangs")
    blocker.go.set()
    if not app.until(f"return await orden.pages.whereIs({json.dumps(tab)}) === null", 20):
        app.wrong.append("the page that hangs still answers")
    app.eval(f"void orden.pages.step({json.dumps(tab)}, 'reload'); return true")
    comes("hung, reload", tab, "slow, beside the page", SLOW)
    blocker.mode["hangs"] = "fine"
    press("hung, reload", "Try again")
    comes("hung, tried again", tab, STANDS, QUICK)
if __name__ == "__main__":
    run(walk)
