from __future__ import annotations
import argparse
import http.server
import importlib
import json
import os
import pathlib
import plistlib
import secrets
import shutil
import subprocess
import sys
import tempfile
import threading
import time
import mss
from typing import Any, Callable

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from fresh_app import ended, fresh  # noqa: E402
from native_app import config_of, endpoint, forward  # noqa: E402

pk = importlib.import_module("parity-keys-drive")
PLATFORM, MAC = pk.PLATFORM, pk.MAC
BLINK = b"<div id=blink style='position:fixed;right:24px;bottom:24px;width:60px;height:60px;background:#000'></div><script>let on=false;const flips=[];setInterval(()=>{on=!on;document.getElementById('blink').style.background=on?'#fff':'#000';flips.push([Date.now(),on?1:0,document.visibilityState[0]]);if(flips.length>40)flips.shift();said.flips=flips},150)</script>"
PAGE = pk.PAGE.replace(b"</script>", b"</script>" + BLINK, 1)
WHITE = b"<!doctype html><title>white</title><p>Seconds left: 0</p>"
PAINTED = b"<!doctype html><title>painted</title><style>html{background:#fff}</style><p>Seconds left: 0</p>"
class Handler(pk.Handler):
    def do_GET(self) -> None:  # noqa: N802 - the standard library's name
        if self.path.startswith("/saved"):
            super().do_GET()
            return
        body = WHITE if self.path.startswith("/white") else PAINTED if self.path.startswith("/painted") else PAGE
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)
BOX = "((s) => { const all = [...document.querySelectorAll(s)].filter((one) => { const b = one.getBoundingClientRect(); return b.width > 0 && b.height > 0 }); const one = all.at(-1); if (!one) return null; const b = one.getBoundingClientRect(); return { x: b.x, y: b.y, width: b.width, height: b.height, typing: !!one.querySelector('input, textarea, [contenteditable=true]'), holds: one.contains(document.activeElement), focus: document.hasFocus() } })"
TYPED = "((s) => { const one = [...document.querySelectorAll(s)].at(-1); const field = one && one.querySelector('input, textarea'); return field ? field.value : null })"
PLACED = "(() => { const all = orden.pages.each().filter(([, one]) => one.sent); return all.map(([id, one]) => ({ id, visible: !!one.sent.visible, away: !!one.sent.away, all: !!(one.sent.cut && one.sent.cut.all), hollows: one.sent.cut ? (one.sent.cut.hollows || []).length : 0, pictured: !!one.shot, grounded: !!one.grounded })) })()"
PANE = "(() => { const all = orden.pages.each().filter(([, one]) => one.sent && one.sent.visible && !one.sent.away); return all[0] ? all[0][1].sent.pane : null })()"
DARK = "(() => { localStorage.setItem('orden:theme-scheme', 'dark'); dispatchEvent(new StorageEvent('storage', { key: 'orden:theme-scheme', newValue: 'dark' })); return true })()"
CARD = "(() => { const one = document.createElement('div'); one.id = 'drive-notice'; one.textContent = 'A notice'; one.style.cssText = 'grid-column:3;justify-self:end;width:300px;height:56px;border-radius:var(--radius-md);background:var(--surface-3);color:var(--text);box-shadow:var(--shadow-lg)'; document.querySelector('[data-notices]').append(one); return true })()"
PICTURE = "(async (id) => { const page = orden.pages.of(id); const hole = document.querySelector(`.hole[data-web-tab=\"${id}\"]`); const said = { url: page.url, loading: page.loading, kind: page.shot && page.shot.slice(5, 15), grounded: !!page.grounded, hollows: page.sent && page.sent.cut && page.sent.cut.hollows, ground: getComputedStyle(hole).backgroundColor, drawn: getComputedStyle(hole).backgroundImage.length > 4, pane: page.pane, scale: devicePixelRatio }; if (!page.shot) return said; const one = new Image(); one.src = page.shot; try { await one.decode() } catch (error) { return { ...said, broken: String(error) } } const board = document.createElement('canvas'); board.width = one.naturalWidth; board.height = one.naturalHeight; const pen = board.getContext('2d'); pen.drawImage(one, 0, 0); const at = (x, y) => [...pen.getImageData(Math.floor(x * (board.width - 1)), Math.floor(y * (board.height - 1)), 1, 1).data]; return { ...said, size: [board.width, board.height], pixels: [at(0.5, 0.02), at(0.5, 0.5), at(0.9, 0.9), at(0.99, 0.99)] } })"
BLIND = "((id) => { const page = orden.pages.of(id); orden.pages.retake = async () => undefined; page.shotAt = Date.now() + 1e9; page.shot = null; return true })"
SIGHTED = "((id) => { delete orden.pages.retake; orden.pages.of(id).shotAt = 0; return true })"
FAR = 64
NEAR = 14
WATCHED = 1.5
STALE = 0.3
SAMPLES = 8
rows: list[dict[str, Any]] = []
def row(name: str, check: str, said: Any, ok: bool | None, why: str = "") -> None:
    one = {"overlay": name, "check": check, "platform": PLATFORM, "said": said, "ok": ok}
    if why:
        one["why"] = why
    rows.append(one)
    print(f"[{name}] {check}: ok {ok}; {json.dumps(said)[:400]}{'; ' + why if why else ''}", flush=True)
