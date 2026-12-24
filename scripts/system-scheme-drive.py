from __future__ import annotations
import argparse
import json
import pathlib
import subprocess
import sys
import threading
import time
from typing import Any
from drive_scheme import clicked
from native_app import Driven, box, run, waited

PAGE = b"""<!doctype html><title>scheme</title><p>a page
<script>
const media = matchMedia('(prefers-color-scheme: dark)')
const say = () => fetch('/heard', { method: 'POST', body: JSON.stringify(media.matches ? 'dark' : 'light') }).catch(() => {})
media.addEventListener('change', say)
setInterval(say, 500)
say()
</script>"""
LISTEN = """(() => { const i = window.__TAURI_INTERNALS__; window.__schemeHeard = [];
  const handler = i.transformCallback((event) => window.__schemeHeard.push(event && event.payload));
  return i.invoke('plugin:event|listen', { event: 'tauri://theme-changed', target: { kind: 'Any' }, handler })
    .then(() => 'listening', (error) => 'refused: ' + error) })()"""
STATE = """(async () => {
  let native = null
  try { native = await window.__TAURI_INTERNALS__.invoke('plugin:window|theme', { label: 'main' }) } catch (error) { native = 'refused: ' + error }
  return {
    app: document.documentElement.dataset.theme ?? null,
    media: matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    native,
    heard: window.__schemeHeard ?? null,
    background: getComputedStyle(document.body).backgroundColor,
  }
})()"""
class Mac:
    def wear(self, scheme: str) -> None:
        dark = "true" if scheme == "dark" else "false"
        subprocess.run(
            ["osascript", "-e", f'tell application "System Events" to tell appearance preferences to set dark mode to {dark}'],
            check=True,
        )
    def worn(self) -> str:
        said = subprocess.run(["defaults", "read", "-g", "AppleInterfaceStyle"], capture_output=True, text=True)
        return "dark" if said.stdout.strip() == "Dark" else "light"
    def close(self) -> None:
        pass
class Windows:
    KEY = r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize"
    def wear(self, scheme: str) -> None:
        import ctypes
        import winreg
        light = 0 if scheme == "dark" else 1
        with winreg.CreateKeyEx(winreg.HKEY_CURRENT_USER, self.KEY, 0, winreg.KEY_SET_VALUE) as key:
            winreg.SetValueEx(key, "AppsUseLightTheme", 0, winreg.REG_DWORD, light)
            winreg.SetValueEx(key, "SystemUsesLightTheme", 0, winreg.REG_DWORD, light)
        result = ctypes.c_size_t(0)
        ctypes.windll.user32.SendMessageTimeoutW(0xFFFF, 0x001A, 0, "ImmersiveColorSet", 0x0002, 5000, ctypes.byref(result))
    def worn(self) -> str:
        import winreg
        try:
            with winreg.OpenKey(winreg.HKEY_CURRENT_USER, self.KEY) as key:
                return "light" if winreg.QueryValueEx(key, "AppsUseLightTheme")[0] else "dark"
        except OSError:
            return "light"
    def close(self) -> None:
        pass
