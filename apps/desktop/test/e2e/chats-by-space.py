from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
START = """
async () => {
  const { seeded } = await import('/src/lib/chats-client/src/view/seed.ts')
  const { useStore } = await import('/src/lib/chats-client/src/view/source.svelte.ts')
  const made = seeded()
  const space = window.ordenApp.workspace.activeSpace
  for (const name of ['general', 'plans']) {
    made.store.add(name, [], { root: space.root, path: `${space.root}/${name}.chat`, space: 's_here' })
  }
  useStore(made.store)
  const key = 'orden:space-chats'
  localStorage.setItem(key, JSON.stringify({ ...JSON.parse(localStorage.getItem(key) || '{}'), [space.root]: true }))
  dispatchEvent(new StorageEvent('storage', { key }))
  return space.name
}
"""
LISTED = """() => [...document.querySelectorAll('.chats .space, .chats .entry')].map((one) =>
  one.classList.contains('space') ? `# ${one.textContent.trim()}` : (one.querySelector('.orden-row-label') ?? one).textContent.trim())"""
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 760}, color_scheme=scheme)
        DRIVE.open(page)
        page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
        here = page.evaluate(START)
        DRIVE.sign_in(page)
        page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
        wait_for(page, "document.querySelectorAll('.chats .entry').length >= 2", "the chats")
        page.wait_for_timeout(300)
        listed: list[str] = page.evaluate(LISTED)
        say(f"{scheme}: {listed}")
        heads = [one for one in listed if one.startswith("# ")]
        if heads:
            wrong(f"{scheme}: the list has space headings {heads}, it holds the chats of {here} alone")
        if sorted(one for one in listed if not one.startswith("# ")) != ["general", "plans"]:
            wrong(f"{scheme}: the list holds {listed}, not the two chats of {here} alone")
        DRIVE.settled(page)
        shot(page, f"{scheme}-chats-by-space", clip={"x": 0, "y": 0, "width": 320, "height": 520})
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the chats list holds the chats of the space worked in alone, with no space headings"))
