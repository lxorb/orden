import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
SHOTS = DRIVE.shots
LOOKS = {
    "note": "note",
    "abstract": "abstract",
    "info": "info",
    "todo": "todo",
    "tip": "tip",
    "important": "tip",
    "success": "success",
    "question": "question",
    "warning": "warning",
    "caution": "warning",
    "failure": "failure",
    "danger": "danger",
    "bug": "bug",
    "example": "example",
    "quote": "quote",
}
KINDS = list(LOOKS)
ALIASES = {
    "summary": "abstract",
    "tldr": "abstract",
    "hint": "tip",
    "check": "success",
    "done": "success",
    "help": "question",
    "faq": "question",
    "attention": "warning",
    "fail": "failure",
    "missing": "failure",
    "error": "danger",
    "cite": "quote",
}
NOTE = "# Callouts\n\n" + "".join(f"> [!{kind}]\n> The {kind} one.\n\n" for kind in KINDS)
ALIAS_NOTE = "# Other names\n\n" + "".join(f"> [!{one}]\n> Also known.\n\n" for one in ALIASES)
ODD_NOTE = (
    "# The odd ones\n\n"
    "> [!tip] Mind the gap\n> A title of the writer's own.\n\n"
    "> [!recipe]\n> A type nothing knows.\n\n"
    "> Just a quote, with **bold** in it.\n"
)
FOLD_NOTE = (
    "# Folding\n\n"
    "> [!warning]- Shut to begin with\n> Behind the sign.\n> And more behind it.\n\n"
    "> [!info]+ Open to begin with\n> In front of the sign.\n\n"
    "> [!note] No sign at all\n> Always in front.\n"
)
PROOF_NOTE = (
    "# Beweis\n\n"
    "> [!proof]- Beweis (nicht auf den Slides)\n"
    "> F\u00fcr alle $t \\in \\mathbb{R}$ gilt\n"
    "> $$0 \\le \\|a + t b\\|^2 = \\|a\\|^2 + 2t\\langle a, b\\rangle + t^2 \\|b\\|^2 .$$\n"
    "> - erstens\n"
    "> - zweitens\n"
    ">\n"
    "> > [!tip] Innen\n"
    "> > Ein Callout im Callout.\n\n"
    "Danach.\n"
)
EDGES_NOTE = (
    "# Edges\n\n"
    "> [!warning] Outer\n"
    "> Words of the outer one.\n"
    "> > [!tip] Inner\n"
    "> > The inner one ends both.\n\n"
    "> [!note] \u0645\u0644\u0627\u062d\u0638\u0629\n"
    "> \u0646\u0635 \u0639\u0631\u0628\u064a \u0647\u0646\u0627.\n\n"
    "| a | b |\n| - | - |\n| $t^2$ | $$\\langle a, b\\rangle$$ |\n\n"
    "Danach.\n"
)
SEED = """
async (notes) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  for (const one of notes) await ws.noteFrom(one, root)
  await ws.loadTree()
  return ws.notes.map((one) => one.name)
}
"""
def shot(page: Page, name: str) -> None:
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f"{name}.png"), full_page=True)
    say(f"shot {name}.png")
def fresh(browser: Browser, scheme: str) -> Page:
    context = browser.new_context(viewport={"width": 1180, "height": 900}, color_scheme=scheme)
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    page.on(
        "console",
        lambda message: wrong(f"console error: {message.text}")
        if message.type == "error"
        else None,
    )
    DRIVE.open(page)
    say(f"the space holds {page.evaluate(SEED, [NOTE, ALIAS_NOTE, ODD_NOTE, FOLD_NOTE, PROOF_NOTE, EDGES_NOTE])}")
    page.wait_for_timeout(400)
    return page
def open_note(page: Page, starts: str) -> None:
    page.evaluate(
        """async (starts) => {
          const ws = window.ordenApp.workspace
          const note = ws.notes.find((one) => one.name.startsWith(starts))
          await ws.openEntry(note.path, { activate: true })
        }""",
        starts,
    )
    wait_for(page, "window.orden && [...document.querySelectorAll('.cm-content')].find((one) => one.getClientRects().length > 0)", "the editor")
    page.locator(".cm-content:visible").first.focus()
    page.keyboard.press("Control+End")
    page.wait_for_timeout(700)
