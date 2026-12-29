import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
COUNT = 1000
HELD = 600
LINES = [f"Line {row}: the kestrel hangs above the field and the wind keeps on." for row in range(1, 41)]
THUMB = ".navigator .page:visible"
WATCH = """() => {
  window.__held = 0
  new PerformanceObserver((list) => {
    for (const one of list.getEntries()) window.__held = Math.max(window.__held, one.duration)
  }).observe({ type: 'longtask' })
}"""
def arrived(page, number: int, what: str) -> None:
    says = f"document.querySelector('footer .page')?.textContent.trim() === '{number} / {COUNT}'"
    DRIVE.wait_for(page, says, f"{what}: page {number} of {COUNT}", 30)
    sheet = page.locator(".pages:visible .sheet").filter(has=page.get_by_text(str(number), exact=True))
    sheet.locator("canvas.there").first.wait_for()
def few(page, sort: str, what: str) -> None:
    count = page.locator(sort).count()
    DRIVE.check(0 < count <= 40, f"{count} {what} of {COUNT} are in the document at once")
def answered(page, what: str) -> None:
    held = page.evaluate("() => { const held = window.__held; window.__held = 0; return held }")
    DRIVE.check(held < HELD, f"the app stood still for {held:.0f} ms {what}")
@DRIVE.part(**kit.DESK)
def thousand_pages(page) -> None:
    ck.paper(DRIVE, page, kit.pdf([LINES, LINES]), "Thin")
    kit.put(page, "/Notes/Thick.pdf", kit.pdf([LINES] * COUNT), "application/pdf")
    page.evaluate(WATCH)
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    row = page.locator("[data-panel=tree]").get_by_text("Thick").first
    row.click()
    arrived(page, 1, "opened")
    answered(page, "while the PDF opened")
    few(page, ".pages:visible .sheet", "pages")
    page.evaluate("() => window.ordenApp.workspace.showPanel('outline')")
    page.locator(THUMB).nth(1).focus()
    few(page, THUMB, "thumbnails")
    page.locator(THUMB).first.hover()
    page.mouse.wheel(0, 10_000_000)
    last = page.locator(f"{THUMB}[aria-label='Page {COUNT}']")
    last.wait_for()
    few(page, THUMB, "thumbnails")
    page.keyboard.press("Enter")
    arrived(page, 2, "Enter on the thumbnail that held the focus")
    page.mouse.wheel(0, 10_000_000)
    last.click()
    arrived(page, COUNT, "the last thumbnail pressed")
    few(page, ".pages:visible .sheet", "pages")
    page.evaluate("() => window.ordenApp.workspace.closeActive()")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    row.click()
    arrived(page, COUNT, "opened again")
    answered(page, "on the way to the last page and back")
    page.locator(".pages:visible").focus()
    page.keyboard.press("Control+f")
    page.keyboard.type("Line 7")
    tally = "document.querySelector('.pages .find .tally')?.textContent"
    DRIVE.wait_for(page, f"{tally} === '{COUNT} of {COUNT}'", "one hit on each page, counted on from the page in front", 60)
    answered(page, "while the words of every page were read")
raise SystemExit(DRIVE.play(f"a PDF of {COUNT} pages opens, turns to its end and opens again without holding the app"))
