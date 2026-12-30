from __future__ import annotations
import collections
import contextlib
import errno
import faulthandler
import functools
import hashlib
import http.server
import inspect
import json
import os
import random
import re
import shutil
import signal
import socket
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import traceback
import urllib.error
import urllib.parse
import urllib.request
from collections.abc import Callable, Iterator, Mapping, Sequence
from datetime import date, timedelta
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[3]
sys.path.append(str(ROOT / "scripts"))
import fresh_app, tab_press  # noqa: E401, E402
APP = ROOT / "apps" / "desktop"
DIST = APP / os.environ.get("ORDEN_DIST", "dist")
OWN_BUILD = "ORDEN_DIST" not in os.environ
WORKER_DIST = APP / os.environ.get("ORDEN_WORKER_DIST", "dist-worker")
SERVICE = ROOT / "services" / "sync"
UNRELEASED = json.loads((APP / "src-tauri" / "tauri.conf.json").read_text("utf-8"))["version"]
MACHINE = ROOT / "services" / "machine"
MACHINE_BUNDLE = MACHINE / "dist" / "machine.bin"
SHOTS = HERE / "shots"
POINTED = ".orden-build"
SEED_PATH = "/seed.html"
SEED_PAGE = "<!doctype html><title>seed</title><p>seeding"
BUILT_IN = (
    "try { if (localStorage.getItem('orden:theme') === null) {"
    " localStorage.setItem('orden:theme', 'default') }"
    " if (localStorage.getItem('orden:setup') === null) localStorage.setItem('orden:setup', '\"done\"');"
    " if (localStorage.getItem('orden:crash-reports-told') === null) {"
    " localStorage.setItem('orden:crash-reports-told', 'true'); localStorage.setItem('orden:crash-reports', 'false') } }"
    " catch {}"
)
PATIENCE = 30
HOUR = time.gmtime().tm_hour
AFTERNOON = f"Etc/GMT{HOUR - 14:+d}" if HOUR != 14 else "Etc/GMT"
def day(ahead: int) -> str:
    return (date.today() + timedelta(days=ahead)).isoformat()
HARMLESS = (
    "ResizeObserver loop completed with undelivered notifications.",
    "ResizeObserver loop limit exceeded",
)
def harmless(error: Any, origin: str | None = None) -> bool:
    said = str(getattr(error, "message", None) or error).strip()
    return said.startswith(HARMLESS)
MOD = "Meta" if sys.platform == "darwin" else "Control"
WORKER_PATIENCE = 90
BUILD_PATIENCE = 600
ROLLED_OUT = "update sync_rollout set value = 'new' where key = 'mode'; pragma wal_checkpoint(truncate);"
STALE_BUILD = 6 * 60 * 60
TEARDOWN = 90
NEEDS = {
    "native": "a native probe build (Windows, ORDEN_PROBE_EXE and ORDEN_PROBE_IDENTIFIER)",
    "chromium": "Chromium's own DevTools, flags or routing, which WebKit does not have",
    "tab-stops": "Tab stopping at buttons, which a Mac leaves to Keyboard navigation, off on a runner",
}
RELEASE_IDENTIFIER = "so.orden.Orden"
LAUNCHED = "orden: launch order finished"
CHATS_ON = (
    "window.__ordenChatsEverywhere = true"
)
SIGNED_IN = (
    "() => { const account = window.ordenApp.account;"
    " account.user = { id: 'u1', email: 'wren@example.com', name: 'Wren' };"
    " account.token = 'drive' }"
)
EXPERIMENTAL_SWITCH = '[role=switch][aria-label="Databases"]'
EXPERIMENTAL_TAKEN = "() => JSON.parse(localStorage.getItem('orden:hidden-kinds') || '[]').includes('experimental')"
def experimental_on(page: Any) -> None:
    page.evaluate("() => window.ordenApp.settings.show('experimental')")
    knob = page.locator(EXPERIMENTAL_SWITCH)
    knob.wait_for(state="visible", timeout=15_000)
    if page.evaluate(EXPERIMENTAL_TAKEN):
        return
    knob.click()
    page.locator("[role=dialog].sheet .row button.orden-button:not(.is-quiet)", has_text="Turn on").click()
    page.wait_for_function(
        f"document.querySelector('{EXPERIMENTAL_SWITCH}')?.getAttribute('aria-checked') === 'true'",
        timeout=15_000,
    )
    knob.click()
    page.wait_for_function(
        f"document.querySelector('{EXPERIMENTAL_SWITCH}')?.getAttribute('aria-checked') === 'false'",
        timeout=15_000,
    )
DATES_FIT = """(scope) => {
  const root = document.querySelector(scope)
  if (!root) return [`nothing matches ${scope}`]
  const edge = root.getBoundingClientRect()
  const named = (one) => one.getAttribute('aria-label') || one.querySelector('input')?.getAttribute('aria-label') || one.textContent.trim()
  const fields = [...root.querySelectorAll('.orden-field.is-value:not(textarea)')].filter((one) => one.getClientRects().length)
  const tall = fields.map((one) => [named(one), Math.round(one.getBoundingClientRect().height * 2) / 2])
  const token = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--touch-target'))
  const told = []
  if (new Set(tall.map(([, height]) => height)).size > 1) told.push(`fields of one form differ in height: ${JSON.stringify(tall)}`)
  if (document.querySelector('[data-touch]') && tall.some(([, height]) => height !== token)) told.push(`fields are not ${token} tall on touch: ${JSON.stringify(tall)}`)
  for (const input of root.querySelectorAll('.date input')) {
    if (input.scrollWidth > input.clientWidth) told.push(`"${input.value}" is cut short in ${input.getAttribute('aria-label')}: ${input.scrollWidth} in ${input.clientWidth}`)
  }
  fields.forEach((one, at) => {
    const box = one.getBoundingClientRect()
    if (box.left < edge.left - 0.5 || box.right > edge.right + 0.5) told.push(`${named(one)} leaves its form: ${box.left}..${box.right} in ${edge.left}..${edge.right}`)
    for (const other of fields.slice(at + 1)) {
      const near = other.getBoundingClientRect()
      if (Math.min(box.right, near.right) - Math.max(box.left, near.left) > 1 && Math.min(box.bottom, near.bottom) - Math.max(box.top, near.top) > 1) told.push(`${named(one)} lies on ${named(other)}`)
    }
  })
  return told
}"""
def dates_fit(page: Any, scope: str) -> list[str]:
    return page.evaluate(DATES_FIT, scope)
REFUSAL_SEEN = """(field) => {
  const told = field.closest('form').querySelector('[role=alert]')
  const frame = field.closest('.orden-field').getBoundingClientRect()
  const box = told.getBoundingClientRect()
  const corners = [[box.left + 8, box.top + 8], [box.right - 8, box.top + 8], [box.left + 8, box.bottom - 8], [box.right - 8, box.bottom - 8]]
  return [
    ...(corners.every(([x, y]) => told.contains(document.elementFromPoint(x, y))) ? [] : [`"${told.textContent}" is covered or cut off`]),
    ...(Math.abs(box.left - frame.left) + Math.abs(box.right - frame.right) < 1 ? [] : [`"${told.textContent}" is not as wide as its field`]),
  ]
}"""
def refused_todo(page: Any, field: str) -> list[str]:
    words = " ".join(["Call Ann", *(f"#label{n}" for n in range(21))])
    page.locator(field).fill(words)
    page.locator(field).press("Enter")
    page.wait_for_function("document.querySelector('form [role=alert]')?.closest('form').getAnimations({ subtree: true }).every((one) => one.playState !== 'running')")
    kept = page.locator(field).input_value()
    return [*page.locator(field).evaluate(REFUSAL_SEEN), *([] if kept == words else [f"a refused todo left {kept!r} in the field"])]
