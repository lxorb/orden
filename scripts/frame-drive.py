from __future__ import annotations
import argparse
import json
import pathlib
import re
import subprocess
import sys
import time
from typing import Any
from fresh_app import ended
from native_app import Driven, run, waited

GEOMETRY = """(async () => {
  const i = window.__TAURI_INTERNALS__
  const ask = (verb) => i.invoke('plugin:window|' + verb, { label: 'main' }).catch((error) => String(error))
  return {
    inner: await ask('inner_size'),
    outer: await ask('outer_size'),
    scale: await ask('scale_factor'),
    page: [innerWidth, innerHeight, devicePixelRatio],
    frame: document.documentElement.dataset.frame ?? null,
    buttons: !!document.querySelector('header .controls'),
  }
})()"""
ROWS = """(() => [...document.querySelectorAll('.orden-setting')].map((one) => one.textContent.replace(/\\s+/g, ' ').trim()).filter((one) => /Frame|Restart to change/.test(one)))()"""
def ran(command: list[str]) -> str:
    try:
        return subprocess.run(command, capture_output=True, text=True, timeout=20, check=False).stdout
    except (OSError, subprocess.TimeoutExpired):
        return ""
def x_window(pid: int) -> int | None:
    listed = ran(["xprop", "-root", "_NET_CLIENT_LIST"])
    ids = [int(one, 16) for one in re.findall(r"0x[0-9a-f]+", listed.split("=", 1)[1])] if "=" in listed else []
    managed = bool(ids)
    if not managed:
        ids = [int(one) for one in ran(["xdotool", "search", "--pid", str(pid)]).split()]
    for one in ids:
        said = ran(["xprop", "-id", str(one), "_NET_WM_PID", "WM_STATE"])
        if re.search(rf"_NET_WM_PID\(CARDINAL\) = {pid}\b", said) and (managed or "WM_STATE(WM_STATE)" in said):
            return one
    return None
def undecorated(xid: int) -> bool:
    said = ran(["xprop", "-id", str(xid), "_MOTIF_WM_HINTS"])
    if "=" not in said:
        return False
    fields = [int(one.strip(), 0) for one in said.split("=", 1)[1].split(",")]
    return len(fields) >= 3 and bool(fields[0] & 2) and fields[2] == 0
def extents(xid: int) -> list[int] | None:
    said = ran(["xprop", "-id", str(xid), "_NET_FRAME_EXTENTS"])
    if "=" not in said:
        return None
    return [int(one.strip()) for one in said.split("=", 1)[1].split(",")]
def tree_node(wm: str, xid: int) -> dict[str, Any] | None:
    tool = {"i3": "i3-msg", "sway": "swaymsg"}.get(wm)
    if not tool:
        return None
    try:
        tree = json.loads(ran([tool, "-t", "get_tree"]) or "{}")
    except ValueError:
        return None
    stack = [tree]
    while stack:
        node = stack.pop()
        if node.get("window") == xid:
            return node
        stack += node.get("nodes", []) + node.get("floating_nodes", [])
    return None
def titled_by_wm(wm: str, xid: int) -> tuple[bool | None, Any]:
    if wm in ("i3", "sway"):
        node = tree_node(wm, xid)
        if node is None:
            return None, None
        said = {"border": node.get("border"), "deco": node.get("deco_rect"), "rect": node.get("rect"), "window_rect": node.get("window_rect")}
        deco = node.get("deco_rect") or {}
        return node.get("border") == "normal" and (wm == "sway" or deco.get("height", 0) > 0), said
    found = extents(xid)
    return (None if found is None else found[2] > 0), found
def frame_of_x(wm: str, xid: int | None) -> dict[str, Any]:
    if xid is None:
        return {"error": "no X window"}
    titled, said = titled_by_wm(wm, xid)
    return {"undecorated": undecorated(xid), "titled": titled, "wm": said}
def overlapped(geometry: Any) -> str | None:
    if not isinstance(geometry, dict):
        return f"no answer: {geometry}"
    inner, page = geometry.get("inner"), geometry.get("page")
    if not isinstance(inner, dict) or not isinstance(page, list):
        return f"the window did not say its size: {geometry}"
    scale = float(page[2] or 1)
    drawn = page[1] * scale
    if abs(drawn - inner["height"]) > 2 * scale:
        return f"the page is {drawn:.0f}px tall in a window whose content is {inner['height']}px"
    return None
def pressed(app: Driven, command: str) -> bool:
    return bool(app.answer("", verb="commands.run", args={"id": command}).get("ok"))
def rows(app: Driven) -> Any:
    app.eval("orden.settings.show('appearance'); return true")
    app.until("!!document.querySelector('.orden-setting')", 10)
    found = app.eval(ROWS)
    app.eval("document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return true")
    app.until("!document.querySelector('.orden-setting')", 5)
    return found
def shot(out: pathlib.Path, name: str) -> None:
    if sys.platform == "linux":
        ran(["import", "-window", "root", str(out / f"{name}.png")])
        return
    from PIL import ImageGrab
    ImageGrab.grab().save(out / f"{name}.png")
