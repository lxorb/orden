import canvas_kit as ck
import kit
from harness import Drive

DRIVE = Drive(__file__)
STAR = [
    "# Hub\n\n[[North]] [[South]] [[East]] [[West]]",
    *(f"# {name}\n\n[[Hub]]" for name in ("North", "South", "East", "West")),
    "# Ledger\n\nNothing points here.",
]
SEEN = """() => {
  const canvas = [...document.querySelectorAll('.graph canvas')].find((one) => one.getClientRects().length)
  const { width, height } = canvas
  const data = canvas.getContext('2d').getImageData(0, 0, width, height).data
  const inked = new Uint8Array(width * height)
  const seen = { ink: 0, left: width, right: 0, most: 0, x: 0, y: 0 }
  for (let at = 0; at < inked.length; at += 1) {
    const far = [0, 1, 2, 3].reduce((sum, part) => sum + Math.abs(data[at * 4 + part] - data[part]), 0)
    if (far < 60) continue
    inked[at] = 1
    seen.ink += 1
    seen.left = Math.min(seen.left, at % width)
    seen.right = Math.max(seen.right, at % width)
  }
  for (let y = 6; y < height - 6; y += 1) {
    for (let x = 6; x < width - 6; x += 1) {
      if (!inked[y * width + x]) continue
      let count = 0
      for (let dy = -5; dy <= 5; dy += 1) for (let dx = -5; dx <= 5; dx += 1) count += inked[(y + dy) * width + x + dx]
      if (count > seen.most) Object.assign(seen, { most: count, x, y })
    }
  }
  const box = canvas.getBoundingClientRect()
  const per = box.width / width
  return { ink: seen.ink, across: (seen.right - seen.left) * per, hub: [box.x + seen.x * per, box.y + seen.y * per] }
}"""
GRAPHS = ".graph canvas:visible"
OPEN = "window.ordenApp.workspace.active?.path"
def graph(page) -> dict:
    page.evaluate("() => window.ordenApp.workspace.openGraph()")
    page.locator(GRAPHS).wait_for()
    return rested(page)
def rested(page) -> dict:
    return DRIVE.wait_for(
        page,
        f"""async () => {{
          const look = {SEEN}
          const was = look()
          await new Promise((done) => setTimeout(done, 400))
          const now = look()
          return now.ink > 0 && JSON.stringify(was) === JSON.stringify(now) && now
        }}""",
        "the graph drawn and at rest",
    )
@DRIVE.part(**kit.DESK)
def followed(page) -> None:
    DRIVE.seed(page, *STAR)
    whole = graph(page)
    controls = page.locator('.graph button[aria-label="Graph controls"]')
    controls.click()
    field = page.locator('.graph input[aria-label="Filter"]')
    field.fill("Ledger")
    DRIVE.waited(page, f"({SEEN})().ink < {whole['ink'] / 2}", "only the filtered note left in the graph")
    page.locator(".graph .card").get_by_text("Add view to Essentials").click()
    page.locator("[role=dialog] input:visible").fill("Only the ledger")
    page.get_by_role("button", name="Keep", exact=True).click()
    page.locator("[role=dialog] input:visible").wait_for(state="detached")
    if not field.count():
        controls.click()
    page.locator(".graph .card").get_by_text("Reset", exact=True).click()
    DRIVE.check(field.input_value() == "", "Reset left the filter")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    page.locator("aside").get_by_text("Only the ledger").first.click()
    if not field.count():
        controls.click()
    DRIVE.check(field.input_value() == "Ledger", "the kept view came back without its filter")
    DRIVE.shot(page, "kept-view")
    page.locator(".graph .card").get_by_text("Reset", exact=True).click()
    controls.click()
    page.mouse.click(*rested(page)["hub"])
    DRIVE.waited(page, f"{OPEN} === '/Notes/Hub.md'", "the note whose dot was clicked")
@DRIVE.part(**kit.DESK)
def escaped(page) -> None:
    DRIVE.seed(page, *STAR)
    graph(page)
    page.evaluate("() => window.ordenApp.workspace.split('row')")
    page.locator(GRAPHS).nth(1).wait_for()
    page.evaluate("() => window.ordenApp.workspace.openRelative('Hub.md', {}, '/Notes/Hub.md')")
    DRIVE.wait_for(page, f"{OPEN} === '/Notes/Hub.md'", "a note beside the graph")
    page.locator(GRAPHS).nth(1).wait_for(state="detached")
    page.evaluate("() => document.activeElement?.blur()")
    page.keyboard.press("Escape")
    DRIVE.settled(page)
    DRIVE.check(page.locator(GRAPHS).count() == 1, "Escape in the note closed the graph beside it")
    page.locator(GRAPHS).click(position={"x": 5, "y": 5})
    page.keyboard.press("Escape")
    page.locator(GRAPHS).wait_for(state="detached")
@DRIVE.part(**{**kit.DESK, "has_touch": True})
def touched(page) -> None:
    DRIVE.seed(page, *STAR)
    seen = graph(page)
    x, y = seen["hub"]
    ck.fingers(page, ((x - 60, y + 60), (x - 160, y + 60)), ((x + 60, y + 60), (x + 160, y + 60)))
    seen = rested(page)
    DRIVE.check(page.locator(GRAPHS).count() == 1, "two fingers opened a note")
    wide = seen["across"]
    page.mouse.move(*seen["hub"])
    ck.fingers(page, ((x - 160, y + 60), (x - 60, y + 60)), ((x + 160, y + 60), (x + 60, y + 60)))
    seen = rested(page)
    DRIVE.check(seen["across"] < wide * 0.8, f"two fingers closing left the graph {seen['across']:.0f} px wide, from {wide:.0f}")
    ck.touch(page, "touchStart", tuple(seen["hub"]))
    ck.touch(page, "touchCancel")
    DRIVE.settled(page)
    DRIVE.check(page.locator(GRAPHS).count() == 1, "a touch the system took back opened a note")
    page.touchscreen.tap(*seen["hub"])
    DRIVE.waited(page, f"{OPEN} === '/Notes/Hub.md'", "the note whose dot was tapped")
raise SystemExit(DRIVE.play("the graph shows the notes and their links, keeps a view, and opens a note by its dot"))
