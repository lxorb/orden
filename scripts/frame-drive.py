from __future__ import annotations
import argparse
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess
import sys
import tempfile
import time
from typing import Any
from fresh_app import ended, fresh
from native_app import App, config_of, endpoint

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
wrong: list[str] = []
seen: dict[str, Any] = {}
def say(what: str) -> None:
    print(f"  {what}", flush=True)
def fail(what: str) -> None:
    wrong.append(what)
    print(f"::error::{what}", flush=True)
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
def started(exe: pathlib.Path, config: pathlib.Path, secret: str, spaces: pathlib.Path, log: Any) -> tuple[subprocess.Popen[bytes], App]:
    (config / "automation.json").write_text(json.dumps({"port": 0, "secret": secret, "eval": True}), encoding="utf-8")
    process = subprocess.Popen([str(exe)], env={**os.environ, "ORDEN_SPACES_DIR": str(spaces)}, cwd=str(exe.parent), stdout=log, stderr=subprocess.STDOUT)
    return process, endpoint(config, process.pid, secret, 20)
def ready(app: App) -> None:
    until = time.monotonic() + 90
    while time.monotonic() < until and app.eval("!!orden.workspace") is not True:
        time.sleep(1)
    app.eval("await window.__TAURI_INTERNALS__.invoke('plugin:window|set_focus', { label: 'main' }); return true")
    time.sleep(2)
def pressed(app: App, command: str) -> bool:
    said = app.answer("", verb="commands.run", args={"id": command})
    time.sleep(2)
    return bool(said.get("ok"))
def rows(app: App) -> Any:
    pressed(app, "settings")
    app.eval(
        "(() => { const row = [...document.querySelectorAll('button')].find((one) => one.textContent.trim() === 'Appearance');"
        " if (!row) return false; row.click(); return true })()"
    )
    time.sleep(1.5)
    found = app.eval(ROWS)
    app.eval("window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); return true")
    time.sleep(0.5)
    return found
def shot(out: pathlib.Path, name: str) -> None:
    if sys.platform == "linux":
        ran(["import", "-window", "root", str(out / f"{name}.png")])
        return
    try:
        from PIL import ImageGrab
        ImageGrab.grab().save(out / f"{name}.png")
    except Exception as error:  # noqa: BLE001
        print(f"no picture of {name}: {error}", flush=True)
def linux(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path, out: pathlib.Path, wm: str, log: Any) -> None:
    secret = secrets.token_hex(32)
    process, app = started(exe, config, secret, spaces, log)
    try:
        ready(app)
        xid = x_window(process.pid)
        seen["orden"] = {"x": frame_of_x(wm, xid), "page": app.eval(GEOMETRY)}
        shot(out, f"{wm}-1-orden")
        found = rows(app)
        seen["rows"] = found
        if not isinstance(found, list) or not any(one.startswith("Frame") for one in found):
            fail(f"the Appearance pane on Linux has no Frame row: {found}")
        if not pressed(app, "window-frame"):
            fail("the window-frame command would not run on Linux")
        seen["system"] = {"x": frame_of_x(wm, xid), "page": app.eval(GEOMETRY)}
        shot(out, f"{wm}-2-system")
        found = rows(app)
        if isinstance(found, list) and any(one.startswith("Restart") for one in found):
            fail(f"the window took the system's frame and still asks for a restart: {found}")
    finally:
        ended(process, gentle=True)
    time.sleep(1.5)
    process, app = started(exe, config, secret, spaces, log)
    try:
        born = None
        until = time.monotonic() + 60
        while time.monotonic() < until and born is None:
            xid = x_window(process.pid)
            if xid is not None and "IsViewable" in ran(["xwininfo", "-id", str(xid)]):
                born = frame_of_x(wm, xid)
            else:
                time.sleep(0.05)
        seen["born"] = born
        ready(app)
        xid = x_window(process.pid)
        seen["relaunched"] = {"x": frame_of_x(wm, xid), "page": app.eval(GEOMETRY)}
        shot(out, f"{wm}-3-relaunched")
        pressed(app, "window-frame")
        seen["back"] = {"x": frame_of_x(wm, xid), "page": app.eval(GEOMETRY)}
        shot(out, f"{wm}-4-back")
    finally:
        ended(process, gentle=True)
    kept = (config / "window-frame").read_text(encoding="utf-8").strip() if (config / "window-frame").exists() else None
    seen["kept"] = kept
    for stage, system in (("orden", False), ("system", True), ("relaunched", True), ("back", False)):
        one = seen.get(stage) or {}
        page, x = one.get("page"), one.get("x") or {}
        said = overlapped(page)
        if said:
            fail(f"{wm}, {stage}: {said}")
        if isinstance(page, dict):
            if page.get("frame") != ("system" if system else "orden"):
                fail(f"{wm}, {stage}: the root says the frame is {page.get('frame')!r}")
            if page.get("buttons") == system:
                fail(f"{wm}, {stage}: Orden's own window buttons are {'there' if system else 'gone'}")
        if x.get("undecorated") == system:
            fail(f"{wm}, {stage}: the window {'asks the window manager for no' if system else 'lets the window manager draw a'} frame: {x}")
        laid = (x.get("wm") or {}).get("window_rect") if isinstance(x.get("wm"), dict) else None
        if wm == "i3" and not system and isinstance(laid, dict) and laid.get("y", 0) > 0:
            fail(f"{wm}, {stage}: the window still leaves room for a title bar: {x}")
        if x.get("titled") is not None and x.get("titled") != system and (system or wm != "sway"):
            fail(f"{wm}, {stage}: the window manager {'draws no' if system else 'draws a'} title bar: {x}")
    if not isinstance(born, dict) or born.get("undecorated"):
        fail(f"{wm}: a window launched with the system's frame was born without it: {born}")
    if kept != "orden":
        fail(f"{wm}: the frame kept for the next launch is {kept!r}")