FLOATS_CLEAR = """async (end) => {
  const floats = [...document.querySelectorAll('[data-float]')].filter((one) => one.checkVisibility())
  if (!floats.length) return []
  const kept = []
  if (end) {
    for (const one of document.querySelectorAll('*')) {
      const { overflowY } = getComputedStyle(one)
      if (one.scrollHeight > one.clientHeight + 1 && (overflowY === 'auto' || overflowY === 'scroll')) {
        kept.push([one, one.scrollTop])
        one.scrollTop = one.scrollHeight
      }
    }
    await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))
  }
  const CONTROL = 'button, a[href], input:not([type=hidden]), select, textarea, summary, [contenteditable=true], [tabindex]:not([tabindex="-1"]), [role=button], [role=checkbox], [role=switch], [role=tab], [role=radio], [role=option], [role=menuitem], [role=link], [role=combobox]'
  const named = (one) => (one.getAttribute('aria-label') || one.textContent || one.getAttribute('placeholder') || one.tagName).trim().replace(/\\s+/g, ' ').slice(0, 32)
  const told = []
  for (const float of floats) {
    const over = float.getBoundingClientRect()
    for (const one of document.querySelectorAll(CONTROL)) {
      if (float.contains(one) || one.contains(float) || !one.checkVisibility()) continue
      const box = one.getBoundingClientRect()
      if (Math.min(box.right, over.right) - Math.max(box.left, over.left) < 1 || Math.min(box.bottom, over.bottom) - Math.max(box.top, over.top) < 1) continue
      let hidden = 0
      let seen = 0
      for (let x = 0.5; x < 8; x++) {
        for (let y = 0.5; y < 8; y++) {
          const stack = document.elementsFromPoint(box.left + (x * box.width) / 8, box.top + (y * box.height) / 8)
          if (!stack.length) continue
          if (!float.contains(stack[0])) seen += +one.contains(stack[0])
          else if (one.contains(stack.find((under) => !float.contains(under)) ?? null)) hidden++
        }
      }
      if (hidden && hidden * 4 >= hidden + seen) told.push(`${named(float)} covers ${named(one)}${end ? ' scrolled to the end' : ''}: ${Math.round((100 * hidden) / (hidden + seen))}% of it`)
    }
  }
  for (const [one, top] of kept) one.scrollTop = top
  return told
}"""
def floats_clear(page: Any, end: bool = False) -> list[str]:
    return page.evaluate(FLOATS_CLEAR, end)
def choose_kind(page: Any, kind: str) -> None:
    here = "[data-new-here]"
    page.locator(f"{here} [data-kind={kind}]").first.wait_for(state="attached")
    line = page.evaluate(
        f"() => document.querySelector('{here} [data-kind={kind}]')?.closest('[data-slot]')?.dataset.line ?? null"
    )
    page.locator(f"{here} [data-quarter={line}]").first.hover()
    page.wait_for_function(
        f"() => !!document.querySelector('{here} [data-slot][data-line={line}] .quarter.open')"
    )
    page.locator(f"{here} [data-kind={kind}]").first.click()
def say(words: str) -> None:
    print(f"  {words}", flush=True)
if os.environ.get("ORDEN_HANG_AFTER"):
    faulthandler.dump_traceback_later(float(os.environ["ORDEN_HANG_AFTER"]), exit=False)
for _stream in (sys.stdout, sys.stderr):
    with contextlib.suppress(AttributeError, ValueError):
        _stream.reconfigure(errors="backslashreplace")  # type: ignore[union-attr]
class Lost:
    def __init__(self, page: Any, pieces: Sequence[str]) -> None:
        self.context = page.context
        self.pieces = list(pieces)
        self.asked = 0
        for piece in self.pieces:
            self.context.route(piece, self.refuse)
    def refuse(self, route: Any) -> None:
        self.asked += 1
        route.abort("connectionreset")
    def found(self) -> None:
        for piece in self.pieces:
            self.context.unroute(piece, self.refuse)
def lose(page: Any, *pieces: str) -> Lost:
    return Lost(page, pieces)
LIVE_SOCKETS = re.compile(r"^wss?://([^/]+\.)?orden\.so/")
def off_the_live_server(context: Any) -> None:
    with_sockets = getattr(context, "route_web_socket", None)
    if with_sockets:
        with_sockets(LIVE_SOCKETS, lambda socket: socket.close(code=1006))
def said_broken(message: Any) -> None:
    said, name, rule = message.text.partition("invariant broken: ")
    if name and not said:
        fresh_app.BROKEN.add(rule)
STATE = """() => {
  const marks = performance.getEntriesByType('mark')
  const last = marks[marks.length - 1]
  const drawn = document.body ? document.body.querySelectorAll('*').length : 0
  const mark = last ? `"${last.name}" at ${(last.startTime / 1000).toFixed(1)} s` : 'none'
  return `${document.readyState}, ${document.visibilityState}, ${drawn} elements, open for ${(performance.now() / 1000).toFixed(1)} s, last mark ${mark}`
}"""
KEEPS_NOTHING = {"close", "cookies", "expect_console_message", "expect_event", "expect_page", "new_cdp_session", "new_page", "wait_for_event"}
def tells_its_changes(context: Any) -> None:
    context.changed = False
    def telling(change: Any) -> Any:
        def changes(*args: Any, **options: Any) -> Any:
            context.changed = True
            return change(*args, **options)
        return changes
    for held in (context, context.clock):
        for name in dir(type(held)):
            if name.startswith("_") or name in KEEPS_NOTHING or not inspect.isfunction(getattr(type(held), name)):
                continue
            setattr(held, name, telling(getattr(held, name)))
class Witness:
    def __init__(self, context: Any) -> None:
        self.homes: set[str] = set()
        self.forget()
        context.on("console", lambda one: self.hear(self.said, f"{one.type}: {one.text}"))
        context.on("weberror", lambda one: self.hear(self.said, f"uncaught: {one.error}"))
        context.on("request", self.asked)
        context.on("response", self.answered)
        context.on("requestfinished", lambda one: self.owed.pop(one, None))
        context.on("requestfailed", self.failed)
        context.on("page", self.opened)
        for page in context.pages:
            self.opened(page)
    def forget(self) -> None:
        self.began = time.monotonic()
        self.said: collections.deque[tuple[float, str]] = collections.deque(maxlen=50)
        self.lost: collections.deque[tuple[float, str]] = collections.deque(maxlen=50)
        self.owed: dict[Any, tuple[float, str]] = {}
    def asked(self, request: Any) -> None:
        self.owed[request] = (self.now(), "no answer")
        if request.is_navigation_request() and request.url.startswith("http"):
            self.homes.add("/".join(request.url.split("/")[:3]))
    def now(self) -> float:
        return time.monotonic() - self.began
    def hear(self, into: collections.deque[tuple[float, str]], words: str) -> None:
        into.append((self.now(), " / ".join(words.splitlines())[:600]))
    def opened(self, page: Any) -> None:
        page.on("crash", lambda _: self.hear(self.said, "the page crashed"))
    def answered(self, response: Any) -> None:
        if response.request in self.owed:
            self.owed[response.request] = (self.owed[response.request][0], f"{response.status} and no end")
        if response.status >= 400:
            self.hear(self.lost, f"{response.status}: {response.request.method} {response.url}")
    def failed(self, request: Any) -> None:
        self.owed.pop(request, None)
        self.hear(self.lost, f"failed, {request.failure}: {request.method} {request.url}")
    def lines(self) -> list[str]:
        now = self.now()
        lines = [f"{at:7.1f} s  {words}" for at, words in sorted([*self.said, *self.lost])]
        return lines + [f"{at:7.1f} s  {why} for {now - at:.1f} s: {one.method} {one.url[:300]}" for one, (at, why) in self.owed.items()]
