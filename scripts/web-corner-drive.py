from __future__ import annotations
import argparse
import importlib
import json
import pathlib
from http.server import BaseHTTPRequestHandler
from typing import Any
from PIL import Image, ImageChops, ImageGrab, ImageStat
from native_app import Driven, Hand, box, run, shells_ended, to_screen
from probe_app import refuse_updating
under = importlib.import_module("web-under-drive")
CORNER = 14
TEAL = b"<!doctype html><title>teal</title><body style='margin:0;height:100vh;background:#00a0a0'>"
APART = 12
QUIET = (
    "[data-panes] { background: #ff00ff !important }"
    " footer[data-region='status'], .fab { visibility: hidden !important }"
    " *, *::before, *::after { caret-color: transparent !important }"
)
CARDS = """
const round = parseFloat(getComputedStyle(document.querySelector('main')).getPropertyValue('--card-radius')) || 0
const all = [...document.querySelectorAll('[data-pane]')].filter((one) => one.getClientRects().length)
const boxes = all.map((one) => one.getBoundingClientRect())
return all.map((pane, at) => {
  const id = pane.dataset.pane
  const box = boxes[at]
  const head = pane.querySelector(':scope > .head')
  const strip = head ? head.querySelector('.tabs') : document.querySelector(`header [data-top-strip="${CSS.escape(id)}"] .tabs`)
  const below = boxes.some((other, one) => one !== at && other.top >= box.bottom - 1 && other.left < box.right - 1 && other.right > box.left + 1)
  return {
    kind: orden.workspace.showing(id)?.kind ?? 'empty',
    left: box.left, right: box.right, top: head ? head.getBoundingClientRect().bottom : box.top, bottom: box.bottom,
    round, foot: !below, flush: !!strip && strip.classList.contains('flush') && !!strip.querySelector('.tab.first.active'),
    leftmost: box.left < 1, rightmost: box.right > innerWidth - 1,
  }
})
"""
def page(wide: bool) -> bytes:
    size = "width:300vw;height:300vh" if wide else "width:10px;height:10px"
    return (
        "<!doctype html><title>corner</title><style>html,body{margin:0;background:#ff00ff}"
        f"#far{{{size}}}</style><div id=far></div><script>"
        "const said = () => { const root = document.documentElement;"
        " document.title = 'corner ' + JSON.stringify({ wide: " + ("true" if wide else "false") + ","
        " across: innerWidth - root.clientWidth, down: innerHeight - root.clientHeight,"
        " runs: root.scrollWidth > innerWidth }) };"
        " addEventListener('load', said); addEventListener('resize', said); said()</script>"
    ).encode()
def answer(asked: BaseHTTPRequestHandler) -> tuple[int, dict[str, str], bytes]:
    return 200, {}, TEAL if asked.path.startswith("/teal") else page(asked.path.startswith("/wide"))
def corners(shot: Image.Image, hole: tuple[int, int, int, int]) -> list[Image.Image]:
    left, top, right, bottom = hole
    return [
        shot.convert("RGB").crop((left, bottom - CORNER, left + CORNER, bottom)),
        shot.convert("RGB").crop((right - CORNER, bottom - CORNER, right, bottom)),
    ]
def apart(one: Image.Image, other: Image.Image) -> float:
    return max(ImageStat.Stat(ImageChops.difference(one, other)).mean)
def off(one: tuple[int, ...], other: tuple[int, ...]) -> int:
    return max(abs(a - b) for a, b in zip(one[:3], other[:3]))
def rounded(app: Driven, hwnd: int, label: str, out: pathlib.Path) -> list[str]:
    wrong: list[str] = []
    shown = app.until(
        "const ws = orden.workspace; const webs = ws.panes.all.filter((one) => ws.showing(one.id)?.kind === 'web').length;"
        " const teal = orden.pages.each().filter(([, one]) => one.live && one.sent?.visible && one.title === 'teal').length;"
        " return webs > 0 && teal >= webs"
    )
    if shown is not True:
        return [f"[{label}] a pane never showed its page: {app.eval('return orden.pages.each().map(([, one]) => [one.live, one.title, one.sent])')}"]
    shot = under.still()
    cards = app.eval(CARDS)
    if not isinstance(cards, list):
        return [f"[{label}] no panes measured: {cards}"]
    scale = float(app.eval("return devicePixelRatio") or 1)
    left0, top0, _, _ = under.client_box(hwnd)
    shot.save(out / f"{label.replace(' ', '-')}.png")
    for card in cards:
        reach = round((card["round"] + 4) * scale)
        x0 = left0 + int(card["left"] * scale) + 1 + card["leftmost"]
        y0 = top0 + int(card["top"] * scale) + 1
        x1 = left0 + -int(-card["right"] * scale) - 2 - card["rightmost"]
        y1 = top0 + -int(-card["bottom"] * scale) - 2 - card["foot"]
        corners = {
            "top left": ((x0, y0), (1, 1), not card["flush"] and not card["leftmost"]),
            "top right": ((x1, y0), (-1, 1), not card["rightmost"]),
            "bottom right": ((x1, y1), (-1, -1), not card["foot"] and not card["rightmost"]),
            "bottom left": ((x0, y1), (1, -1), not card["foot"] and not card["leftmost"]),
        }
        for name, ((x, y), (dx, dy), round_) in corners.items():
            at = shot.getpixel((x, y))
            along = shot.getpixel((x + dx * reach, y))
            down = shot.getpixel((x, y + dy * reach))
            by = min(off(at, along), off(at, down))
            where = f"[{label}] the {card['kind']} pane's {name} corner"
            print(f"{where}: {at} beside {along} and {down}, {by} apart, wanted {'round' if round_ else 'square'}", flush=True)
            shot.crop((x - 20, y - 20, x + 20, y + 20)).resize((160, 160), Image.NEAREST).save(
                out / f"{label.replace(' ', '-')}-{card['kind']}-{name.replace(' ', '-')}-{int(card['left'])}-{int(card['top'])}.png"
            )
            if round_ and by <= APART:
                wrong.append(f"{where} is square, where its card is rounded: {card}")
            if not round_ and by > APART:
                wrong.append(f"{where} is cut round, where its card meets the window: {card}")
    return wrong
