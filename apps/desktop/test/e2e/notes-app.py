import os
from typing import Any

os.environ["ORDEN_APP"] = "notes"
os.environ["TAURI_ENV_PLATFORM"] = "android"
import harness  # noqa: E402
import kit  # noqa: E402

FOLDER = harness.APP / "dist-notes"
harness.build(FOLDER)
DRIVE = harness.Drive(__file__, folder=FOLDER)
check, wait_for, waited = DRIVE.check, DRIVE.wait_for, DRIVE.waited
WS = "window.ordenApp.workspace"
ROW = ".panels:not(.right) [role=treeitem]"
MENU = "[role=menuitem]"
HERON = "# Heron\n\n" + "\n\n".join(f"Reed {at} bends over the water by [[Other]] #reeds." for at in range(1, 90))
CYCLE = """async (times) => {
  const ws = window.ordenApp.workspace
  const note = ws.notes.find((one) => one.name.startsWith('Heron'))
  const until = async (done) => {
    for (let at = 0; at < 500 && !done(); at++) await new Promise((go) => setTimeout(go, 10))
    if (!done()) throw new Error('the note did not open or close in time')
  }
  window.__gone ??= []
  for (let at = 0; at < times; at++) {
    await ws.openEntry(note.path, { activate: true })
    await until(() => window.orden?.dom.isConnected && window.orden.state.doc.length > 1000)
    await new Promise((go) => requestAnimationFrame(() => requestAnimationFrame(go)))
    window.__gone.push(new WeakRef(window.orden))
    await ws.closeActive()
    await until(() => ws.active?.note?.path !== note.path)
  }
}"""
def there(name: str) -> str:
    return f"{WS}.files.some((one) => one.path.endsWith('/{name}.md'))"
def in_front(name: str) -> str:
    return f"{WS}.panel === null && {WS}.active?.path?.endsWith('/{name}.md')"
def opened(page: Any, name: str) -> None:
    page.evaluate(f"() => {WS}.showPanel('tree')")
    page.locator(f"{ROW}[data-path$='/{name}.md']").tap()
    wait_for(page, in_front(name), f"{name} opened from the list")
def held(page: Any, name: str) -> str:
    return page.evaluate(f"{WS}.files.find((one) => one.path.endsWith('/{name}.md')).path")
@DRIVE.part(**kit.PHONE)
def a_note_is_made_moved_found_and_deleted(page: Any) -> None:
    kinds = page.evaluate("() => [...window.ordenApp.hiddenKinds.shown]")
    check(kinds == ["note", "canvas", "pages"], f"Orden Notes offers {kinds}")
    more = page.evaluate("() => ['terminals', 'chats', 'time'].filter((one) => one in window.ordenApp)")
    check(not more, f"the Orden Notes build carries {more}")
    DRIVE.seed(page, "# Keeper\n\nStays where it is.", folder="Birds")
    DRIVE.phone_add(page).tap()
    wait_for(page, f"{WS}.panel === null && {WS}.active?.doc === ''", "a new note")
    page.locator(".cm-content:focus").wait_for()
    page.keyboard.type("Falcon hovers above the field.")
    wait_for(page, f"{WS}.active?.doc?.includes('Falcon hovers')", "the words in the note")
    page.evaluate(f"async () => {WS}.rename(await {WS}.save({WS}.active), 'Kestrel.md')")
    wait_for(page, there("Kestrel"), "the note renamed")
    birds = held(page, "Birds/Keeper").rsplit("/", 1)[0]
    page.evaluate(f"([from, into]) => {WS}.move(from, into)", [held(page, "Kestrel"), birds])
    wait_for(page, f"{WS}.active?.path?.endsWith('/Birds/Kestrel.md')", "the note in its folder, still in front")
    page.evaluate(f"() => {WS}.showPanel('search')")
    page.locator("[data-panel=search] input").first.fill("hovers")
    page.locator("[data-panel=search] .hit").first.tap()
    wait_for(page, in_front("Birds/Kestrel"), "the note found by its words")
    page.evaluate(f"(path) => {WS}.remove(path, false)", held(page, "Birds/Kestrel"))
    wait_for(page, f"!{there('Kestrel')} && {there('Birds/Keeper')}", "the note alone deleted")
@DRIVE.part(**kit.PHONE)
def back_walks_out_one_step_at_a_time(page: Any) -> None:
    DRIVE.seed(page, "# Alpha\n\nThe first.", "# Beta\n\nThe second.", "# Gamma\n\nThe third.")
    opened(page, "Alpha")
    tabs = page.evaluate(f"{WS}.tabs.length")
    opened(page, "Beta")
    check(page.evaluate(f"{WS}.tabs.length") == tabs, "a tap in the list opened a tab beside the one shown")
    page.go_back()
    waited(page, f"{WS}.panel === 'tree' && (history.state?.ordenDepth ?? 0) === 0", "Back from a note showing the list, then leaving")
    page.evaluate(f"() => {WS}.showPanel('search')")
    wait_for(page, "history.state?.ordenDepth === 1", "Search with the notes to go back to")
    page.go_back()
    waited(page, f"{WS}.panel === 'tree'", "Back from Search showing the notes")
    page.locator(f"{ROW}[data-path$='/Gamma.md']").click(button="right")
    page.locator(MENU, has_text="Open in new tab").tap()
    wait_for(page, f"{WS}.active?.path?.endsWith('/Gamma.md')", "Gamma in a tab of its own")
    check(page.evaluate(f"{WS}.tabs.length") == tabs + 1, "Open in new tab opened none")
@DRIVE.part(**kit.PHONE)
def a_closed_note_is_let_go(page: Any) -> None:
    DRIVE.seed(page, HERON, "# Other\n\nSomething else.\n")
    DRIVE.open_note(page, "Other")
    cdp = page.context.new_cdp_session(page)
    def nodes() -> int:
        for _ in range(3):
            cdp.send("HeapProfiler.collectGarbage")
        return int(cdp.send("Memory.getDOMCounters")["nodes"])
    page.evaluate(CYCLE, 10)
    start = nodes()
    page.evaluate(CYCLE, 10)
    some = max(nodes() - start, 200)
    page.evaluate(CYCLE, 30)
    many = nodes() - start
    kept = page.evaluate("window.__gone.filter((one) => one.deref()).length")
    check(kept == 0, f"{kept} of 50 closed notes still hold their editor")
    check(many <= 3 * some, f"40 opened and closed notes left {many} elements behind, 10 left {some}")
raise SystemExit(DRIVE.play("Orden Notes makes, finds, moves and deletes a note on a phone, and Back walks out step by step"))