class Layers:
    def __init__(self, drive: Any) -> None:
        self.drive = drive
    def js(self, code: str) -> Any:
        return self.drive.js(code)
    def box(self, selector: str) -> dict[str, Any] | None:
        said = self.js(f"{BOX}({json.dumps(selector)})")
        return said if isinstance(said, dict) else None
    def blink_at(self) -> tuple[float, float] | None:
        pane = self.js(PANE)
        if not isinstance(pane, dict):
            return None
        return pane["x"] + pane["width"] - 54, pane["y"] + pane["height"] - 54
    def sampled(self, box: dict[str, int]) -> list[tuple[float, float, bool | None]]:
        seen: list[tuple[float, float, bool | None]] = []
        began = time.monotonic()
        with mss.mss() as grabber:
            while time.monotonic() - began < WATCHED:
                at = time.time()
                one = grabber.grab(box)
                colour = one.pixel(one.width // 2, one.height // 2)
                seen.append((at, time.time(), None if pk.near(colour, pk.MAGENTA) else sum(colour) > 382))
                time.sleep(0.015)
        return seen
    def watch(self, at: tuple[float, float] | None) -> dict[str, Any]:
        if at is None:
            return {"live": None}
        x, y = self.drive.screen.at(*at)
        box = {"left": round(x) - 2, "top": round(y) - 2, "width": 5, "height": 5}
        for _ in range(3):
            seen = self.sampled(box)
            if len(seen) >= SAMPLES:
                break
        flips = [(one[0] / 1000, one[1] == 1, one[2]) for one in pk.page_said("main", time.monotonic() + 0.35).get("flips", []) if len(one) == 3]
        began = seen[0][0]
        lags = []
        for start, end, lit in seen:
            if lit is None:
                continue
            states = [one[1] for one in flips if start <= one[0] <= end] + [one[1] for one in flips if one[0] <= start][-1:]
            gone = [one[0] for one in flips if one[0] <= start]
            if states and lit not in states and gone:
                lags.append(start - gone[-1])
        lit = [one for one in seen if one[2] is not None]
        changes = [round((now[0] - began) * 1000) for was, now in zip(lit, lit[1:]) if now[2] != was[2]]
        stale = round(max(lags, default=0) * 1000)
        return {
            "live": len(changes) >= 2 and stale <= STALE * 1000 if len(lit) >= SAMPLES and flips else None,
            "stale ms": stale,
            "samples": len(seen),
            "slowest sample ms": round(max(one[1] - one[0] for one in seen) * 1000),
            "screen changes ms": changes,
            "page flips ms": [round((one[0] - began) * 1000) for one in flips if began <= one[0] <= began + WATCHED],
            "page hidden": sorted({one[2] for one in flips if began <= one[0] <= began + WATCHED} - {"v"}),
        }
    def drawn(self, box: dict[str, Any]) -> list[Any]:
        image = self.drive.screen.shot()
        inset = min(10.0, box["width"] / 4, box["height"] / 4)
        points = [(box["x"] + inset, box["y"] + inset), (box["x"] + box["width"] - inset, box["y"] + inset), (box["x"] + inset, box["y"] + box["height"] - inset), (box["x"] + box["width"] - inset, box["y"] + box["height"] - inset), (box["x"] + box["width"] / 2, box["y"] + box["height"] / 2)]
        return [self.drive.screen.colour(image, *self.drive.screen.at(*one)) for one in points]
    @staticmethod
    def inside(at: tuple[float, float] | None, box: dict[str, Any]) -> bool:
        return at is not None and box["x"] - 40 <= at[0] <= box["x"] + box["width"] + 40 and box["y"] - 40 <= at[1] <= box["y"] + box["height"] + 40
    def staged(self) -> bool:
        self.drive.reset()
        self.drive.show(self.drive.ids["web"])
        return self.drive.focus_page()
    def case(self, name: str, selector: str, opening: Callable[[], None], closing: Callable[[], None], takes: str = "auto", dims: bool = False) -> None:
        if not self.staged():
            row(name, "staged over a live web tab", None, None, "the page did not take the keyboard from a click")
            return
        at = self.blink_at()
        before = self.watch(at)
        opening()
        box = None
        until = time.monotonic() + 4
        while box is None and time.monotonic() < until:
            box = self.box(selector)
            if box is None:
                time.sleep(0.2)
        if box is None:
            row(name, "opens over the web tab", None, False)
            closing()
            return
        time.sleep(0.6)
        colours = self.drawn(box)
        hidden = [one for one in colours if pk.near(one, pk.MAGENTA, 30)]
        row(name, "is fully drawn above the page", {"box": box, "colours": colours}, not hidden)
        under = {"live": None} if self.inside(at, box) else self.watch(at)
        placed = [one for one in (self.js(PLACED) or []) if isinstance(one, dict) and one.get("id") == self.drive.ids["web"]]
        one = placed[0] if placed else {}
        if dims:
            row(name, "dims the page with the app: the page is shown as its picture under the backdrop", one, bool(one) and bool(one.get("pictured")) and bool(one.get("all") or one.get("away") or one.get("visible") is False))
        else:
            row(name, "cuts round itself and leaves the page placed, as the tab menu does", one, bool(one) and one.get("visible") is True and not one.get("away") and not one.get("all"))
            row(name, "leaves the page live around it", {"before": before, "while open": under}, under["live"] if before["live"] else None, "" if before["live"] else "the page was not seen live before it opened")
            row(name, "holds a picture of the page under it, so its shadow and its fade are drawn over the page", one, bool(one.get("pictured")) and bool(one.get("grounded")))
        if takes == "auto":
            takes = "text" if box.get("typing") else "keys"
        if takes == "text":
            self.drive.keys.typed("qz")
            typed = self.js(f"{TYPED}({json.dumps(selector)})")
            row(name, "takes typing", {"typed": typed}, isinstance(typed, str) and "qz" in typed)
        elif takes == "keys":
            again = self.box(selector) or {}
            row(name, "holds the keyboard", {"focus": again.get("focus"), "holds": again.get("holds")}, bool(again.get("focus") and again.get("holds")))
        closing()
        shut = self.watch(at)
        gone = self.box(selector) is None
        row(name, f"draws the page again within {round(STALE * 1000)} ms of each change once it closes", {"after": shut, "before": before}, shut["live"])
        row(name, "closes", {"gone": gone}, gone)
        token = self.drive.token()
        taken = self.drive.focus_page()
        self.drive.keys.typed(token)
        time.sleep(0.5)
        landed = self.drive.landed("web", token)
        after = self.watch(self.blink_at())
        row(name, "leaves the page live and taking typing", {"took a click": taken, "typed": landed, "watch": after}, bool(taken and landed and after["live"] is not False))
    def around(self, box: dict[str, Any], by: float) -> list[tuple[float, float]]:
        pane = self.js(PANE)
        if not isinstance(pane, dict):
            return []
        middle = box["x"] + box["width"] / 2
        level = box["y"] + box["height"] / 2
        points = [(middle, box["y"] - by), (middle, box["y"] + box["height"] + by), (box["x"] - by, level), (box["x"] + box["width"] + by, level)]
        return [(x, y) for x, y in points if pane["x"] + 4 < x < pane["x"] + pane["width"] - 4 and pane["y"] + 4 < y < pane["y"] + pane["height"] - 4]
    def colours(self, points: list[tuple[float, float]]) -> list[tuple[int, int, int]]:
        image = self.drive.screen.shot()
        return [self.drive.screen.colour(image, *self.drive.screen.at(*one)) for one in points]
    def surrounded(self, name: str, check: str, selector: str, shadow: bool) -> None:
        box = self.box(selector)
        points = self.around(box, FAR) if box else []
        far = self.colours(points)
        close = self.colours(self.around(box, NEAR)) if box else []
        picture = self.js(f"{PICTURE}({json.dumps(self.drive.ids['web'])})")
        self.drive.screen.shot().save(self.drive.out / f"{name} {check}.png".replace(" ", "-"))
        row(name, f"{check}: the page's own colour shows round it", {"far": far, "near": close, "page": picture}, bool(far) and all(min(one) > 170 for one in far) and all(min(one) > 60 for one in close))
        row(name, f"{check}: its shadow {'falls' if shadow else 'does not fall'} on the page", {"near": close, "page": picture}, bool(close) and any(min(one) < 250 for one in close) is shadow)
    def steady(self, name: str, check: str, selector: str, act: Callable[[], Any]) -> None:
        box = self.box(selector)
        points = self.around(box, FAR) if box else []
        act()
        dark = []
        seen = 0
        began = time.monotonic()
        while points and time.monotonic() - began < 3:
            at = round((time.monotonic() - began) * 1000)
            colours = self.colours(points)
            seen += 1
            if any(min(one) < 170 for one in colours):
                dark.append([at, colours])
        row(name, f"{check}: the app's ground never shows round it", {"looks": seen, "dark looks": len(dark), "first": dark[:3], "last": dark[-1:]}, seen > 0 and not dark)
    def on_white(self) -> None:
        web = self.drive.ids["web"]
        this = json.dumps(web)
        site = self.drive.url.rsplit("/", 1)[0]
        self.js(DARK)
        time.sleep(1)
        said = self.js("document.documentElement.dataset.theme")
        if said != "dark":
            row("white page", "the app is dark", said, False)
            return
        self.drive.reset()
        self.drive.show(web)
        def go(path: str) -> None:
            self.js(f"orden.pages.go({this}, {json.dumps(site + path)}); return true")
        notice = "#drive-notice"
        tip = ".tip.orden-bubble"
        for path in ("/white", "/painted"):
            go(path)
            time.sleep(3)
            self.js(CARD)
            time.sleep(2.5)
            self.surrounded(f"notice on {path[1:]}", "open", notice, True)
            self.steady(f"notice on {path[1:]}", "another page", notice, lambda: go(path + "?next"))
            self.surrounded(f"notice on {path[1:]}", "after another page", notice, True)
            self.js("document.getElementById('drive-notice').remove(); return true")
            time.sleep(0.5)
        self.js(CARD)
        time.sleep(2.5)
        self.steady("notice", "reload", notice, lambda: self.js(f"orden.pages.step({this}, 'reload'); return true"))
        self.surrounded("notice", "after reload", notice, True)
        self.steady("notice", "picture put aside", notice, lambda: self.js(f"orden.pages.of({this}).shotAt = 0; orden.pages.freshen({this}); return true"))
        self.surrounded("notice", "after picture put aside", notice, True)
        self.js("orden.workspace.toggleSidebar('left'); return true")
        time.sleep(3)
        self.surrounded("notice", "after resize", notice, True)
        self.js("orden.workspace.toggleSidebar('left'); return true")
        time.sleep(3)
        self.surrounded("notice", "after resize back", notice, True)
        self.drive.show(web)
        time.sleep(2.5)
        self.surrounded("notice", "after switch of tabs", notice, True)
        self.js(f"{BLIND}({this})")
        time.sleep(1)
        self.surrounded("notice", "no picture", notice, False)
        self.js("document.getElementById('drive-notice').remove(); return true")
        def tipped(check: str) -> None:
            for _ in range(3):
                self.drive.focus_note("Firstline")
                time.sleep(0.5)
                close = self.box(f'[data-tab="{web}"] ~ .shut')
                if close:
                    for off in (3, 0):
                        self.drive.keys.move(*self.drive.screen.at(close["x"] + close["width"] / 2 + off, close["y"] + close["height"] / 2))
                        time.sleep(0.1)
                time.sleep(3)
                box, pane = self.box(tip), self.js(PANE)
                if box and isinstance(pane, dict):
                    break
            else:
                row("tooltip", f"{check}: opens", None, False)
                return
            card = self.box(".card.orden-bubble")
            lowest = max(one["y"] + one["height"] for one in (box, card) if one)
            x, y = box["x"] + box["width"] / 2, max(pane["y"], lowest) + 8
            seen = self.colours([(x, y)])
            self.drive.screen.shot().save(self.drive.out / f"tooltip-{check}.png".replace(" ", "-"))
            row("tooltip", f"{check}: the page's own colour shows under it", {"at": [x, y], "tip": box, "card": card, "colour": seen, "page": self.js(f"{PICTURE}({this})")}, min(seen[0]) > 100)
        tipped("no picture")
        self.js(f"{SIGHTED}({this})")
        tipped("open")
    def run(self) -> None:
        keys = self.drive.keys
        escape = lambda: keys.chord("Escape")  # noqa: E731
        web = self.drive.ids["web"]
        def right_click_tab() -> None:
            tab = self.box(f'[data-tab="{web}"]')
            if tab:
                keys.click(*self.drive.screen.at(tab["x"] + tab["width"] / 2, tab["y"] + tab["height"] / 2), right=True)
                time.sleep(0.8)
                if self.box(".orden-layer.menu") is None:
                    print("::warning::a real right click on the tab opened no menu; the drive asks the tab for it", flush=True)
                    self.js(f"(() => {{ const one = document.querySelector('[data-tab=\"{web}\"]'); const b = one.getBoundingClientRect(); one.dispatchEvent(new MouseEvent('contextmenu', {{ bubbles: true, cancelable: true, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2, button: 2 }})); return true }})()")
        def click(selector: str) -> Callable[[], None]:
            def go() -> None:
                one = self.box(selector)
                if one:
                    keys.click(*self.drive.screen.at(one["x"] + one["width"] / 2, one["y"] + one["height"] / 2))
            return go
        def hover(selector: str) -> Callable[[], None]:
            def go() -> None:
                one = self.box(selector)
                if one:
                    keys.move(*self.drive.screen.at(one["x"] + one["width"] / 2, one["y"] + one["height"] / 2))
                    time.sleep(1.5)
            return go
        def away() -> None:
            pane = self.js(PANE)
            if isinstance(pane, dict):
                keys.move(*self.drive.screen.at(pane["x"] + pane["width"] / 2, pane["y"] + pane["height"] / 2))
        if self.staged():
            for turn in range(3):
                row("probe", f"an idle live page (try {turn + 1})", self.watch(self.blink_at()), None)
        self.case("tab menu", ".orden-layer.menu", right_click_tab, escape)
        self.case("command palette", ".orden-screen.palette", lambda: keys.chord("Mod-Shift-p"), escape, dims=True)
        self.case("space picker", ".orden-screen.picker", lambda: keys.chord("Mod-Shift-s" if MAC else "Mod-Space"), escape, dims=True)
        def new_space() -> None:
            keys.chord("Mod-Shift-p")
            time.sleep(0.8)
            keys.typed("newspac")
            time.sleep(0.6)
            keys.chord("Return")
        self.case("prompt sheet", ".orden-screen.sheet", new_space, escape, dims=True)
        self.case("site bubble in the web bar", ".site.orden-bubble", click('[data-opens="site"]'), escape, takes="none")
        three = self.drive.ids["three"]
        self.case("tab hover card", ".card.orden-bubble", hover(f'[data-tab="{three}"]'), away, takes="none")
        self.on_white()
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--out", required=True, type=pathlib.Path)
    args = parser.parse_args()
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    if MAC:
        info = plistlib.loads((args.exe.parent.parent / "Info.plist").read_bytes())
        if info.get("CFBundleShortVersionString") != "99.0.0":
            raise SystemExit(f"{args.exe} is not a probe build")
    elif PLATFORM == "windows":
        from probe_app import refuse_updating
        refuse_updating(args.exe)
    args.out.mkdir(parents=True, exist_ok=True)
    wrote_rc = pk.prepared_linux()
    refuser = importlib.import_module("web-under-mac-drive").Refuser() if MAC else None
    site = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    threading.Thread(target=site.serve_forever, daemon=True).start()
    url = f"http://127.0.0.1:{site.server_address[1]}/keys"
    config = config_of(args.identifier)
    fresh(config)
    secret = secrets.token_hex(32)
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-layers-spaces-"))
    said = open(args.out / "app.log", "wb")
    process = subprocess.Popen([str(args.exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)}, cwd=str(args.exe.parent), stdout=said, stderr=subprocess.STDOUT)
    try:
        app = endpoint(config, process.pid, secret, 30)
        until = time.monotonic() + 90
        while time.monotonic() < until and app.eval("!!orden.workspace") is not True:
            time.sleep(1)
        if PLATFORM == "windows":
            import ctypes
            from ctypes import wintypes
            from probe_app import main_window
            user32 = ctypes.WinDLL("user32", use_last_error=True)
            hwnd = main_window(process.pid)
            desk = wintypes.RECT()
            user32.SystemParametersInfoW(0x30, 0, ctypes.byref(desk), 0)
            user32.ShowWindow(hwnd, 9)
            user32.SetWindowPos(hwnd, None, desk.left, desk.top, min(1280, desk.right - desk.left), min(800, desk.bottom - desk.top), 0x0004)
        forward(app, process.pid)
        time.sleep(22)
        app.eval("document.querySelector('.orden-screen.sheet[role=\"dialog\"] button[data-lands]')?.click(); return true")
        drive = pk.Drive(app, process.pid, url, args.out)
        drive.build()
        forward(app, process.pid)
        Layers(drive).run()
        drive.screen.shot().save(args.out / "end.png")
    finally:
        if refuser is not None:
            refuser.stop()
        ended(process, gentle=True)
        site.shutdown()
        shutil.rmtree(spaces, ignore_errors=True)
        if wrote_rc:
            pk.openbox_rc().unlink(missing_ok=True)
            subprocess.run(["openbox", "--reconfigure"], capture_output=True, check=False)
    (args.out / "results.json").write_text(json.dumps(rows, indent=1, ensure_ascii=False), encoding="utf-8")
    lines = ["| overlay | check | platform | ok | said |", "|---|---|---|---|---|"]
    lines += [f"| {one['overlay']} | {one['check']} | {one['platform']} | {'n/a' if one['ok'] is None else 'yes' if one['ok'] else 'NO'} | {json.dumps(one['said'], ensure_ascii=False)[:300]} |" for one in rows]
    print("\n".join(lines), flush=True)
    summary = os.environ.get("GITHUB_STEP_SUMMARY")
    if summary:
        with open(summary, "a", encoding="utf-8") as out:
            out.write(f"\n### Layers over a web tab, {PLATFORM}\n\n" + "\n".join(lines) + "\n")
    wrong = [one for one in rows if one["ok"] is False]
    for one in wrong:
        print(f"::error::[{one['overlay']}] {one['check']}", flush=True)
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
