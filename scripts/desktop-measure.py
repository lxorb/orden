import http.server
import json
import os
import pathlib
import secrets
import shutil
import statistics
import subprocess
import sys
import threading
import time
import urllib.parse
import urllib.request

import psutil

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import crash_told
from fresh_app import fresh

ROUNDS = int(os.environ.get("ROUNDS", "5"))
SETTLE = float(os.environ.get("SETTLE", "10"))
IDLE = float(os.environ.get("IDLE", "30"))
OUT = pathlib.Path(os.environ.get("OUT", "measure-out"))
MARK = "orden: launch order finished"
STATE = os.environ.get("STATE", "blurred")
STILL = {
    "blurred": "document.activeElement?.blur()",
    "focused": "await window.__TAURI_INTERNALS__.invoke('plugin:window|set_focus', { label: 'main' }).catch(() => null);"
    " document.querySelector('.cm-content')?.focus()",
}
LOOKED = (
    "(async () => { %s; await new Promise((done) => setTimeout(done, 500));"
    " return { focus: document.hasFocus(), editing: !!document.querySelector('.cm-focused'),"
    " animations: document.getAnimations().filter((one) => one.playState === 'running').length } })()"
)
LINUX = sys.platform.startswith("linux")
OPENED = (
    "(() => { window.__webAt = performance.now(); orden.workspace.openPage(%s); return true })()"
)
LOADED = (
    "(() => { const one = orden.pages.each().find(([, page]) => page.title === %s && !page.loading);"
    " return one ? performance.now() - window.__webAt : null })()"
)


class Site(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        title = urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query).get("title", ["page"])[0]
        body = (
            "<!doctype html><meta charset=utf-8><title>%s</title>"
            "<style>body{font:16px system-ui;margin:2rem}</style><h1>%s</h1>%s"
            % (title, title, "<p>Words of a page measured in a web tab.</p>" * 200)
        ).encode()
        self.send_response(200)
        self.send_header("content-type", "text/html; charset=utf-8")
        self.send_header("cache-control", "no-store")
        self.send_header("content-length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *_):
        pass


SITE = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Site)
threading.Thread(target=SITE.serve_forever, daemon=True).start()


def say(*what):
    print("[measure]", *what, flush=True)


def config_of(identifier):
    if sys.platform == "win32":
        return pathlib.Path(os.environ["APPDATA"]) / identifier
    if sys.platform == "darwin":
        return pathlib.Path.home() / "Library" / "Application Support" / identifier
    return pathlib.Path(os.environ.get("XDG_CONFIG_HOME") or pathlib.Path.home() / ".config") / identifier


def kind_of(one):
    try:
        line = one.cmdline()
        name = one.name()
    except psutil.Error:
        return "gone"
    typed = next((a.split("=", 1)[1] for a in line if a.startswith("--type=")), None)
    return f"{name}:{typed}" if typed else name


def thread_names(pid):
    found = {}
    if not LINUX:
        return found
    try:
        for tid in os.listdir(f"/proc/{pid}/task"):
            try:
                found[int(tid)] = pathlib.Path(f"/proc/{pid}/task/{tid}/comm").read_text().strip()
            except OSError:
                pass
    except OSError:
        pass
    return found