def walk(app: Driven, args: argparse.Namespace) -> None:
    refuse_updating(args.exe)
    args.out.mkdir(parents=True, exist_ok=True)
    app.output = open(args.out / "app.log", "wb")
    app.start()
    if left := shells_ended(app.eval):
        raise SystemExit(f"the shells {left} left by an earlier drive did not end")
    hwnd, hand = under.placed(app), Hand()
    site = app.site(answer).url
    screen = ImageGrab.grab()
    hand.move(screen.width - 2, screen.height - 50)
    tab = app.opened(f"{site}narrow")
    def go(path: str) -> None:
        app.eval(f"orden.pages.go({json.dumps(tab)}, {json.dumps(site + path)}); return true")
    def seen(name: str) -> tuple[Image.Image, tuple[int, int, int, int], dict[str, Any]]:
        title = app.until(f"const said = orden.pages.of({json.dumps(tab)}).title ?? ''; return said.startsWith('corner ') && said.includes('\"wide\":{json.dumps(name == 'wide')}') ? said : null", 40)
        if not isinstance(title, str):
            raise SystemExit(f"the {name} page was never shown: {title}")
        pane, at = box(app, tab), to_screen(app)
        shot = under.still()
        said = json.loads(str(app.eval(f"return orden.pages.of({json.dumps(tab)}).title"))[len("corner ") :])
        (x0, y0), (x1, y1) = at(pane["x"], pane["y"]), at(pane["x"] + pane["width"], pane["y"] + pane["height"])
        hole = (round(x0), round(y0), round(x1), round(y1))
        shot.save(args.out / f"{name}.png")
        print(f"{name}: hole {hole}, page says {said}", flush=True)
        return shot, hole, said
    narrow = seen("narrow")
    go("wide")
    wide = seen("wide")
    if not wide[2].get("runs"):
        app.wrong.append(f"the wide page does not run wider than the pane: {wide[2]}")
    if max(wide[2].get("across", 1), wide[2].get("down", 1)) > 0:
        app.wrong.append(f"the wide page's scrollbars take room instead of lying over it: {wide[2]}")
    if narrow[1] != wide[1]:
        app.wrong.append(f"the two pages sit in different holes: {narrow[1]} {wide[1]}")
    for name, one, other in zip(("bottom left", "bottom right"), corners(narrow[0], narrow[1]), corners(wide[0], wide[1])):
        for which, corner in (("narrow", one), ("wide", other)):
            corner.resize((CORNER * 8, CORNER * 8), Image.NEAREST).save(args.out / f"{name.replace(' ', '-')}-{which}.png")
        by = apart(one, other)
        print(f"{name}: the corners differ by {by:.1f} on average", flush=True)
        if by > 6:
            app.wrong.append(f"the {name} corner of a page that runs wide is not drawn like a page that does not: {by:.1f}")
    under.placed(app, 80)
    app.eval(f"const style = document.createElement('style'); style.textContent = {json.dumps(QUIET)}; document.head.append(style); return true")
    go("teal")
    for label, act in (
        ("one page", "return true"),
        ("a page over a page", "orden.workspace.split('column'); return true"),
        (
            "a terminal over a page",
            "const ws = orden.workspace; ws.focusPane(ws.panes.all[0].id);"
            " ws.openUnsaved('terminal', JSON.stringify({ shell: 'cmd', folder: ws.activeSpace ? ws.activeSpace.root : null, key: 'corner' }), 'Command Prompt'); return true",
        ),
        ("a terminal over two pages", "const ws = orden.workspace; ws.focusPane(ws.panes.all[1].id); ws.split('row'); return true"),
        ("a terminal over two pages, the right side open", "orden.workspace.showRight('outline'); return true"),
        (
            "a page over two pages, the right side open",
            "const ws = orden.workspace; const top = ws.panes.all[0].id;"
            " const page = ws.tabs.find((one) => one.paneId === top && one.kind === 'web'); ws.focusPane(top); if (page) ws.activate(page.id); return !!page",
        ),
    ):
        app.eval(act)
        app.wrong += rounded(app, hwnd, label, args.out)
    if left := shells_ended(app.eval):
        app.wrong.append(f"the shells {left} did not end, so they would run on beside the drives after this one")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", required=True, type=pathlib.Path))
