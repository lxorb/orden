from playwright.sync_api import Page
from harness import Drive
from kit import DESK
from tabs_kit import WS, front_is, tab, tree

DRIVE = Drive(__file__)
FILLER = "\n\n".join(f"Paragraph {at} of the body, here to make the note tall." for at in range(60))
LONG = f"# Smoke\n\n## Smoke rises\n\nA line with **stout** in it.\n\n{FILLER}\n"
SHORT = "# Second\n\nThe second note says quinine and nothing else.\n"
DRAWN = """
(words) => {
  const walk = document.createTreeWalker(document.querySelector('.cm-content'), NodeFilter.SHOW_TEXT)
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    if (!node.textContent.includes(words)) continue
    const style = getComputedStyle(node.parentElement)
    return { weight: Number(style.fontWeight), size: parseFloat(style.fontSize) }
  }
  return { weight: 0, size: 0 }
}
"""
SCROLLED = "document.querySelector('.cm-scroller').scrollTop"
def shows(page: Page, name: str, own: str, other: str) -> None:
    page.locator(tab(name)).click()
    front_is(DRIVE, page, name, "its tab was pressed")
    page.locator(".cm-line:visible").first.click()
    page.keyboard.press("Control+End")
    DRIVE.waited(page, f"document.querySelector('.cm-content')?.innerText.includes('{own}')", f"{name}'s own words")
    DRIVE.check(other not in page.locator(".cm-content").inner_text(), f"{name} shows the words of the other note")
@DRIVE.part(**DESK)
def writes_shows_and_keeps(page: Page) -> None:
    DRIVE.seed(page, LONG, SHORT)
    DRIVE.open_note(page, "Smoke")
    plain, bold, head = (page.evaluate(DRAWN, one) for one in ("A line with", "stout", "Smoke rises"))
    DRIVE.check(bold["weight"] >= 600 > plain["weight"], f"bold is drawn at {bold}, the words around it at {plain}")
    DRIVE.check(head["size"] > plain["size"], f"a heading is drawn at {head}, the body at {plain}")
    page.locator(".cm-content").hover()
    page.mouse.wheel(0, 600)
    DRIVE.wait_for(page, f"{SCROLLED} > 100", "the wheel to scroll the note")
    page.locator(".cm-line:visible").first.click()
    page.keyboard.press("Control+End")
    page.keyboard.type("\n\nTyped **marzipan** here.")
    typed = page.evaluate(DRAWN, "marzipan")
    DRIVE.check(typed["weight"] >= 600, f"bold typed into the note is drawn at {typed}")
    DRIVE.open_note(page, "Second")
    shows(page, "Smoke", "marzipan", "quinine")
    shows(page, "Second", "quinine", "marzipan")
    DRIVE.wait_for(page, f"!{WS}.tabs.some((one) => one.note.dirty)", "the words to be saved")
    page.reload()
    DRIVE.ready(page)
    tree(page)
    for name in ("Smoke", "Second"):
        page.locator("aside .row[data-path]", has_text=name).first.wait_for()
    shows(page, "Smoke", "marzipan", "quinine")
raise SystemExit(DRIVE.play("the floor holds"))
