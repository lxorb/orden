from playwright.sync_api import Browser
from harness import Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
START = """
async () => {
  await import('/src/lib/chats-client/src/view/host-here.ts')
  const { seeded } = await import('/src/lib/chats-client/src/view/seed.ts')
  const { useStore } = await import('/src/lib/chats-client/src/view/source.svelte.ts')
  const made = seeded()
  for (const name of ['plans', 'lab-notes', 'random']) made.store.add(name, [])
  const root = window.ordenApp.workspace.activeSpace?.root
  if (root) {
    for (const one of made.store.list) made.store.must(one.id).entry = { ...made.store.must(one.id).entry, root }
    made.store.list = made.store.list.map((one) => ({ ...one, root }))
  }
  useStore(made.store)
  window.__chats = made
  const { keepChats } = await import('/src/lib/spaces/src/space-chats.svelte.ts')
  if (root) keepChats(root, true)
}
"""
GROUPS = """() => [...document.querySelectorAll('.chats .group')].map((group) => [
  group.querySelector('.head .name')?.textContent.trim() ?? '',
  [...group.querySelectorAll('.entry .orden-row-label')].map((one) => one.textContent.trim()),
])"""
FILE = """async ([name, category]) => {
  const store = window.__chats.store
  const chat = store.list.find((one) => one.name === name)
  const kind = store.categories.find((one) => one.name === category)
  await store.fileChat(chat.id, kind ? kind.id : null, null)
}"""
def groups(page):
    page.wait_for_timeout(200)
    return page.evaluate(GROUPS)
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 720}, color_scheme=scheme, device_scale_factor=2)
        DRIVE.open(page)
        page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
        DRIVE.sign_in(page)
        page.evaluate(START)
        page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
        if not DRIVE.waited(page, "document.querySelectorAll('.chats .entry').length >= 6", "the chats", 30):
            return
        if page.locator(".chats .orden-section", has_text="Chats").count():
            wrong(f"[{scheme}] the CHATS heading is still there")
        if page.locator(".chats .divided .line").count() != 1:
            wrong(f"[{scheme}] no divider line above the chats")
        page.locator(".chats .list").click(button="right", position={"x": 120, "y": 5})
        if not DRIVE.waited(page, "[...document.querySelectorAll('[role=menuitem]')].some((one) => one.textContent.includes('New category'))", "the list's menu", 5):
            return
        page.get_by_role("menuitem", name="New category").click()
        field = page.get_by_label("New category")
        field.fill("Projects")
        field.press("Enter")
        wait_for(page, "window.__chats.store.categories.length === 1", "the new category")
        page.locator(".chats .list").click(button="right", position={"x": 120, "y": 5})
        page.get_by_role("menuitem", name="New category").click()
        field = page.get_by_label("New category")
        field.fill("Social")
        field.press("Enter")
        wait_for(page, "window.__chats.store.categories.length === 2", "the second category")
        for name, category in (("thesis", "Projects"), ("plans", "Projects"), ("random", "Social")):
            page.evaluate(FILE, [name, category])
        listed = groups(page)
        say(f"[{scheme}] filed: {listed}")
        want = [["", None], ["Projects", ["plans", "thesis"]], ["Social", ["random"]]]
        if [one[0] for one in listed] != ["", "Projects", "Social"] or sorted(listed[1][1]) != want[1][1] or listed[2][1] != want[2][1]:
            wrong(f"[{scheme}] the chats are not grouped as filed: {listed}")
        shot(page, f"{scheme}-filed", clip={"x": 0, "y": 0, "width": 330, "height": 620})
        page.locator(".chats .head .fold", has_text="Social").click()
        if "random" in [n for g in groups(page) for n in g[1]]:
            wrong(f"[{scheme}] a folded category still shows its read chats")
        page.locator(".chats .head .fold", has_text="Social").click()
        page.locator(".chats .head .fold", has_text="Social").drag_to(page.locator(".chats .head .fold", has_text="Projects"))
        order = [one[0] for one in groups(page)]
        say(f"[{scheme}] after dragging Social above Projects: {order}")
        if order != ["", "Social", "Projects"]:
            wrong(f"[{scheme}] dragging a category did not reorder it: {order}")
        page.locator(".chats .entry", has_text="general").drag_to(page.locator(".chats .head .fold", has_text="Social"))
        social = next((g[1] for g in groups(page) if g[0] == "Social"), [])
        if "general" not in social:
            wrong(f"[{scheme}] dragging a chat onto a category did not move it there: {groups(page)}")
        page.locator(".chats .head .fold", has_text="Projects").click(button="right")
        page.get_by_role("menuitem", name="Delete category").click()
        page.wait_for_timeout(200)
        after = groups(page)
        say(f"[{scheme}] after deleting Projects: {after}")
        if any(g[0] == "Projects" for g in after) or not {"plans", "thesis"} <= set(after[0][1]):
            wrong(f"[{scheme}] deleting a category did not let its chats out: {after}")
        shot(page, f"{scheme}-after", clip={"x": 0, "y": 0, "width": 330, "height": 620})
        page.context.close()
raise SystemExit(DRIVE.run(drive, "chats are grouped in categories that are made, filed, folded, reordered and deleted"))
