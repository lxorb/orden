import http.server
import json
from typing import Any
from playwright.sync_api import Browser, Page
from harness import ROOT, Drive

DRIVE = Drive(__file__, dev=True)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
FIELD = ".ask textarea"
QUESTION = {"kind": "choice", "message": "Which lake do you mean?", "choices": ["The near one", "The far one"], "wait_ms": 500}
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
        last = json.loads(self.rfile.read(int(self.headers.get("Content-Length") or 0)))["messages"][-1]
        said = json.dumps(last["content"])
        call: tuple[str, dict[str, Any]] = ("run_agent", {"prompt": "Ask about the lake", "description": "Lakes"}) if "with a helper" in said else ("ask_reader", QUESTION)
        delta: dict[str, Any] = {"content": f"Heard: {said}"}
        if last["role"] != "tool":
            delta = {"tool_calls": [{"index": 0, "id": "c1", "function": {"name": call[0], "arguments": json.dumps(call[1])}}]}
        choice = {"delta": delta, "finish_reason": "stop" if last["role"] == "tool" else "tool_calls"}
        self.close_connection = True
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream")
        self._cors()
        self.end_headers()
        self.wfile.write(f"data: {json.dumps({'model': 'fake-small', 'choices': [choice]})}\n\ndata: [DONE]\n\n".encode())
SETUP = """(base) => {
  const ai = window.ordenApp.ai
  for (const one of [...ai.providers]) ai.remove(one.id)
  const made = ai.add('compatible')
  ai.update(made.id, { name: 'Fake', baseUrl: base, model: 'fake-small' })
  ai.setDefault(made.id)
}"""
CONTRACTS = f"/@fs/{(ROOT / 'packages/contracts/src/api.ts').as_posix().lstrip('/')}"
TABLE = json.loads((ROOT / "apps/desktop/src-tauri/crates/ai/src/mcp/tools.json").read_text(encoding="utf-8"))
TOOLS = """async ([contracts, table]) => {
  const [{ needPort, providePort }, { crateTools, outputIn }, { askReader }, { callerOf }, { agentOf }, { asking }] = await Promise.all([
    import(contracts),
    import('/src/lib/ai-chat/src/chat/tools.ts'),
    import('/src/lib/agent-host/src/ask.ts'),
    import('/src/lib/automation/src/caller.ts'),
    import('/src/lib/ai-chat/src/review/changes.ts'),
    import('/src/lib/agents/src/ui/asking.svelte.ts'),
  ])
  const { invoke } = needPort('backend.web')
  providePort('backend.web', { invoke: async (command, args) => (command === 'ai_tool_table' ? table : invoke(command, args)) })
  const call = crateTools.call
  const tool = (name) => ({ name, description: name, inputSchema: { type: 'object' } })
  crateTools.list = async () => ({ instructions: '', tools: [tool('ask_reader'), tool('run_agent')] })
  crateTools.call = async (provider, mode, name, args, thread) => {
    if (name !== 'ask_reader') return call(provider, mode, name, args, thread)
    const grant = { id: agentOf(provider.id), name: provider.name, scopes: ['ask'], mode: 'unsupervised', built_in: true }
    const { result } = await askReader({ verb: name, args, caller: callerOf(grant, thread.id) })
    return outputIn({
      content: [{ type: 'text', text: JSON.stringify(result) }],
      _meta: { 'so.orden.Orden/answer': { status: 'ok', result } },
    })
  }
  window.__asking = asking
  window.__chat = await window.ordenApp.aiChats()
}"""
FACE = "document.querySelectorAll('.ask .talk [data-motion=\"shimmer\"]').length"
ENDED = "window.__chat.running.length === 0"
WAITING = "window.__asking.waiting.length"
def ready(page: Page, origin: str | None) -> None:
    DRIVE.open(page)
    if origin:
        page.evaluate(SETUP, origin)
    page.keyboard.press("Control+Shift+A")
    page.wait_for_selector(FIELD)
    page.wait_for_function("typeof window.ordenApp?.aiChats === 'function'")
    page.evaluate(TOOLS, [CONTRACTS, TABLE])
def shot(page: Page, name: str) -> None:
    page.wait_for_timeout(400)
    DRIVE.shot(page, name, clip=page.locator(".ask").bounding_box())
def choice(page: Page, words: str = "The near one", inside: str = ".ask .talk") -> Any:
    return page.locator(f"{inside} button", has_text=words)