WRITTEN = """
() => {
  const lines = [...document.querySelectorAll('.cm-content .cm-line[data-callout]')].filter((one) => one.getClientRects().length > 0)
  const seen = new Map()
  for (const line of lines) {
    const type = line.dataset.callout
    if (seen.has(type)) continue
    const label = line.querySelector('.orden-callout-label')
    seen.set(type, {
      look: [...line.classList].find((one) => one.startsWith('orden-callout-')) ?? null,
      accent: getComputedStyle(line).borderLeftColor,
      icon: !!line.querySelector('.callout-icon'),
      words: label ? label.textContent : null,
    })
  }
  return Object.fromEntries(seen)
}
"""
READ = """
() => {
  const found = [...document.querySelectorAll('.callout')].filter((one) => one.getClientRects().length > 0)
  return found.map((one) => ({
    type: one.dataset.callout,
    look: [...one.classList].find((name) => name.startsWith('callout-') && name !== 'callout-title'),
    icon: !!one.querySelector('.callout-icon'),
    title: one.querySelector('.callout-title')?.textContent?.trim(),
    accent: getComputedStyle(one).borderLeftColor,
  }))
}
"""
def swept(page: Page) -> dict:
    found: dict = {}
    seen = -1
    page.evaluate("() => [...document.querySelectorAll('.cm-scroller')].forEach((box) => { box.scrollTop = 0 })")
    page.wait_for_timeout(350)
    while True:
        for name, one in page.evaluate(WRITTEN).items():
            found.setdefault(name, one)
        at = page.evaluate(
            """() => {
              const box = [...document.querySelectorAll('.cm-scroller')].find((one) => one.getClientRects().length > 0)
              const was = box.scrollTop
              box.scrollTop = was + box.clientHeight * 0.8
              return box.scrollTop
            }"""
        )
        page.wait_for_timeout(350)
        if at == seen:
            return found
        seen = at
def drive(browser: Browser, scheme: str) -> None:
    page = fresh(browser, scheme)
    open_note(page, "Callouts")
    shot(page, f"01-written-{scheme}")
    written = swept(page)
    say(f"[{scheme}] written: {len(written)} types marked")
    for kind in KINDS:
        one = written.get(kind)
        if not one:
            wrong(f"{kind} is not marked as a callout in the editor")
            continue
        if one["look"] != f"orden-callout-{LOOKS[kind]}":
            wrong(f"{kind} wears {one['look']} rather than orden-callout-{LOOKS[kind]}")
        if not one["icon"]:
            wrong(f"{kind} has no icon")
    accents = {kind: written[kind]["accent"] for kind in KINDS if kind in written}
    say(f"[{scheme}] accents: {json.dumps(accents)}")
    if len(set(accents.values())) < 6:
        wrong(f"the looks barely differ: {sorted(set(accents.values()))}")
    open_note(page, "The odd ones")
    odd = swept(page)
    say(f"[{scheme}] the odd ones: {json.dumps(odd)}")
    shot(page, f"02-odd-{scheme}")
    unknown = odd.get("recipe")
    if not unknown:
        wrong("a type nothing knows is not a callout at all")
    elif unknown["look"] is not None:
        wrong(f"a type nothing knows was given a look: {unknown['look']}")
    elif unknown["icon"]:
        wrong("a type nothing knows was given an icon")
    titled = odd.get("tip")
    if not titled:
        wrong("a callout with a title of its own is not a callout")
    elif (titled["words"] or "").strip():
        wrong(f"a callout with a title of its own also shows the type: {titled['words']!r}")
    page.evaluate(
        """() => {
          const sheet = document.createElement('style')
          sheet.textContent = "[data-callout='recipe']{--callout-accent:#c2410c}"
          document.head.append(sheet)
        }"""
    )
    page.wait_for_timeout(400)
    dressed = page.evaluate(
        "() => getComputedStyle([...document.querySelectorAll(\"[data-callout='recipe']\")].find((one) => one.getClientRects().length > 0)).borderLeftColor"
    )
    say(f"[{scheme}] a theme dresses it: {dressed}")
    if dressed != "rgb(194, 65, 12)":
        wrong(f"a theme could not reach an unknown type through data-callout: {dressed}")
    shot(page, f"03-theme-dressed-{scheme}")
    open_note(page, "Other names")
    others = swept(page)
    say(f"[{scheme}] other names: {json.dumps({k: v['look'] for k, v in others.items()})}")
    shot(page, f"04-aliases-{scheme}")
    for name, look in ALIASES.items():
        if others.get(name, {}).get("look") != f"orden-callout-{look}":
            wrong(f"{name} does not wear orden-callout-{look}: {others.get(name)}")
    open_note(page, "Callouts")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(1400)
    shot(page, f"05-reading-{scheme}")
    read = page.evaluate(READ)
    say(f"[{scheme}] read: {len(read)} callouts")
    if len(read) != len(KINDS):
        wrong(f"the reading view drew {len(read)} callouts, not {len(KINDS)}")
    for one in read:
        if one["look"] != f"callout-{LOOKS[one['type']]}":
            wrong(f"{one['type']} reads as {one['look']} rather than callout-{LOOKS[one['type']]}")
        if not one["icon"]:
            wrong(f"{one['type']} has no icon in the reading view")
        if one["title"] != one["type"].capitalize():
            wrong(f"{one['type']} is called {one['title']!r} in the reading view")
    open_note(page, "The odd ones")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(1400)
    shot(page, f"06-reading-odd-{scheme}")
    odd_read = page.evaluate(READ)
    say(f"[{scheme}] the odd ones, read: {json.dumps(odd_read)}")
    if len(odd_read) != 2:
        wrong(f"the reading view drew {len(odd_read)} of the odd ones, not 2")
    if not any(one["title"] == "Mind the gap" for one in odd_read):
        wrong("the reading view lost the writer's own title")
    if next((one for one in odd_read if one["type"] == "recipe"), {}).get("icon"):
        wrong("a type nothing knows was given an icon in the reading view")
    fold(page, scheme)
    proof(page, scheme)
    edges(page, scheme)
    page.context.close()
