#!/usr/bin/env python3
import http.server
import json
import threading
import time
from linux_app import run
from pressing_desk import OUT, press, window

PAGES = 8771
SITE = f"http://127.0.0.1:{PAGES}"
PAGE = "<!doctype html><title>{0}</title><body style='margin:0;height:100vh;background:{1}'>{0}"
class Pages(http.server.BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass
    def do_GET(self):
        name = self.path.strip("/") or "page"
        colour = "#c8e6c9" if name == "left" else "#bbdefb"
        self.send_response(200)
        self.send_header("content-type", "text/html")
        self.end_headers()
        self.wfile.write(PAGE.format(name, colour).encode())
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", PAGES), Pages).serve_forever, daemon=True).start()
for _ in range(60):
    if run("1 + 1") == 2:
        break
    time.sleep(0.5)
def web_tab(name):
    run("(orden.workspace.openWebsite(), 'opened')")
    time.sleep(0.5)
    tab = run("orden.workspace.activeTabId")
    run(f"(orden.pages.go({json.dumps(tab)}, '{SITE}/{name}'), 'sent')")
    return tab
LEFT = web_tab("left")
time.sleep(1)
run(f"(orden.workspace.split('row', {json.dumps(LEFT)}), 'split')")
time.sleep(1)
RIGHT = web_tab("right")
time.sleep(4)
PANE_OF = "(id) => orden.workspace.tabs.find((tab) => tab.id === id).paneId"
WHO = f"JSON.stringify([orden.workspace.activeTabId, orden.workspace.panes.focusedId, ({PANE_OF})({json.dumps(LEFT)}), ({PANE_OF})({json.dumps(RIGHT)})])"
active, focused, LEFT_PANE, RIGHT_PANE = json.loads(run(WHO) or "[null,null,null,null]")
if not LEFT_PANE or LEFT_PANE == RIGHT_PANE:
    raise SystemExit(f"::error::the two web tabs are not in two panes: {run(WHO)}")
RATIO = run("devicePixelRatio") or 1
def middle(tab):
    for _ in range(40):
        sent = run(f"(() => {{ const page = orden.pages.of({json.dumps(tab)}); return page && page.shown ? page.stance.hole.getBoundingClientRect().toJSON() : null }})()")
        if isinstance(sent, dict) and sent.get("width", 0) > 10:
            left, top = window()
            return left + (sent["x"] + sent["width"] / 2) * RATIO, top + (sent["y"] + sent["height"] / 2) * RATIO
        time.sleep(0.25)
    raise SystemExit(f"::error::the page of {tab} is not on the screen")
def chosen_after(tab, pane, what):
    for _ in range(20):
        time.sleep(0.15)
        now, focused, _, _ = json.loads(run(WHO))
        if now == tab and focused == pane:
            print(f"{what}: chosen")
            return True
    failures.append(f"{what}: the tab worked in is {now}, the pane {focused}")
    print(f"::error::{what}: the tab worked in is {now}, the pane {focused}")
    return False
failures = []
for round_ in range(1, 4):
    run(f"(orden.workspace.focusPane({json.dumps(LEFT_PANE)}), 'left')")
    time.sleep(0.5)
    press(*middle(RIGHT))
    chosen_after(RIGHT, RIGHT_PANE, f"round {round_}: the right page pressed with the left pane worked in")
    press(*middle(LEFT))
    chosen_after(LEFT, LEFT_PANE, f"round {round_}: the left page pressed")
    press(*middle(RIGHT))
    chosen_after(RIGHT, RIGHT_PANE, f"round {round_}: the right page pressed again")
    run(f"(orden.workspace.focusPane({json.dumps(LEFT_PANE)}), 'left')")
    time.sleep(0.5)
    press(*middle(RIGHT))
    chosen_after(RIGHT, RIGHT_PANE, f"round {round_}: the right page, which had the keyboard, pressed")
(OUT / "choosing.json").write_text(json.dumps({"failures": failures}, indent=2))
if failures:
    raise SystemExit(f"::error::{len(failures)} presses into a page left another pane worked in")
print("every press into a page chose its tab and its pane")