def state_of(page: Any) -> str | None:
    try:
        return str(page.wait_for_function(STATE, timeout=5000, polling=50).json_value())
    except Exception:
        return None
def answering(browser: Any) -> Any:
    made_context = browser.new_context
    made_page = browser.new_page
    def answered(context: Any, first_look: bool) -> None:
        off_the_live_server(context)
        context.on("console", said_broken)
        context.witness = Witness(context)
        if not first_look:
            context.add_init_script(BUILT_IN)
    def new_context(*args: Any, first_look: bool = False, **options: Any) -> Any:
        context = made_context(*args, **options)
        answered(context, first_look)
        return context
    def new_page(*args: Any, first_look: bool = False, **options: Any) -> Any:
        page = made_page(*args, **options)
        answered(page.context, first_look)
        return page
    browser.new_context = new_context
    browser.new_page = new_page
    return browser
def _hear_no_harmless() -> None:
    from playwright.sync_api import Page
    listen = Page.on
    def on(self: Any, event: str, handler: Any) -> Any:
        if event == "pageerror":
            heard = handler
            page = self
            def handler(error: Any) -> Any:
                return None if harmless(error, page.url) else heard(error)
        return listen(self, event, handler)
    Page.on = on  # type: ignore[method-assign]
_hear_no_harmless()
NAMED_SCHEME = re.compile(r"(?:^|[-_.])(dark|light)(?=[-_.]|$)")
def drawn_scheme(page: Any) -> str:
    try:
        return str(
            page.evaluate(
                "() => document.documentElement.dataset.theme"
                " || getComputedStyle(document.documentElement).colorScheme || ''"
            )
        )
    except Exception:
        return ""
def covered_in(page: Any) -> list[str]:
    try:
        return list(page.evaluate(FLOATS_CLEAR, False))
    except Exception:
        return []
def scheme_mismatch(path: Any, drawn: str) -> str:
    named = set(NAMED_SCHEME.findall(Path(str(path)).stem.lower())) if path else set()
    if len(named) != 1:
        return ""
    wanted = named.pop()
    other = "light" if wanted == "dark" else "dark"
    if wanted in drawn.split() or other not in drawn.split():
        return ""
    return (
        f"{Path(str(path)).name} is named {wanted} but the page draws {other}: an explicit scheme syncs to the"
        " account's other sessions, so give each context its color_scheme and set the scheme to system"
    )
def _shots_show_their_scheme() -> None:
    import playwright.sync_api as api
    for kind, page_of in (("Page", lambda one: one), ("Locator", lambda one: one.page)):
        cls = getattr(api, kind, None)
        shoot = getattr(cls, "screenshot", None)
        if shoot is None:
            continue
        def screenshot(self: Any, *args: Any, _shoot: Any = shoot, _page_of: Any = page_of, **options: Any) -> Any:
            wrong = scheme_mismatch(options.get("path"), drawn_scheme(_page_of(self)))
            if wrong:
                raise SystemExit(wrong)
            covered = covered_in(_page_of(self))
            if covered:
                raise SystemExit(f"{Path(str(options.get('path'))).name}: {'; '.join(covered)}")
            return _shoot(self, *args, **options)
        cls.screenshot = screenshot
_shots_show_their_scheme()
def tool(package: Path, name: str) -> list[str]:
    shim = package / "node_modules" / ".bin" / (f"{name}.cmd" if os.name == "nt" else name)
    if shim.exists():
        return [str(shim)]
    return [shutil.which("npx") or "npx", name]
def build(into: Path = DIST, served_by_worker: bool = False) -> None:
    kind = "worker" if served_by_worker else "plain"
    if os.environ.get("ORDEN_SKIP_BUILD") and built(into, kind):
        say(f"reusing the build in {into.name}")
        if served_by_worker:
            machine_bundle(fresh=False)
        return
    say(f"building the web app into {into.name}")
    started = time.monotonic()
    fresh = build_aside(into)
    environment = {**os.environ}
    environment.pop("NODE_ENV", None)
    if served_by_worker:
        environment["VITE_ORDEN_API"] = ""
    else:
        environment.pop("VITE_ORDEN_API", None)
    done = subprocess.run(
        [*tool(APP, "vite"), "build", "--mode", "drive", "--outDir", str(fresh), "--emptyOutDir"],
        cwd=APP,
        env=environment,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=BUILD_PATIENCE,
        check=False,
    )
    if done.returncode != 0:
        shutil.rmtree(fresh, ignore_errors=True)
        raise SystemExit(f"the build failed:\n{done.stdout}\n{done.stderr}")
    (fresh / POINTED).write_text(kind, encoding="utf-8")
    (fresh / SEED_PATH.lstrip("/")).write_text(SEED_PAGE, encoding="utf-8")
    settle_build(fresh, into)
    say(f"built in {time.monotonic() - started:.0f}s")
    if served_by_worker:
        machine_bundle(fresh=True)
def build_aside(into: Path) -> Path:
    return Path(tempfile.mkdtemp(prefix=f"orden-{into.name}-"))
def settle_build(fresh: Path, into: Path) -> None:
    files = sorted(
        (one for one in fresh.rglob("*") if one.is_file()),
        key=lambda one: one.relative_to(fresh).parts[0] != "assets",
    )
    stale = time.time() - STALE_BUILD
    kept = into / "assets"
    for old in kept.iterdir() if kept.is_dir() else []:
        if old.is_file() and old.stat().st_mtime < stale and not (fresh / "assets" / old.name).exists():
            old.unlink(missing_ok=True)
    for one in files:
        target = into / one.relative_to(fresh)
        target.parent.mkdir(parents=True, exist_ok=True)
        landing = target.with_name(f"{target.name}.{os.getpid()}")
        shutil.copyfile(one, landing)
        os.replace(landing, target)
    shutil.rmtree(fresh, ignore_errors=True)
def machine_bundle(fresh: bool) -> None:
    if not fresh and MACHINE_BUNDLE.exists():
        return
    say("building the online machine's bundle the Worker carries")
    done = subprocess.run(
        [shutil.which("node") or "node", "build.ts"],
        cwd=MACHINE,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        timeout=BUILD_PATIENCE,
        check=False,
    )
    if done.returncode != 0:
        raise SystemExit(f"the machine's bundle failed:\n{done.stdout}\n{done.stderr}")
def open_imported(page: Any, patience: float = 60) -> None:
    done = page.locator(".import .actions").get_by_role("button", name="Open", exact=True)
    done.wait_for(state="visible", timeout=patience * 1000)
    done.click()
    done.wait_for(state="detached", timeout=patience * 1000)
def built(into: Path, kind: str) -> bool:
    if not (into / "index.html").exists():
        return False
    pointed = into / POINTED
    said = pointed.read_text(encoding="utf-8").strip() if pointed.exists() else "plain"
    return said == kind