class Build:
    def __init__(self, name, argv, identifier):
        self.name, self.argv, self.identifier = name, argv, identifier
        self.config = config_of(identifier)
        self.proc = None
        self.log = open(OUT / f"{name}.log", "ab")
        self.rows = []
        self.first = None

    def arm(self):
        self.secret = secrets.token_hex(32)
        self.config.mkdir(parents=True, exist_ok=True)
        (self.config / "automation.json").write_text(
            json.dumps({"port": 0, "secret": self.secret, "eval": True, "pid": 0})
        )

    def endpoint(self, seconds=90):
        stop = time.monotonic() + seconds
        while time.monotonic() < stop:
            try:
                said = json.loads((self.config / "automation.json").read_text(encoding="utf-8-sig"))
                if said.get("port"):
                    return int(said["port"]), int(said.get("pid") or 0)
            except (OSError, ValueError):
                pass
            time.sleep(0.05)
        raise RuntimeError(f"{self.name}: the automation endpoint never opened")

    def eval(self, code, timeout=5):
        body = json.dumps({"verb": "eval", "args": {"code": code, "yes": True}, "rest": []}).encode()
        asked = urllib.request.Request(
            f"http://127.0.0.1:{self.port}/",
            data=body,
            headers={"authorization": f"Bearer {self.secret}", "content-type": "application/json"},
        )
        try:
            with urllib.request.urlopen(asked, timeout=timeout) as said:
                got = json.loads(said.read())
                return got.get("value") if got.get("ok") else None
        except Exception:
            return None

    def start(self):
        self.arm()
        began = time.time() * 1000
        self.proc = subprocess.Popen(
            self.argv, stdout=self.log, stderr=subprocess.STDOUT, cwd=str(pathlib.Path(self.argv[0]).parent)
        )
        self.port, self.pid = self.endpoint()
        endpoint = time.time() * 1000 - began
        stop = time.monotonic() + 90
        seen = None
        while time.monotonic() < stop:
            seen = self.eval(
                "(() => { const m = performance.getEntriesByName(%s)[0]; "
                "return { origin: performance.timeOrigin, mark: m ? performance.timeOrigin + m.startTime : null } })()"
                % json.dumps(MARK)
            )
            if seen and seen.get("mark"):
                break
            time.sleep(0.05)
        if not seen or not seen.get("mark"):
            raise RuntimeError(f"{self.name}: the page never marked '{MARK}'")
        return began, endpoint, seen

    def tree(self):
        found = {}
        for root in {self.proc.pid, self.pid} - {0}:
            try:
                one = psutil.Process(root)
                found[one.pid] = one
                for kid in one.children(recursive=True):
                    found[kid.pid] = kid
            except psutil.Error:
                pass
        return list(found.values())

    def memory(self):
        uss = rss = pss = 0
        kinds = {}
        procs = self.tree()
        for one in procs:
            try:
                try:
                    full = one.memory_full_info()
                except psutil.AccessDenied:
                    full = one.memory_info()
            except psutil.Error:
                continue
            uss += getattr(full, "uss", 0)
            rss += full.rss
            pss += getattr(full, "pss", 0)
            kind = kind_of(one)
            kinds[kind] = kinds.get(kind, 0) + (getattr(full, "pss", 0) or getattr(full, "uss", 0) or full.rss)
        mb = lambda n: round(n / 1048576, 1)
        return {
            "uss": mb(uss) if uss else None,
            "pss": mb(pss) if pss else None,
            "rss": mb(rss),
            "processes": len(procs),
            "by": {k: mb(v) for k, v in sorted(kinds.items())},
        }

    def times(self):
        procs, threads = {}, {}
        for one in self.tree():
            try:
                spent = one.cpu_times()
                procs[one.pid] = (kind_of(one), spent.user + spent.system)
                names = thread_names(one.pid)
                for thread in one.threads():
                    threads[(one.pid, thread.id)] = (procs[one.pid][0], names.get(thread.id, "?"), thread.user_time + thread.system_time)
            except psutil.Error:
                pass
        return procs, threads

    def idle(self):
        procs, threads = self.times()
        time.sleep(IDLE)
        after, after_threads = self.times()
        by, busy = {}, []
        for pid, (kind, spent) in after.items():
            used = (spent - procs.get(pid, (kind, 0.0))[1]) / IDLE * 100
            by[kind] = round(by.get(kind, 0) + used, 2)
        for key, (kind, name, spent) in after_threads.items():
            used = (spent - threads.get(key, (kind, name, 0.0))[2]) / IDLE * 100
            if used >= 0.1:
                busy.append((round(used, 2), kind, name))
        busy.sort(reverse=True)
        return round(sum(by.values()), 2), dict(sorted(by.items(), key=lambda one: -one[1])), busy[:12]

    def web(self, at):
        title = f"measured {at} {secrets.token_hex(4)}"
        url = f"http://127.0.0.1:{SITE.server_address[1]}/?{urllib.parse.urlencode({'title': title})}"
        if self.eval(OPENED % json.dumps(url)) is not True:
            raise RuntimeError(f"{self.name}: no web tab could be opened")
        stop = time.monotonic() + 60
        took = None
        while time.monotonic() < stop and took is None:
            took = self.eval(LOADED % json.dumps(title))
            time.sleep(0.02)
        if took is None:
            raise RuntimeError(f"{self.name}: the web tab never showed its page's title")
        time.sleep(SETTLE)
        samples = []
        for _ in range(3):
            samples.append(self.memory())
            time.sleep(3)
        return round(took), sorted(samples, key=lambda s: s["rss"])[1]

    def stop(self):
        procs = self.tree()
        for one in procs:
            try:
                one.terminate()
            except psutil.Error:
                pass
        _, alive = psutil.wait_procs(procs, timeout=10)
        for one in alive:
            try:
                one.kill()
            except psutil.Error:
                pass
        psutil.wait_procs(alive, timeout=10)
        self.proc = None
        time.sleep(2)

    def setup(self):
        fresh(self.config)
        began, endpoint, seen = self.start()
        crash_told.told(self.port, self.secret)
        time.sleep(5)
        self.first = round(seen["mark"] - began)
        say(self.name, "first start, fresh profile: endpoint", round(endpoint), "ms, ready", self.first, "ms")
        self.stop()

    def round(self, at):
        began, endpoint, seen = self.start()
        row = {"round": at, "endpoint": round(endpoint), "ready": round(seen["mark"] - began)}
        time.sleep(SETTLE)
        if STATE == "focused" and LINUX and shutil.which("xdotool"):
            for one in self.tree():
                subprocess.run(["xdotool", "search", "--onlyvisible", "--pid", str(one.pid), "windowactivate"], capture_output=True, check=False)
        row["page"] = self.eval(LOOKED % STILL[STATE], 10)
        row["cpu"], row["cpu by"], row["busy threads"] = self.idle()
        samples = []
        for _ in range(3):
            samples.append(self.memory())
            time.sleep(3)
        row["memory"] = sorted(samples, key=lambda s: s["rss"])[1]
        row["web ms"], row["web memory"] = self.web(at)
        say(self.name, json.dumps(row))
        self.rows.append(row)
        self.stop()


