from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
LONG = "A note whose name is far too long to fit in the side however wide it stands"
DEEP = "A folder whose name is also much longer than any side could hold"
SEED = """
async ([long, deep]) => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  await ws.noteFrom('# Website\\n\\nThe site.\\n', root + '/Ideas')
  await ws.noteFrom('# Short\\n\\nA note.\\n', root + '/' + deep)
  const kept = await ws.noteFrom('# ' + long + '\\n\\nLong.\\n\\n## The part worth keeping\\n\\nKept.\\n', root)
  await ws.noteFrom('# Kept\\n\\nIn a box.\\n', root + '/Box')
  await ws.noteFrom('# Stays\\n\\nIn the list.\\n', root)
  await ws.noteFrom('# ' + long + ' too\\n\\nAlso long.\\n', root + '/' + deep + '/Inner')
  await ws.loadTree()
  for (const path of ws.visibleRows()) if (!path.endsWith('.md')) ws.device.expand(path)
  const relative = kept.slice(root.length + 1)
  ws.bookmarks.toggle(ws.bookmarks.forHeading(relative, 'The part worth keeping'))
  ws.bookmarks.toggle(ws.bookmarks.forEntry({ path: kept, is_dir: false }))
  return ws.notes.map((one) => one.path.slice(root.length + 1))
}
"""
MEASURE = """
() => {
  const shows = (element) => {
    for (let at = element; at && at !== document.body; at = at.parentElement) {
      const style = getComputedStyle(at)
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false
    }
    const box = element.getBoundingClientRect()
    return box.width > 0 && box.height > 0
  }
  const name = (element) =>
    element.getAttribute('aria-label') || element.textContent.trim() || element.className.baseVal || element.className
  const out = []
  const panel = document.querySelector('.body[data-panel="tree"]')
  for (const row of panel.querySelectorAll('.orden-row')) {
    if (!shows(row)) continue
    const line = row.parentElement.matches('.line, .orden-row-line') ? row.parentElement : row
    const label = row.querySelector('.orden-row-label')
    if (!label) continue
    const after = []
    let past = false
    for (const one of row.children) {
      if (one === label) past = true
      else if (past) after.push(one)
    }
    for (const one of line.children) if (one !== row && one.tagName === 'BUTTON') after.push(one)
    const pieces = [label, ...after].filter(shows).map((one) => {
      const box = one.getBoundingClientRect()
      return { name: String(name(one)).slice(0, 40), left: box.left, right: box.right }
    })
    const edge = line.getBoundingClientRect()
    out.push({
      label: label.textContent,
      ellipsized: label.scrollWidth > label.clientWidth + 1,
      left: edge.left,
      right: edge.right,
      pieces,
    })
  }
  return out
}
"""
SLACK = 0.5
def check(page: Page, where: str) -> int:
    rows = page.evaluate(MEASURE)
    for row in rows:
        pieces = sorted(row["pieces"], key=lambda one: one["left"])
        for one, other in zip(pieces, pieces[1:]):
            if one["right"] > other["left"] + SLACK:
                wrong(f"{where}: in {row['label'][:40]!r}, {one['name']!r} runs into {other['name']!r}")
        for one in pieces:
            if one["right"] > row["right"] + SLACK or one["left"] < row["left"] - SLACK:
                wrong(f"{where}: in {row['label'][:40]!r}, {one['name']!r} stands outside its row")
        if row["label"].startswith(LONG[:20]) and not row["ellipsized"]:
            wrong(f"{where}: the long name {row['label'][:40]!r} is not cut short")
    return len(rows)
def archive(page: Page, path: str) -> None:
    page.locator(f'.row[data-path$="/{path}"]').first.click(button="right")
    wait_for(page, "document.querySelector('.rows .orden-row')", f"the menu of {path}")
    page.locator(".rows .orden-row", has_text="Archive").first.click()
    page.wait_for_timeout(500)
def fresh(browser: Browser, width: int, finger: bool) -> Page:
    context = browser.new_context(
        viewport={"width": 1280, "height": 820}, color_scheme="light", reduced_motion="reduce", has_touch=finger
    )
    context.add_init_script(f"localStorage.setItem('orden:sidebar-width', '{width}')")
    page = context.new_page()
    page.on("pageerror", lambda error: wrong(f"page error: {error}"))
    DRIVE.open(page)
    say(f"the space holds {page.evaluate(SEED, [LONG, DEEP])}")
    page.evaluate("() => { const ws = window.ordenApp.workspace; if (ws.panel !== 'tree') ws.showPanel('tree') }")
    page.wait_for_timeout(600)
    archive(page, "Ideas/Website.md")
    archive(page, f"{DEEP}/Short.md")
    archive(page, "Box")
    wait_for(page, "document.querySelector('.archive-head')", "the archive's head")
    if page.locator(".archive-head[aria-expanded=false]").count():
        page.locator(".archive-head").click()
    wait_for(
        page, "document.querySelectorAll('.archive-head + ul .line').length === 3", "three rows in the archive"
    )
    page.mouse.move(1000, 400)
    page.wait_for_timeout(400)
    return page
def drive(browser: Browser) -> None:
    for width in (220, 320):
        page = fresh(browser, width, False)
        where = f"{width}px"
        say(f"{where}: {check(page, f'{where} at rest')} rows measured at rest")
        shot(page, f"{width}-rest", clip={"x": 0, "y": 0, "width": width + 60, "height": 820})
        lines = page.locator(".body[data-panel='tree'] .orden-row")
        for at in range(lines.count()):
            line = lines.nth(at)
            if not line.is_visible():
                continue
            line.hover()
            page.wait_for_timeout(150)
            check(page, f"{where} pointing at row {at}")
        website = page.locator(".archive-head + ul .line", has_text="Website")
        website.locator(".row").hover()
        page.wait_for_timeout(200)
        if not website.locator(".back").is_visible():
            wrong(f"{where}: pointing at an archived row does not show its unarchive button")
        shot(page, f"{width}-website-pointed", clip={"x": 0, "y": 0, "width": width + 60, "height": 820})
        page.context.close()
    page = fresh(browser, 260, True)
    page.evaluate("() => document.documentElement.setAttribute('data-touch', '')")
    page.wait_for_timeout(300)
    check(page, "touch")
    if not page.locator(".archive-head + ul .line .back").first.is_visible():
        wrong("on a touch screen the unarchive button is not shown")
    shot(page, "260-touch", clip={"x": 0, "y": 0, "width": 320, "height": 820})
    page.context.close()
raise SystemExit(
    DRIVE.run(drive, "trailing words and hover buttons never overlap in sidebar rows, and long names give way first")
)
