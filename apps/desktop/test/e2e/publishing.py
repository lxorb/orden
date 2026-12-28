import re

import harness
import kit
from online_kit import AWAKE, Online

from harness import Drive

DRIVE = Drive(__file__, served=False)
WORKER = Online(DRIVE)
FIXTURE = harness.SERVICE / "test" / "everything.md"
TERMS = " + ".join(f"x_{{{at}}}" for at in range(60))
NUMBERED = f"$$\na \\\\ b \\tag{{7}}\n$$\n\n$$\n\\begin{{align}} a &= {TERMS} \\tag{{1}} \\\\ b &= c \\tag{{2}} \\end{{align}}\n$$\n"
ANOTHER = f"# Another note\n\nThe other note itself.\n\n## Why it works\n\nBecause.\n\n{NUMBERED}"
SHAPE = """() => {
  const left = 'footer, p.back, p.by, .orden-note-head, .properties, .orden-fence-copy'
  const walk = (node, deep) => [...node.children].filter((one) => !one.matches(left)).map((one) => {
    if (one.matches('.tag')) return `${deep} tag`
    if (one.matches('figure.diagram') || one.querySelector(':scope > code.language-mermaid')) return `${deep} diagram`
    const named = [...one.classList].filter((name) => name !== 'orden-fence').sort()
    return [`${deep} ${[one.tagName.toLowerCase(), ...named].join('.')}`, ...walk(one, deep + 1)]
  })
  return walk(document.querySelector('#write'), 0).flat(Infinity)
}"""


@DRIVE.part(bare=True)
def the_note_itself(browser) -> None:
    [token] = WORKER.people("Ada")
    files = {"Everything.md": FIXTURE.read_text("utf-8"), "Another note.md": ANOTHER}
    space, notes = WORKER.space(token, "Field notes", files)
    slugs = [
        WORKER.request(f"/v1/spaces/{space}/publish/{note}", token, {}, method="PUT")["published"]["slug"]
        for note in notes.values()
    ]
    app = WORKER.at(browser, token, "Field notes", "Everything.md")
    app.evaluate("() => window.ordenApp.links.build(window.ordenApp.workspace.activeSpace.root)")
    DRIVE.reading(app)
    app.locator("#write .callout").first.wait_for()

    page = DRIVE.page(browser, **kit.DESK)
    asked: list[str] = []
    page.on("request", lambda request: asked.append(request.url))
    page.goto(f"{WORKER.origin}/p/{slugs[0]}")
    page.locator("#write .katex-display").first.wait_for()
    published = page.evaluate(SHAPE)
    for _ in range(40):
        if (written := app.evaluate(SHAPE)) == published:
            break
        app.wait_for_timeout(250)
    apart = [(one, two) for one, two in zip(written, published, strict=False) if one != two]
    DRIVE.check(
        written == published,
        f"the published page has {len(published)} elements, the note {len(written)}, first apart at {apart[:1]}",
    )
    elsewhere = [url for url in asked if not url.startswith((WORKER.origin, f"blob:{WORKER.origin}", "data:"))]
    DRIVE.check(not elsewhere, f"the published page asks other servers: {elsewhere}")
    for script in page.locator("script").all():
        own = not script.get_attribute("src") and "orden-fence-copy" in (script.text_content() or "")
        DRIVE.check(own, f"the published page carries a script it should not: {script.text_content()!r:.120}")
    worn = page.evaluate("() => [...document.styleSheets].some((one) => one.href?.includes('/s/'))")
    DRIVE.check(worn, "the published page does not wear the app's stylesheet")
    page.context.grant_permissions(["clipboard-read", "clipboard-write"], origin=WORKER.origin)
    code = page.locator("#write pre > code").first
    code.hover()
    page.locator("#write pre").first.get_by_role("button", name="Copy code").click()
    page.locator("#write pre").first.get_by_role("button", name="Copied").wait_for()
    DRIVE.wait_for(page, "navigator.clipboard.readText()", "the copied code")
    copied = page.evaluate("() => navigator.clipboard.readText()")
    DRIVE.check(f"{copied}\n" == code.text_content(), f"Copy code copied {copied[:80]!r}")
    page.goto(f"{WORKER.origin}/p/{slugs[1]}")
    page.locator("#write .katex-display").first.wait_for()
    for media in ("screen", "print"):
        page.emulate_media(media=media)
        first, second = page.evaluate(
            "() => [...document.querySelector('#write .katex-display').querySelectorAll('.katex-base')].map((one) => one.getBoundingClientRect().bottom)"
        )
        DRIVE.check(second - first > 10, f"two lines of a numbered formula stand {second - first} apart on {media}")
    bottom, top, right, width = page.evaluate("""() => {
      const last = [...document.querySelectorAll('#write .katex-display')].at(-1)
      const [terms, numbers] = [...last.querySelectorAll('.math-lines, .katex-tag')].map((one) => one.getBoundingClientRect())
      return [terms.bottom, numbers.top, numbers.right, innerWidth]
    }""")
    DRIVE.check(
        bottom <= top + 0.5 and right <= width,
        f"in print the numbers start at {top} and end at {right}, the formula ends at {bottom} on a page {width} wide",
    )


@DRIVE.part(bare=True)
def published_and_taken_back(browser) -> None:
    [token] = WORKER.people("Grace")
    letter = "# Letter\n\nfor everybody to read\n\n```js\nlet a = 1\n```\n"
    WORKER.space(token, "Letters", {"Letter.md": letter, "Diary.md": "# Diary\n\nmine\n"})
    page = WORKER.at(browser, token, "Letters", "Letter.md")
    page.locator("[data-note-head] button.act", has_text="Share").click()
    sheet = page.get_by_role("dialog", name="Share")
    sheet.get_by_role("tab", name="Publish").click()
    sheet.get_by_role("button", name="Publish", exact=True).click()
    link = sheet.locator('a[aria-label="Open"]')
    link.wait_for()
    slug = re.search(r"/p/([^/?#]+)", link.get_attribute("href") or "")
    if not slug:
        raise SystemExit(f"Publish gave no address: {link.get_attribute('href')!r}")
    stranger = DRIVE.page(browser, **kit.PHONE)
    stranger.goto(f"{WORKER.origin}/p/{slug.group(1)}")
    stranger.locator("#write", has_text="for everybody to read").wait_for()
    stranger.locator(".orden-fence-copy").wait_for(state="attached")
    wide, screen = stranger.evaluate("() => document.documentElement.scrollWidth"), kit.PHONE["viewport"]["width"]
    DRIVE.check(wide <= screen, f"the published page is {wide} wide on a phone {screen} wide")
    name = sheet.get_by_role("switch", name="Show my name")
    shown = name.get_attribute("aria-checked") == "true"
    DRIVE.check(("Grace" in stranger.locator("body").inner_text()) == shown, "the page's name is not what the switch says")
    sheet.get_by_role("button", name="Unpublish").click()
    sheet.get_by_role("button", name="Publish", exact=True).wait_for()
    stranger = DRIVE.page(browser, **kit.PHONE)
    gone = stranger.goto(f"{WORKER.origin}/p/{slug.group(1)}")
    DRIVE.check(gone and gone.status == 404, "a note taken back is still published")
    DRIVE.check("for everybody" not in stranger.locator("body").inner_text(), "its words are still on the page")


raise SystemExit(DRIVE.play("a published note is the note until it is taken back", start=WORKER.start, args=AWAKE))
