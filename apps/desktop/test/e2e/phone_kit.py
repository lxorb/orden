from __future__ import annotations
import contextlib
import json
import os
import re
import shlex
import shutil
import socket
import subprocess
import threading
import time
import urllib.request
from collections.abc import Callable, Mapping
from pathlib import Path
from typing import Any
from xml.etree import ElementTree
import harness

PORT = 8799
ACTIVITY = "so.orden.Orden.MainActivity"
GRADLE = harness.APP / "src-tauri" / "gen" / "android" / "app" / "build.gradle.kts"
ROW = re.compile(r'"(\w+)" to Triple\("([^"]+)", "([^"]+)", "([^"]+)"\)')
SHOWN = re.compile(
    r"type=ime\s+frame=\[\d+,(\d+)\]\[\d+,(\d+)\](?:\s+visibleFrame=\S+)?\s+visible=true"
    r"|mType=ime\s+mFrame=\[\d+,(\d+)\]\[\d+,(\d+)\]\s+mVisible=true"
)
DOWNLOADS = "/storage/emulated/0/Download"
NIGHT = os.environ.get("ORDEN_PHONE_NIGHT") == "true"
FLINGS, STARTS, WARM, OPENS, ROUNDS, AWAY, WATCHED = 5, 20, 160, 50, 3, 120, 60
SHAPES = {
    "tablet-upright": ("1200x1920", "255", "0"),
    "tablet-split": ("1200x1350", "255", "0"),
    "tablet-across": ("1200x1920", "255", "1"),
    "phone-across": ("810x1800", "315", "1"),
}
HEADS = """() => [...document.querySelectorAll('[data-phone-header], [data-chat-pane] header')]
  .filter((one) => one.getBoundingClientRect().height > 0 && !one.closest('[inert]'))
  .map((one) => [one, one.getBoundingClientRect()])
  .filter(([, box]) => box.top < -1 || box.bottom > innerHeight + 1)
  .map(([one, box]) => `${one.textContent.trim().replace(/\\s+/g, ' ').slice(0, 30)} stands from ${Math.round(box.top)} to ${Math.round(box.bottom)} on a screen ${innerHeight} tall`)"""