BOXES = """
() => {
  const head = [...document.querySelectorAll('.cm-content .cm-line[data-callout]')].find((one) => one.getClientRects().length > 0)
  const box = [...document.querySelectorAll('.callout')].find((one) => one.getClientRects().length > 0)
  const look = (one) => {
    if (!one) return null
    const style = getComputedStyle(one)
    return { background: style.backgroundColor, border: style.borderLeftColor, width: style.borderLeftWidth }
  }
  const hinge = head?.querySelector('.orden-fold-hinge')
  const title = box?.querySelector('.callout-title')
  return {
    written: look(head),
    read: look(box),
    writtenTitle: head ? getComputedStyle(head).color : null,
    readTitle: title ? getComputedStyle(title).color : null,
    chevron: hinge ? { shown: getComputedStyle(hinge).opacity !== '0', inside: hinge.getBoundingClientRect().left >= head.getBoundingClientRect().left } : null,
    chip: [...document.querySelectorAll('.orden-folded')].some((one) => one.getClientRects().length > 0),
    maths: document.querySelectorAll('.cm-content .orden-math-block').length,
  }
}
"""
EDGES = """
() => {
  const lines = [...document.querySelectorAll('.cm-content .cm-line')].filter((one) => one.getClientRects().length > 0)
  const closing = lines.find((one) => one.classList.contains('orden-box-close'))
  const rtl = lines.find((one) => one.dataset.callout === 'note')
  const cells = [...document.querySelectorAll('.cm-content td')].filter((one) => one.getClientRects().length > 0)
  return {
    closing: closing ? getComputedStyle(closing).paddingBottom : null,
    rtl: rtl ? { dir: getComputedStyle(rtl).direction, border: getComputedStyle(rtl).borderRightWidth } : null,
    inline: cells.some((one) => one.querySelector('.orden-math-inline .katex')),
    display: cells.some((one) => one.querySelector('.orden-math-block .katex-display')),
    dollars: cells.some((one) => one.textContent.includes('$')),
  }
}
"""
def edges(page: Page, scheme: str) -> None:
    open_note(page, "Edges")
    found = page.evaluate(EDGES)
    say(f"[{scheme}] edges: {json.dumps(found)}")
    shot(page, f"15-edges-written-{scheme}")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(1400)
    shot(page, f"16-edges-reading-{scheme}")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(800)
    if not found["closing"] or found["closing"] == "0px":
        wrong(f"the inner callout that ends the outer one leaves the outer box open: {found['closing']}")
    if not found["rtl"] or found["rtl"]["dir"] != "rtl" or found["rtl"]["border"] != "3px":
        wrong(f"a callout written right to left does not run right to left: {json.dumps(found['rtl'])}")
    if not found["inline"] or not found["display"] or found["dollars"]:
        wrong(f"the maths in a table is not drawn: {json.dumps(found)}")
