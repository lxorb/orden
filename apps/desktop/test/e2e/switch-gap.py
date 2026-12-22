from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
PHONE_AGENT = (
    "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Mobile Safari/537.36"
)
SEED = """
async () => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  await ws.noteFrom('# Plan\\n\\nThe plan.\\n', root)
  await ws.noteFrom('# Notes\\n\\nOld notes.\\n', root)
  await ws.loadTree()
  const note = ws.notes.find((one) => one.name === 'Plan.md')
  ws.bookmarks.toggle(ws.bookmarks.forEntry({ path: note.path, is_dir: false }))
  ws.showPanel('tree')
}
"""
GAP = """
() => {
  const aside = [...document.querySelectorAll('aside[data-sidebar]')].find((one) => !one.classList.contains('right'))
  const head = aside?.querySelector('.find') ?? aside?.querySelector('.head')
  const tiles = aside?.querySelector('.tiles')
  const row = aside?.querySelector('.switch')
  if (!head || !tiles) return null
  const shown = row && row.getClientRects().length > 0
  return {
    gap: Math.round(tiles.getBoundingClientRect().top - head.getBoundingClientRect().bottom),
    row: shown ? Math.round(row.getBoundingClientRect().height) : 0,
    picker: !!aside.querySelector('[role=tablist]'),
  }
}
"""
WINDOWS = [
    ("desktop", {"viewport": {"width": 1100, "height": 720}}),
    (
        "phone",
        {"viewport": {"width": 390, "height": 844}, "user_agent": PHONE_AGENT, "has_touch": True, "is_mobile": True},
    ),
]
def drive(browser: Browser) -> None:
    for name, options in WINDOWS:
        context = browser.new_context(color_scheme="light", reduced_motion="reduce", **options)
        page = context.new_page()
        page.on("pageerror", lambda error, name=name: wrong(f"[{name}] page error: {error}"))
        DRIVE.open(page)
        page.evaluate(SEED)
        wait_for(page, f"!!({GAP})()", f"[{name}] the Essentials under the space header")
        page.wait_for_timeout(400)
        seen = page.evaluate(GAP)
        say(f"[{name}] {seen}")
        shot(page, f"{name}-files-only")
        if seen["picker"]:
            wrong(f"[{name}] a space with Files alone shows a panel picker")
        if seen["row"]:
            wrong(f"[{name}] an empty {seen['row']} px row stands where the picker would be")
        if seen["gap"] > 12:
            wrong(f"[{name}] {seen['gap']} px lie between the space header, with its Search, and the Essentials")
        context.close()
def main() -> int:
    return DRIVE.run(drive, "a space without the panel picker keeps no empty row for it")
raise SystemExit(main())