def linux(app: Driven, out: pathlib.Path, wm: str, seen: dict[str, Any]) -> None:
    assert app.config is not None
    def look(stage: str, system: bool, number: int) -> None:
        def said() -> dict[str, Any]:
            return {"x": frame_of_x(wm, x_window(app.pid)), "page": app.eval(GEOMETRY)}
        waited(lambda: not misframed(wm, stage, said(), system), 10, 0.5)
        seen[stage] = said()
        app.wrong.extend(misframed(wm, stage, seen[stage], system))
        shot(out, f"{wm}-{number}-{stage}")
    def born(pid: int) -> None:
        def viewable() -> dict[str, Any] | None:
            xid = x_window(pid)
            return frame_of_x(wm, xid) if xid is not None and "IsViewable" in ran(["xwininfo", "-id", str(xid)]) else None
        seen["born"] = first = waited(viewable, 60, 0.05)
        if not isinstance(first, dict) or first.get("undecorated"):
            app.wrong.append(f"{wm}: a window launched with the system's frame was born without it: {first}")
    app.start()
    look("orden", False, 1)
    seen["rows"] = found = rows(app)
    if not isinstance(found, list) or not any(one.startswith("Frame") for one in found):
        app.wrong.append(f"the Appearance pane on Linux has no Frame row: {found}")
    if not pressed(app, "window-frame"):
        app.wrong.append("the window-frame command would not run on Linux")
    look("system", True, 2)
    found = rows(app)
    if isinstance(found, list) and any(one.startswith("Restart") for one in found):
        app.wrong.append(f"the window took the system's frame and still asks for a restart: {found}")
    ended(app.process, gentle=True)
    app.start(born=born)
    look("relaunched", True, 3)
    pressed(app, "window-frame")
    look("back", False, 4)
    ended(app.process, gentle=True)
    file = app.config / "window-frame"
    seen["kept"] = kept = file.read_text(encoding="utf-8").strip() if file.exists() else None
    if kept != "orden":
        app.wrong.append(f"{wm}: the frame kept for the next launch is {kept!r}")
def misframed(wm: str, stage: str, one: dict[str, Any], system: bool) -> list[str]:
    page, x = one["page"], one["x"]
    found = [said] if (said := overlapped(page)) else []
    if isinstance(page, dict):
        if page.get("frame") != ("system" if system else "orden"):
            found.append(f"the root says the frame is {page.get('frame')!r}")
        if page.get("buttons") == system:
            found.append(f"Orden's own window buttons are {'there' if system else 'gone'}")
    if x.get("undecorated") in (system, None):
        found.append(f"the window {'asks the window manager for no' if system else 'lets the window manager draw a'} frame: {x}")
    laid = x["wm"].get("window_rect") if isinstance(x.get("wm"), dict) else None
    if wm == "i3" and not system and isinstance(laid, dict) and laid.get("y", 0) > 0:
        found.append(f"the window still leaves room for a title bar: {x}")
    if x.get("titled") is not None and x.get("titled") != system and (system or wm != "sway"):
        found.append(f"the window manager {'draws no' if system else 'draws a'} title bar: {x}")
    return [f"{wm}, {stage}: {said}" for said in found]
def elsewhere(app: Driven, out: pathlib.Path, seen: dict[str, Any]) -> None:
    assert app.config is not None
    def look(stage: str) -> None:
        seen[stage] = one = app.eval(GEOMETRY)
        if said := overlapped(one):
            app.wrong.append(f"{stage}: {said}")
            return
        if one["frame"] != "orden":
            app.wrong.append(f"{stage}: the root says the frame is {one['frame']!r}")
        first = seen["first"]
        if (one["inner"], one["outer"]) != (first["inner"], first["outer"]):
            app.wrong.append(f"{stage}: the window's frame changed: {one} after {first}")
    app.start()
    look("first")
    if (found := rows(app)) != []:
        app.wrong.append(f"the Appearance pane shows a frame row here: {found}")
    if pressed(app, "window-frame"):
        app.wrong.append("the window-frame command runs here")
    app.eval(
        "const kept = JSON.parse(localStorage.getItem('orden:modes') || '{}'); kept.frame = 'system';"
        " localStorage.setItem('orden:modes', JSON.stringify(kept)); return true"
    )
    time.sleep(2)
    ended(app.process, gentle=True)
    (app.config / "window-frame").write_text("system", encoding="utf-8")
    app.start()
    look("relaunched")
    if (asked := app.eval("return await window.__TAURI_INTERNALS__.invoke('set_frame', { system: true })")) is not False:
        app.wrong.append(f"asking for the system's frame here answered {asked!r}")
    time.sleep(2)
    look("after asking")
    shot(out, "kept-system-ignored")
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    name, seen = args.wm or sys.platform, dict[str, Any]()
    app.output, app.gentle = open(args.out / f"{name}-app.log", "wb"), True
    try:
        if sys.platform == "linux":
            linux(app, args.out, args.wm, seen)
        else:
            elsewhere(app, args.out, seen)
    finally:
        for stage, one in seen.items():
            print(f"{stage}: {json.dumps(one)}", flush=True)
        (args.out / f"{name}-seen.json").write_text(json.dumps({"seen": seen, "wrong": app.wrong}, indent=1), encoding="utf-8")
def more(parser: argparse.ArgumentParser) -> None:
    parser.add_argument("--wm", default="")
    parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("frame"))
if __name__ == "__main__":
    run(walk, more)
