import json
from typing import Any
import kit
from harness import Drive
from tree_kit import write

DRIVE = Drive(__file__)
NOTES = {
    "This week.md": "#work/plan\n\n- [ ] write the plan\n- [x] read the paper\n- [ ] send the ledger\n",
    "Ink.md": "---\npages: 150\n---\n\n#work/ideas\n\nA study of ink.\n",
    "Paper.md": "---\npages: 420\n---\n\n#later\n\nThe wear of ink on paper.\n",
    "Archive/Kestrel.md": "#later\n\nA kestrel hangs on the wind.\n",
    "Open.md": "What is to do:\n\n```query\ntask-todo:\n```\n",
}
OFF_CENTRE = """() => [...document.querySelectorAll('aside .star, aside .swap, aside .tick')].map((one) => {
  const [out, mark] = [one, one.querySelector('svg')].map((it) => it.getBoundingClientRect())
  const off = (at, size) => mark[at] + mark[size] / 2 - out[at] - out[size] / 2
  return [one.className.split(' ')[0], off('x', 'width'), off('y', 'height')]
}).filter(([, x, y]) => Math.hypot(x, y) > 0.5)"""
def ask(page: Any, words: str) -> None:
    page.locator("aside input.query").fill(words)
def finds(page: Any, words: str, *names: str) -> None:
    ask(page, words)
    found = "[...document.querySelectorAll('aside .group .note')].map((one) => one.textContent.trim().replace(/^~/, '')).sort()"
    want = json.dumps(json.dumps(sorted(names), separators=(",", ":")))
    if not DRIVE.waited(page, f"!window.ordenApp.search.running && JSON.stringify({found}) === {want}", f"{words!r} to find {names}"):
        DRIVE.wrong(f"{words!r} found {page.evaluate(found)}")
def text(page: Any, name: str) -> str:
    said = "(name) => { const ws = window.ordenApp.workspace; return ws.noteText(ws.notes.find((one) => one.name === name).path) }"
    return str(page.evaluate(said, name))
def opened(page: Any) -> None:
    page.evaluate("() => window.ordenApp.workspace.showPanel('search')")
    page.locator("aside input.query").wait_for()
@DRIVE.part(**kit.DESK)
def words(page) -> None:
    write(page, NOTES)
    opened(page)
    tag = page.locator("aside .line", has=page.locator("[data-tag='work']"))
    tag.locator(".twist").click()
    page.locator("aside [data-tag='work/plan']").wait_for()
    DRIVE.check(page.locator("aside input.query").input_value() == "", "a press on a tag's chevron searched for it")
    page.locator("aside [data-tag='work']").click()
    finds(page, "tag:work", "Ink", "This week")
    finds(page, "[pages:>200]", "Paper")
    finds(page, "ink", "Ink", "Paper")
    finds(page, '"wear of ink"', "Paper")
    finds(page, "ink -wear", "Ink")
    finds(page, "kestrl", "Kestrel")
    page.evaluate("() => { const ws = window.ordenApp.workspace; ws.excluded.toggle(ws.activeSpace.root + '/Archive') }")
    finds(page, "kestrel")
    ask(page, "ta")
    page.locator("aside .suggest button").filter(has_text="tag:").first.click()
    DRIVE.wait_for(page, "document.querySelector('aside input.query').value.startsWith('tag:')", "the offered word taken")
    finds(page, "task-todo:", "This week")
    page.locator("aside .line", has_text="send the ledger").locator("input[type=checkbox]").click()
    DRIVE.waited(page, "document.querySelectorAll('aside .hit').length === 1", "the ticked task to leave the open ones")
    DRIVE.check("- [x] send the ledger" in text(page, "This week.md"), "a tick in the results is not in the note")
    finds(page, "paper", "Paper", "This week")
    page.get_by_role("button", name="Replace", exact=True).click()
    page.locator('aside input[aria-label="Replace with"]').fill("vellum")
    page.locator("aside .tick").first.wait_for()
    DRIVE.check(page.evaluate(OFF_CENTRE) == [], f"marks off the centre of their buttons: {page.evaluate(OFF_CENTRE)}")
    page.locator("aside .line", has_text="read the").locator('[role=checkbox]').click()
    page.locator("aside .apply").click()
    DRIVE.wait_for(page, "async () => (await window.ordenApp.workspace.noteText('/Notes/Paper.md')).includes('ink on vellum')", "the word replaced")
    DRIVE.check("read the paper" in text(page, "This week.md"), "a hit unticked before replacing was replaced")
@DRIVE.part(**kit.DESK)
def fence(page) -> None:
    write(page, NOTES)
    DRIVE.open_note(page, "Open")
    rows = page.locator(".orden-query:visible .orden-row")
    DRIVE.waited(page, "document.querySelectorAll('.orden-query .orden-row').length === 2", "two open tasks in the note")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.locator("article.orden-write .orden-query input[data-task]").first.click()
    DRIVE.wait_for(page, "document.querySelectorAll('article.orden-write .orden-query input[data-task]').length === 1", "the ticked task gone")
    DRIVE.check(rows.count() == 1, "a ticked task is still among the open ones")
    DRIVE.check("- [x] write the plan" in text(page, "This week.md"), "a tick in a query is not in its note")
@DRIVE.part(**kit.DESK)
def papers(page) -> None:
    kit.put(page, "/Notes/Kestrel study.pdf", kit.pdf([["nothing"], ["the kestrel hangs above"]]), "application/pdf")
    kit.put(page, "/Notes/Ink study.pdf", kit.pdf([["a study of ink"]]), "application/pdf")
    read = "Number(/pchars=(\\d+)/.exec(document.querySelector('[data-search]')?.dataset.search)?.[1]) >= 40"
    hit = "[...document.querySelectorAll('aside .hit')].some((one) => one.textContent.includes('Page {0}'))"
    for when in ("once the space is opened", "after another restart"):
        page.reload(wait_until="domcontentloaded")
        DRIVE.ready(page)
        opened(page)
        DRIVE.wait_for(page, read, f"both papers read {when}", 60)
        for words, at in (("kestrel", 2), ("study of ink", 1)):
            ask(page, words)
            DRIVE.wait_for(page, hit.format(at), f"{words!r} in a paper {when}")
raise SystemExit(DRIVE.play("search finds words, tags, tasks and papers, and ticks and replaces in the notes"))