def memory_of(row):
    held = row["memory"]
    return held["pss"] or held["uss"] or held["rss"]


def memory_name(rows):
    held = rows[0]["memory"] if rows else {}
    return "PSS" if held.get("pss") else "USS" if held.get("uss") else "RSS"


def web_memory_of(row):
    held = row["web memory"]
    return held["pss"] or held["uss"] or held["rss"]


METRICS = [
    ("ready ms", lambda row: row["ready"]),
    ("idle cpu %", lambda row: row["cpu"]),
    ("memory MB", memory_of),
    ("web tab open ms", lambda row: row["web ms"]),
    ("memory with a web tab MB", web_memory_of),
]


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    spec = json.loads(sys.argv[1])
    builds = [Build(one["name"], one["argv"], one["id"]) for one in spec]
    if len(builds) < 2:
        sys.exit("give the build to beat first and the ones measured against it after")
    for one in builds:
        one.setup()
    failed = []
    for at in range(ROUNDS):
        for one in builds if at % 2 == 0 else list(reversed(builds)):
            try:
                one.round(at)
            except Exception as error:
                failed.append(f"{one.name}, round {at}, failed: {error}")
                say(one.name, "round", at, "failed:", error)
                if one.proc:
                    one.stop()
    ceiling, measured = builds[0], builds[1:]
    summary = {"rounds": ROUNDS, "page while idle": STATE, "memory is": memory_name(ceiling.rows), "verdicts": {}}
    for one in builds:
        summary[one.name] = {"first start ready ms": one.first, "processes": [r["memory"]["processes"] for r in one.rows]}
        for metric, read in METRICS:
            values = [read(row) for row in one.rows]
            summary[one.name][metric] = values
            summary[one.name][f"median {metric}"] = round(statistics.median(values), 1) if values else None
        summary[one.name]["page while idle"] = [row["page"] for row in one.rows]
        summary[one.name]["memory by kind, last round"] = one.rows[-1]["memory"]["by"] if one.rows else None
        summary[one.name]["cpu by kind"] = [row["cpu by"] for row in one.rows]
        summary[one.name]["busy threads, last round"] = one.rows[-1]["busy threads"] if one.rows else None
    worse = []
    for one in measured:
        for metric, read in METRICS:
            high = [read(row) for row in ceiling.rows]
            mine = [read(row) for row in one.rows]
            if not high or not mine:
                continue
            beyond = min(mine) > max(high)
            summary["verdicts"].setdefault(one.name, {})[metric] = {
                ceiling.name: f"{min(high)} to {max(high)}",
                one.name: f"{min(mine)} to {max(mine)}",
                "worse in every round": beyond,
            }
            if beyond:
                worse.append(f"{one.name} is above {ceiling.name} in every one of {ROUNDS} rounds, {metric}: {min(mine)} to {max(mine)} against {min(high)} to {max(high)}")
    print("[summary] " + json.dumps(summary), flush=True)
    (OUT / "summary.json").write_text(
        json.dumps({"summary": summary, "rows": {one.name: one.rows for one in builds}}, indent=2)
    )
    alike = lambda row: ((row["page"] or {}).get("editing"), (row["page"] or {}).get("animations"))
    first = alike(builds[0].rows[0]) if builds[0].rows else None
    for one in builds:
        if any(alike(row) != first for row in one.rows):
            failed.append(f"{one.name}: the page did not rest as the others did: {[row['page'] for row in one.rows]}")
    for one in failed:
        print(f"::error::{one}")
    for one in worse:
        print(f"::error::{one}")
    sys.exit(1 if failed or worse else 0)


main()