class Portal:
    XML = """<node><interface name="org.freedesktop.portal.Settings">
  <method name="ReadAll"><arg type="as" name="namespaces" direction="in"/><arg type="a{sa{sv}}" name="value" direction="out"/></method>
  <method name="Read"><arg type="s" name="namespace" direction="in"/><arg type="s" name="key" direction="in"/><arg type="v" name="value" direction="out"/></method>
  <method name="ReadOne"><arg type="s" name="namespace" direction="in"/><arg type="s" name="key" direction="in"/><arg type="v" name="value" direction="out"/></method>
  <signal name="SettingChanged"><arg type="s" name="namespace"/><arg type="s" name="key"/><arg type="v" name="value"/></signal>
  <property name="version" type="u" access="read"/>
</interface></node>"""
    PATH = "/org/freedesktop/portal/desktop"
    NAMESPACE = "org.freedesktop.appearance"
    def __init__(self) -> None:
        from gi.repository import Gio, GLib
        self.Gio, self.GLib = Gio, GLib
        self.scheme = "light"
        self.asked: list[str] = []
        self.bus: Any = None
        self.owned = threading.Event()
        self.loop = GLib.MainLoop()
        self.info = Gio.DBusNodeInfo.new_for_xml(self.XML).interfaces[0]
        threading.Thread(target=self.loop.run, daemon=True).start()
        GLib.idle_add(self.own)
        if not self.owned.wait(10):
            raise SystemExit("the stand-in portal never owned org.freedesktop.portal.Desktop")
    def own(self) -> bool:
        def acquired(bus: Any, _name: str) -> None:
            self.bus = bus
            bus.register_object(self.PATH, self.info, self.call, self.property_of, None)
        self.Gio.bus_own_name(
            self.Gio.BusType.SESSION,
            "org.freedesktop.portal.Desktop",
            self.Gio.BusNameOwnerFlags.NONE,
            acquired,
            lambda *_: self.owned.set(),
            None,
        )
        return False
    def value(self) -> Any:
        return self.GLib.Variant("u", 1 if self.scheme == "dark" else 2)
    def call(self, _bus: Any, _sender: str, _path: str, _interface: str, method: str, params: Any, invocation: Any) -> None:
        GLib = self.GLib
        self.asked.append(method)
        args = params.unpack()
        if method == "ReadAll":
            wanted = args[0]
            found = {self.NAMESPACE: {"color-scheme": self.value()}} if not wanted or self.NAMESPACE in wanted else {}
            invocation.return_value(GLib.Variant("(a{sa{sv}})", (found,)))
        elif (args[0], args[1]) != (self.NAMESPACE, "color-scheme"):
            invocation.return_dbus_error("org.freedesktop.portal.Error.NotFound", "no such setting")
        elif method == "Read":
            invocation.return_value(GLib.Variant("(v)", (GLib.Variant("v", self.value()),)))
        else:
            invocation.return_value(GLib.Variant("(v)", (self.value(),)))
    def property_of(self, *_: Any) -> Any:
        return self.GLib.Variant("u", 2)
    def wear(self, scheme: str) -> None:
        self.scheme = scheme
        done = threading.Event()
        def send() -> bool:
            self.bus.emit_signal(
                None,
                self.PATH,
                "org.freedesktop.portal.Settings",
                "SettingChanged",
                self.GLib.Variant("(ssv)", (self.NAMESPACE, "color-scheme", self.value())),
            )
            done.set()
            return False
        self.GLib.idle_add(send)
        done.wait(5)
    def worn(self) -> str:
        return self.scheme
    def close(self) -> None:
        print(f"the portal was asked: {sorted(set(self.asked))}", flush=True)
        self.loop.quit()
def system() -> Mac | Windows | Portal:
    if sys.platform == "darwin":
        return Mac()
    if sys.platform == "win32":
        return Windows()
    return Portal()
def walk(app: Driven, args: argparse.Namespace) -> None:
    args.out.mkdir(parents=True, exist_ok=True)
    desk = system()
    app.ends.append(desk.close)
    was = desk.worn()
    app.ends.append(lambda: desk.wear(was))
    desk.wear("light")
    site = app.site(PAGE)
    app.output = open(args.out / "app.log", "wb")
    app.start()
    seen: list[dict[str, Any]] = []
    print(f"listening for the window's theme: {app.eval(LISTEN)}", flush=True)
    box(app, app.opened(site.url))
    for worn, chosen in [
        ("light", "system"),
        ("dark", "system"),
        ("dark", "light"),
        ("dark", "light, reloaded"),
        ("light", "dark"),
        ("light", "dark, reloaded"),
        ("light", "system"),
        ("dark", "system"),
    ]:
        scheme, _, reloaded = chosen.partition(", ")
        want = worn if scheme == "system" else scheme
        if desk.worn() != worn:
            desk.wear(worn)
        if reloaded:
            app.reload()
        else:
            clicked(app, scheme)
        if scheme != "system":
            site.said.clear()
            box(app, app.opened(site.url + scheme))
        def agreed() -> Any:
            state = app.eval(STATE)
            said = [state.get("app"), state.get("media"), state.get("native"), site.said[-1:]] if isinstance(state, dict) else []
            return state if said == [want, want, want, [want]] else None
        since = time.monotonic()
        state = waited(agreed, 20) or app.eval(STATE)
        state = state if isinstance(state, dict) else {"error": state}
        state.update(system=worn, chosen=chosen, ms=round((time.monotonic() - since) * 1000), page=site.said[-1] if site.said else None)
        seen.append(state)
        print(f"the system wears {worn} and Orden {chosen}: {json.dumps(state)}", flush=True)
        for part in ["app", "media", "native", "page"]:
            if state.get(part) != want:
                cause = " (known, #3113)" if sys.platform == "win32" and (part, scheme, want, state.get(part)) == ("native", "system", "dark", "light") else ""
                app.wrong.append(f"the system wears {worn}, Orden {chosen}, and {part} is {state.get(part)}{cause}")
    (args.out / "seen.json").write_text(json.dumps({"seen": seen, "wrong": app.wrong}, indent=1), encoding="utf-8")
if __name__ == "__main__":
    run(walk, lambda parser: parser.add_argument("--out", type=pathlib.Path, default=pathlib.Path("system-scheme")))
