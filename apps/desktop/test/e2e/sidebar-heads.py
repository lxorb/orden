from typing import Any
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong, shot = DRIVE.say, DRIVE.wrong, DRIVE.shot
START = """
async () => {
  await import('/src/lib/chats-client/src/view/host-here.ts')
  const { seeded } = await import('/src/lib/chats-client/src/view/seed.ts')
  const { useStore } = await import('/src/lib/chats-client/src/view/source.svelte.ts')
  const made = seeded()
  for (const name of ['plans', 'lab-notes', 'random', 'defence-prep', 'reading-group']) made.store.add(name, [])
  const root = window.ordenApp.workspace.activeSpace?.root
  const marks = {
    plans: { unread: 3 },
    'lab-notes': { unread: 4, mentions: 2 },
    random: { unread: 5, mutedUntil: Date.now() + 86400000 },
    'defence-prep': { unread: 1 },
  }
  for (const one of made.store.list) {
    const entry = { ...made.store.must(one.id).entry, root, ...marks[one.name] }
    made.store.must(one.id).entry = entry
  }
  made.store.list = made.store.list.map((one) => made.store.must(one.id).entry)
  useStore(made.store)
  window.__chats = made
  const { openChat } = await import('/src/lib/chats-client/src/view/open.ts')
  openChat('/spaces/Team/thesis.chat')
}
"""
LOOK = """() => {
  const ink = (value) => {
    const probe = document.createElement('span')
    probe.style.color = `var(${value})`
    document.body.append(probe)
    const color = getComputedStyle(probe).color
    probe.remove()
    return color
  }
  const named = (name) => [...document.querySelectorAll('.chats .list .entry')]
    .find((one) => one.querySelector('.orden-row-label').textContent.trim() === name)
  const told = (name) => {
    const row = named(name)
    const style = getComputedStyle(row)
    const pill = getComputedStyle(row, '::before')
    const badge = row.querySelector('.count')
    return {
      height: row.getBoundingClientRect().height,
      icon: row.querySelector('svg').getBoundingClientRect().width,
      type: style.fontSize,
      weight: Number(style.fontWeight),
      bright: style.color === ink('--text-strong'),
      pill: pill.content === 'none' ? null : pill.backgroundColor === ink('--text-strong'),
      filled: style.backgroundColor !== 'rgba(0, 0, 0, 0)',
      red: !!badge && getComputedStyle(badge).backgroundColor === ink('--danger'),
      count: badge?.textContent.trim() ?? null,
    }
  }
  return Object.fromEntries(['plans', 'thesis', 'lab-notes', 'random', 'reading-group'].map((name) => [name, told(name)]))
}"""
HEAD = """(scope) => {
  const head = [...document.querySelectorAll(`${scope} .orden-section`)].find((one) => one.querySelector('.is-add'))
  if (!head) return null
  const style = getComputedStyle(head)
  const add = head.querySelector('.is-add')
  const box = add.getBoundingClientRect()
  const outer = head.getBoundingClientRect()
  const glyph = add.querySelector('svg').getBoundingClientRect()
  return {
    words: head.textContent.trim(), size: style.fontSize, weight: style.fontWeight, color: style.color,
    spacing: style.letterSpacing, height: outer.height, add: [box.width, box.height],
    glyph: glyph.width, end: outer.right - box.right, level: box.top + box.height / 2 - outer.top - outer.height / 2,
    hint: getComputedStyle(add).color,
  }
}"""
def look(page: Page, name: str, touch: bool) -> None:
    rows = page.evaluate(LOOK)
    say(f"[{name}] {rows}")
    for label, row in rows.items():
        if not touch and (abs(row["height"] - 28) > 0.5 or abs(row["icon"] - 16) > 0.5 or row["type"] != "13.5px"):
            wrong(f"[{name}] {label} is {row['height']}px tall, {row['icon']}px icon, {row['type']} type, not 28, 16, 13.5")
        if touch and row["height"] < 56:
            wrong(f"[{name}] {label} is {row['height']}px tall on a touch screen, under 56")
        unread = label in ("plans", "lab-notes")
        if (row["pill"] is True) != unread:
            wrong(f"[{name}] {label}: pill {row['pill']}")
        if unread and (not row["bright"] or row["weight"] < 550):
            wrong(f"[{name}] {label} is unread but not bright and bold: {row}")
    if not rows["lab-notes"]["red"] or rows["lab-notes"]["count"] != "2":
        wrong(f"[{name}] the mentions are not a red 2: {rows['lab-notes']}")
    if not rows["thesis"]["filled"] or not rows["thesis"]["bright"]:
        wrong(f"[{name}] the open chat is not filled with bright words: {rows['thesis']}")
