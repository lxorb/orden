import json
import subprocess
import time

def sway(*words):
    return json.loads(subprocess.check_output(["swaymsg", "-r", *words]))
def nodes(node, output=None):
    output = node["name"] if node.get("type") == "output" else output
    yield node, output
    for child in node.get("nodes", []) + node.get("floating_nodes", []):
        yield from nodes(child, output)
def windows(app):
    return [(node, output) for node, output in nodes(sway("-t", "get_tree")) if str(node.get("pid")) == app]
def window_node(app):
    found = [node for node, _ in windows(app)]
    found.sort(key=lambda node: node["rect"]["width"] * node["rect"]["height"])
    return found[-1] if found else None
def window_at(app):
    rect = window_node(app)["rect"]
    return rect["x"], rect["y"]
def output_of(app):
    return next((output for _, output in windows(app)), None)
def carried(app):
    subprocess.run(["swaymsg", f"[pid={app}] move container to output HEADLESS-2, focus"], check=False)
def tabs(run):
    return (
        run(
            "[...document.querySelectorAll('[data-strip] .pick[data-tab]')].map((one) => ("
            "{ id: one.dataset.tab, web: orden.pages.each().some(([id]) => id === one.dataset.tab),"
            " chosen: !!one.closest('.tab.active') }))"
        )
        or []
    )
def settled(run):
    seen, same = None, 0
    for _ in range(40):
        now = [(one["id"], one["chosen"]) for one in tabs(run)]
        same = same + 1 if now and now == seen else 0
        if same >= 3:
            return
        seen = now
        time.sleep(1)
def hole(run):
    for _ in range(60):
        sent = run(
            "(() => { const all = orden.pages.each().map(([, page]) => page.sent)"
            ".filter((one) => one && one.visible); return all[0] ? all[0].pane : null })()"
        )
        if isinstance(sent, dict) and sent.get("width", 0) > 10:
            return sent
        time.sleep(0.5)
    return None
