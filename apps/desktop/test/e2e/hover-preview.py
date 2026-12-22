import json
import time
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
TARGET = """---
title: Everything
tags:
  - one
  - two
---

# Everything

![[shot.png]]

```ts pipeline.ts
const ink = 'on glass'
export function write(words: string) {
  return ink + words
}
```

> [!tip]- Folds away
> Mind this.

| One | Two |
| --- | --- |
| 1 | 2 |

$$
e = mc^2
$$

- [ ] one
- [x] two

Text[^1].

## Later

Only this much, for a link that names the heading.

[^1]: The note.
"""
SOURCE = """# Glance

A link to [[Everything]] and one to [[Everything#Later]].
"""
SEED = """
async ([target, source]) => {
  const ws = window.ordenApp.workspace
  await ws.noteFrom(target, ws.activeSpace.root)
  await ws.noteFrom(source, ws.activeSpace.root)
  await ws.loadTree()
  return ws.notes.map((one) => one.name)
}
"""
BLOCKS = """
(root) => {
  if (!root) return null

  const fence = root.querySelector('.orden-code')
  const header = root.querySelector('.orden-fence-header')
  const callout = root.querySelector('.orden-callout')
  const table = root.querySelector('table')
  const said = (node) => (node ? getComputedStyle(node) : null)
  const fenceStyle = said(fence)
  const calloutStyle = said(callout)

  const ink = said(root).color
  const token = [...root.querySelectorAll('.orden-code span')].find(
    (one) => one.textContent.trim() && getComputedStyle(one).color !== ink,
  )

  return {
    fence: !!fence,
    caption: root.querySelector('.orden-fence-caption')?.textContent?.trim() ?? null,
    language: root.querySelector('.orden-fence-language')?.textContent?.trim() ?? null,
    header: !!header,
    keyword: token?.textContent?.trim() ?? null,
    keywordColour: token ? getComputedStyle(token).color : null,
    fenceBackground: fenceStyle?.backgroundColor ?? null,
    fenceRadius: fenceStyle?.borderTopLeftRadius ?? null,
    callout: callout ? [...callout.classList].find((one) => one.startsWith('orden-callout-')) : null,
    calloutFolds: !!root.querySelector('.orden-folded, .orden-callout .orden-fold'),
    calloutIcon: !!root.querySelector('.callout-icon'),
    calloutBar: calloutStyle?.borderLeftWidth ?? null,
    table: !!table,
    tableBorders: said(table)?.borderCollapse ?? null,
    maths: !!root.querySelector('.katex'),
    tasks: root.querySelectorAll('.orden-checkbox, input[type=checkbox]').length,
    ticked: root.querySelectorAll('.orden-task-done').length,
    picture:
      [...root.querySelectorAll('img')].map((one) => one.getAttribute('src')).find(Boolean) ??
      null,
    footnotes: root.querySelectorAll('.orden-footnote').length,
    raw: root.textContent.includes('tags:'),
  }
}
"""
INSIDE = """
() => {
  const card = document.querySelector('.orden-note-preview')
  if (!card) return null

  const body = card.querySelector('.orden-note-preview-body')
  const inner = body.querySelector('.cm-content')
  const box = card.getBoundingClientRect()

  return {
    scope: body.classList.contains('orden-write') && body.id !== 'write' ? 'write' : body.id,
    words: (inner ?? body).textContent.slice(0, 40),
    showing: [...body.querySelectorAll('.cm-line')]
      .filter((one) => {
        const line = one.getBoundingClientRect()
        const frame = body.getBoundingClientRect()
        return line.bottom > frame.top + 2 && line.top < frame.bottom - 2
      })
      .map((one) => one.textContent)
      .join(' ')
      .slice(0, 160),
    name: card.querySelector('.orden-note-preview-name')?.textContent ?? null,
    written: body.dataset.written ?? 'no',
    editor: !!inner,
    editable: inner?.getAttribute('contenteditable') ?? null,
    ...BLOCKS(body),
    animation: getComputedStyle(card).animationName,
    duration: getComputedStyle(card).animationDuration,
    rect: {
      left: Math.round(box.left),
      top: Math.round(box.top),
      right: Math.round(box.right),
      bottom: Math.round(box.bottom),
    },
    window: { width: window.innerWidth, height: window.innerHeight },
  }
}
"""
PANE_BLOCKS = """
() => {
  const pane = document.querySelector('.cm-content')
  return pane ? BLOCKS(pane) : null
}
"""
def asking(reading: str) -> str:
    return reading.replace("BLOCKS(", f"({BLOCKS.strip()})(")