def elsewhere(exe: pathlib.Path, config: pathlib.Path, spaces: pathlib.Path, out: pathlib.Path, log: Any) -> None:
    secret = secrets.token_hex(32)
    process, app = started(exe, config, secret, spaces, log)
    try:
        ready(app)
        seen["first"] = app.eval(GEOMETRY)
        found = rows(app)
        seen["rows"] = found
        if found != []:
            fail(f"the Appearance pane shows a frame row here: {found}")
        if pressed(app, "window-frame"):
            fail("the window-frame command runs here")
        app.eval(
            "const kept = JSON.parse(localStorage.getItem('orden:modes') || '{}'); kept.frame = 'system';"
            " localStorage.setItem('orden:modes', JSON.stringify(kept)); return true"
        )
        time.sleep(2)
    finally:
        ended(process, gentle=True)
    (config / "window-frame").write_text("system", encoding="utf-8")
    time.sleep(1.5)
    process, app = started(exe, config, secret, spaces, log)
    try:
        ready(app)
        seen["relaunched"] = app.eval(GEOMETRY)
        seen["asked"] = app.eval("return await window.__TAURI_INTERNALS__.invoke('set_frame', { system: true })")
        time.sleep(2)
        seen["after asking"] = app.eval(GEOMETRY)
        shot(out, "kept-system-ignored")
    finally:
        ended(process, gentle=True)
    first = seen.get("first")
    for stage in ("first", "relaunched", "after asking"):
        one = seen.get(stage)
        said = overlapped(one)
        if said:
            fail(f"{stage}: {said}")
        if isinstance(one, dict):
            if one.get("frame") != "orden":
                fail(f"{stage}: the root says the frame is {one.get('frame')!r}")
            if isinstance(first, dict) and (one.get("inner"), one.get("outer")) != (first.get("inner"), first.get("outer")):
                fail(f"{stage}: the window's frame changed: {one} after {first}")
    if seen.get("asked") is not False:
        fail(f"asking for the system's frame here answered {seen.get('asked')!r}")
def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--exe", required=True, type=pathlib.Path)
    parser.add_argument("--identifier", required=True)
    parser.add_argument("--wm", default="")
    parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("frame"))
    args = parser.parse_args()
    if "probe" not in args.identifier:
        raise SystemExit(f"{args.identifier} is not a probe identifier")
    args.out.mkdir(parents=True, exist_ok=True)
    config = config_of(args.identifier)
    fresh(config)
    spaces = pathlib.Path(tempfile.mkdtemp(prefix="orden-frame-spaces-"))
    name = args.wm or sys.platform
    try:
        with open(args.out / f"{name}-app.log", "wb") as log:
            if sys.platform == "linux":
                linux(args.exe, config, spaces, args.out, args.wm, log)
            else:
                elsewhere(args.exe, config, spaces, args.out, log)
    finally:
        shutil.rmtree(spaces, ignore_errors=True)
    for stage, one in seen.items():
        print(f"{stage}: {json.dumps(one)}", flush=True)
    (args.out / f"{name}-seen.json").write_text(json.dumps({"seen": seen, "wrong": wrong}, indent=1), encoding="utf-8")
    return 1 if wrong else 0
if __name__ == "__main__":
    raise SystemExit(main())
