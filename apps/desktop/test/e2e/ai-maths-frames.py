import http.server
import json
import os
import statistics
import time
from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
SHORT = 10
LONG = int(os.environ.get("PAIRS", "150"))
BUDGET = 1500
STREAMED = (
    "Take $f(x) = x^3 + \\sin x$ so $f'(x) = 3x^2 + \\cos x$ and $\\int_0^1 f = \\tfrac14 + 1 - \\cos 1$.\n\n"
    "$$\n\\sum_{k=1}^{n} k^2 = \\frac{n(n+1)(2n+1)}{6}\n$$\n\n"
    "With $A = \\begin{pmatrix} 2 & 1 \\\\ 0 & 3 \\end{pmatrix}$ we get $\\det A = 6$ and $\\operatorname{tr} A = 5$; "
    "the series $\\sum 1/k^2 = \\pi^2/6$ and $e^{i\\pi} + 1 = 0$ hold, as does $\\lim_{x\\to0} \\frac{\\sin x}{x} = 1$.\n\n"
    "$$\n\\begin{aligned} \\nabla \\cdot \\mathbf{E} &= \\rho / \\varepsilon_0 \\\\ "
    "\\nabla \\times \\mathbf{B} &= \\mu_0 \\mathbf{J} \\end{aligned}\n$$\n\n"
    "```python\nfor k in range(10):\n    print(k ** 2)\n```\n\nSo $\\binom{n}{2} = \\frac{n(n-1)}{2}$ in the end."
)
class Model(http.server.BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: object) -> None:
        return
    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Headers", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._cors()
        self.end_headers()
    def do_GET(self) -> None:  # noqa: N802
        raw = json.dumps({"data": [{"id": "fake-small", "name": "Fake Small", "context_length": 32000}]}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self._cors()
        self.end_headers()
        self.wfile.write(raw)
    def do_POST(self) -> None:  # noqa: N802
        self.rfile.read(int(self.headers.get("Content-Length") or 0))
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        try:
            for at in range(0, len(STREAMED), 16):
                event = {"model": "fake-small", "choices": [{"delta": {"content": STREAMED[at : at + 16]}}]}
                self.wfile.write(f"data: {json.dumps(event)}\n\n".encode())
                self.wfile.flush()
                time.sleep(0.03)
            done = {"model": "fake-small", "choices": [{"delta": {}, "finish_reason": "stop"}]}
            self.wfile.write(f"data: {json.dumps(done)}\n\ndata: [DONE]\n\n".encode())
            self.wfile.flush()
        except OSError:
            return
SETUP = """(base) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
}"""
SEED = r"""async (pairs) => {
  const chat = await window.ordenApp.aiChats()
  const space = window.ordenApp.workspace.activeSpace.id
  const R = String.raw
  const answer = (at) => [
    R`## Step ${at}`,
    R`Let $f(x) = x^{${at % 7 + 2}} + \sin(${at}x)$ and $g(x) = e^{-x^2/${at + 1}}$. Then $f'(x) = ${at % 7 + 2}x^{${at % 7 + 1}} + ${at}\cos(${at}x)$, while $\int_0^\infty g(x)\,dx = \tfrac{\sqrt{\pi}}{2}\sqrt{${at + 1}}$ and $\sum_{k \ge 1} k^{-2} = \pi^2/6$.`,
    '',
    '$$',
    R`\sum_{k=1}^{n} \frac{1}{k^2} = \frac{\pi^2}{6} - \int_n^\infty \frac{\{t\}}{t^3}\,dt + O\left(\frac{1}{n^{${at}}}\right)`,
    '$$',
    '',
    R`For $A = \begin{pmatrix} ${at} & 1 \\ 0 & ${at + 1} \end{pmatrix}$ the eigenvalues are $\lambda_1 = ${at}$ and $\lambda_2 = ${at + 1}$, so $\det A = ${at * (at + 1)}$, $\operatorname{tr} A = ${2 * at + 1}$ and $\|A\|_F^2 = ${at * at + (at + 1) * (at + 1) + 1}$.`,
    '',
    '$$',
    R`\begin{aligned} \nabla \cdot \mathbf{E} &= \frac{\rho}{\varepsilon_0} \\ \nabla \times \mathbf{B} &= \mu_0 \mathbf{J} + \mu_0 \varepsilon_0 \frac{\partial \mathbf{E}}{\partial t} \end{aligned}`,
    '$$',
    '',
    R`- $a_{${at}} = \binom{${at + 4}}{2}$`,
    R`- $b = \lim_{x \to 0} \frac{\sin x}{x} = 1$`,
    R`- $c = \sqrt[3]{${at}}$ and $\mathbb{E}[X] = \int x\,dP$`,
    '',
    '```python',
    ...Array.from({ length: 8 }, (_, i) => `value_${i} = ${at} * ${i} + sum(range(${i}))`),
    '```',
    '',
    R`So the answer to question ${at} is $x_{${at}} = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}$.`,
  ].join('\n')
  const turns = []
  for (let at = 0; at < pairs; at++) {
    turns.push({ role: 'you', text: R`Question ${at}: what is $\int_0^{${at}} x^2\,dx$?` })
    turns.push({ role: 'model', text: answer(at) })
  }
  chat.continueFrom(turns, space)
  return chat.head?.id ?? null
}"""
REVEAL = """async (pairs) => {
  const box = document.querySelector('.ask .talk')
  for (let tries = 0; tries < 400; tries++) {
    if (box.querySelectorAll(':scope > .said').length >= pairs) return true
    box.scrollTop = 0
    await new Promise((r) => setTimeout(r, 120))
  }
  return false
}"""
RECORD = """() => {
  const frames = []
  const loaf = []
  let last = performance.now()
  let on = true
  const tick = (now) => {
    frames.push(now - last)
    last = now
    if (on) requestAnimationFrame(tick)
  }
  requestAnimationFrame((now) => { last = now; requestAnimationFrame(tick) })
  let seen = null
  try {
    seen = new PerformanceObserver((list) => { for (const one of list.getEntries()) loaf.push(one.duration) })
    seen.observe({ type: 'long-animation-frame', buffered: false })
  } catch {}
  window.__stopRecording = () => {
    on = false
    seen?.disconnect()
    return { frames, loaf }
  }
}"""
MIDDLE = """() => {
  const box = document.querySelector('.ask .talk')
  box.scrollTop = (box.scrollHeight - box.clientHeight) / 2
  const r = box.getBoundingClientRect()
  return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, left: r.left, right: r.right }
}"""
START = """() => {
  const box = document.querySelector('.ask .talk').getBoundingClientRect()
  for (const one of document.querySelectorAll('.ask .talk .answer .words > p')) {
    const r = one.getBoundingClientRect()
    if (r.top > box.top + 20 && r.top < box.top + box.height * 0.4 && r.width > 40) return { x: r.left + 2, y: r.top + 6 }
  }
  return null
}"""
RUNNING = "window.__chat.running.length > 0"
IDLE = "window.__chat.running.length === 0"
HEIGHTS = """() => {
  const box = document.querySelector('.ask .talk')
  const kept = [...box.querySelectorAll(':scope > .kept-size')]
  const skipping = box.scrollHeight
  for (const one of kept) one.classList.remove('kept-size')
  const drawn = box.scrollHeight
  for (const one of kept) one.classList.add('kept-size')
  return { kept: kept.length, skipping, drawn }
}"""
METRICS = ("TaskDuration", "ScriptDuration", "LayoutDuration", "RecalcStyleDuration")
def metrics(cdp: Any) -> dict[str, float]:
    found = {one["name"]: one["value"] for one in cdp.send("Performance.getMetrics")["metrics"]}
    return {name: float(found.get(name, 0.0)) for name in METRICS}
def hot(profile: dict[str, Any]) -> list[str]:
    nodes = profile.get("nodes", [])
    samples = profile.get("samples", [])
    deltas = profile.get("timeDeltas", [])
    spent: dict[int, float] = {}
    for sample, delta in zip(samples, deltas):
        spent[sample] = spent.get(sample, 0.0) + delta / 1000
    total: dict[str, float] = {}
    for node in nodes:
        frame = node["callFrame"]
        url = frame.get("url", "").rsplit("/", 1)[-1]
        name = f"{frame.get('functionName') or '(anonymous)'} {url}:{frame.get('lineNumber', 0) + 1}:{frame.get('columnNumber', 0) + 1}"
        total[name] = total.get(name, 0.0) + spent.get(node["id"], 0.0)
    ranked = sorted(total.items(), key=lambda one: -one[1])[:14]
    return [f"{ms:7.1f} ms {name}" for name, ms in ranked if ms > 0.5]
class Phase:
    def __init__(self, page: Page, cdp: Any, name: str, profiled: bool) -> None:
        self.page, self.cdp, self.name, self.profiled = page, cdp, name, profiled
    def __enter__(self) -> "Phase":
        self.page.evaluate(RECORD)
        self.page.wait_for_timeout(60)
        if self.profiled:
            self.cdp.send("Profiler.enable")
            self.cdp.send("Profiler.setSamplingInterval", {"interval": 200})
            self.cdp.send("Profiler.start")
        self.before = metrics(self.cdp)
        self.t0 = time.monotonic()
        return self
    def __exit__(self, *_: object) -> None:
        self.seconds = time.monotonic() - self.t0
        after = metrics(self.cdp)
        self.spent = {name: (after[name] - self.before[name]) * 1000 for name in METRICS}
        self.profile = self.cdp.send("Profiler.stop")["profile"] if self.profiled else None
        said = self.page.evaluate("window.__stopRecording()")
        self.frames: list[float] = [one for one in said["frames"] if one > 0]
        self.loaf: list[float] = said["loaf"]
    def summary(self) -> dict[str, float]:
        frames = sorted(self.frames) or [0.0]
        count = len(self.frames) or 1
        return {
            "frames": len(self.frames),
            "p50": round(statistics.median(frames), 1),
            "p95": round(frames[min(len(frames) - 1, int(len(frames) * 0.95))], 1),
            "max": round(frames[-1], 1),
            "over50": sum(1 for one in self.frames if one > 50),
            "loaf": round(sum(self.loaf)),
            "task_per_frame": round(self.spent["TaskDuration"] / count, 2),
            "script": round(self.spent["ScriptDuration"]),
            "layout": round(self.spent["LayoutDuration"]),
            "style": round(self.spent["RecalcStyleDuration"]),
            "task": round(self.spent["TaskDuration"]),
        }
def wheel(page: Page, cdp: Any, profiled: bool) -> Phase:
    spot = page.evaluate(MIDDLE)
    page.wait_for_timeout(600)
    page.mouse.move(spot["x"], spot["y"])
    with Phase(page, cdp, "wheel", profiled) as phase:
        for step in (120,) * 25 + (-120,) * 25:
            page.mouse.wheel(0, step)
            page.wait_for_timeout(20)
        page.wait_for_timeout(300)
    return phase
def select(page: Page, cdp: Any, profiled: bool, far: bool = False) -> tuple[Phase, int]:
    spot = page.evaluate(MIDDLE)
    page.wait_for_timeout(600)
    start = page.evaluate(START)
    if not start:
        wrong("no paragraph of an answer in sight to start a selection on")
        start = {"x": spot["x"], "y": spot["top"] + 30}
    page.mouse.move(start["x"], start["y"])
    with Phase(page, cdp, "far" if far else "select", profiled) as phase:
        page.mouse.down()
        steps = 40
        for at in range(1, steps + 1):
            down = (spot["bottom"] - 8 - start["y"]) * (at / steps if not far else 1)
            page.mouse.move(start["x"] + 120 + (at % 2) * 9, start["y"] + down + (at if far else 0) * 0.5)
            page.wait_for_timeout(25)
        page.mouse.up()
        page.wait_for_timeout(200)
    picked = page.evaluate("getSelection().toString().length")
    page.evaluate("getSelection().removeAllRanges()")
    return phase, picked
def far(page: Page, cdp: Any, profiled: bool) -> tuple[Phase, int]:
    return select(page, cdp, profiled, True)
def stream(page: Page, cdp: Any, profiled: bool, question: str) -> Phase:
    field = page.locator(".ask textarea")
    field.click()
    field.fill(question)
    with Phase(page, cdp, "stream", profiled) as phase:
        page.keyboard.press("Enter")
        wait_for(page, RUNNING, "the answer to start")
        wait_for(page, IDLE, "the answer to end", 120)
        page.wait_for_timeout(300)
    return phase
def chat(page: Page, cdp: Any, pairs: int, profiled: bool) -> dict[str, Any]:
    t0 = time.monotonic()
    head = page.evaluate(SEED, pairs)
    if not head:
        raise SystemExit(f"a chat of {pairs} questions was not opened")
    wait_for(page, f"document.querySelectorAll('.ask .talk > .said').length >= {min(pairs, 20)}", "the chat to draw")
    page.wait_for_timeout(800)
    opened = time.monotonic() - t0
    with Phase(page, cdp, "reveal", False) as revealing:
        if not page.evaluate(REVEAL, pairs):
            wrong(f"scrolling up never drew all {pairs} questions")
        page.wait_for_timeout(500)
    nodes = page.evaluate("document.querySelectorAll('.ask .talk *').length")
    sizes = page.evaluate(HEIGHTS)
    say(f"{pairs} questions, the chat's height with the turns out of sight skipped and drawn: {sizes}")
    if sizes["kept"] < pairs:
        wrong(f"{pairs} questions: only {sizes['kept']} turns may be skipped while out of sight")
    if abs(sizes["skipping"] - sizes["drawn"]) > 2:
        wrong(f"{pairs} questions: the turns out of sight change the chat's height when skipped ({sizes})")
    out: dict[str, Any] = {"opened": round(opened, 2), "nodes": nodes, "reveal": revealing.summary()}
    for name, run in (("wheel", wheel), ("select", select), ("far", far)):
        found = run(page, cdp, profiled)
        phase, picked = found if isinstance(found, tuple) else (found, None)
        out[name] = phase.summary()
        if picked is not None:
            out[name]["picked"] = picked
            if picked < 50:
                wrong(f"{pairs} questions: the drag selected only {picked} characters")
        if phase.profile:
            say(f"{pairs} questions, {name}, the hottest functions:\n  " + "\n  ".join(hot(phase.profile)))
    phase = stream(page, cdp, profiled, f"And now for {pairs}?")
    out["stream"] = phase.summary()
    if phase.profile:
        say(f"{pairs} questions, stream, the hottest functions:\n  " + "\n  ".join(hot(phase.profile)))
    return out
def drive(browser: Browser) -> None:
    origin = DRIVE.side(Model)
    page = DRIVE.page(browser, viewport={"width": 1400, "height": 900}, color_scheme="light")
    DRIVE.open(page)
    DRIVE.seed(page, "# Herons\n\nA heron stands still.\n")
    page.evaluate(SETUP, origin)
    DRIVE.open_note(page, "Herons")
    page.evaluate("() => window.orden.focus()")
    page.keyboard.press("Control+Shift+A")
    page.wait_for_selector(".ask textarea")
    page.wait_for_timeout(500)
    cdp = page.context.new_cdp_session(page)
    cdp.send("Performance.enable")
    page.evaluate("async () => { window.__chat = await window.ordenApp.aiChats() }")
    short = chat(page, cdp, SHORT, False)
    say(f"a chat of {SHORT} questions: {json.dumps(short)}")
    long = chat(page, cdp, LONG, True)
    say(f"a chat of {LONG} questions: {json.dumps(long)}")
    DRIVE.shot(page, "long")
    for name in ("wheel", "select", "far", "stream"):
        a, b = short[name], long[name]
        say(
            f"{name}: work a frame {a['task_per_frame']} ms short, {b['task_per_frame']} ms long; "
            f"script {a['script']} / {b['script']} ms; p95 frame {a['p95']} / {b['p95']} ms; frames over 50 ms {a['over50']} / {b['over50']}"
        )
        if name == "far":
            continue
        if b["p95"] > 2 * a["p95"] + 17:
            wrong(f"{name}: a frame in {LONG} questions ({b['p95']} ms at the 95th percentile) is far slower than in {SHORT} ({a['p95']} ms)")
        if b["over50"] > a["over50"] + max(4, b["frames"] // 20):
            wrong(f"{name}: {b['over50']} frames over 50 ms in {LONG} questions, {a['over50']} in {SHORT}")
        if name != "stream" and b["task_per_frame"] > 3 * a["task_per_frame"] + 3:
            wrong(f"{name}: {b['task_per_frame']} ms of work a frame in {LONG} questions, {a['task_per_frame']} ms in {SHORT}")
    page.context.close()
raise SystemExit(DRIVE.run(drive, "a long chat full of formulas scrolls, selects and streams as smoothly as a short one"))