HIDDEN = """((selector, edge, whole) => {
  const one = document.querySelector(selector)
  if (!one) return `${selector} is not there`
  const box = one.getBoundingClientRect()
  const said = `${selector} stands from ${Math.round(box.top)} to ${Math.round(box.bottom)}`
  if (box.bottom > edge + 2) return `${said}, under the keyboard that starts at ${Math.round(edge)}`
  if (!whole) return ''
  const [top, right, left] = ['top', 'right', 'left'].map((side) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(`--inset-${side}`)) || 0)
  if (box.top < top - 1) return `${said}, over the top of the screen at ${Math.round(top)}`
  if (box.left < left - 1 || box.right > innerWidth - right + 1) return `${selector} stands from ${Math.round(box.left)} to ${Math.round(box.right)} across, under a bar at the side`
  for (const down of [box.top + 4, box.bottom - 4]) {
    const hit = document.elementFromPoint(box.left + box.width / 2, down)
    if (!hit || !(one.contains(hit) || (hit.contains(one) && hit.closest('label, .digits, form')))) return `${said}, and at ${Math.round(down)} something else is drawn`
  }
  return ''
})"""
FIELDS = """(async (edge) => {
  const found = []
  for (const one of document.querySelectorAll('input, textarea, [contenteditable=true]')) {
    if (one.matches('[type=checkbox], [type=radio], [type=range], [type=color], [type=file], [type=hidden], :disabled, [readonly]')) continue
    if (one.closest('[inert]') || !one.checkVisibility() || !one.getBoundingClientRect().height) continue
    one.focus()
    await new Promise((done) => setTimeout(done, 700))
    if (document.activeElement !== one) continue
    const box = one.getBoundingClientRect()
    const name = one.getAttribute('aria-label') || one.placeholder || one.tagName.toLowerCase()
    if (box.top < -1 || Math.min(box.bottom, box.top + 24) > edge + 1) found.push(`${name} stands from ${Math.round(box.top)} to ${Math.round(box.bottom)}, and the keyboard starts at ${Math.round(edge)}`)
  }
  return found
})"""
PROBE = """(() => {
  const NAMED = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [role=button], [role=link],' +
    ' [role=tab], [role=menuitem], [role=menuitemcheckbox], [role=menuitemradio], [role=checkbox], [role=radio], [role=switch]'
  const TAPS = `${NAMED}, [role=option], [role=treeitem], [onclick], [tabindex]:not([tabindex="-1"])`
  const style = (el) => getComputedStyle(el)
  const whole = (el) => el.getBoundingClientRect()
  const meet = (one, other, by) =>
    Math.min(one.right, other.right) - Math.max(one.left, other.left) > by &&
    Math.min(one.bottom, other.bottom) - Math.max(one.top, other.top) > by
  const cropped = (el, { left, top, right, bottom } = whole(el)) => {
    for (let up = el.parentElement; up && up !== document.body; up = up.parentElement) {
      if (style(up).overflowX === 'visible' && style(up).overflowY === 'visible') continue
      const box = whole(up)
      ;[left, top, right, bottom] = [Math.max(left, box.left), Math.max(top, box.top), Math.min(right, box.right), Math.min(bottom, box.bottom)]
    }
    return { left, top, right, bottom }
  }
  const onTop = (el, box = whole(el)) => {
    const x = Math.min(innerWidth - 1, Math.max(0, (box.left + box.right) / 2))
    const y = Math.min(innerHeight - 1, Math.max(0, (box.top + box.bottom) / 2))
    const hit = document.elementFromPoint(x, y)
    return !!hit && (el.contains(hit) || hit.contains(el))
  }
  const covered = (el, line) => {
    let up = document.elementFromPoint((line.left + line.right) / 2, (line.top + line.bottom) / 2)
    for (; up && !up.contains(el) && !el.contains(up); up = up.parentElement)
      if (!/transparent|rgba|[/]/.test(style(up).backgroundColor)) return true
    return false
  }
  const passes = (el, over) => {
    if (over.closest('.toast')) return true
    let up = el.parentElement
    while (up && !/auto|scroll/.test(style(up).overflowY)) up = up.parentElement
    return !!up && !up.contains(over) && whole(el).bottom - whole(over).top <= up.scrollHeight - up.clientHeight - up.scrollTop
  }
  const words = (el) => (el.getAttribute('aria-label') || el.textContent || '').trim().replace(/\\s+/g, ' ').slice(0, 30)
  const named = (el) => {
    const kinds = [...el.classList].filter((one) => !one.startsWith('svelte-')).slice(0, 2)
    return `${[el.tagName.toLowerCase(), ...kinds].join('.')} "${words(el)}"`
  }
  const all = [...document.querySelectorAll('body *')].filter((el) =>
    style(el).visibility !== 'hidden' && meet(cropped(el), { left: 0, top: 0, right: innerWidth, bottom: innerHeight }, 0))
  const pairs = (found, crossing) =>
    found.flatMap(([one, first], at) =>
      found.slice(at + 1).filter(([other, second]) => !one.contains(other) && !other.contains(one) && crossing(one, first, other, second))
        .map(([other]) => `${named(one)} over ${named(other)}`))
  const taps = all.filter((el) => el.matches(TAPS) && !el.matches(':disabled, [aria-disabled=true]') && onTop(el))
  const texts = all.filter((el) => [...el.childNodes].some((node) => node.nodeType === 3 && node.textContent.trim())).map((el) => {
    const range = document.createRange()
    range.selectNodeContents(el)
    const open = { left: -Infinity, top: -Infinity, right: Infinity, bottom: Infinity }
    const lines = [...range.getClientRects()].map((line) => cropped(el, line)).filter((line) => meet(line, open, 0) && !covered(el, line))
    return [el, range.getBoundingClientRect(), lines]
  }).filter(([el, box]) => box.width > 0 && box.height > 0 && onTop(el, box))
  const lines = new Map(texts.map(([el, , drawn]) => [el, drawn]))
  const clipped = texts.filter(([el, box]) => {
    for (let up = el; up && up !== document.documentElement; up = up.parentElement) {
      const { textOverflow, webkitLineClamp, overflowX, overflowY } = style(up)
      if (textOverflow === 'ellipsis' || (webkitLineClamp || 'none') !== 'none') return false
      if (/auto|scroll/.test(overflowX + overflowY)) return false
      const held = whole(up)
      if (overflowX !== 'visible' && (box.right > held.right + 1 || box.left < held.left - 1)) return true
      if (overflowY !== 'visible' && (box.bottom > held.bottom + 1 || box.top < held.top - 1)) return true
    }
    return box.right > innerWidth + 1 || box.left < -1
  }).map(([el]) => named(el))
  const inset = (side) => parseFloat(style(document.documentElement).getPropertyValue(`--inset-${side}`)) || 0
  const strip = innerHeight - inset('bottom')
  const beside = ({ left, right }) =>
    (right > innerWidth - inset('right') + 1 && left > innerWidth / 2) || (left < inset('left') - 1 && right < innerWidth / 2)
  const probe = document.body.appendChild(document.createElement('span'))
  probe.style.cssText = 'position:fixed;left:0;top:0;visibility:hidden;font:16px/1 sans-serif'
  probe.textContent = 'Orden'
  const text = whole(probe).height
  probe.remove()
  return JSON.stringify({
    small: taps.filter((el) => !(el.tagName === 'A' && style(el).display.startsWith('inline')))
      .map((el) => [el, whole(el)]).filter(([, box]) => Math.min(box.width, box.height) < 47.5)
      .map(([el, box]) => `${named(el)} is ${Math.round(box.width)} by ${Math.round(box.height)}`),
    crowded: pairs(taps.map((el) => [el, cropped(el)]), (one, first, other, second) =>
      meet(first, second, 1) && !passes(one, other) && !passes(other, one)),
    overlapping: pairs(texts, (one, first, other, second) =>
      meet(first, second, 2) && lines.get(one).some((line) => lines.get(other).some((next) => meet(line, next, 2)))),
    low: taps.map((el) => [el, cropped(el)])
      .filter(([, box]) => beside(box) || (box.bottom <= innerHeight + 0.5 && (box.top + box.bottom) / 2 >= strip)).map(([el]) => named(el)),
    unnamed: taps.filter((el) => el.matches(NAMED) && !words(el) && !el.placeholder && !el.title && !el.labels?.length &&
      !el.getAttribute('aria-labelledby') && !el.querySelector('[aria-label], [alt], title')).map((el) => el.outerHTML.slice(0, 120)),
    clipped,
    wide: document.documentElement.scrollWidth > innerWidth + 1 ? ['the page is wider than the screen'] : [],
    dark: matchMedia('(prefers-color-scheme: dark)').matches,
    text,
  })
})()"""
FAULTS = {
    "small": "small target",
    "crowded": "touch targets on each other",
    "low": "target under the navigation bar",
    "unnamed": "unnamed control",
    "overlapping": "overlapping text",
    "clipped": "clipped text",
    "wide": "clipped text",
}
FELT = "window.__driveFelt"
FEELS = (
    f"{FELT} = ''; window.__driveFeels ??= (event) => {{ {FELT} = event.type }};"
    " for (const kind of ['pointerup', 'pointercancel']) addEventListener(kind, window.__driveFeels, true)"
)
CALM = """new Promise((done) => {
  const until = performance.now() + 10000
  let last = performance.now(), calm = 0
  const step = (now) => {
    calm = now - last < 100 ? calm + 1 : 0
    last = now
    if (calm >= 3 || now > until) done(calm >= 3)
    else requestAnimationFrame(step)
  }
  requestAnimationFrame(step)
})"""
MIDDLE = """((selector) => {
  const one = document.querySelector(selector)
  if (!one) return null
  const at = () => {
    const [box = one.getBoundingClientRect()] = [...one.getClientRects()].sort((a, b) => b.width - a.width)
    return [box.left + box.width / 2, box.top + box.height / 2]
  }
  const hit = document.elementFromPoint(...at())
  if (!one.contains(hit)) one.scrollIntoView({ block: 'center', behavior: 'instant' })
  return at().map((side) => Math.round(side * devicePixelRatio))
})"""
WORN = "JSON.stringify([document.documentElement.dataset.theme, document.documentElement.style.getPropertyValue('--accent').trim()])"
KEYBOARD = "(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--keyboard')) || 0)"
BAR = "parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--inset-bottom'))"
say = harness.say
def until(patience: float, ask: Callable[[], Any], gap: float = 0.5) -> Any:
    end = time.monotonic() + patience
    while not (found := ask()) and time.monotonic() < end:
        time.sleep(gap)
    return found