TYPES = {
    ".html": "text/html; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".mjs": "text/javascript; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".json": "application/json",
    ".map": "application/json",
    ".webmanifest": "application/manifest+json",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".ico": "image/x-icon",
    ".wasm": "application/wasm",
    ".woff2": "font/woff2",
    ".woff": "font/woff",
    ".ttf": "font/ttf",
    ".txt": "text/plain; charset=utf-8",
    ".md": "text/markdown; charset=utf-8",
    ".pdf": "application/pdf",
    "": "application/octet-stream",
}
STAMP = "Mon, 01 Jan 2024 00:00:00 GMT"
Answer = Callable[["Files"], bool]
class Files(http.server.SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = TYPES
    timeout = 10
    disable_nagle_algorithm = True
    folder = str(DIST)
    answer: Answer | None = None
    extra: Mapping[str, str] = {}
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=self.folder, **kwargs)
    def log_message(self, format: str, *args: object) -> None:  # noqa: A002
        return
    def tally(self) -> dict[str, int]:
        return self.server.tally  # type: ignore[attr-defined, no-any-return]
    def do_GET(self) -> None:  # noqa: N802 - the name http.server wants
        if self.answer is not None and self.answer(self):
            return
        if self.path == SEED_PATH and not (Path(self.folder) / SEED_PATH.lstrip("/")).exists():
            self.reply(SEED_PAGE)
            return
        super().do_GET()
    def do_HEAD(self) -> None:  # noqa: N802
        if self.answer is not None and self.answer(self):
            return
        super().do_HEAD()
    def send_response(self, code: int, message: str | None = None) -> None:
        held = self.tally()
        held["asked"] += 1
        if code == 200:
            held["sent"] += 1
        elif code == 304:
            held["again"] += 1
        super().send_response(code, message)
    def send_header(self, keyword: str, value: str) -> None:
        if keyword == "Last-Modified":
            value = STAMP
        if keyword == "Content-Length":
            self.tally()["bytes"] += int(value)
        super().send_header(keyword, value)
    def end_headers(self) -> None:
        said = b"".join(getattr(self, "_headers_buffer", [])).lower()
        if b"cache-control:" not in said:
            name = self.path.split("?", 1)[0]
            forever = name.startswith("/assets/") and "." in name.rsplit("/", 1)[-1]
            super().send_header(
                "Cache-Control", "public, max-age=31536000, immutable" if forever else "no-cache"
            )
        for keyword, value in self.extra.items():
            super().send_header(keyword, value)
        super().end_headers()
    def reply(self, body: bytes | str, kind: str = "text/html; charset=utf-8", code: int = 200) -> bool:
        data = body.encode("utf-8") if isinstance(body, str) else body
        self.send_response(code)
        self.send_header("Content-Type", kind)
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        if self.command != "HEAD":
            self.wfile.write(data)
        return True
