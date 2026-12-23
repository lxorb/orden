from __future__ import annotations
import json
import os
import pathlib
import re
import shutil
import subprocess
import time
from native_app import Driven, run, waited

TITLE = "system page"
WARM = "warm page"
KINDS = ("text/html", "x-scheme-handler/http", "x-scheme-handler/https")
def browser() -> str:
    for one in (shutil.which("chromium"), shutil.which("chromium-browser")):
        if one and os.access(one, os.X_OK):
            return one
    raise SystemExit("no Chromium, which names its windows after CHROME_DESKTOP, to make the system's browser")
def default_browser(share: pathlib.Path, told: pathlib.Path) -> None:
    apps = share / "applications"
    apps.mkdir(parents=True)
    script = share / "probe-browser.sh"
    script.write_text(
        "#!/bin/sh\n"
        f"printf '{{\"CHROME_DESKTOP\": \"%s\", \"GDK_BACKEND\": \"%s\"}}' \"${{CHROME_DESKTOP-}}\" \"${{GDK_BACKEND-}}\" > '{told}'\n"
        f"exec '{browser()}' --no-sandbox --no-first-run --no-default-browser-check --user-data-dir='{share / 'profile'}' \"$@\" >'{share / 'browser.log'}' 2>&1\n",
        encoding="utf-8",
    )
    script.chmod(0o755)
    (apps / "probe-browser.desktop").write_text(
        f"[Desktop Entry]\nType=Application\nName=Probe browser\nExec={script} %U\nMimeType=text/html;x-scheme-handler/http;x-scheme-handler/https;\n",
        encoding="utf-8",
    )
    for name in ("mimeapps.list", "defaults.list"):
        (apps / name).write_text("[Default Applications]\n" + "".join(f"{kind}=probe-browser.desktop\n" for kind in KINDS), encoding="utf-8")
def warmed(share: pathlib.Path, seconds: float = 240) -> float:
    began = time.monotonic()
    started = subprocess.Popen(
        [browser(), "--no-sandbox", "--no-first-run", "--no-default-browser-check", f"--user-data-dir={share / 'warm'}", f"data:text/html,<title>{WARM}</title>"],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        if not waited(lambda: classes(WARM) or started.poll() is not None, seconds) or not classes(WARM):
            raise SystemExit(f"the system's browser showed no window even when started on its own, in {seconds} s")
        return time.monotonic() - began
    finally:
        started.terminate()
        try:
            started.wait(20)
        except subprocess.TimeoutExpired:
            started.kill()
        subprocess.run(["pkill", "-KILL", "-f", str(share / "warm")], check=False)
def classes(title: str) -> list[tuple[str, str]] | None:
    tree = subprocess.run(["xwininfo", "-root", "-tree"], capture_output=True, text=True, check=False).stdout
    return [found.groups() for line in tree.splitlines() if title in line and (found := re.search(r'\("([^"]*)" "([^"]*)"\)', line))] or None
def walk(app: Driven, _: object) -> None:
    share = app.folder("system-share")
    told = share / "told.json"
    default_browser(share, told)
    app.ends.append(lambda: subprocess.run(["pkill", "-f", str(share / "profile")], check=False))
    app.env["XDG_DATA_DIRS"] = f"{share}:{os.environ.get('XDG_DATA_DIRS') or '/usr/local/share:/usr/share'}"
    for kind in KINDS:
        chosen = subprocess.run(["xdg-mime", "query", "default", kind], env=app.env, capture_output=True, text=True).stdout.strip()
        if chosen != "probe-browser.desktop":
            raise SystemExit(f"the system's program for {kind} is {chosen!r}, not the probe's")
    address = f"{app.site(f'<!doctype html><title>{TITLE}</title><p>{TITLE}'.encode()).url}page"
    print(f"the system's browser, started once on its own so its files are read from the disk, showed its window after {warmed(share):.1f} s", flush=True)
    app.start()
    put = app.eval(f"return await orden.invoke('open_address', {{ address: {json.dumps(address)} }}).then(() => true, (e) => 'refused ' + e)", 30)
    if put is not True:
        raise SystemExit(f"Orden did not hand the page to the system: {put}")
    if not waited(lambda: told.exists() and told.stat().st_size > 0, 60):
        raise SystemExit("the system's browser never started")
    given = json.loads(told.read_text(encoding="utf-8"))
    print(f"the system's browser was started with {given}", flush=True)
    for name in ("CHROME_DESKTOP", "GDK_BACKEND"):
        if given[name] != os.environ.get(name, ""):
            app.wrong.append(f"the browser Orden started was given {name}={given[name]}")
    began = time.monotonic()
    named = waited(lambda: classes(TITLE), 60)
    print(f"its window is named {named}, {time.monotonic() - began:.1f} s after it started", flush=True)
    if not named:
        tree = subprocess.run(["xwininfo", "-root", "-tree"], capture_output=True, text=True, check=False).stdout
        alive = subprocess.run(["pgrep", "-af", str(share / "profile")], capture_output=True, text=True, check=False).stdout
        said = (share / "browser.log").read_text(encoding="utf-8", errors="replace") if (share / "browser.log").exists() else ""
        print(f"the screen's windows: {[line.strip() for line in tree.splitlines() if chr(34) in line]}", flush=True)
        print(f"the browser's processes: {alive.splitlines()}", flush=True)
        print(f"the browser said: {said[-6000:]}", flush=True)
        app.wrong.append("the system's browser showed no window for the page")
    elif any("orden" in kind.lower() for _, kind in named):
        app.wrong.append(f"the system's browser shows its window as Orden's: {named}")
if __name__ == "__main__":
    run(walk)