PANE = """
() => {
  const content = document.querySelector('.cm-content')
  const box = content?.getBoundingClientRect()
  return {
    doc: window.orden ? window.orden.state.doc.toString().slice(0, 70) : null,
    height: box ? Math.round(box.height) : null,
    width: box ? Math.round(box.width) : null,
    panes: document.querySelectorAll('.cm-content').length,
    visible: window.orden ? window.orden.visibleRanges.map((one) => [one.from, one.to]) : null,
    html: content ? content.innerHTML.slice(0, 400) : null,
  }
}
"""
REFUSING = """
() => {
  const put = IDBObjectStore.prototype.put
  window.refusing = { on: true, times: 0 }
  IDBObjectStore.prototype.put = function (row, ...rest) {
    const asked = put.call(this, row, ...rest)
    if (window.refusing.on && this.name === 'files' && row.path.endsWith('/Everything.md')) {
      window.refusing.times += 1
      asked.addEventListener('success', () => asked.transaction.abort())
    }
    return asked
  }
}
"""
LINKED = "window.ordenApp.workspace.notes.find((one) => one.name.startsWith('Everything')).path"
EXCUSED = ("/asset/", "no such file in the space", "was rolled back")
def complain(label: str, message: object) -> None:
    if getattr(message, "type", "") != "error":
        return
    text = getattr(message, "text", "")
    where = getattr(getattr(message, "location", None), "get", lambda _k, _d: "")("url", "")
    if any(one in text or one in str(where) for one in EXCUSED):
        return
    wrong(f"[{label}] console error: {text} ({where})")
def fresh(
    browser: Browser,
    label: str,
    open_note: str = "Glance",
    finger: bool = False,
    still: bool = False,
) -> Page:
    context = browser.new_context(
        viewport={"width": 1180, "height": 820} if not finger else {"width": 420, "height": 880},
        color_scheme="light",
        has_touch=finger,
        is_mobile=finger,
        reduced_motion="reduce" if still else "no-preference",
        **(
            {}
            if not finger
            else {
                "user_agent": "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36"
                " (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36"
            }
        ),
    )
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"[{label}] page error: {error}"))
    page.on("console", lambda message: complain(label, message))
    DRIVE.open(page)
    say(f"[{label}] the space holds {page.evaluate(SEED, [TARGET, SOURCE])}")
    wait_for(page, "window.ordenApp.workspace.notes.length > 1", f"[{label}] the notes")
    for _ in range(6):
        page.evaluate(
            """async (wanted) => {
              const ws = window.ordenApp.workspace
              const note = ws.notes.find((one) => one.name.startsWith(wanted))
              await ws.openEntry(note.path, { activate: true })
            }""",
            open_note,
        )
        wait_for(
            page, "window.orden && document.querySelector('.cm-content')", f"[{label}] the editor"
        )
        page.wait_for_timeout(700)
        if page.evaluate(
            "(wanted) => window.ordenApp.workspace.active?.note?.name?.startsWith(wanted)"
            " && window.orden.state.doc.toString().includes('[[Everything]]')",
            open_note,
        ):
            return page
        say(f"[{label}] the pane holds another note; asking again")
    raise SystemExit(f"[{label}] {open_note} never arrived in the pane")
def glance(page: Page, label: str, which: int = 0) -> dict | None:
    wait_for(
        page,
        "document.querySelector('.cm-content').getBoundingClientRect().height > 0",
        f"[{label}] the pane to have a size",
    )
    drawn = f"document.querySelectorAll('.cm-content .orden-link').length > {which}"
    until = time.monotonic() + 30
    while time.monotonic() < until and not page.evaluate(f"() => !!({drawn})"):
        page.wait_for_timeout(100)
    if not page.evaluate(f"() => !!({drawn})"):
        say(f"[{label}] the pane: {json.dumps(page.evaluate(PANE), ensure_ascii=False)}")
    links = page.locator(".cm-content .orden-link")
    found = links.count()
    if found < which + 1:
        wrong(f"[{label}] the note draws {found} links, so there is none to rest on")
        return None
    link = links.nth(which)
    link.scroll_into_view_if_needed()
    page.keyboard.down("Control")
    for attempt in range(3):
        page.mouse.move(4, 4)
        page.wait_for_timeout(120)
        link.hover()
        page.wait_for_timeout(120)
        link.hover(position={"x": 3, "y": 3}, force=True)
        try:
            page.wait_for_selector(".orden-note-preview-body > *", timeout=10_000)
            break
        except Exception:
            say(f"[{label}] no card on the link yet, resting on it again")
            if attempt == 2:
                page.keyboard.up("Control")
                return None
    page.wait_for_timeout(400)
    inside = page.evaluate(asking(INSIDE))
    page.keyboard.up("Control")
    return inside
