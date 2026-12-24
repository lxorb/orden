import json
import os
import random
from collections import Counter
from contextlib import suppress
from typing import Any
from playwright.sync_api import Browser, BrowserContext, Error, Page
from harness import Drive, harmless
from kit import DESK
from tabs_kit import WS

DRIVE = Drive(__file__)
FROM, COUNT = int(os.environ.get("WALK_FROM", "1")), int(os.environ.get("WALK_COUNT", "3"))
TRACE = os.environ.get("WALK_TRACE", "")
STEPS = 24
NOTES = [f"N{at}" for at in range(4)]
SAID = f"""
() => {{
  const ws = {WS}
  const notes = [...new Set(ws.tabs.map((tab) => tab.note))]
  return {{
    drafts: notes.filter((note) => note.path === null).map((note) => note.text),
    tabs: ws.tabs.map((tab) => tab.path ?? tab.note.text).sort(),
    shape: JSON.stringify(ws.layout().frame, ['kind', 'along', 'fraction', 'sides', 'pane', 'tabs', 'active', 'linked', 'path', 'doc']),
    space: ws.activeSpaceId,
    slot: ws.windowSlot,
  }}
}}
"""
KEPT = f"""
async () => {{
  await Promise.allSettled(window.owed ?? [])
  await {WS}.writesSettled()
  {WS}.persist()
  await {WS}.persisted
}}
"""
LATER = """
() => {
  for (const key of Object.keys(localStorage)) if (key.startsWith('orden:window-left:')) localStorage.setItem(key, '1')
}
"""
FILES = f"""
async () => {{
  const ws = {WS}
  const all = []
  for (const one of ws.spaces) for (const name of {json.dumps(NOTES)}) {{
    const text = await ws.noteText(`${{one.root.replace(/\\/+$/, '')}}/${{name}}.md`).catch(() => null)
    if (text !== null) all.push(text)
  }}
  return all
}}
"""
STEP = {
    "draft": f"(_, words) => {{ {WS}.openUnsaved('note', '').note.replace(words, true) }}",
    "type": f"""async (pick, words) => {{
      const ws = {WS}
      const files = ws.files.filter((one) => /^N\\d\\.md$/.test(one.name))
      const file = files[pick % files.length]
      if (!file) return false
      await ws.openEntry(file.path)
      const note = ws.tabs.find((tab) => tab.path === file.path)?.note
      if (!note) return false
      const at = note.live.text.length
      note.live.edit([{{ from: at, to: at, insert: `${{words}}\\n` }}])
      return true
    }}""",
    "open": f"async (pick) => {{ const {{ files }} = {WS}; const one = files[pick % files.length]; if (one) await {WS}.openEntry(one.path) }}",
    "split": f"(pick) => {{ if ({WS}.panes.count < 4) {WS}.split(pick % 2 ? 'row' : 'column') }}",
    "space": f"async (pick) => {{ await {WS}.showSpace({WS}.spaces[pick % {WS}.spaces.length].id) }}",
    "front": f"(pick) => {{ const ws = {WS}; const all = ws.tabs.filter((tab) => ws.panes.at(tab.paneId)); if (all.length) ws.activate(all[pick % all.length].id) }}",
    "undo": f"async () => {{ await {WS}.reopenClosed() }}",
    "shut": f"""async (pick) => {{
      const ws = {WS}
      const all = ws.tabs.filter((tab) => ws.panes.at(tab.paneId))
      const one = all[pick % (all.length || 1)]
      if (!one) return null
      await ws.close(one.id)
      return one.path === null ? one.note.text : null
    }}""",
}
PLANTED = """
IDBObjectStore.prototype.put = ((put) => function (value, ...key) {
  if (this.name !== 'drafts') return put.call(this, value, ...key)
  const { doc } = value
  CHANGED
})(IDBObjectStore.prototype.put)
"""
PLANTS = {
    "words written down empty": PLANTED.replace("CHANGED", "return put.call(this, doc ? { ...value, doc: ' ' } : value)"),
    "words written down for two windows": PLANTED.replace(
        "CHANGED",
        "put.call(this, { ...value, session: 'orden:workspace:9', ...(doc ? { doc: `${doc} ` } : {}) }); return put.call(this, value)",
    ),
}
class Walk:
    def __init__(self, browser: Browser, seed: int, plant: str = "") -> None:
        self.dice = random.Random(seed)
        self.context: BrowserContext = DRIVE.context(browser, **DESK)
        if plant:
            self.context.add_init_script(plant)
        self.live: list[Page] = []
        self.fresh: dict[Page, set[str]] = {}
        self.drafts: set[str] = set()
        self.maybe: set[str] = set()
        self.typed: set[str] = set()
        self.said: list[str] = []
        self.made = 0
    def wrong(self, why: str) -> None:
        raise SystemExit(why)
    def open(self) -> Page:
        page = self.context.new_page()
        page.on("pageerror", lambda error: None if harmless(error) else DRIVE.wrong(f"a page error: {error}"))
        DRIVE.open(page)
        DRIVE.wait_for(page, f"{WS}.restored", "the tabs of a window")
        self.live.append(page)
        self.fresh[page] = set()
        return page
    def token(self) -> str:
        self.made += 1
        return f"WORDS{self.made:03}W"
    def step(self, page: Page, what: str, wait: bool) -> None:
        pick, words = self.dice.randrange(1000), self.token()
        waits = wait or what in ("draft", "type", "shut")
        run = f"([pick, words]) => {{ const doing = ({STEP[what]})(pick, words); (window.owed ??= []).push(doing); return {'doing' if waits else 'null'} }}"
        came = page.evaluate(run, [pick, words])
        if what == "draft":
            self.fresh[page].add(words)
        elif what == "type" and came:
            self.fresh[page].add(f"file {words}")
        elif what == "shut" and came:
            for one in [*self.drafts, *(each for each in self.fresh[page] if not each.startswith("file "))]:
                if one in came:
                    self.maybe.add(one)
    def kept(self, page: Page) -> None:
        for one in self.fresh[page]:
            (self.typed if one.startswith("file ") else self.drafts).add(one.removeprefix("file "))
        self.fresh[page] = set()
    def keep(self, page: Page) -> None:
        page.evaluate(KEPT)
        self.kept(page)
    def close(self, page: Page) -> None:
        self.kept(page)
        self.live.remove(page)
        with page.expect_event("close"):
            page.close(run_before_unload=True)
    def crash(self, *pages: Page) -> None:
        for page in pages:
            for one in self.fresh[page]:
                self.maybe.add(one.removeprefix("file "))
            self.live.remove(page)
            with page.expect_event("crash"):
                try:
                    page.goto("chrome://crash", timeout=5000)
                except Error:
                    pass
            page.close()
    def reload(self, page: Page) -> None:
        self.keep(page)
        was = page.evaluate(SAID)
        page.reload(wait_until="domcontentloaded")
        DRIVE.ready(page)
        DRIVE.wait_for(page, f"{WS}.restored", "the tabs after a reload")
        self.same(page, was, "a reload")
    def same(self, page: Page, was: dict[str, Any], what: str) -> None:
        held = f"(was) => {{ const now = ({SAID})(); return was.every((one) => now.tabs.includes(one)) }}"
        try:
            page.wait_for_function(held, arg=was["tabs"], timeout=8000, polling=50)
        except Error:
            self.wrong(f"{what} lost a tab: {was['tabs']} became {page.evaluate(SAID)['tabs']}")
        now = page.evaluate(SAID)
        if now["tabs"] == was["tabs"] and '"active":-1' not in was["shape"] and [now[one] for one in ("shape", "space", "slot")] != [was[one] for one in ("shape", "space", "slot")]:
            self.wrong(f"{what} brought back another arrangement: {was} became {now}")
    def counted(self) -> Counter[str]:
        held = [text for page in self.live for text in page.evaluate(SAID)["drafts"]]
        return Counter(one for one in self.drafts | self.maybe for text in held if one in text)
    def once(self) -> None:
        for one, many in self.counted().items():
            if many > 1 and one not in self.typed:
                self.wrong(f"{one} is open {many} times")
    def settled(self) -> None:
        for page in self.live:
            self.keep(page)
        page = self.live[0]
        page.evaluate(LATER)
        self.open()
        due = self.drafts - self.maybe
        come = f"(missing) => {{ const {{ drafts }} = ({SAID})(); return missing.some((one) => drafts.some((text) => text.includes(one))) }}"
        for at in range(60):
            counted = self.counted()
            missing = sorted(one for one in due if not counted[one])
            if not missing:
                break
            with suppress(Error):
                self.live[at % len(self.live)].wait_for_function(come, arg=missing, timeout=250)
        else:
            self.wrong(f"{missing} are in no window")
        self.once()
        for one in self.live:
            self.keep(one)
        files, drafts = page.evaluate(FILES), [text for one in self.live for text in one.evaluate(SAID)["drafts"]]
        for one in self.typed - self.maybe:
            many = sum(text.count(one) for text in files)
            if many > 1 or not (many or any(one in text for text in drafts)):
                self.wrong(f"{one} is in the files {many} times and in no draft")
    def walk(self) -> None:
        page = self.open()
        for space in ("", "Other"):
            if space:
                page.evaluate(f"async (name) => {{ await {WS}.addSpace(name) }}", space)
                DRIVE.wait_for(page, f"{WS}.activeSpace.name === 'Other'", "the other space")
            DRIVE.seed(page, *(f"# {name}\n\nWords about {name}.\n" for name in NOTES))
        for _ in range(STEPS):
            page = self.dice.choice(self.live)
            what = self.dice.choice([*STEP, "draft", "type", "window", "close", "crash", "reload", "keep", "power", "later"])
            self.said.append(f"{what} in window {self.live.index(page)} of {len(self.live)}")
            if what in STEP:
                self.step(page, what, self.dice.random() < 0.6)
            elif what == "window" and len(self.live) < 3:
                self.open()
            elif what == "close":
                self.close(page)
            elif what == "crash":
                self.crash(page)
            elif what == "reload":
                self.reload(page)
            elif what == "keep":
                self.keep(page)
            elif what == "power":
                for one in self.live:
                    self.keep(one)
                first = [one for one in (page.evaluate(SAID) for page in self.live) if one["slot"] == 0]
                self.crash(*self.live)
                again = self.open()
                for one in first:
                    self.same(again, one, "a start after the power went")
            elif what == "later":
                page.evaluate(LATER)
            if not self.live:
                self.open()
            if TRACE:
                DRIVE.say(f"{self.said[-1]} -> {[page.evaluate(SAID) for page in self.live]}")
            self.once()
        for _ in range(2):
            self.settled()
            for one in self.live:
                self.keep(one)
            self.crash(*self.live)
            self.open()
        self.settled()
@DRIVE.part(bare=True)
def windows_that_come_and_go(browser: Browser) -> None:
    for seed in range(FROM, FROM + COUNT):
        walk = Walk(browser, seed)
        try:
            walk.walk()
            DRIVE.say(f"seed {seed} kept all of its words")
        except (SystemExit, Error) as gave:
            DRIVE.wrong(f"seed {seed} after {' / '.join(walk.said)}: {gave}")
        walk.context.close()
@DRIVE.part(bare=True)
def the_walk_finds_what_is_planted(browser: Browser) -> None:
    for what, plant in PLANTS.items():
        for seed in range(1, 5):
            walk = Walk(browser, seed, plant)
            try:
                walk.walk()
            except SystemExit as gave:
                DRIVE.say(f"{what}: {gave}")
                break
            finally:
                walk.context.close()
        else:
            DRIVE.wrong(f"four walks did not notice {what}")
raise SystemExit(DRIVE.play("windows that open, close, crash and start again lose no words and open none twice"))
