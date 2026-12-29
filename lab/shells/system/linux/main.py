#!/usr/bin/env python3
import json
import os
import signal
import subprocess
import sys
import threading
import time
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import gi

gi.require_version("Gtk", "4.0")
gi.require_version("WebKit", "6.0")
from gi.repository import Gdk, Gio, GLib, Graphene, Gsk, Gtk, WebKit  # noqa: E402

HERE = Path(__file__).resolve().parent
UI = Path(os.environ.get("LAB_UI", HERE / "ui"))
DATA = Path(os.environ.get("LAB_DATA", HERE / "data"))
CHECKING = "LAB_START" in os.environ or "LAB_CHECK" in os.environ

PATCHES = [
    "The place, scale, clip, corners and opacity of every page element are measured after each layout and copied to a native widget, which is drawn in another frame than the interface.",
    "The background of every element behind a page is taken away, and the window paints it instead.",
    "The interface stops taking input while the pointer is over a page, as the interface last said; a press right after a menu opens can go to the page.",
    "A script asks the page what was pressed for the context menu.",
    "Focus calls in the interface are watched, because the interface and each page hold the keyboard separately.",
]


class Files(SimpleHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    extensions_map = {**SimpleHTTPRequestHandler.extensions_map, ".js": "text/javascript", ".webm": "video/webm", ".m4a": "audio/mp4"}

    def log_message(self, *args):
        pass

    def do_GET(self):
        path = Path(self.translate_path(self.path))
        if path.is_dir():
            path /= "index.html"
        if not path.is_file():
            return self.send_error(404)
        size = path.stat().st_size
        start, end, part = 0, size - 1, self.headers.get("Range")
        if part:
            a, _, b = part.removeprefix("bytes=").partition("-")
            start, end = (int(a), min(int(b or size - 1), size - 1)) if a else (max(0, size - int(b)), size - 1)
        self.send_response(206 if part else 200)
        self.send_header("Content-Type", self.guess_type(str(path)))
        self.send_header("Content-Length", str(end - start + 1))
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Cache-Control", "no-store")
        if part:
            self.send_header("Content-Range", f"bytes {start}-{end}/{size}")
        self.end_headers()
        with path.open("rb") as file:
            file.seek(start)
            self.wfile.write(file.read(end - start + 1))


def processes():
    parents = {}
    for entry in Path("/proc").iterdir():
        if entry.name.isdigit():
            try:
                parents[int(entry.name)] = int((entry / "stat").read_text().rpartition(")")[2].split()[1])
            except OSError:
                pass
    own, grown = {os.getpid()}, True
    while grown:
        more = {child for child, parent in parents.items() if parent in own} - own
        own |= more
        grown = bool(more)
    return own


def memory(pid):
    try:
        lines = Path(f"/proc/{pid}/smaps_rollup").read_text().splitlines()
        return sum(int(line.split()[1]) for line in lines if line.startswith(("Private_", "Swap:"))) * 1024
    except OSError:
        return 0


def cpu(pids):
    total = 0
    for pid in pids:
        try:
            parts = Path(f"/proc/{pid}/stat").read_text().rpartition(")")[2].split()
            total += int(parts[11]) + int(parts[12])
        except OSError:
            pass
    return total / os.sysconf("SC_CLK_TCK") * 1000


class Page:
    def __init__(self, app, win, name, url, profile):
        self.app, self.win, self.name, self.profile = app, win, name, profile
        self.view = WebKit.WebView(network_session=app.session(profile))
        settings = self.view.get_settings()
        settings.set_enable_developer_extras(True)
        settings.set_media_playback_requires_user_gesture(not CHECKING)
        settings.set_enable_back_forward_navigation_gestures(True)
        self.clip = Gtk.Fixed(overflow=Gtk.Overflow.HIDDEN, visible=False)
        self.style = Gtk.CssProvider()
        self.clip.get_style_context().add_provider(self.style, 800)
        self.clip.put(self.view, 0, 0)
        self.radii = None
        win.pages.put(self.clip, 0, 0)
        view = self.view
        view.connect("notify::title", lambda *_: self.say("title", title=view.get_title() or ""))
        view.connect("notify::uri", lambda *_: self.place())
        view.connect("notify::is-loading", lambda *_: (self.say("loading", loading=view.is_loading()), self.place()))
        view.connect("load-failed", self.failed)
        view.connect("web-process-terminated", lambda *_: self.say("failed", reason="The page has stopped."))
        view.connect("create", self.opened)
        view.connect("script-dialog", self.dialog)
        view.connect("permission-request", self.permission)
        view.connect("context-menu", self.menu)
        view.connect("decide-policy", self.decide)
        view.get_find_controller().connect("counted-matches", lambda _, n: self.say("found", at=min(n, 1), of=n))
        focus = Gtk.EventControllerFocus()
        focus.connect("enter", lambda *_: self.say("focus"))
        view.add_controller(focus)
        view.load_uri(url)

    def say(self, on, **more):
        self.win.event({"on": on, "id": self.name, **more})

    def place(self):
        self.say("url", url=self.view.get_uri() or "", back=self.view.can_go_back(), forward=self.view.can_go_forward())

    def failed(self, _view, _event, _uri, error):
        if not error.matches(WebKit.network_error_quark(), WebKit.NetworkError.CANCELLED):
            self.say("failed", reason=error.message)
        return True

    def opened(self, _view, action):
        self.say("open", url=action.get_request().get_uri())

    def dialog(self, _view, dialog):
        kind = dialog.get_dialog_type()
        names = {WebKit.ScriptDialogType.ALERT: "alert", WebKit.ScriptDialogType.PROMPT: "prompt", WebKit.ScriptDialogType.BEFORE_UNLOAD_CONFIRM: "leave"}
        what = {"kind": names.get(kind, "confirm"), "text": dialog.get_message()}
        if kind == WebKit.ScriptDialogType.PROMPT:
            what["value"] = dialog.prompt_get_default_text() or ""
        dialog.ref()

        def done(yes, value):
            if kind == WebKit.ScriptDialogType.PROMPT:
                if yes:
                    dialog.prompt_set_text(value or "")
            elif kind != WebKit.ScriptDialogType.ALERT:
                dialog.confirm_set_confirmed(yes)
            dialog.close()

        self.app.ask(self, what, done)
        return True

    def permission(self, _view, request):
        wants = {"GeolocationPermissionRequest": "geolocation", "NotificationPermissionRequest": "notifications", "UserMediaPermissionRequest": "media", "ClipboardPermissionRequest": "clipboard"}
        what = {"kind": "permission", "origin": self.view.get_uri() or "", "wants": wants.get(type(request).__name__, "something")}
        self.app.ask(self, what, lambda yes, _value: request.allow() if yes else request.deny())
        return True

    def menu(self, _view, _menu, hit):
        known, x, y = _menu.get_position() if hasattr(_menu, "get_position") else (False, 0, 0)
        if not known:
            x, y = self.win.local(self)
        menu = {"x": x, "y": y, "editable": hit.context_is_editable()}
        if hit.context_is_link():
            menu["link"] = hit.get_link_uri()
        if hit.context_is_image():
            menu["image"] = hit.get_image_uri()

        def picked(view, result):
            try:
                menu["selection"] = view.evaluate_javascript_finish(result).to_string() or None
            except GLib.Error:
                pass
            self.say("menu", menu=menu)

        self.view.evaluate_javascript("String(getSelection())", -1, None, None, None, picked)
        return True

    def decide(self, _view, decision, kind):
        if kind == WebKit.PolicyDecisionType.RESPONSE and not decision.is_mime_type_supported():
            decision.download()
            return True
        return False

    def act(self, act):
        view, what = self.view, act["do"]
        simple = {"back": view.go_back, "forward": view.go_forward, "reload": view.reload, "stop": view.stop_loading, "focus": view.grab_focus}
        edits = {"cut": "Cut", "copy": "Copy", "paste": "Paste", "selectAll": "SelectAll"}
        if what in simple:
            simple[what]()
        elif what in edits:
            view.execute_editing_command(edits[what])
        elif what == "go":
            view.load_uri(act["url"])
        elif what == "zoom":
            view.set_zoom_level(act["factor"])
        elif what == "inspect":
            view.get_inspector().show()
        elif what == "save":
            view.download_uri(act["url"])
        elif what == "find":
            finder = view.get_find_controller()
            if finder.get_search_text() == act["text"]:
                finder.search_previous() if act.get("back") else finder.search_next()
            else:
                how = WebKit.FindOptions.CASE_INSENSITIVE | WebKit.FindOptions.WRAP_AROUND
                finder.search(act["text"], how, 1000)
                finder.count_matches(act["text"], how, 1000)
        elif what == "findEnd":
            view.get_find_controller().search_finish()


class Window:
    def __init__(self, app, name):
        self.app, self.name = app, name
        self.over, self.asked, self.waiting, self.started, self.arrivals = None, None, None, False, []
        self.at = (0, 0)
        self.window = Gtk.ApplicationWindow(application=app.gtk, title="Web Lab")
        self.window.set_default_size(*((960, 640) if CHECKING else (1280, 820)))
        self.window.set_decorated(not CHECKING)
        self.window.add_css_class("lab")
        self.pages = Gtk.Fixed(hexpand=True, vexpand=True)
        manager = WebKit.UserContentManager()
        manager.connect("script-message-received::lab", lambda _, value: app.hear(self, json.loads(value.to_string())))
        manager.register_script_message_handler("lab", None)
        self.ui = WebKit.WebView(user_content_manager=manager, network_session=app.ui_session)
        clear = Gdk.RGBA()
        clear.parse("rgba(0,0,0,0)")
        self.ui.set_background_color(clear)
        self.ui.get_settings().set_enable_developer_extras(True)
        self.ui.connect("context-menu", lambda *_: True)
        over = Gtk.Overlay(child=self.pages)
        over.add_overlay(self.ui)
        self.window.set_child(over)
        move = Gtk.EventControllerMotion(propagation_phase=Gtk.PropagationPhase.CAPTURE)
        move.connect("motion", self.moved)
        over.add_controller(move)
        keys = Gtk.EventControllerKey(propagation_phase=Gtk.PropagationPhase.CAPTURE)
        keys.connect("key-pressed", self.key)
        self.window.add_controller(keys)
        self.window.connect("close-request", lambda *_: app.closed(self))
        self.window.present()
        self.ui.grab_focus()
        self.ui.load_uri(f"http://localhost:{app.port}/{os.environ.get('LAB_START', '')}")

    def tell(self, message):
        self.ui.evaluate_javascript(f"labHear({json.dumps(message)})", -1, None, None, None, None)

    def event(self, event):
        self.tell({"t": "event", "event": event})

    def moved(self, _controller, x, y):
        self.at = (x, y)
        if self.asked:
            self.waiting = (x, y)
        else:
            self.probe(x, y)

    def probe(self, x, y):
        self.app.next += 1
        self.asked, self.waiting = self.app.next, None
        self.app.began = time.monotonic()
        self.tell({"t": "probe", "seq": self.asked, "x": x, "y": y})

    def answered(self, message):
        if message["seq"] != self.asked:
            return
        self.app.probes.append((time.monotonic() - self.app.began) * 1000)
        self.asked, self.over = None, message["id"]
        if self.ui.get_can_target() != (self.over is None):
            self.ui.set_can_target(self.over is None)
            self.ui.queue_allocate()
        if self.waiting:
            self.probe(*self.waiting)

    def local(self, page):
        ok, point = self.pages.compute_point(page.view, Graphene.Point().init(*self.at))
        return (point.x, point.y) if ok else (0, 0)

    def key(self, _controller, value, _code, state):
        page = next((p for p in self.app.pages.values() if p.win is self and p.view.has_focus()), None)
        if not page:
            return False
        names = {"Escape": "Escape", "Tab": "Tab", "ISO_Left_Tab": "Tab", "Return": "Enter", "backslash": "\\", "plus": "+", "equal": "=", "minus": "-"}
        name = Gdk.keyval_name(value) or ""
        name = names.get(name, name)
        held = [bool(state & flag) for flag in (Gdk.ModifierType.CONTROL_MASK, Gdk.ModifierType.SHIFT_MASK, Gdk.ModifierType.ALT_MASK)]
        for claim in self.app.claims:
            if claim["key"].lower() == name.lower() and held == [claim.get("mod", False), claim.get("shift", False), claim.get("alt", False)]:
                page.say("key", key=claim)
                return True
        return False


class App:
    def __init__(self):
        self.gtk = Gtk.Application(application_id="dev.weblab.system", flags=Gio.ApplicationFlags.NON_UNIQUE)
        self.gtk.connect("activate", self.start)
        self.windows, self.pages, self.asks, self.claims, self.sessions, self.probes = {}, {}, {}, [], {}, []
        self.next, self.began, self.film = 0, 0, None
        server = ThreadingHTTPServer(("127.0.0.1", 0), partial(Files, directory=str(UI)))
        self.port = server.server_address[1]
        threading.Thread(target=server.serve_forever, daemon=True).start()

    def start(self, _gtk):
        DATA.mkdir(parents=True, exist_ok=True)
        self.base = Gtk.CssProvider()
        Gtk.StyleContext.add_provider_for_display(Gdk.Display.get_default(), self.base, 800)
        self.ui_session = WebKit.NetworkSession.new_ephemeral()
        self.open()

    def session(self, profile):
        if profile not in self.sessions:
            name = "".join(c for c in profile if c.isalnum()) or "default"
            made = WebKit.NetworkSession.new_ephemeral() if profile == "private" else WebKit.NetworkSession.new(str(DATA / name / "data"), str(DATA / name / "cache"))
            made.connect("download-started", self.download)
            self.sessions[profile] = made
        return self.sessions[profile]

    def download(self, _session, download):
        view = download.get_web_view()
        page = next((p for p in self.pages.values() if p.view is view), None)
        key = str(id(download))

        def tell(state):
            if page:
                response = download.get_response()
                name = Path(download.get_destination() or "").name
                page.say("download", download={"key": key, "name": name, "received": download.get_received_data_length(), "total": response.get_content_length() if response else 0, "state": state})

        def place(_download, name):
            folder = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DOWNLOAD) or str(DATA)
            download.set_destination(str(Path(folder) / name))
            return True

        download.set_allow_overwrite(True)
        download.connect("decide-destination", place)
        download.connect("received-data", lambda *_: tell("going"))
        download.connect("finished", lambda *_: tell("done"))
        download.connect("failed", lambda *_: tell("failed"))

    def open(self):
        self.next += 1
        made = Window(self, f"w{self.next}")
        self.windows[made.name] = made
        return made

    def closed(self, win):
        for name in [name for name, page in self.pages.items() if page.win is win]:
            self.pages.pop(name).view.try_close()
        del self.windows[win.name]
        return False

    def ask(self, page, what, done):
        self.next += 1
        self.asks[f"ask{self.next}"] = done
        page.say("ask", ask=f"ask{self.next}", what=what)

    def layout(self, win, message):
        slots = {slot["id"]: slot for slot in message["slots"]}
        for name, page in self.pages.items():
            if page.win is not win:
                continue
            slot = slots.get(name)
            page.clip.set_visible(bool(slot))
            if not slot:
                continue
            left, top, right, bottom = slot["clip"]
            win.pages.move(page.clip, left, top)
            page.clip.set_size_request(round(right - left), round(bottom - top))
            page.view.set_size_request(round(slot["w"]), round(slot["h"]))
            where = Gsk.Transform().translate(Graphene.Point().init(slot["x"] - left, slot["y"] - top)).scale(slot["scale"], slot["scale"])
            page.clip.set_child_transform(page.view, where)
            page.clip.set_opacity(slot["opacity"])
            if slot["radii"] != page.radii:
                page.radii = slot["radii"]
                page.style.load_from_string("* { border-radius: %s; }" % " ".join(f"{r}px" for r in page.radii))

    def hear(self, win, m):
        def reply(value):
            win.tell({"t": "reply", "seq": m["seq"], "value": value})

        page, kind = self.pages.get(m.get("id")), m["t"]
        if kind == "start":
            version = ".".join(str(f()) for f in (WebKit.get_major_version, WebKit.get_minor_version, WebKit.get_micro_version))
            shown = type(Gdk.Display.get_default()).__name__
            reply({"name": "D. The system's own engine", "engine": f"WebKitGTK {version}, GTK {Gtk.get_major_version()}.{Gtk.get_minor_version()}, {shown}", "patches": PATCHES, "samples": f"http://127.0.0.1:{self.port}/samples/", "check": os.environ.get("LAB_CHECK"), "window": win.name, "first": len(self.windows) == 1 and not win.started})
            win.started = True
            for event in win.arrivals:
                win.event(event)
            win.arrivals = []
        elif kind == "create":
            self.pages[m["id"]] = Page(self, win, m["id"], m["url"], m["profile"])
            win.tell({"t": "again"})
        elif kind == "layout":
            self.layout(win, m)
        elif kind == "still":
            if not win.asked:
                win.probe(*win.at)
        elif kind == "over":
            win.answered(m)
        elif kind == "close" and page:
            page.win.pages.remove(page.clip)
            del self.pages[m["id"]]
        elif kind == "act" and page:
            page.act(m["act"])
        elif kind == "answer":
            self.asks.pop(m["ask"])(m["yes"], m.get("value"))
        elif kind == "claim":
            self.claims = m["keys"]
        elif kind == "uiFocus":
            win.ui.grab_focus()
        elif kind == "base":
            self.base.load_from_string("window.lab { background: %s; }" % m["color"])
        elif kind == "newWindow":
            self.open()
        elif kind == "toWindow":
            reply(self.move(page, m.get("window")))
        elif kind == "fullWindow":
            win.window.fullscreen() if m["full"] else win.window.unfullscreen()
        elif kind == "windows":
            reply([{"id": w.name, "title": w.window.get_title()} for w in self.windows.values() if w is not win])
        elif kind == "stats":
            own, sorted_ = processes(), sorted(self.probes)
            part = lambda q: sorted_[int((len(sorted_) - 1) * q)] if sorted_ else 0  # noqa: E731
            reply({"processes": len(own), "memory": sum(map(memory, own)), "probes": [len(sorted_), part(0.5), part(0.95), part(1)]})
        elif kind == "idle":
            own = processes()
            before = cpu(own)
            GLib.timeout_add(m["ms"], lambda: reply({"cpuPercentOfOneCore": (cpu(own) - before) / m["ms"] * 100}))
        elif kind == "script" and page:
            def ran(view, result):
                try:
                    reply(json.loads(view.call_async_javascript_function_finish(result).to_json(0) or "null"))
                except GLib.Error as error:
                    reply({"error": error.message})
            page.view.call_async_javascript_function(m["code"], -1, None, None, None, None, ran)
        elif kind == "input":
            self.play(m)
            reply(True)
        elif kind == "grab":
            self.film = subprocess.Popen(["ffmpeg", "-loglevel", "error", "-y", "-f", "x11grab", "-draw_mouse", "0", "-framerate", "120", "-video_size", f"960x1", "-i", f"{os.environ['DISPLAY']}+0,{m['y']}", "-f", "rawvideo", "-pix_fmt", "bgr0", str(DATA / "film.raw")])
            GLib.timeout_add(800, lambda: reply(True))
        elif kind == "grabbed":
            self.film.send_signal(signal.SIGINT)
            self.film.wait()
            reply({"adapter": "x11grab", "frames": self.develop((DATA / "film.raw").read_bytes(), 960 * 4)})
        elif kind == "shot":
            subprocess.run(["import", "-window", "root", str(DATA / f"{m['name']}.png")], check=False)
            reply(True)
        elif kind == "done":
            (DATA / "result.json").write_text(json.dumps(m["result"], indent=2, ensure_ascii=False))
            self.gtk.quit()
        elif "seq" in m:
            reply({"error": f"{kind} is not possible here"})

    @staticmethod
    def develop(raw, width):
        frames, before = [], None
        for at in range(0, len(raw) - width + 1, width):
            line = raw[at : at + width]
            if line == before:
                continue
            before, runs = line, []
            for p in range(0, width, 4):
                colour = line[p] | line[p + 1] << 8 | line[p + 2] << 16
                if runs and runs[-1][0] == colour:
                    runs[-1][1] += 1
                else:
                    runs.append([colour, 1])
            frames.append({"at": at / width * 1000 / 120, "merged": 1, "runs": runs})
        return frames

    @staticmethod
    def play(m):
        steps = {
            "move": lambda: ["mousemove", str(m["x"]), str(m["y"])],
            "down": lambda: ["mousedown", "1"],
            "up": lambda: ["mouseup", "1"],
            "wheel": lambda: ["click", "--repeat", "2", "5"],
            "text": lambda: ["type", m["text"]],
        }
        subprocess.Popen(["xdotool", *steps[m["kind"]]()])

    def move(self, page, to):
        win = self.windows.get(to) if to else self.open()
        if not page or not win:
            return False
        old, page.win = page.win, win
        old.pages.remove(page.clip)
        page.clip.set_visible(False)
        win.pages.put(page.clip, 0, 0)
        arrive = {"on": "arrive", "page": {"id": page.name, "url": page.view.get_uri() or "", "profile": page.profile, "title": page.view.get_title() or ""}}
        win.event(arrive) if win.started else win.arrivals.append(arrive)
        old.over = None
        old.ui.set_can_target(True)
        old.event({"on": "depart", "id": page.name})
        return True


sys.exit(App().gtk.run([]))