def drive_desktop(browser: Browser) -> None:
    page = fresh(browser, "desktop")
    card = glance(page, "desktop")
    if card is None:
        wrong("no hover preview at all on the desktop")
        page.context.close()
        return
    say(f"[desktop] the card: {json.dumps(card, ensure_ascii=False)}")
    shot(page, "01-preview")
    if card["scope"] != "write":
        wrong(f"the card is not a writing surface, so no prose rule reaches it: {card['scope']!r}")
    if card["name"] != "Everything":
        wrong(f"the card does not name the note: {card['name']!r}")
    if not card["editor"] or card["written"] != "yes":
        wrong(f"the card is a reading of the note rather than the note: {card}")
    if card["editable"] != "true":
        wrong(f"the note in the card cannot be written in: {card['editable']!r}")
    if not card["fence"]:
        wrong("a fenced code block came out unframed")
    if card["caption"] != "pipeline.ts":
        wrong(f"the block does not say what it is: {card['caption']!r}")
    if card["language"] != "ts":
        wrong(f"the block is not marked as its language: {card['language']!r}")
    if card["keyword"] is None:
        wrong("nothing in the code block is coloured: the fence was never highlighted")
    if card["callout"] != "orden-callout-tip":
        wrong(f"the callout is a plain quote: {card['callout']!r}")
    if not card["calloutFolds"]:
        wrong("a callout that folds is not foldable here")
    if not card["calloutIcon"]:
        wrong("the callout has no icon")
    if not card["table"]:
        wrong("the table is not a table")
    if not card["maths"]:
        wrong("the maths block was not set")
    if card["tasks"] != 2:
        wrong(f"the task boxes are {card['tasks']}, not two")
    if card["ticked"] != 1:
        wrong(f"the ticked task is not marked done: {card['ticked']} of them")
    if card["picture"] is None:
        wrong("the embedded picture drew no element at all")
    elif not card["picture"].startswith("blob:") and "#/" not in card["picture"]:
        wrong(f"the picture is not at the space's own address: {card['picture']!r}")
    if not card["raw"]:
        wrong("the front matter is not shown as its own source")
    if not card["footnotes"]:
        wrong("the footnotes were not drawn")
    if card["animation"] != "settle-in":
        wrong(f"the card does not settle in: {card['animation']!r}")
    if card["duration"] in ("0s", "0ms"):
        wrong("the card has no motion where motion is wanted")
    rect, window = card["rect"], card["window"]
    if rect["left"] < 0 or rect["right"] > window["width"] + 1:
        wrong(f"the card runs off the side: {rect} in {window}")
    if rect["top"] < 0 or rect["bottom"] > window["height"] + 1:
        wrong(f"the card runs off the bottom: {rect} in {window}")
    page.set_viewport_size({"width": 1180, "height": 2000})
    page.evaluate(
        """async () => {
          const ws = window.ordenApp.workspace
          const note = ws.notes.find((one) => one.name.startsWith('Everything'))
          await ws.openEntry(note.path, { activate: true })
        }"""
    )
    wait_for(page, "window.orden.state.doc.toString().includes('pipeline.ts')", "the note in a pane")
    page.wait_for_timeout(900)
    pane = page.evaluate(asking(PANE_BLOCKS))
    say(f"[desktop] the same note in a pane: {json.dumps(pane, ensure_ascii=False)}")
    shot(page, "02-pane")
    for what in (
        "fence",
        "caption",
        "language",
        "keywordColour",
        "fenceBackground",
        "fenceRadius",
        "callout",
        "calloutIcon",
        "calloutBar",
        "table",
        "tableBorders",
        "maths",
        "tasks",
        "ticked",
        "footnotes",
        "raw",
    ):
        if card[what] != pane[what]:
            wrong(f"{what} differs: the card says {card[what]!r}, a pane {pane[what]!r}")
    if card["picture"] != pane["picture"]:
        wrong(f"the picture differs: the card {card['picture']!r}, a pane {pane['picture']!r}")
    page.context.close()