def there(selector: str) -> str:
    return f"!!document.querySelector({json.dumps(selector)})"
def ranked(values: list[float], percent: float) -> float:
    held = sorted(values)
    return held[min(len(held) - 1, max(0, int(-(-len(held) * percent // 100)) - 1))] if held else float("nan")
def frames(stats: str) -> list[tuple[float, bool]]:
    found = []
    names: list[str] = []
    for line in stats.splitlines():
        cells = [one for one in line.strip().split(",") if one]
        if cells[:1] == ["Flags"] and "FrameCompleted" in cells:
            names = cells
        elif names and len(cells) >= len(names) and cells[0].isdigit():
            row = dict(zip(names, (int(one) for one in cells), strict=False))
            if row["Flags"] == 0 and row["FrameCompleted"] > 0:
                due = row.get("FrameDeadline") or row["IntendedVsync"] + 1e9 / 60
                found.append(((row["FrameCompleted"] - row["IntendedVsync"]) / 1e6, row["FrameCompleted"] <= due))
        elif line.startswith("---PROFILEDATA---"):
            names = []
    return found
def fully_drawn(log: str, package: str) -> list[float]:
    said = re.findall(rf"Fully drawn {re.escape(package)}/\S+: \+(?:(\d+)m(?!s))?(?:(\d+)s)?(\d+)ms", log)
    return [float(int(minutes or 0) * 60000 + int(seconds or 0) * 1000 + int(millis)) for minutes, seconds, millis in said]
def private(pids: list[str]) -> float:
    said = "".join(adb("shell", "cat", f"/proc/{pid}/smaps_rollup", check=False) for pid in pids)
    return sum(int(size) for size in re.findall(r"^(?:Private_Dirty|SwapPss):\s+(\d+) kB", said, re.MULTILINE)) / 1024
def pss(pids: list[str]) -> float:
    said = adb("shell", "dumpsys", "meminfo", check=False).split("Total PSS by process:", 1)[-1].split("Total PSS by OOM adjustment:", 1)[0]
    held = re.findall(r"^\s*([\d,]+)K: \S+ \(pid (\d+)", said, re.MULTILINE)
    return sum(int(size.replace(",", "")) for size, pid in held if pid in pids) / 1024
def ticks(pid: str) -> int:
    cells = adb("shell", "cat", f"/proc/{pid}/stat").rsplit(")", 1)[-1].split()
    return int(cells[11]) + int(cells[12])
def held_awake(power: str, package: str, uid: str) -> list[str]:
    locks = re.search(r"^Wake Locks:.*?(?=^\s*$|\Z)", power, re.MULTILINE | re.DOTALL)
    ours = re.compile(rf"{re.escape(package)}|\buid={uid}\b")
    return [one.strip() for one in locks.group(0).splitlines()[1:] if ours.search(one)] if locks else []
def launched(said: str) -> float:
    took = re.search(r"TotalTime:\s*(\d+)", said)
    if not took:
        raise SystemExit(f"am start did not say how long it took:\n{said}")
    return float(took.group(1))
def packages() -> dict[str, str]:
    return {app: package for app, package, _, _ in ROW.findall(GRADLE.read_text(encoding="utf-8"))}
def crashes(log: str, package: str) -> list[str]:
    lines = log.splitlines()
    found = []
    for at, line in enumerate(lines):
        said = line.split(": ", 1)[-1].strip()
        if "FATAL EXCEPTION" in line:
            if any(f"Process: {package}," in one for one in lines[at : at + 4]):
                found.append(f"crash: {' / '.join(one.split(': ', 1)[-1].strip() for one in lines[at : at + 4])}")
        elif "Fatal signal" in line:
            if line.rstrip().endswith((f"({package})", f"({package[-15:]})", f"({package[:15]})")):
                found.append(f"signal: {said}")
        elif re.search(rf"\bANR in .*\b{re.escape(package)}(?![\w.])", line):
            found.append(f"ANR: {said}")
        elif "panicked at" in line:
            found.append(f"panic: {said}")
    return found
def adb(*args: str, check: bool = True) -> str:
    done = subprocess.run(["adb", *args], capture_output=True, text=True, errors="replace", timeout=180, check=False)
    if check and done.returncode != 0:
        raise SystemExit(f"adb {' '.join(args)} failed:\n{done.stdout}\n{done.stderr}")
    return done.stdout
def lead(port: int) -> None:
    ours, theirs = f"tcp:{port}", f"tcp:{PORT}"
    def led() -> bool:
        adb("reverse", theirs, ours, check=False)
        return any(one.split()[-2:] == [theirs, ours] for one in adb("reverse", "--list", check=False).splitlines())
    if not led():
        say(f"adb did not lead the phone's {theirs} to our {ours}; asking again for a minute")
        if not until(60, led):
            raise SystemExit(f"adb does not lead the phone's {theirs} to our {ours}")
def screen() -> tuple[int, int]:
    across, down = adb("shell", "wm", "size").strip().split()[-1].split("x")
    return int(across), int(down)
def keys_top() -> int | None:
    for found in SHOWN.finditer(adb("shell", "dumpsys", "window", check=False)):
        top, bottom = (int(one) for one in found.groups() if one is not None)
        if bottom > top:
            return top
    return None
def keys_come(patience: float) -> int | None:
    if until(patience, keys_top) is None:
        return None
    time.sleep(2)
    return keys_top()
def keys_gone(patience: float) -> bool:
    return bool(until(patience, lambda: keys_top() is None))
def on_top(part: str) -> bool:
    said = adb("shell", "dumpsys", "activity", "activities", check=False)
    return any(part in one for one in re.findall(r"(?:topResumedActivity|mResumedActivity|ResumedActivity)[=:].*", said))
def notified(package: str, title: str, action: str = "", body: str = "") -> bool:
    records = adb("shell", "dumpsys", "notification", "--noredact", check=False).split("NotificationRecord(")[1:]
    return any(
        f"pkg={package} " in one and f"android.title=String ({title})" in one and (not action or f'"{action}"' in one) and (not body or f"android.text=String ({body})" in one)
        for one in records
    )
class Page:
    def __init__(self) -> None:
        self.socket: Any = None
        self.count = 0
        self.last = ""
    def found(self) -> bool:
        import websocket
        name = re.search(r"webview_devtools_remote_\d+", adb("shell", "cat", "/proc/net/unix", check=False))
        if not name:
            return False
        adb("forward", "tcp:9222", f"localabstract:{name.group(0)}")
        with contextlib.suppress(OSError, RuntimeError, websocket.WebSocketException):
            for one in json.loads(harness.opened(urllib.request.Request("http://127.0.0.1:9222/json"), timeout=5)):
                if one.get("type") != "page" or "localhost" not in one.get("url", ""):
                    continue
                self.socket = websocket.create_connection(one["webSocketDebuggerUrl"], timeout=10, suppress_origin=True)
                if self.evaluate("document.visibilityState === 'visible'"):
                    self.socket.settimeout(60)
                    return True
                self.socket.close()
        return False
    def send(self, method: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        import websocket
        self.count += 1
        try:
            self.socket.send(json.dumps({"id": self.count, "method": method, "params": params or {}}))
            while (answer := json.loads(self.socket.recv())).get("id") != self.count:
                pass
        except websocket.WebSocketException as error:
            raise ConnectionError(f"the page stopped answering: {error}") from error
        if "error" in answer:
            raise RuntimeError(json.dumps(answer["error"])[:600])
        return answer.get("result", {})
    def evaluate(self, expression: str) -> Any:
        result = self.send("Runtime.evaluate", {"expression": expression, "awaitPromise": True, "returnByValue": True})
        if "exceptionDetails" in result:
            raise RuntimeError(json.dumps(result["exceptionDetails"])[:600])
        return result.get("result", {}).get("value")
    def wait_for(self, expression: str, what: str, patience: float = 60) -> Any:
        self.last = ""
        found = until(patience, lambda: self.asks(expression))
        if not found:
            raise SystemExit(f"gave up waiting for {what}{self.last}")
        return found
    def asks(self, expression: str) -> Any:
        try:
            return self.evaluate(expression)
        except RuntimeError as error:
            self.last = f"; it threw {error}"
        except OSError as error:
            self.last = f"; {error}"
            self.found()
    def shows(self, selector: str, what: str = "", patience: float = 60) -> None:
        self.wait_for(there(selector), what or selector, patience)
    def leaves(self, selector: str, what: str = "") -> None:
        self.wait_for(f"!{there(selector)}", what or f"{selector} leaving")
    def press(self, selector: str, hold: bool = False) -> None:
        self.shows(selector, f"{selector} to press", 20)
        last = None
        def stands() -> Any:
            nonlocal last
            self.evaluate(CALM)
            before, last = last, self.evaluate(f"{MIDDLE}({json.dumps(selector)})")
            return last if last == before else None
        at = until(10, stands, 0.3)
        if not at:
            raise SystemExit(f"nothing stands still to press at {selector}")
        if hold:
            adb("shell", "input", "swipe", *(str(one) for one in at * 2), "900")
        else:
            self.touch(at[0], at[1], selector)
    def touch(self, across: int, down: int, what: str) -> None:
        for _ in range(3):
            self.evaluate(FEELS)
            adb("shell", "input", "tap", str(across), str(down))
            try:
                if self.wait_for(f"{FELT} ?? 'gone'", "a touch", 5) != "pointercancel":
                    return
            except SystemExit:
                say(f"the page felt no touch at {what}")
        raise SystemExit(f"the page felt no touch at {what}, three times")
class Phone:
    def __init__(
        self,
        file: str,
        app: str,
        known: Mapping[str, str] | None = None,
        ready: str = "!!window.ordenApp?.workspace?.restored",
    ) -> None:
        self.app, self.ready = app, ready
        self.package = packages()[app]
        self.drive = harness.Drive(file, served=False, known=known)
        self.shots = self.drive.shots
        self.say, self.wrong, self.check = self.drive.say, self.drive.wrong, self.drive.check
        self.apk = Path(os.environ.get(f"ORDEN_{app.upper()}_APK", harness.ROOT / "out" / f"{app}.apk"))
        self.page = Page()
        self.gates: dict[str, float] = {}
        self.notes: dict[str, float] = {}
        self.logs: list[str] = []
        self.found: set[str] = set()
        self.asked: Callable[[], int] = lambda: 0
    def shot(self, name: str) -> None:
        taken = subprocess.run(["adb", "exec-out", "screencap", "-p"], capture_output=True, timeout=60, check=False)
        (self.shots / f"{name}.png").write_bytes(taken.stdout)
    def sees(self, expression: str, what: str, patience: float = 20) -> bool:
        try:
            self.page.wait_for(expression, what, patience)
        except SystemExit as gave:
            self.wrong(str(gave))
            return False
        return True
    def look(self, name: str, shape: str = "") -> dict[str, Any]:
        self.page.evaluate(CALM)
        said = json.loads(self.page.evaluate(PROBE))
        kinds = [kind for kind in FAULTS if not shape or kind in ("low", "overlapping", "clipped", "wide")]
        found = [(FAULTS[kind], one) for kind in kinds for one in said[kind]]
        found += [("header off the screen", one) for one in self.page.evaluate(f"({HEADS})()")]
        for kind, one in found:
            what = f"{kind} at {name}{shape and f' {shape}'}: {one}"
            if what not in self.found:
                self.found.add(what)
                self.wrong(what)
        return said
    def step(self, what: Callable[..., None], *args: Any) -> None:
        say(f"-- {what.__name__}")
        try:
            what(*args)
        except (SystemExit, RuntimeError, OSError) as gave:
            self.wrong(f"{what.__name__}: {gave}")
            self.shot(f"{what.__name__}-failed")
            self.again()
    def stands(self, name: str, shown: str) -> None:
        self.page.shows(shown, name)
        time.sleep(1)
        self.look(name)
        self.shot(name.replace(" ", "-"))
    def closes(self, selector: str) -> None:
        self.page.evaluate("document.activeElement?.blur()")
        keys_gone(8)
        self.back()
        self.page.leaves(selector, f"Back closing {selector}")
    def front(self) -> str:
        return adb("shell", "am", "start", "-W", "-n", f"{self.package}/{ACTIVITY}")
    def resumed(self) -> bool:
        return on_top(f"{self.package}/")
    def returned(self, what: str) -> None:
        if not until(20, self.resumed):
            self.wrong(f"{what} did not come back to the app")
            self.front()
    def back(self) -> None:
        adb("shell", "input", "keyevent", "4")
    def home(self) -> None:
        adb("shell", "input", "keyevent", "3")
        time.sleep(3)
    def lives(self) -> bool:
        with contextlib.suppress(RuntimeError, OSError):
            return bool(self.page.evaluate("true"))
        return False
    def reconnect(self) -> None:
        for _ in range(3):
            self.page = Page()
            gone = lambda: not adb("shell", "pidof", self.package, check=False).strip()
            for patience, ready in ((150, self.page.found), (120, lambda: self.page.asks(self.ready))):
                if not until(patience, lambda: gone() or ready()):
                    raise SystemExit(f"gave up waiting for the app to come back{self.page.last}")
            if not gone():
                return
            say("Android ended the app while it started, so it is opened again")
            self.front()
        raise SystemExit("Android ended the app each time it started")
    def again(self) -> None:
        adb("shell", "am", "force-stop", self.package)
        self.front()
        self.reconnect()
    def night(self, on: bool) -> None:
        adb("shell", "cmd", "uimode", "night", "yes" if on else "no")
        self.sees(f"matchMedia('(prefers-color-scheme: dark)').matches === {json.dumps(on)}", f"the page hearing night {on}")
    def share(self, words: str, subject: str = "") -> None:
        extras = ["--es", "android.intent.extra.TEXT", shlex.quote(words)]
        extras += ["--es", "android.intent.extra.SUBJECT", shlex.quote(subject)] if subject else []
        adb("shell", "am", "start", "-W", "-a", "android.intent.action.SEND", "-t", "text/plain", *extras, "-n", f"{self.package}/{ACTIVITY}")
        self.page.shows("[data-share-sheet]", "a share opening the share sheet", 30)
        self.keys_down("when a share opens its sheet")
    def linked(self, link: str, shown: str, what: str) -> bool:
        said = adb("shell", "am", "start", "-W", "-a", "android.intent.action.VIEW", "-d", shlex.quote(link))
        if "Error" in said or f"{self.package}/" not in said:
            self.wrong(f"Android handed {link} to no app of ours: {said.strip()[-300:]}")
            return False
        return self.sees(shown, f"{link} opening {what}", 60)
    def drawn(self, name: str) -> list[dict[str, str]]:
        dumped = lambda: (said := adb("exec-out", "uiautomator", "dump", "/dev/tty", check=False)) and "<node" in said and said
        said = until(20, dumped, 2)
        if not said:
            self.wrong(f"{name}: the phone would not describe its screen")
            return []
        (self.shots / f"{name}.xml").write_text(said, encoding="utf-8")
        return [dict(one.attrib) for one in ElementTree.fromstring(said[said.index("<") : said.rindex(">") + 1]).iter("node")]
    def pressed_on_screen(self, name: str, match: Callable[[dict[str, str]], bool]) -> bool:
        for _ in range(2):
            found = next((one for one in self.drawn(name) if match(one)), None)
            if found is not None:
                adb("shell", "input", "tap", *centre(found))
                time.sleep(2)
                return True
            if keys_top() is not None:
                self.back()
                time.sleep(2)
        return False
    def saves_out(self, what: str, shot: str, named: str, holds: str) -> str:
        if not until(20, lambda: on_top("documentsui"), 1):
            self.wrong(f"{what} opened no system file screen")
            return ""
        time.sleep(2)
        if not self.pressed_on_screen(shot, lambda one: one.get("text", "").lower() == "save" and one.get("enabled") == "true"):
            self.wrong(f"the screen to save {what} offers no Save")
            self.back()
            return ""
        def saved() -> str:
            for one in adb("shell", "ls", DOWNLOADS, check=False).splitlines():
                if re.fullmatch(named, one.strip()) and holds in adb("shell", "cat", shlex.quote(f"{DOWNLOADS}/{one.strip()}"), check=False):
                    return one.strip()
            return ""
        found = str(until(40, saved, 1))
        self.check(found, f"{what} left no file in Download that holds {holds!r}")
        self.returned(f"saving {what}")
        return found
    def swipes_back(self, gone: str, what: str) -> None:
        said = self.page.evaluate(
            "(() => { const box = [...document.querySelectorAll('[data-push-over] [data-phone-header]')].at(-1)?.getBoundingClientRect();"
            " return box ? [innerWidth * 0.3, innerWidth * 0.95, box.top + box.height / 2].map((one) => String(Math.round(one * devicePixelRatio))) : null })()"
        )
        if not said:
            raise SystemExit(f"{what}: no pushed page to swipe")
        adb("shell", "input", "swipe", said[0], said[2], said[1], said[2], "260")
        self.page.wait_for(f"!{there(gone)}", what)
    def steps_out(self, kept: Callable[[], Any]) -> None:
        pid = adb("shell", "pidof", self.package, check=False).strip()
        for _ in range(8):
            self.back()
            time.sleep(2)
            if not self.resumed():
                break
        else:
            self.wrong("Back never leaves the app")
            return
        self.check(adb("shell", "pidof", self.package, check=False).strip() == pid, "Back on the first screen ended the app")
        before = kept()
        self.front()
        self.still("the first screen", "Back out of the app and in again", before, kept)
    def outlives_its_page(self) -> None:
        own, drawing = adb("shell", "pidof", self.package, check=False).split(), self.drawing()
        if not own or not drawing:
            raise SystemExit("there was no app or no render process of its page to kill")
        adb("shell", "kill", "-9", *drawing)
        time.sleep(5)
        if adb("shell", "pidof", self.package, check=False).split() != own:
            raise SystemExit("the app ended when the render process of its page was killed")
        self.check(self.resumed(), "the app left the front when the render process of its page was killed")
        self.reconnect()
    def turn(self, rotation: str) -> None:
        adb("shell", "settings", "put", "system", "accelerometer_rotation", "0")
        adb("shell", "settings", "put", "system", "user_rotation", rotation)
    def settles(self, fits: str, what: str, rotation: str) -> None:
        def turned() -> bool:
            self.turn(rotation)
            return self.lives() and bool(self.page.evaluate(fits))
        if not until(40, turned, 1):
            self.wrong(f"{what}: the page is {self.page.evaluate('[innerWidth, innerHeight]')}")
        time.sleep(2)
    def still(self, name: str, what: str, before: Any, kept: Callable[[], Any]) -> None:
        if not self.lives():
            self.wrong(f"{name}: {what} started the page again")
            self.reconnect()
        self.check(until(10, lambda: kept() == before), f"{name}: {what} lost state: {before!r} became {kept()!r}")
    def shaped(self, name: str, kept: Callable[[], Any], again: Callable[[], None]) -> None:
        again()
        before, normal = kept(), json.loads(self.page.evaluate(PROBE))["text"]
        try:
            adb("shell", "settings", "put", "system", "font_scale", "2.0")
            time.sleep(8)
            self.still(name, "a larger system font", before, kept)
            self.gates["textScaleFollowed"] = float(self.look(name, "large text")["text"] >= normal * 1.5)
            self.shot(f"{name}-large-text")
        finally:
            adb("shell", "settings", "put", "system", "font_scale", "1.0")
            time.sleep(8)
        if not self.lives():
            self.reconnect()
            again()
            before = kept()
        def each(shape: str) -> None:
            self.still(name, f"turning to {shape}", before, kept)
            self.look(name, shape)
            self.shot(f"{name}-{shape}")
        self.in_shapes(name, {one: SHAPES[one] for one in ("phone-across", "tablet-upright")}, each)
        self.still(name, "turning back", before, kept)
    def in_shapes(self, name: str, shapes: dict[str, tuple[str, str, str]], each: Callable[[str], None]) -> None:
        try:
            for shape, (size, density, rotation) in shapes.items():
                adb("shell", "wm", "density", density)
                time.sleep(2)
                adb("shell", "wm", "size", size)
                wide, tall = (int(one) * 160 // int(density) for one in size.split("x")[:: -1 if rotation == "1" else 1])
                fits = f"Math.abs(innerWidth - {wide}) < 3 && Math.abs(innerHeight - {tall}) < 3"
                self.settles(fits, f"{name}, {shape}, {wide} by {tall}", rotation)
                each(shape)
        finally:
            self.turn("0")
            adb("shell", "wm", "density", "reset")
            time.sleep(2)
            adb("shell", "wm", "size", "reset")
            time.sleep(6)
    def above_keys(self, name: str, field: str, others: list[str], whole: bool = False) -> float:
        page = self.page
        page.evaluate(f"document.querySelector({json.dumps(field)})?.focus()")
        if keys_come(8) is None:
            page.press(field)
            if keys_come(15) is None:
                raise SystemExit(f"{name}: the keyboard never came up")
        def met() -> tuple[bool, float, float]:
            hears, starts = page.evaluate(f"[innerHeight - {KEYBOARD}, {keys_top() or 0} / devicePixelRatio]")
            return abs(hears - starts) <= 2, hears, starts
        until(5, lambda: met()[0])
        same, hears, edge = met()
        self.check(same, f"{name}: the page takes the keyboard to start at {hears:.0f}, and it starts at {edge:.0f}")
        self.shot(name)
        for selector in [field, *others]:
            told = page.evaluate(f"{HIDDEN}({json.dumps(selector)}, {edge}, {json.dumps(whole)})")
            self.check(not told, f"{name}: {told}")
        return edge
    def in_every_shape(self, name: str, field: str, others: list[str], every: bool = False, tight: bool = False) -> None:
        def each(shape: str) -> None:
            edge = self.above_keys(f"{name}-{shape}", field, others if tight or shape != "phone-across" else [], whole=True)
            for told in self.page.evaluate(f"{FIELDS}({edge})") if every else []:
                self.wrong(f"{name}-{shape}: {told}")
        self.in_shapes(name, SHAPES, each)
    def keys_down(self, name: str) -> None:
        if self.page.evaluate("document.activeElement?.matches('input, textarea, [contenteditable=true]')"):
            keys_come(8)
        self.page.evaluate("document.activeElement?.blur()")
        if not keys_gone(8):
            self.back()
            if not keys_gone(15):
                raise SystemExit(f"{name}: the keyboard would not go down")
        self.sees(f"{KEYBOARD} === 0", f"{name}: the page hearing the keyboard went", 15)
    def types(self, words: str, into: str, what: str) -> None:
        page = self.page
        page.shows(into, what)
        typing = page.evaluate(f"document.activeElement === document.querySelector({json.dumps(into)})")
        if not typing or keys_come(8) is None:
            page.press(into)
        if keys_come(15) is None:
            raise SystemExit(f"{what}: the keyboard never came up")
        adb("shell", "input", "text", words.replace(" ", "%s"))
        page.wait_for(f"((one) => (one?.value ?? one?.textContent)?.includes({json.dumps(words)}))(document.querySelector({json.dumps(into)}))", what, 30)
    def signs_in(self, worker: harness.Worker, email: str, others: list[str], turned: bool = False) -> None:
        field, digit = "input[type=email]", ".digits input"
        self.page.shows(field, "the field for the email")
        if turned:
            self.in_every_shape("email", field, others, tight=True)
        already = len(worker.written())
        self.types(email, field, "the email typed")
        self.above_keys("email", field, others)
        self.look("sign in")
        adb("shell", "input", "keyevent", "66")
        code = worker.waits_for_mail(email, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
        self.page.shows(digit, "the code boxes")
        if turned:
            self.in_every_shape("code", digit, [])
        self.above_keys("code", digit, [])
        adb("shell", "input", "text", code)
        self.page.wait_for("window.ordenApp.account.signedIn", "the session", 90)
        self.shot("signed-in")
    def follows_look(self, token: str, open_within: float = 75, unpicked: bool = False) -> None:
        page = self.page
        asked = lambda: harness.request("/v1/settings", token).get("settings", {}).get("look") or {}
        if unpicked:
            self.check(not asked(), "the account holds a look before one was picked")
            page.press("[data-phone-you]")
            for at, scheme in ((3, "dark"), (1, "system")):
                button = f"[data-phone-you-page] [aria-label=Mode] button:nth-of-type({at})"
                page.shows(button, "the appearance choices in Settings")
                page.press(button)
                self.check(until(30, lambda scheme=scheme: asked().get("scheme") == scheme, 2), f"the account never got the {scheme} mode picked")
            self.back()
            page.leaves("[data-phone-you-page]", "Back closing Settings")
        held, before = asked(), page.evaluate(WORN)
        if not held:
            self.wrong("the account holds no look to follow")
            return
        def given(scheme: str, accent: str) -> None:
            values = held.get("values", {})
            look = {**held, "scheme": scheme, "values": {**values, "*": {**values.get("*", {}), "accent": accent}}}
            harness.request("/v1/settings", token, {"look": look}, "PATCH")
        def worn(scheme: str, accent: str, color: str, what: str, patience: float) -> None:
            drawn = json.dumps([scheme, color], separators=(",", ":"))
            self.sees(f"{WORN} === {json.dumps(drawn)}", what, patience)
            now = asked()
            kept = (now.get("scheme"), now.get("values", {}).get("*", {}).get("accent"))
            self.check(kept == (scheme, accent), f"{what}: the app sent the account another look, {kept}")
        given("dark", "pink")
        worn("dark", "pink", "#e56ba8", "a look changed elsewhere, worn with the app open", open_within)
        self.look("a look followed")
        self.home()
        given("light", "teal")
        self.front()
        worn("light", "teal", "#0d7d73", "a look changed in the background, worn once back", 15)
        self.home()
        harness.request("/v1/settings", token, {"look": held}, "PATCH")
        self.front()
        self.sees(f"{WORN} === {json.dumps(before)}", "the account's own look worn again", 15)
    def flung(self, name: str) -> None:
        across, down = screen()
        within, longest = [], []
        def fling(start: int, end: int) -> None:
            for _ in range(3):
                adb("shell", "input", "swipe", str(across // 2), str(start), str(across // 2), str(end), "120")
                time.sleep(0.6)
        for turn in range(FLINGS):
            adb("shell", "dumpsys", "gfxinfo", self.package, "reset", check=False)
            fling(down * 3 // 4, down // 4)
            stats = adb("shell", "dumpsys", "gfxinfo", self.package, "framestats", check=False)
            (self.shots / f"frames-{turn + 1}.txt").write_text(stats, encoding="utf-8")
            fling(down // 4, down * 3 // 4)
            if drawn := frames(stats):
                within.append(100 * sum(1 for one in drawn if one[1]) / len(drawn))
                longest.append(max(one[0] for one in drawn))
        if len(within) < 3:
            raise SystemExit(f"{name}: the phone drew no frames to measure")
        self.gates["framesInTime"] = round(ranked(within, 50), 1)
        self.gates["flingsWithLongFrame"] = float(sum(1 for one in longest if one > 700))
    def starts(self) -> None:
        def warm() -> str:
            self.home()
            until(10, lambda: not self.resumed())
            said = self.front()
            return said if "TotalTime" in said else ""
        self.gates["warmP95"] = ranked([launched(until(60, warm) or "the app never left the front") for _ in range(STARTS)], 95)
        self.again()
    def drawing(self) -> list[str]:
        listed = adb("shell", "ps", "-A", "-o", "PID,NAME", check=False).splitlines()
        return [one.split()[0] for one in listed if "sandboxed_process" in one]
    def weighs(self, weight: Callable[[list[str]], float]) -> float:
        held = []
        for _ in range(ROUNDS):
            for _ in range(3):
                self.page.send("HeapProfiler.collectGarbage")
            own = adb("shell", "pidof", self.package, check=False).split()
            for pid in own:
                adb("shell", "run-as", self.package, "kill", "-10", pid, check=False)
            time.sleep(4)
            both = weight(own), weight(self.drawing())
            if min(both) <= 0:
                raise SystemExit("the phone would not say how much memory the app and its page hold")
            held.append(sum(both))
        say(f"{weight.__name__} weighed {ROUNDS} times: {held} MB")
        return ranked(held, 50)
    def memory(self, cycle: Callable[[], None]) -> None:
        self.gates["memoryPss"] = round(self.weighs(pss), 0)
        for _ in range(WARM):
            cycle()
        before = self.weighs(private)
        for _ in range(OPENS):
            cycle()
        time.sleep(10)
        self.gates["memoryGrowth"] = round(max(0.0, self.weighs(private) - before), 0)
    def background(self, requests: Callable[[], int]) -> None:
        uid = re.search(r"userId=(\d+)", adb("shell", "dumpsys", "package", self.package))
        self.home()
        time.sleep(AWAY)
        watched = [*adb("shell", "pidof", self.package).split(), *self.drawing()]
        asked, began = requests(), sum(ticks(one) for one in watched)
        time.sleep(WATCHED)
        self.gates["backgroundRequests"] = float(requests() - asked)
        self.gates["backgroundCpu"] = round((sum(ticks(one) for one in watched) - began) / WATCHED, 2)
        awake = held_awake(adb("shell", "dumpsys", "power"), self.package, uid.group(1) if uid else "none")
        self.gates["backgroundWakeLocks"] = float(len(awake))
        say(f"in the background: {requests() - asked} requests, wake locks {awake}")
        self.front()
    def released(self) -> None:
        apk = Path(os.environ.get(f"ORDEN_{self.app.upper()}_RELEASE_APK", harness.ROOT / "out" / f"{self.app}-release.apk"))
        if not apk.is_file():
            say(f"no release APK at {apk}: the cold start of a release build is not measured")
            return
        def fresh_log() -> None:
            self.logs.append(adb("logcat", "-d", check=False))
            adb("logcat", "-c")
        fresh_log()
        adb("uninstall", self.package, check=False)
        adb("install", str(apk))
        for _ in range(3):
            self.front()
            time.sleep(20)
        shown, drawn = [], []
        for turn in range(STARTS):
            adb("shell", "am", "force-stop", self.package)
            fresh_log()
            time.sleep(1)
            shown.append(launched(self.front()))
            took = until(60, lambda: fully_drawn(adb("logcat", "-d", "-s", "ActivityTaskManager:I", check=False), self.package), 1)
            if not took:
                raise SystemExit(f"cold start {turn + 1} of the release build never said it was fully drawn")
            drawn.append(took[0])
        over = [late / early for late, early in zip(drawn, shown, strict=True)]
        self.gates["coldStartOverShownP50"] = round(ranked(over, 50), 2)
        self.notes["coldStartOverShownP95"] = round(ranked(over, 95), 2)
        self.notes["coldStartP50"] = ranked(drawn, 50)
        self.notes["coldStartP95"] = ranked(drawn, 95)
    def missing(self) -> str:
        if not shutil.which("adb") or adb("get-state", check=False).strip() != "device":
            return "no Android device or emulator answers adb; phone drives run in .github/workflows/phone.yml, dispatched with app=<app>"
        if not self.apk.is_file():
            return f"no debug APK of {self.app} at {self.apk} (ORDEN_{self.app.upper()}_APK)"
        return ""
    def installed(self) -> None:
        if "already running as root" not in adb("root", check=False):
            time.sleep(4)
            adb("wait-for-device", check=False)
        lead(PORT)
        adb("logcat", "-G", "8M", check=False)
        settled = lambda: "Process com.google.android.gms.persistent (pid" in adb("logcat", "-b", "system", "-d", check=False)
        if adb("shell", "pm", "list", "packages", "com.google.android.gms", check=False).strip() and not until(240, settled, 3):
            say("Google Play services did not start again after the phone started")
        adb("logcat", "-c")
        adb("shell", "settings", "put", "global", "hide_error_dialogs", "1")
        adb("shell", "settings", "put", "secure", "show_ime_with_hard_keyboard", "1")
        adb("shell", "am", "broadcast", "-a", "android.intent.action.CLOSE_SYSTEM_DIALOGS", check=False)
        adb("install", "-r", str(self.apk))
        adb("shell", "pm", "grant", self.package, "android.permission.POST_NOTIFICATIONS", check=False)
        self.front()
        self.reconnect()
        adb("shell", "cmd", "overlay", "enable-exclusive", "--category", "com.android.internal.systemui.navbar.threebutton")
        self.page.wait_for(f"{BAR} === 48", "the page hearing the navigation bar", 20)
    def run(self, steps: Callable[[harness.Worker], None], seed: Callable[[harness.Worker], None], passed: str) -> int:
        if why := self.missing():
            say(f"SKIPPED: {why}")
            return 0
        harness.worker_port = lambda: PORT
        worker = harness.Worker(self.drive)
        self.asked = lambda: worker.log.read_text(encoding="utf-8", errors="replace").count("[worker:info]")
        self.shots.mkdir(parents=True, exist_ok=True)
        try:
            worker.start()
            seed(worker)
            self.installed()
            steps(worker)
        except (SystemExit, Exception) as gave:
            self.wrong(f"{type(gave).__name__}: {gave}")
            self.shot("gave-up")
        finally:
            log = "".join([*self.logs, adb("logcat", "-d", check=False)])
            (self.shots / "logcat.log").write_text(log, encoding="utf-8", errors="replace")
            for one in crashes(log, self.package):
                self.wrong(one)
            for name, held in (("gates", self.gates), ("measured", self.notes)):
                (self.shots / f"{name}.json").write_text(json.dumps(held, indent=2), encoding="utf-8")
            say(f"gates: {json.dumps(self.gates)}; also measured: {json.dumps(self.notes)}")
            worker.close()
        return self.drive.verdict(passed)
def centre(node: dict[str, str]) -> tuple[str, str]:
    left, top, right, bottom = (int(one) for one in re.findall(r"\d+", node.get("bounds", "")))
    return str((left + right) // 2), str((top + bottom) // 2)
def exactness(
    phone: Mapping[str, str], server: Mapping[str, str], typed: Mapping[str, str], retired: set[str]
) -> dict[str, list[str]]:
    lost, doubled = [], []
    for side, files in {"the phone": phone, "the server": server}.items():
        held = [marker for text in files.values() for marker in re.findall(r"mk\d+z", text)]
        lost += [f"{one}, typed into {note}, is not on {side}" for one, note in typed.items() if one not in held and note not in retired]
        doubled += [f"{one} is more than once on {side}" for one in sorted(set(held)) if held.count(one) > 1]
    differing = [f"{path} differs between the phone and the server" for path in sorted({*phone, *server}) if phone.get(path) != server.get(path)]
    return {"lost": lost, "doubled": doubled, "differing": differing}
class Gap:
    def __init__(self, to: int) -> None:
        self.to, self.down, self.cuts, self.turn = to, False, 0, 0
        self.held: set[socket.socket] = set()
        self.lock = threading.Lock()
        self.listener = socket.create_server(("127.0.0.1", 0))
        self.port = self.listener.getsockname()[1]
        threading.Thread(target=self.accept, daemon=True).start()
    def accept(self) -> None:
        with contextlib.suppress(OSError):
            while True:
                near, _ = self.listener.accept()
                try:
                    if self.down:
                        raise OSError("cut")
                    far = socket.create_connection(("127.0.0.1", self.to), timeout=10)
                except OSError:
                    near.close()
                    continue
                far.settimeout(None)
                with self.lock:
                    self.held |= {near, far}
                for one, other in ((near, far), (far, near)):
                    threading.Thread(target=self.pump, args=(one, other), daemon=True).start()
    def pump(self, one: socket.socket, other: socket.socket) -> None:
        try:
            while chunk := one.recv(65536):
                other.sendall(chunk)
            other.shutdown(socket.SHUT_WR)
        except OSError:
            self.drop([one, other])
    def drop(self, sockets: list[socket.socket]) -> None:
        for one in sockets:
            with self.lock:
                self.held.discard(one)
            with contextlib.suppress(OSError):
                one.shutdown(socket.SHUT_RDWR)
            one.close()
    def cut(self, turn: int | None = None) -> None:
        with self.lock:
            if turn not in (None, self.turn):
                return
            self.down = True
            self.cuts += 1
            held = list(self.held)
        self.drop(held)
    def cut_soon(self, after: float) -> None:
        threading.Timer(after, self.cut, (self.turn,)).start()
    def mend(self) -> None:
        with self.lock:
            self.turn += 1
            self.down = False
    def close(self) -> None:
        self.listener.close()
        self.cut()