def heads(page: Page, name: str, touch: bool) -> None:
    chats = page.evaluate(HEAD, ".chats")
    page.evaluate("() => window.ordenApp.workspace.bookmarks.toggle({ kind: 'search', path: '', text: 'todo' })")
    page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
    if not DRIVE.waited(page, "[...document.querySelectorAll('[data-panel=tree] .orden-section')].some((one) => one.textContent.includes('Workspace'))", "the Workspace heading", 15):
        return
    page.mouse.move(800, 500)
    page.wait_for_timeout(400)
    tree = page.evaluate(HEAD, "[data-panel=tree]")
    say(f"[{name}] heads: {chats} and {tree}")
    shot(page, f"{name}-workspace", clip={"x": 0, "y": 0, "width": 330, "height": 520})
    if not chats or not tree or chats["words"] != "Chats" or tree["words"] != "Workspace":
        wrong(f"[{name}] the two headings are not Chats and Workspace, each with its own +")
        return
    for key in ("size", "weight", "color", "spacing", "add", "glyph", "end", "hint"):
        if chats[key] != tree[key]:
            wrong(f"[{name}] the headings differ in {key}: {chats[key]} and {tree[key]}")
    for one in (chats, tree):
        if touch and min(one["add"]) < 44:
            wrong(f"[{name}] the + of {one['words']} is {one['add']}px on a touch screen, under 44")
        if abs(one["level"]) > 1:
            wrong(f"[{name}] the + of {one['words']} stands {one['level']:.1f}px off its words")
def made(page: Page, name: str) -> None:
    add = page.locator("[data-panel=tree] .orden-section .is-add")
    add.click(button="right")
    if not DRIVE.waited(page, "document.querySelectorAll('[role=menuitem]').length > 1", "the other new files", 5):
        return
    kinds = page.evaluate("() => [...document.querySelectorAll('[role=menuitem]')].map((one) => one.textContent.trim())")
    say(f"[{name}] right-click on the +: {kinds}")
    page.keyboard.press("Escape")
    page.wait_for_timeout(200)
    add.click()
    DRIVE.waited(page, "document.querySelector('[data-panel=tree] input')", "the name of the new note", 5)
    page.keyboard.press("Escape")
def run(page: Page, name: str, scheme: str, touch: bool) -> None:
    DRIVE.open(page)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    DRIVE.sign_in(page)
    if touch:
        page.evaluate("() => document.documentElement.toggleAttribute('data-touch', true)")
    page.evaluate(START)
    page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
    if not DRIVE.waited(page, "document.querySelectorAll('.chats .entry').length >= 6", "the chats", 30):
        return
    page.mouse.move(800, 500)
    page.wait_for_timeout(600)
    look(page, name, touch)
    shot(page, f"{name}-chats", clip={"x": 0, "y": 0, "width": 330, "height": 620})
    if not touch:
        page.locator(".chats .entry", has_text="random").hover()
        page.wait_for_timeout(300)
        shot(page, f"{name}-chats-hover", clip={"x": 0, "y": 0, "width": 330, "height": 620})
    heads(page, name, touch)
    if not touch and scheme == "light":
        made(page, name)
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        wide: dict[str, Any] = {"viewport": {"width": 1180, "height": 760}, "color_scheme": scheme, "device_scale_factor": 2}
        page = DRIVE.page(browser, **wide)
        run(page, f"desk-{scheme}", scheme, False)
        page.context.close()
        page = DRIVE.page(browser, has_touch=True, **{**wide, "viewport": {"width": 1024, "height": 760}})
        run(page, f"touch-{scheme}", scheme, True)
        page.context.close()
raise SystemExit(DRIVE.run(drive, "the Chats and Workspace headings match and each has its +, and the chat rows carry the Discord look at today's size"))