def drive_section(browser: Browser) -> None:
    page = fresh(browser, "section")
    card = glance(page, "section", which=1)
    if card is None:
        wrong("no hover preview over a link that names a heading")
        page.context.close()
        return
    say(f"[section] the card is showing {card['showing']!r}")
    shot(page, "10-section")
    if "Only this much" not in card["showing"]:
        wrong(f"the card did not open on the heading the link names: {card['showing']!r}")
    page.context.close()
def drive_still(browser: Browser) -> None:
    page = fresh(browser, "still", still=True)
    card = glance(page, "still")
    if card is None:
        wrong("no hover preview with reduced motion asked for")
        page.context.close()
        return
    say(f"[still] the card settles in over {card['duration']}")
    shot(page, "20-reduced-motion")
    if card["duration"] not in ("0s", "0ms"):
        wrong(f"the card still moves where no motion was asked for: {card['duration']}")
    if not card["fence"]:
        wrong("the card lost its blocks along with its motion")
    page.context.close()
def drive_finger(browser: Browser) -> None:
    page = fresh(browser, "phone", finger=True)
    card = glance(page, "phone")
    shot(page, "30-phone")
    if card is None:
        say("[phone] no card over a link, which is what a screen with no hover does")
        page.context.close()
        return
    say(f"[phone] the card: {json.dumps(card['rect'])} in {json.dumps(card['window'])}")
    rect, window = card["rect"], card["window"]
    if rect["left"] < 0 or rect["right"] > window["width"] + 1:
        wrong(f"the card runs off the side of a phone: {rect} in {window}")
    if rect["top"] < 0 or rect["bottom"] > window["height"] + 1:
        wrong(f"the card runs off the bottom of a phone: {rect} in {window}")
    if card["scope"] != "write":
        wrong("the card is not a writing surface on a phone")
    page.context.close()
def drive_written(browser: Browser) -> None:
    page = fresh(browser, "written")
    if glance(page, "written", which=1) is None:
        wrong("no hover preview to write in")
        page.context.close()
        return
    page.evaluate(REFUSING)
    page.locator(".orden-note-preview .cm-line", has_text="Only this much").click()
    page.keyboard.press("End")
    page.keyboard.type(" Typed in the card")
    wait_for(page, "window.refusing.times > 0", "[written] the disk to refuse the card's words")
    page.keyboard.type(", and then more.")
    shot(page, "40-written")
    page.locator(".cm-line", has_text="A link to").click(position={"x": 2, "y": 8})
    wait_for(page, "!document.querySelector('.orden-note-preview')", "[written] the card to close")
    held = page.evaluate(f"() => window.ordenApp.workspace.documentAt({LINKED})?.latest ?? ''")
    if "Typed in the card, and then more." not in held:
        wrong(f"the words the disk refused went with the card: {held[-120:]!r}")
    page.evaluate("() => { window.refusing.on = false }")
    wait_for(page, f"window.ordenApp.workspace.documentAt({LINKED}) === null", "[written] the words to land")
    kept = page.evaluate(f"() => window.ordenApp.workspace.noteText({LINKED})")
    if "Typed in the card, and then more." not in (kept or ""):
        wrong(f"the words typed in the card never reached the file: {(kept or '')[-120:]!r}")
    if glance(page, "written", which=1) is None:
        wrong("no hover preview the second time")
    page.locator(".orden-note-preview .cm-line", has_text="Only this much").click()
    page.keyboard.press("Escape")
    wait_for(page, "!document.querySelector('.orden-note-preview')", "[written] Escape to close the card")
    page.context.close()
def main() -> int:
    with DRIVE.session() as browser:
        say("--- a glance at a note ---")
        drive_desktop(browser)
        say("--- words typed in the card while the disk refuses them ---")
        drive_written(browser)
        say("--- a glance at one heading ---")
        drive_section(browser)
        say("--- no motion asked for ---")
        drive_still(browser)
        say("--- a finger ---")
        drive_finger(browser)
    return DRIVE.verdict("the note behind a link reads exactly as the note does")
raise SystemExit(main())