def proof(page: Page, scheme: str) -> None:
    open_note(page, "Beweis")
    page.locator(".cm-content .cm-line:visible", has_text="Danach.").first.click()
    page.wait_for_timeout(400)
    shut = page.evaluate(BOXES)
    say(f"[{scheme}] proof, written and shut: {json.dumps(shut)}")
    shot(page, f"11-proof-written-shut-{scheme}")
    page.locator(".cm-line[data-callout]:visible .orden-fold-hinge").first.click()
    page.wait_for_timeout(600)
    opened = page.evaluate(BOXES)
    say(f"[{scheme}] proof, written and open: {json.dumps(opened)}")
    shot(page, f"12-proof-written-open-{scheme}")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(1400)
    read = page.evaluate(BOXES)
    shot(page, f"13-proof-reading-shut-{scheme}")
    page.locator("details.callout:visible > summary").first.click()
    page.wait_for_timeout(500)
    shot(page, f"14-proof-reading-open-{scheme}")
    say(f"[{scheme}] proof, read: {json.dumps(read)}")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(800)
    if not shut["written"] or not read["read"]:
        wrong(f"the proof is not a callout in both modes: {json.dumps(shut)} {json.dumps(read)}")
        return
    for key in ("background", "border", "width"):
        if shut["written"][key] != read["read"][key]:
            wrong(f"the written callout's {key} is {shut['written'][key]}, the read one's {read['read'][key]}")
    if shut["writtenTitle"] != read["readTitle"]:
        wrong(f"the written title is {shut['writtenTitle']}, the read one {read['readTitle']}")
    if not shut["chevron"] or not shut["chevron"]["shown"] or not shut["chevron"]["inside"]:
        wrong(f"the written callout has no chevron in its title: {json.dumps(shut['chevron'])}")
    if shut["chip"]:
        wrong("a shut callout still shows a fold chip the reading view does not")
    if opened["maths"] < 1:
        wrong("the formula inside the opened callout is not drawn")
FOLDED = """
() => ({
  marks: [...document.querySelectorAll('.orden-fold-hinge[data-folded="true"]')].filter((one) => one.getClientRects().length > 0).length,
  shown: [...document.querySelectorAll('.cm-content .cm-line')].filter((one) => one.getClientRects().length > 0)
    .map((line) => line.textContent.trim())
    .filter((text) => text.length),
})
"""
DISCLOSED = """
() => [...document.querySelectorAll('.callout')].filter((one) => one.getClientRects().length > 0).map((one) => ({
  type: one.dataset.callout,
  tag: one.tagName.toLowerCase(),
  open: one.tagName.toLowerCase() === 'details' ? one.open : null,
  chevron: !!one.querySelector('.callout-fold'),
  title: one.querySelector('.callout-title')?.textContent?.trim(),
  behind: one.querySelector('.callout-body')?.textContent?.trim(),
}))
"""
def fold(page: Page, scheme: str) -> None:
    open_note(page, "Folding")
    written = page.evaluate(FOLDED)
    say(f"[{scheme}] written: {written['marks']} marks")
    shot(page, f"07-fold-written-{scheme}")
    if written["marks"] != 1:
        wrong(f"the note's own fold sign did not fold anything: {written['marks']} marks")
    if any("Behind the sign" in one for one in written["shown"]):
        wrong("what the sign shut is still on the page")
    if not any("In front of the sign" in one for one in written["shown"]):
        wrong("a plus shut a callout it should have left open")
    page.locator(".cm-line[data-callout] .orden-fold-hinge").first.click()
    page.wait_for_timeout(500)
    opened = page.evaluate(FOLDED)
    say(f"[{scheme}] after the chevron: {opened['marks']} marks")
    shot(page, f"08-fold-opened-{scheme}")
    if opened["marks"]:
        wrong("the chevron did not open a callout the note said was shut")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.wait_for_timeout(1400)
    shot(page, f"09-fold-reading-{scheme}")
    disclosed = page.evaluate(DISCLOSED)
    say(f"[{scheme}] read: {json.dumps(disclosed)}")
    shut = next((one for one in disclosed if one["type"] == "warning"), None)
    ajar = next((one for one in disclosed if one["type"] == "info"), None)
    plain = next((one for one in disclosed if one["type"] == "note"), None)
    if not shut or shut["tag"] != "details" or shut["open"] is not False:
        wrong(f"a minus did not read as a shut details: {json.dumps(shut)}")
    if not shut or not shut["chevron"]:
        wrong("a foldable callout has no mark saying so")
    if shut and shut["title"] != "Shut to begin with":
        wrong(f"the shut one lost its title: {shut['title']!r}")
    if not ajar or ajar["tag"] != "details" or ajar["open"] is not True:
        wrong(f"a plus did not read as an open details: {json.dumps(ajar)}")
    if not plain or plain["tag"] != "div" or plain["chevron"]:
        wrong(f"a callout with no sign was made foldable anyway: {json.dumps(plain)}")
    page.locator("details.callout > summary").first.click()
    page.wait_for_timeout(500)
    after = page.evaluate(DISCLOSED)
    shot(page, f"10-fold-reading-opened-{scheme}")
    if next((one for one in after if one["type"] == "warning"), {}).get("open") is not True:
        wrong("a press on the title did not open the callout in the reading view")
def main() -> int:
    with DRIVE.session() as browser:
        for scheme in ("light", "dark"):
            say(f"--- {scheme} ---")
            drive(browser, scheme)
    return DRIVE.verdict("every kind of callout is drawn, named and coloured")
raise SystemExit(main())
