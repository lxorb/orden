from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
SEED = """
async () => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  await ws.noteFrom('# Plan\\n\\nThe plan.\\n', root)
  await ws.noteFrom('# Notes\\n\\nOld notes.\\n', root + '/Old')
  await ws.loadTree()
  const note = ws.notes.find((one) => one.name === 'Plan.md')
  await ws.openEntry(note.path, {})
  if (ws.panel !== 'tree') ws.showPanel('tree')
}
"""
SIDE = """
() => [...document.querySelectorAll('.side [role="menuitem"]')].map((row) => ({
  label: row.querySelector('.orden-row-label')?.textContent ?? '',
  icon: !!row.querySelector('svg.mark'),
}))
"""
def centre(page, selector: str, text: str) -> tuple[float, float]:
    box = page.locator(selector, has_text=text).first.bounding_box()
    if box is None:
        raise RuntimeError(f"no {text}")
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
def drive(browser: Browser) -> None:
    context = browser.new_context(viewport={"width": 1100, "height": 720}, color_scheme="light", reduced_motion="reduce")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    page.evaluate(SEED)
    wait_for(page, "document.querySelector('.row[data-path$=\"/Old\"]')", "the folder row")
    page.wait_for_timeout(500)
    page.locator('.row[data-path$="/Old"]').first.click(button="right")
    wait_for(page, "document.querySelector('[role=menu] .orden-row')", "the folder's menu")
    x, y = centre(page, "[role=menu] .orden-row", "New note inside")
    page.mouse.move(x - 30, y, steps=4)
    page.mouse.move(x, y, steps=4)
    page.wait_for_timeout(450)
    rows = page.evaluate(SIDE)
    say(f"resting on New note inside shows {rows}")
    shot(page, "01-rest-on-the-row")
    if not rows:
        wrong("resting the pointer on the row did not open its submenu")
        if page.locator("[data-more]").count():
            page.locator("[data-more]").first.click()
            page.wait_for_timeout(400)
            shot(page, "02-after-the-caret")
        context.close()
        return
    if [row["label"] for row in rows if not row["icon"]]:
        wrong(f"submenu rows without an icon: {rows}")
    if page.locator(".side [role=menuitem]", has_text="New canvas").count() == 0:
        wrong("no New canvas in the submenu")
    tx, ty = centre(page, ".side [role=menuitem]", "New canvas")
    page.mouse.move(tx, ty, steps=12)
    page.wait_for_timeout(500)
    still = page.evaluate(SIDE)
    say(f"after the diagonal move into the submenu: {[row['label'] for row in still]}")
    shot(page, "02-into-the-submenu")
    if not still:
        wrong("the submenu closed while the pointer crossed the rows below toward it")
    rx, ry = centre(page, "[role=menu] .rows[data-level='0'] .orden-row", "Rename")
    page.mouse.move(rx, ry, steps=2)
    page.mouse.move(rx + 4, ry, steps=2)
    page.wait_for_timeout(700)
    if page.evaluate(SIDE):
        wrong("resting on a plain row left the submenu open")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    page.locator('.row[data-path$="/Old"]').first.click(button="right")
    wait_for(page, "document.querySelector('[role=menu] .orden-row')", "the folder's menu again")
    page.locator("[role=menu] .orden-row", has_text="New note inside").first.focus()
    page.keyboard.press("ArrowRight")
    page.wait_for_timeout(300)
    focused = page.evaluate("() => document.activeElement?.closest('.side') ? document.activeElement.textContent : null")
    say(f"Right arrow puts the focus on {focused!r}")
    shot(page, "03-right-arrow")
    if not focused or "New note" not in focused:
        wrong("Right arrow did not open the submenu with the focus on its first row")
    page.keyboard.press("ArrowLeft")
    page.wait_for_timeout(300)
    if page.evaluate(SIDE):
        wrong("Left arrow did not close the submenu")
    context.close()
def main() -> int:
    return DRIVE.run(drive, "a submenu opens on a rest of the pointer, by click and by keys, and shows icons")
raise SystemExit(main())