def ask(page: Page, words: str) -> None:
    page.evaluate("() => window.__chat.newThread()")
    page.locator(FIELD).fill(words)
    page.keyboard.press("Enter")
    choice(page).wait_for(timeout=15_000)
def waits(page: Page, name: str) -> None:
    for _ in range(8):
        page.wait_for_timeout(200)
        state = page.evaluate("window.__chat.states.get(window.__chat.head.id)")
        if page.evaluate(FACE) or state != "needs-input" or choice(page).count() != 1:
            wrong(f"{name}: while it waits for an answer the chat is {state!r} with {choice(page).count()} cards")
            return
def ends(page: Page, name: str, words: str) -> None:
    wait_for(page, ENDED, f"{name}: the answer to end")
    page.wait_for_timeout(300)
    if choice(page).count() or page.evaluate(WAITING):
        wrong(f"{name}: the question is still there")
    if words not in page.locator(".ask .talk").inner_text():
        wrong(f"{name}: the chat does not say {words!r}")
def look(browser: Browser, origin: str, scheme: str) -> None:
    a = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme)
    ready(a, origin)
    say(f"{scheme}: a question is answered in the chat")
    ask(a, "Tell me about the lake")
    waits(a, "chat")
    shot(a, f"{scheme}-1-question")
    choice(a, "The far one").click()
    ends(a, "chat", "The far one")
    a.evaluate("() => { window.__chat.unfolded = true }")
    shot(a, f"{scheme}-2-answered")
    a.evaluate("() => { window.__chat.unfolded = false }")
    say(f"{scheme}: the Agents panel answers it, Stop ends it")
    ask(a, "And again")
    a.evaluate("() => window.__asking.answer(window.__asking.waiting[0].id, 'From the panel')")
    ends(a, "panel", "From the panel")
    ask(a, "Once more")
    a.locator('.ask .go[aria-label="Stop"]').click()
    ends(a, "stop", "Stopped")
    say(f"{scheme}: a helper's question stands in the chat that waits for it")
    ask(a, "Look into it with a helper")
    waits(a, "helper")
    shot(a, f"{scheme}-3-helper")
    choice(a).click()
    ends(a, "helper", "The near one")
    say(f"{scheme}: a second window shows the question and answers it")
    b = a.context.new_page()
    b.on("pageerror", lambda error: wrong(f"page error in B: {error}"))
    ready(b, None)
    ask(a, "Where is it?")
    b.evaluate("async (id) => { await window.__chat.refreshHeads(); await window.__chat.openThread(id) }", a.evaluate("window.__chat.head.id"))
    choice(b).wait_for(timeout=15_000)
    choice(b).click()
    ends(a, "two windows", "The near one")
    if b.evaluate(WAITING):
        wrong("the second window still has the question")
    b.close()
    say(f"{scheme}: the quick question answers it too")
    a.evaluate("async () => { const { quick } = await import('/src/lib/ai-chat/src/quick.svelte.ts'); quick.show() }")
    quick = '[role="dialog"][aria-label="Quick question"]'
    a.locator(f"{quick} textarea").fill("Which lake?")
    a.keyboard.press("Enter")
    choice(a, inside=quick).wait_for(timeout=15_000)
    a.wait_for_timeout(400)
    DRIVE.shot(a, f"{scheme}-4-quick")
    choice(a, inside=quick).click()
    wait_for(a, ENDED, "the quick answer to end")
    if "The near one" not in a.locator(quick).inner_text():
        wrong("the quick question does not go on with the answer")
    a.keyboard.press("Escape")
    say(f"{scheme}: a restart leaves nothing asking")
    ask(a, "A last time")
    a.wait_for_timeout(2500)
    ident = a.evaluate("window.__chat.head.id")
    a.reload()
    ready(a, None)
    a.evaluate("async (id) => { await window.__chat.refreshHeads(); await window.__chat.openThread(id) }", ident)
    a.wait_for_timeout(500)
    ends(a, "restart", "Stopped")
    a.context.close()
def drive(browser: Browser) -> None:
    origin = DRIVE.side(Model)
    for scheme in ("light", "dark"):
        look(browser, origin, scheme)
raise SystemExit(DRIVE.run(drive, "what the AI asks is shown in the chat, answered once from anywhere, and ends with the answer"))