class _Loopback(http.server.ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = False
    request_queue_size = 256
    def handle_error(self, request: Any, client_address: Any) -> None:
        if isinstance(sys.exc_info()[1], (ConnectionError, TimeoutError)):
            return
        super().handle_error(request, client_address)
class _Loopback6(_Loopback):
    address_family = socket.AF_INET6
class Served:
    def __init__(
        self,
        folder: Path | None = None,
        answer: Answer | None = None,
        headers: Mapping[str, str] | None = None,
        handler: type[http.server.BaseHTTPRequestHandler] | None = None,
    ) -> None:
        if handler is None:
            handler = type(
                "Handler",
                (Files,),
                {
                    "folder": str(folder or DIST),
                    "answer": staticmethod(answer) if answer else None,
                    "extra": dict(headers or {}),
                },
            )
        self.handler = handler
        self.servers: list[http.server.ThreadingHTTPServer] = []
        for _ in range(20):
            first = _Loopback(("127.0.0.1", 0), handler)
            try:
                second: _Loopback | None = _Loopback6(("::1", first.server_address[1]), handler)
            except OSError as error:
                if error.errno in (errno.EADDRINUSE, getattr(errno, "WSAEADDRINUSE", -1)):
                    first.server_close()
                    continue
                second = None
            self.servers = [first, *([second] if second else [])]
            break
        else:
            raise SystemExit("no free port on the loopback for the file server")
        self.port = self.servers[0].server_address[1]
        self.tally = {"asked": 0, "sent": 0, "again": 0, "bytes": 0}
        for one in self.servers:
            one.tally = self.tally  # type: ignore[attr-defined]
            threading.Thread(target=one.serve_forever, name=f"serve {self.port}", daemon=True).start()
    def origin(self, host: str = "127.0.0.1") -> str:
        return f"http://{host}:{self.port}"
    def close(self) -> None:
        for one in self.servers:
            one.shutdown()
            one.server_close()
def side(handler: type[http.server.BaseHTTPRequestHandler]) -> Served:
    return Served(handler=handler)
def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
        probe.bind(("127.0.0.1", 0))
        return int(probe.getsockname()[1])
def spawn(command: Sequence[str], **options: Any) -> subprocess.Popen[bytes]:
    if os.name == "nt":
        options.setdefault("creationflags", subprocess.CREATE_NEW_PROCESS_GROUP)
    else:
        options.setdefault("start_new_session", True)
    process = subprocess.Popen(list(command), **options)
    SPAWNED.add(process)
    return process
SPAWNED: set[subprocess.Popen[Any]] = set()
def end(process: subprocess.Popen[Any] | None, grace: float = 10) -> None:
    SPAWNED.discard(process)  # type: ignore[arg-type]
    if process is None or process.poll() is not None:
        return
    if os.name == "nt":
        subprocess.run(
            ["taskkill", "/T", "/F", "/PID", str(process.pid)], capture_output=True, check=False
        )
    else:
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.killpg(process.pid, signal.SIGTERM)
    try:
        process.wait(timeout=grace)
    except subprocess.TimeoutExpired:
        if os.name != "nt":
            with contextlib.suppress(ProcessLookupError, PermissionError):
                os.killpg(process.pid, signal.SIGKILL)
        process.kill()
        process.wait(timeout=grace)
def _driver(play: Any) -> int | None:
    with contextlib.suppress(AttributeError, TypeError):
        return int(play.stop.__self__._connection._transport._proc.pid)
    return None
def _kill(pid: int) -> None:
    if os.name == "nt":
        subprocess.run(["taskkill", "/T", "/F", "/PID", str(pid)], capture_output=True, check=False)
    else:
        with contextlib.suppress(ProcessLookupError, PermissionError):
            os.kill(pid, signal.SIGKILL)
class _Closing:
    def __init__(self, drive: Drive) -> None:
        self.drive = drive
        self.driver: int | None = None
        self.done = threading.Event()
        self.fired = False
        self.gave: BaseException | None = None
    def start(self) -> None:
        self.gave = sys.exc_info()[1]
        threading.Thread(target=self._watch, name="closing watch", daemon=True).start()
    def _watch(self) -> None:
        if self.done.wait(TEARDOWN):
            return
        self.fired = True
        say(f"closing took longer than {TEARDOWN}s; ending the browser (every thread below)")
        faulthandler.dump_traceback(all_threads=True)
        if self.driver:
            _kill(self.driver)
        if self.done.wait(15):
            return
        for one in list(SPAWNED):
            end(one)
        if isinstance(self.gave, SystemExit):
            self.drive.wrong(str(self.gave))
        elif self.gave is not None:
            print(f"::error::{type(self.gave).__name__}: {' / '.join(str(self.gave).splitlines())}", flush=True)
            os._exit(1)
        code = self.drive.verdict()
        fresh_app._judged()
        sys.stdout.flush()
        os._exit(code)
ASYNC = re.compile(r"\s*async\b")
def awaited(page: Any, expression: str, what: str, patience: float) -> Any:
    until = time.monotonic() + patience
    while True:
        answer = page.evaluate(expression)
        if answer:
            return answer
        if time.monotonic() >= until:
            raise SystemExit(f"gave up waiting for {what}")
        page.wait_for_timeout(50)
WRITE = """async ([files]) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root.replace(/[\\\\/]+$/, '')
  const tasks = await window.ordenApp.tasks()
  for (const [path, text] of files) await tasks.writeFile(`${root}/${path}`, text)
  await ws.loadTree()
}"""
class Drive:
    def __init__(
        self,
        file: str,
        *,
        served: bool = True,
        folder: Path = DIST,
        shots: str | None = None,
        fresh: bool = True,
        dev: bool = False,
        known: Mapping[str, str] | None = None,
        chats: bool = False,
        warm: bool = True,
    ) -> None:
        self.name = Path(file).stem
        self.warm = warm
        self.chats = chats
        self.dev = dev
        self.dev_port = free_port() if dev else 0
        self.shots = SHOTS / (shots or self.name)
        self.fresh = fresh
        self.known = dict(known or {})
        self._cleared = False
        self.failures: list[str] = []
        self.shown = 0
        self.parts: list[tuple[Callable[[Any], object], bool, dict[str, Any]]] = []
        self.idle: collections.defaultdict[Any, list[Any]] = collections.defaultdict(list)
        self.folder = folder
        self._stack = contextlib.ExitStack()
        self.borrowed = os.environ.get("ORDEN_ORIGIN", "").rstrip("/")
        self.served = served and not self.borrowed and not dev
        self.server = Served(folder) if self.served else None
        if self.borrowed:
            self.origin = self.borrowed
        elif dev:
            self.origin = f"http://{self.name}.localhost:{self.dev_port}"
        elif self.server:
            self.origin = self.server.origin(f"{self.name}.localhost")
        else:
            self.origin = ""
    def header(self, name: str, value: str) -> None:
        if self.server is not None:
            self.server.handler.extra[name] = value  # type: ignore[attr-defined]
    def answers(self, answer: Answer) -> Answer:
        if self.server is not None:
            self.server.handler.answer = staticmethod(answer)  # type: ignore[attr-defined]
        return answer
    def say(self, words: str) -> None:
        say(words)
    def wrong(self, what: str) -> None:
        say(f"FAILED: {what}")
        self.failures.append(what)
    def check(self, fine: object, what: str) -> bool:
        if not fine:
            self.wrong(what)
        return bool(fine)
    def shot(self, page: Any, name: str, **options: Any) -> Path:
        path = self.shots / f"{name}.png"
        path.parent.mkdir(parents=True, exist_ok=True)
        page.screenshot(path=str(path), **options)
        say(f"shot {name}.png")
        return path
    def witness(self, browser: Any, name: str) -> None:
        self.shown = len(self.failures)
        for at, page in enumerate(one for held in browser.contexts for one in held.pages):
            state = state_of(page)
            lines = [*page.context.witness.lines(), f"{page.url}: {state or 'the page does not answer'}"]
            path = self.shots / f"{name}-failed-{at}.log"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text("\n".join(lines) + "\n", encoding="utf-8")
            say(f"{path.name}, its last lines:")
            for one in lines[-10:]:
                print(f"    {one}", flush=True)
            if state:
                with contextlib.suppress(SystemExit, Exception):
                    self.shot(page, f"{name}-failed-{at}")
    def wait_for(self, page: Any, expression: str, what: str, patience: float = PATIENCE) -> Any:
        if ASYNC.match(expression):
            return awaited(page, expression, what, patience)
        before, app, _ = expression.partition("window.ordenApp.")
        if app and "=>" not in before:
            expression = f"window.ordenApp && ({expression})"
        try:
            came = page.wait_for_function(expression, timeout=patience * 1000, polling=50)
        except Exception as error:
            if "Timeout" not in type(error).__name__ and "Timeout" not in str(error):
                raise
            raise SystemExit(f"gave up waiting for {what}") from None
        return came.json_value()
    def waited(self, page: Any, expression: str, what: str, patience: float = PATIENCE) -> bool:
        try:
            self.wait_for(page, expression, what, patience)
        except SystemExit:
            self.wrong(f"gave up waiting for {what}")
            return False
        return True
    def browser(self, play: Any, **options: Any) -> Any:
        channel = os.environ.get("ORDEN_BROWSER", "chromium")
        options.setdefault("channel", channel)
        return answering(play.chromium.launch(**options))
    def context(self, browser: Any, **options: Any) -> Any:
        alike = (browser, json.dumps(options, sort_keys=True, default=repr))
        if self.warm and self.idle[alike]:
            return self.emptied(self.idle[alike].pop())
        context = browser.new_context(**options)
        if self.chats:
            context.add_init_script(CHATS_ON)
        tells_its_changes(context)
        ends = context.close
        def close(**why: Any) -> None:
            if not self.warm or context.changed or browser.browser_type.name != "chromium":
                ends(**why)
                return
            for page in context.pages:
                page.close()
            if context not in self.idle[alike]:
                self.idle[alike].append(context)
        context.close = close
        return context
    def emptied(self, context: Any) -> Any:
        page = context.new_page()
        tools = context.new_cdp_session(page)
        for home in context.witness.homes:
            tools.send("Storage.clearDataForOrigin", {"origin": home, "storageTypes": "all"})
        page.close()
        context.witness.forget()
        return context
    def page(self, browser: Any, errors: bool = True, **options: Any) -> Any:
        page = self.context(browser, **options).new_page()
        if errors:
            page.on("pageerror", lambda error: self.wrong(f"page error: {error}"))
        return page
    def open(
        self, page: Any, path: str = "/", origin: str | None = None, patience: float = PATIENCE
    ) -> None:
        page.goto(f"{origin or self.origin}{path}", wait_until="domcontentloaded", timeout=patience * 1000)
        self.ready(page, patience)
    def sign_in(self, page: Any) -> None:
        page.evaluate(SIGNED_IN)
        self.wait_for(page, "!!window.ordenApp.account.me", "the account")
    def ready(self, page: Any, patience: float = PATIENCE) -> None:
        self.wait_for(page, "window.ordenApp?.sync2", "the app with all a drive asks of it", patience)
        self.wait_for(page, "window.ordenApp.workspace.activeSpace", "a space", patience)
        self.wait_for(
            page,
            f"performance.getEntriesByName({json.dumps(LAUNCHED)}).length > 0",
            "the launch order to finish",
            patience,
        )
    def choosers(self, page: Any) -> None:
        page.on("filechooser", lambda _chooser: None)
        page.evaluate("0")
    def inject(self, page: Any, script: Path) -> None:
        page.evaluate(script.read_text(encoding="utf-8"))
    def preload(self, page: Any, folder: Path | None = None) -> int:
        assets = (folder or self.folder) / "assets"
        chunks = sorted(f"/assets/{one.name}" for one in assets.glob("*.js"))
        sheets = sorted(f"/assets/{one.name}" for one in assets.glob("*.css"))
        page.evaluate(
            """([chunks, sheets]) => Promise.all([
              ...chunks.map((href) => ['modulepreload', href]),
              ...sheets.map((href) => ['preload', href]),
            ].map(([rel, href]) => new Promise((done) => {
              const link = document.createElement('link')
              link.rel = rel
              if (rel === 'preload') link.as = 'style'
              link.href = href
              link.onload = link.onerror = () => done()
              document.head.append(link)
            })))""",
            [chunks, sheets],
        )
        return len(chunks) + len(sheets)
    def reading(self, page: Any, patience: float = PATIENCE) -> None:
        page.evaluate("() => window.ordenApp.workspace.toggleReading()")
        self.wait_for(
            page, "document.querySelector('article.orden-write')?.childElementCount", "the reading view", patience
        )
        self.settled(page)
    def settled(self, page: Any) -> None:
        page.evaluate(
            "() => new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(() => go())))"
        )
    def seed(self, page: Any, *texts: str, folder: str | None = None, verbatim: bool = False) -> list[str]:
        return page.evaluate(  # type: ignore[no-any-return]
            """
            async ([texts, folder, verbatim]) => {
              const ws = window.ordenApp.workspace
              const root = ws.activeSpace.root
              const into = folder ? `${root.replace(/\\/+$/, '')}/${folder}` : root
              for (const text of texts) {
                const path = await ws.noteFrom(text, into)
                if (verbatim && path) await ws.writeNoteText(path, (await ws.noteText(path)) ?? '', text)
              }
              await ws.loadTree()
              return ws.notes.map((one) => one.name)
            }
            """,
            [list(texts), folder, verbatim],
        )
    def open_note(self, page: Any, starts: str, patience: float = PATIENCE) -> None:
        named = f"window.ordenApp.workspace.notes.some((one) => one.name.startsWith({json.dumps(starts)}))"
        self.wait_for(page, named, f"a note whose name starts with {starts}", patience)
        page.evaluate(
            """async (starts) => {
              const ws = window.ordenApp.workspace
              const note = ws.notes.find((one) => one.name.startsWith(starts))
              await ws.openEntry(note.path, { activate: true })
            }""",
            starts,
        )
        self.wait_for(
            page,
            f"window.ordenApp.workspace.active?.note?.name?.startsWith({json.dumps(starts)})"
            " && document.querySelector('.cm-content, article.orden-write')",
            f"the {starts} note",
            patience,
        )
        self.settled(page)
    def phone_scratchpad(self, page: Any) -> None:
        you = page.locator("[data-phone-you]")
        if not you.count() or not you.evaluate("(one) => one.checkVisibility() && !one.closest('[inert]')"):
            page.evaluate("() => window.ordenApp.workspace.toggleSidebar('left')")
            you.wait_for(state="visible", timeout=5000)
            page.wait_for_timeout(400)
        you.tap()
        row = page.locator("[data-pushed=you] [data-phone-scratchpad]")
        row.wait_for(state="visible", timeout=5000)
        row.tap()
        page.wait_for_timeout(300)
    def phone_add(self, page: Any) -> Any:
        add = page.locator("[data-phone-add]")
        if not add.is_visible():
            page.evaluate("() => window.ordenApp.workspace.panel === 'tree' || window.ordenApp.workspace.showPanel('tree')")
            add.wait_for(state="visible", timeout=5000)
            page.wait_for_timeout(400)
        return add
    def pick_export(self, page: Any, format: str, option: bool = False) -> Any:  # noqa: A002
        page.keyboard.press("Control+Shift+P")
        page.wait_for_selector(".palette input")
        page.keyboard.type("Export", delay=1)
        row = page.locator("[role=option]", has_text="Export…").first
        row.wait_for()
        row.click()
        page.wait_for_selector(".palette", state="detached")
        tile = page.locator(f'.tile[data-format="{format}"]')
        tile.wait_for()
        tile.click()
        switch = page.locator('[role="dialog"] .option[role="switch"]')
        if switch.count() and (switch.get_attribute("aria-checked") == "true") != option:
            switch.click()
        return page.locator('[role="dialog"] .go')
    def side(self, handler: type[http.server.BaseHTTPRequestHandler]) -> str:
        server = side(handler)
        self._stack.callback(server.close)
        return server.origin()
    def later(self, callback: Callable[[], object]) -> None:
        self._stack.callback(callback)
    @contextlib.contextmanager
    def session(self, browser: bool = True, playwright: bool = False, **launch: Any) -> Iterator[Any]:
        from playwright.sync_api import sync_playwright
        self.clear()
        closing = _Closing(self)
        try:
            with self._stack:
                if self.borrowed:
                    say(f"driving {self.origin}, which somebody else is serving")
                if self.server:
                    self._stack.callback(self.server.close)
                    if self.folder == DIST and OWN_BUILD:
                        build()
                    elif not (self.folder / "index.html").exists():
                        raise SystemExit(f"nothing is built in {self.folder}")
                    say(f"serving {self.folder.name} on {self.origin}")
                if self.dev and not self.borrowed:
                    self._develop()
                if not browser and not playwright:
                    try:
                        yield None
                    finally:
                        closing.start()
                    return
                with sync_playwright() as play:
                    closing.driver = _driver(play)
                    if playwright:
                        try:
                            yield play
                        finally:
                            closing.start()
                        return
                    opened = self.browser(play, **launch)
                    try:
                        yield opened
                        if len(self.failures) > self.shown:
                            self.witness(opened, self.name)
                    except (SystemExit, Exception):
                        self.witness(opened, self.name)
                        raise
                    finally:
                        closing.start()
                        opened.close()
        except SystemExit as walked:
            said = str(walked.code) if walked.code is not None else ""
            if not any(words in said for words in self.known):
                raise
            self.failures.append(said)
        except Exception:
            if not closing.fired or closing.gave is not None:
                raise
            say("closing was ended from outside; the drive's steps had all run")
        finally:
            closing.done.set()
    def _develop(self) -> None:
        say(f"serving the app from a dev server on {self.origin}")
        log = SHOTS / "logs" / f"{self.name}.dev.log"
        log.parent.mkdir(parents=True, exist_ok=True)
        written = log.open("wb")
        def late() -> None:
            written.close()
            said = re.sub(r"\x1b\[[0-9;]*m", "", log.read_text(encoding="utf-8", errors="replace"))
            lines = [one.strip() for one in said.splitlines() if re.search(r"new dependencies|dependencies changed|reloading", one)]
            if lines:
                self.failures.append(
                    f"the dev server met dependencies its start-up scan missed and reloaded the page under the drive: {' / '.join(lines)}"
                )
        self._stack.callback(late)
        server = spawn(
            [
                "node",
                str(APP / "node_modules" / "vite" / "bin" / "vite.js"),
                "--port",
                str(self.dev_port),
                "--strictPort",
                "--host",
                "127.0.0.1",
            ],
            cwd=APP,
            stdout=written,
            stderr=subprocess.STDOUT,
        )
        self._stack.callback(end, server)
        until = time.monotonic() + 60
        while time.monotonic() < until:
            if server.poll() is not None:
                raise SystemExit("the dev server stopped before it answered")
            try:
                with socket.create_connection(("127.0.0.1", self.dev_port), timeout=1):
                    return
            except OSError:
                time.sleep(0.3)
        raise SystemExit("the dev server never answered")
    def clear(self) -> None:
        if not self._cleared:
            self._cleared = True
            if self.fresh:
                shutil.rmtree(self.shots, ignore_errors=True)
        self.shots.mkdir(parents=True, exist_ok=True)
    def verdict(self, passed: str = "") -> int:
        known = [one for one in self.failures if any(words in one for words in self.known)]
        new = [one for one in self.failures if one not in known]
        for words, owner in self.known.items():
            if any(words in one for one in known):
                print(f"KNOWN: {words} ({owner})", flush=True)
            else:
                print(f"KNOWN NO LONGER: {words} ({owner}) - take it off the drive", flush=True)
        if new:
            print(f"\nFAILED ({len(new)})", flush=True)
            for one in new:
                print(f"::error::{' / '.join(one.splitlines())}", flush=True)
            return 1
        if passed:
            print(f"\n{passed}", flush=True)
        return 0
    def part(self, bare: bool = False, **options: Any) -> Callable[[Callable[[Any], object]], Callable[[Any], object]]:
        def taken(step: Callable[[Any], object]) -> Callable[[Any], object]:
            self.parts.append((step, bare, options))
            return step
        return taken
    def _part(self, browser: Any, step: Callable[[Any], object], bare: bool, options: dict[str, Any]) -> None:
        name = step.__name__
        say(f"-- {name}")
        before = self.used(browser)
        try:
            page = None if bare else self.page(browser, **options)
            if page:
                self.open(page)
            step(page or browser)
        except (SystemExit, Exception) as gave:
            self.wrong(f"{name}: {gave}")
            traceback.print_exc()
        finally:
            try:
                if len(self.failures) > self.shown:
                    self.witness(browser, name)
            finally:
                for context in self.used(browser) - before:
                    context.close()
    def used(self, browser: Any) -> set[Any]:
        return set(browser.contexts) - {one for idle in self.idle.values() for one in idle}
    def play(self, passed: str = "", start: Callable[[], object] | None = None, **launch: Any) -> int:
        only = os.environ.get("ORDEN_PART", "")
        def steps(browser: Any) -> None:
            if start:
                start()
            order = os.environ.get("ORDEN_ORDER")
            for step, bare, options in random.Random(order).sample(self.parts, len(self.parts)) if order else self.parts:
                if only in step.__name__:
                    self._part(browser, step, bare, options)
        return self.run(steps, passed, **launch)
    def run(self, steps: Callable[[Any], object], passed: str = "", **launch: Any) -> int:
        with self.session(**launch) as browser:
            steps(browser)
        return self.verdict(passed)
@functools.cache
def worker_port() -> int:
    return free_port()
def worker_origin() -> str:
    return f"http://127.0.0.1:{worker_port()}"
def opened(call: urllib.request.Request, timeout: float = 60) -> bytes:
    with urllib.request.urlopen(call, timeout=timeout) as answer:
        return answer.read()
def request(
    path: str,
    token: str | None = None,
    body: Any = None,
    method: str | None = None,
    timeout: float = 60,
    refused: bool = False,
) -> Any:
    data = None if body is None else json.dumps(body).encode()
    call = urllib.request.Request(f"{worker_origin()}{path}", data=data, method=method)
    call.add_header("x-orden-app", UNRELEASED)
    if token:
        call.add_header("authorization", f"Bearer {token}")
    if data is not None:
        call.add_header("content-type", "application/json")
    try:
        said = opened(call, timeout)
    except urllib.error.HTTPError as answer:
        if not refused:
            raise
        said = answer.read()
        return {"status": answer.code, **(json.loads(said) if said else {})}
    return json.loads(said) if said else ({} if refused else None)
def held_in(state: Path) -> Path:
    [held] = [one for one in state.glob("v3/d1/*/*.sqlite") if one.name != "metadata.sqlite"]
    return held
class Worker:
    def __init__(self, drive: Drive, variables: Mapping[str, str] | None = None) -> None:
        self.drive = drive
        self.port = worker_port()
        self.origin = worker_origin()
        self.variables = dict(variables or {})
        self.process: subprocess.Popen[bytes] | None = None
        self.state: Path | None = None
        self.log = drive.shots / "worker.log"
        self._output: Any = None
    def wrangler(self, *args: str) -> subprocess.CompletedProcess[str]:
        return subprocess.run(
            [*tool(SERVICE, "wrangler"), *args],
            cwd=SERVICE,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=BUILD_PATIENCE,
            check=False,
        )
    def prepare(self) -> None:
        if self.state is not None:
            return
        build(WORKER_DIST, served_by_worker=True)
        ready = self.migrated()
        self.state = Path(tempfile.mkdtemp(prefix=f"orden-{self.drive.name}-worker-"))
        self.drive.later(self.close)
        self.drive.clear()
        self.log.write_bytes(b"")
        shutil.copytree(ready, self.state, dirs_exist_ok=True)
    def migrated(self) -> Path:
        said = hashlib.sha256(ROLLED_OUT.encode())
        for one in [SERVICE / "node_modules" / "wrangler" / "package.json", *sorted((SERVICE / "migrations").iterdir())]:
            said.update(one.name.encode() + b"\0" + one.read_bytes() + b"\0")
        ready = Path(tempfile.gettempdir()) / f"orden-migrated-{said.hexdigest()[:16]}"
        if ready.exists():
            return ready
        say("applying the migrations to the database every run starts from")
        fresh = Path(tempfile.mkdtemp(prefix="orden-migrating-"))
        try:
            done = self.wrangler("d1", "migrations", "apply", "nib", "--local", "--persist-to", str(fresh))
            if done.returncode != 0:
                raise SystemExit(f"the migrations failed:\n{done.stdout}\n{done.stderr}")
            with contextlib.closing(sqlite3.connect(held_in(fresh))) as database:
                database.executescript(ROLLED_OUT)
            with contextlib.suppress(OSError):
                fresh.rename(ready)
        finally:
            shutil.rmtree(fresh, ignore_errors=True)
        return ready
    def start(self, upstream: str | None = None, assets: Path | None = None) -> None:
        self.prepare()
        say(f"starting the Worker on {self.origin}" + (f" as {upstream}" if upstream else ""))
        self._output = self.log.open("ab")
        command = ["node", str(ROOT / "scripts" / "local-worker.mjs"), "--service", str(SERVICE), "--port", str(self.port)]
        command += ["--state", str(self.state), "--assets", str(assets or WORKER_DIST)]
        if upstream:
            command += ["--upstream", upstream]
        for key, value in self.variables.items():
            command += ["--var", f"{key}:{value}"]
        ready = f"Ready on {self.origin}"
        before = self.written().count(ready)
        for last in (False, True):
            self.process = spawn(command, cwd=SERVICE, stdout=self._output, stderr=subprocess.STDOUT)
            until = time.monotonic() + WORKER_PATIENCE
            while time.monotonic() < until:
                if (code := self.process.poll()) is not None:
                    if last:
                        raise SystemExit(f"the Worker stopped ({code}) before it answered:\n{self.said()}")
                    say(f"the Worker stopped ({code}) before it answered; starting it again")
                    end(self.process)
                    break
                if self.written().count(ready) > before and self.answering():
                    say("the Worker is answering")
                    return
                time.sleep(0.5)
            else:
                raise SystemExit(f"the Worker never answered:\n{self.said()}")
    def answering(self) -> bool:
        try:
            urllib.request.urlopen(f"{self.origin}/health", timeout=5).read()
            return True
        except urllib.error.HTTPError:
            return True
        except (urllib.error.URLError, TimeoutError, ConnectionError, OSError):
            return False
    def stop(self) -> None:
        if self.process is not None:
            say("stopping the Worker")
            end(self.process)
            self.process = None
        if self._output is not None:
            self._output.close()
            self._output = None
    def close(self) -> None:
        self.stop()
        if self.state is not None:
            shutil.rmtree(self.state, ignore_errors=True)
            self.state = None
    def said(self, lines: int = 40) -> str:
        if not self.log.exists():
            return "(nothing)"
        return "\n".join(self.log.read_text("utf-8", errors="replace").splitlines()[-lines:])
    def written(self) -> str:
        return self.log.read_text("utf-8", errors="replace") if self.log.exists() else ""
    def database(self) -> Path:
        assert self.state is not None
        return held_in(self.state)
    def sql(self, statement: str) -> None:
        if self.process is not None:
            raise SystemExit(f"the Worker is running, and a second writer locks it out of its database: {statement}")
        self.prepare()
        with contextlib.closing(sqlite3.connect(self.database())) as database:
            database.executescript(statement)
    def query(self, statement: str) -> list[dict[str, Any]]:
        with contextlib.closing(sqlite3.connect(f"{self.database().as_uri()}?mode=ro", uri=True)) as database:
            database.row_factory = sqlite3.Row
            return [dict(row) for row in database.execute(statement)]
    def request(
        self,
        path: str,
        token: str | None = None,
        body: Any = None,
        method: str | None = None,
        timeout: float = 20,
    ) -> Any:
        return request(path, token, body, method, timeout)
    def chats_on(self, token: str, space: str) -> None:
        self.request(f"/v2/chats/spaces/{space}", token, {"on": True}, method="PUT")
    def account(self, email: str, name: str = "", owes_setup: bool = False) -> str:
        already = len(self.written())
        self.request("/v1/auth/code", body={"email": email})
        code = self.waits_for_mail(email, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
        answer = self.request("/v1/auth/verify", body={"email": email, "code": code})
        token = str(answer["token"])
        if answer["user"].get("setupOwed") and not owes_setup:
            self.request("/v1/settings", token, {"setupOwed": False}, method="PATCH")
        if name:
            self.request("/v1/me", token, {"name": name}, method="PATCH")
        return token
    def meet(self, *pages: Any) -> None:
        for page in pages:
            here = "window.ordenApp.rooms.people[window.ordenApp.workspace.active?.note.key]?.length > 0"
            self.drive.wait_for(page, here, "the other in the note", 60)
    def page(self, browser: Any, token: str = "", **options: Any) -> Any:
        page = self.drive.page(browser, **options)
        if token:
            page.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(token)})")
        self.drive.open(page, origin=self.origin)
        if token:
            self.drive.wait_for(page, "window.ordenApp.account.signedIn", "the account")
        return page
    def mail_to(self, address: str, after: int = 0) -> str:
        lines = self.written()[after:].splitlines()
        found = [at for at, line in enumerate(lines) if line.strip() == f"To: {address}"]
        if not found:
            return ""
        message = ""
        for line in lines[found[-1] : found[-1] + 6]:
            if line.startswith("Subject: "):
                message += line[len("Subject: ") :] + "\n"
            if line.startswith("Text: "):
                text = Path(line[len("Text: ") :].strip())
                if text.exists():
                    message += text.read_text("utf-8", errors="replace")
        return message
    def waits_for_mail(
        self, address: str, pattern: str, what: str, after: int = 0, patience: float = 40
    ) -> re.Match[str]:
        until = time.monotonic() + patience
        while time.monotonic() < until:
            found = re.search(pattern, self.mail_to(address, after))
            if found:
                return found
            time.sleep(0.3)
        raise SystemExit(
            f"gave up waiting for {what}. the last message to {address} was:\n"
            f"{self.mail_to(address, after)!r}"
        )
def identifier_of(exe: Path, given: str | None = None) -> str | None:
    said = given or os.environ.get("ORDEN_PROBE_IDENTIFIER")
    if said:
        return said
    beside = exe.parent / "orden-probe-identifier.json"
    with contextlib.suppress(OSError, ValueError, KeyError, TypeError):
        return str(json.loads(beside.read_text(encoding="utf-8"))["identifier"])
    return None
def refused(exe: Path, identifier: str | None) -> str:
    local = os.environ.get("LOCALAPPDATA")
    for installed in ("Orden",):
        if local and exe.resolve().is_relative_to((Path(local) / installed).resolve()):
            return f"{exe} is the installed Orden"
    if not identifier:
        return f"{exe} names no identifier (ORDEN_PROBE_IDENTIFIER, or --identifier to the drive)"
    if identifier == RELEASE_IDENTIFIER or not identifier.startswith(RELEASE_IDENTIFIER + "."):
        return f"{exe} is built under {identifier}, not one of its own like {RELEASE_IDENTIFIER}.probe.<name>"
    return ""
def same_path(one: str | Path, other: str | Path) -> bool:
    return os.path.normcase(os.path.realpath(one)) == os.path.normcase(os.path.realpath(other))
class Native:
    def __init__(
        self, drive: Drive, exe: Path, env: Mapping[str, str] | None = None, identifier: str | None = None
    ) -> None:
        self.identifier = identifier_of(exe, identifier)
        if why := refused(exe, self.identifier):
            raise SystemExit(f"not launched: {why}")
        sys.path.insert(0, str(ROOT / "scripts"))
        import probe_app
        self.probe = probe_app
        self.drive = drive
        self.exe = exe
        self.spaces = probe_app.spaces_folder(drive.name)
        self.env = {**os.environ, **(env or {}), "ORDEN_SPACES_DIR": str(self.spaces)}
        self.app: subprocess.Popen[bytes] | None = None
        drive.later(self.stop)
    def start(self, args: Sequence[str] = (), quiet: bool = True) -> subprocess.Popen[bytes]:
        self.app = self.probe.run_probe(self.exe, env=self.env, quiet=quiet, args=args)
        self.settled(self.app)
        return self.app
    def settled(self, app: subprocess.Popen[bytes], seconds: float = 90) -> None:
        names = [one.name for one in self.spaces.iterdir() if one.is_dir() and not one.name.startswith(".")]
        until = time.monotonic() + seconds
        while left := [name for name in names if self.kept(name) is None]:
            if app.poll() is not None:
                raise SystemExit(f"the app ended before it took in {', '.join(left)}")
            if time.monotonic() > until:
                raise SystemExit(f"the app never took in {', '.join(left)} as spaces it keeps")
            time.sleep(0.2)
    def kept(self, name: str) -> Path | None:
        home = self.spaces / ".orden"
        for folder in home.iterdir() if home.is_dir() else ():
            try:
                came = (folder / ".from").read_text(encoding="utf-8").strip()
            except OSError:
                continue
            if same_path(came, self.spaces / name) and not (folder / ".converting").exists():
                return folder / folder.name
        return None
    def stop(self) -> None:
        if self.app is not None and self.app.poll() is None:
            if not self.probe.close_app(self.app):
                end(self.app)
        self.app = None
        shutil.rmtree(self.spaces, ignore_errors=True)
def needs_of(source: str) -> tuple[str, ...]:
    found = re.search(r"^NEEDS = \(([^)]*)\)", source, re.MULTILINE)
    said = tuple(one.strip().strip("\"'") for one in found.group(1).split(",") if one.strip()) if found else ()
    if "native" not in said and re.search(r"\bprobe_app\b|\bNative\(DRIVE\b|\"orden\.exe\"", source):
        said = (*said, "native")
    chromium_only = (
        r"\bnew_cdp_session\b|\bconnect_over_cdp\b|use-fake-device-for-media-stream|new Touch\("
    )
    if "chromium" not in said and re.search(chromium_only, source):
        said = (*said, "chromium")
    return said
def missing(needs: Sequence[str]) -> str:
    for one in needs:
        if one == "native" and not (sys.platform == "win32" and os.environ.get("ORDEN_PROBE_EXE")):
            return f"needs {NEEDS['native']}"
        if one == "native":
            exe = Path(os.environ["ORDEN_PROBE_EXE"])
            if why := refused(exe, identifier_of(exe)):
                return f"refused: {why}"
        if one not in NEEDS:
            return f"needs {one}, which the harness does not know"
    return ""
