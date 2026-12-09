import hashlib
import json
import os
import re
from collections import Counter
from pathlib import Path
from typing import Any, Callable
from playwright.sync_api import Browser, Page
from harness import AFTERNOON, APP, HERE, ROOT, Drive

DRIVE = Drive(__file__, dev=True, chats=True)
say, wrong = DRIVE.say, DRIVE.wrong
BASELINE = HERE / "kit-census.baseline.json"
KIT = ["orden-button", "orden-row", "orden-glyph", "orden-switch", "orden-pill", "orden-setting", "orden-action", "orden-chip", "orden-tile", "orden-field", "orden-title-field", "orden-segmented", "orden-checkbox", "orden-slider", "orden-edit-row", "orden-text", "orden-picture"]
KINDS = ["button", "row", "field", "menuitem", "tab", "heading", "card"]
CONTROLS = {"button", "row", "field", "menuitem", "tab"}
SCHEMES = ["light", "dark"]
NO_HEIGHT = {"heading", "card"}
TALL = 64
UI_FONT = "Geist"
MONO = re.compile(r"mono|consolas|cascadia|courier|menlo", re.IGNORECASE)
COLLECT = r"""
([surface, kit]) => {
  window.__census = window.__census || { seen: new WeakSet(), els: [] }
  const C = window.__census
  const canvas = C.canvas || (C.canvas = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }))
  const ctx = C.ctx || (C.ctx = canvas.getContext('2d', { willReadFrequently: true }))
  const hex = (c) => {
    if (!c || c === 'transparent') return '#00000000'
    ctx.clearRect(0, 0, 1, 1)
    ctx.fillStyle = '#010203'
    ctx.fillStyle = c
    if (ctx.fillStyle === '#010203' && c !== '#010203') return c
    ctx.fillRect(0, 0, 1, 1)
    const d = ctx.getImageData(0, 0, 1, 1).data
    return '#' + [...d].map((v) => v.toString(16).padStart(2, '0')).join('')
  }
  const r1 = (v) => Math.round(parseFloat(v) * 2) / 2
  const visible = (el) => {
    const b = el.getBoundingClientRect()
    if (b.width < 2 || b.height < 2) return null
    if (b.bottom < 0 || b.right < 0 || b.top > innerHeight || b.left > innerWidth) return null
    const s = getComputedStyle(el)
    if (s.visibility === 'hidden' || s.display === 'none' || parseFloat(s.opacity) === 0) return null
    if (el.closest('[inert],[aria-hidden=true]')) return null
    return b
  }
  const tokens = (el) => (typeof el.className === 'string' ? el.className : el.getAttribute('class') || '').split(/\s+/).filter(Boolean)
  const ROWTOK = /^(row|item|entry|line)$|-(row|item|entry)$/
  const HEADTOK = /^(title|heading|head|caption)$|-(title|heading)$/
  const CARDTOK = /^(card|sheet|menu|popover|popup|toast|dialog|palette|panel-card|bubble|tile)$/
  const inEditor = (el) => !!el.closest('.cm-editor')
  const classify = (el) => {
    const role = el.getAttribute('role') || ''
    const tag = el.tagName.toLowerCase()
    const t = tokens(el)
    if (/^menuitem/.test(role) || role === 'option') return ['menuitem', 'role']
    if (el.matches('[role=menu] .orden-row, [role=listbox] .orden-row, .palette .orden-row, .menu .orden-row') && !el.querySelector('[role^=menuitem],[role=option]')) return ['menuitem', 'kit-in-menu']
    if (tag === 'select' || tag === 'textarea') return ['field', tag]
    if (tag === 'input' && !/^(checkbox|radio|range|hidden|color|file|button|submit|reset|image)$/.test(el.type)) return ['field', 'input']
    if (el.isContentEditable && el.getAttribute('contenteditable') !== null && !inEditor(el)) return ['field', 'editable']
    if (inEditor(el)) return null
    if (el.matches('.orden-row, .orden-setting, .orden-action, .orden-edit-row')) return ['row', 'kit']
    if (role === 'treeitem' || role === 'row') return ['row', 'role']
    if (el.matches('.pick[data-tab]')) return null
    if (role === 'tab' || el.matches('.lane > .tab')) return ['tab', role === 'tab' ? 'role' : 'strip']
    if (tag === 'button' || role === 'button' || role === 'switch' || role === 'checkbox' || el.matches('.orden-button, .orden-glyph, .orden-switch, .orden-pill.is-pressable, input[type=button], input[type=submit]')) return ['button', tag === 'button' ? 'tag' : role || 'kit']
    if (/^h[1-6]$/.test(tag) || role === 'heading' || tag === 'legend') return ['heading', 'tag']
    if (role === 'dialog' || role === 'alertdialog' || role === 'menu' || role === 'listbox' || t.some((one) => CARDTOK.test(one)) || el.matches('.orden-tile, .orden-bubble, .orden-layer')) return ['card', role || 'class']
    if (t.some((one) => ROWTOK.test(one))) {
      const b = el.getBoundingClientRect()
      if (b.height >= 16 && b.height <= 72 && el.textContent.trim()) return ['row', 'class']
    }
    if (t.some((one) => HEADTOK.test(one)) && el.textContent.trim().length > 0 && el.textContent.trim().length < 80 && el.childElementCount <= 3) return ['heading', 'class']
    return null
  }
  const where = (el) => {
    let at = el
    while (at && !at.__svelte_meta) at = at.parentElement
    const loc = at?.__svelte_meta?.loc
    return loc ? { file: String(loc.file), line: loc.line, ancestor: at !== el } : null
  }
  const SNAPPED = ['backgroundColor', 'backgroundImage', 'color', 'borderTopColor', 'borderRightColor', 'borderBottomColor', 'borderLeftColor', 'boxShadow', 'outlineStyle', 'outlineColor', 'outlineWidth', 'transform', 'opacity', 'textDecorationLine', 'filter', 'fill', 'stroke']
  C.snap = C.snap || ((el) => {
    const parts = []
    const add = (s) => parts.push(SNAPPED.map((one) => s[one]).join('|'))
    add(getComputedStyle(el))
    add(getComputedStyle(el, '::before'))
    add(getComputedStyle(el, '::after'))
    let n = 0
    for (const one of el.querySelectorAll('*')) {
      if (n++ >= 24) break
      add(getComputedStyle(one))
    }
    return parts.join('\n')
  })
  const pressable = (el, cat, s) => {
    if (el.matches(':disabled, [aria-disabled=true]')) return false
    if (cat === 'button' || cat === 'tab' || cat === 'menuitem') return true
    if (cat !== 'row') return false
    const role = el.getAttribute('role') || ''
    return s.cursor === 'pointer' || /^(treeitem|option|menuitem\w*|link|button)$/.test(role) || /^(a|button|summary|label)$/.test(el.tagName.toLowerCase())
  }
  const path = (el) => {
    const out = []
    let at = el
    for (let i = 0; at && at !== document.body && i < 5; i++, at = at.parentElement) {
      const t = tokens(at).filter((one) => !/^svelte-/.test(one)).slice(0, 3)
      out.unshift(at.tagName.toLowerCase() + (t.length ? '.' + t.join('.') : '') + (at.getAttribute('role') ? `[role=${at.getAttribute('role')}]` : '') + (at.dataset.panel ? `[data-panel=${at.dataset.panel}]` : ''))
    }
    return out.join(' > ')
  }
  const border = (s) => {
    const sides = ['Top', 'Right', 'Bottom', 'Left'].map((one) => {
      const w = parseFloat(s[`border${one}Width`])
      return w ? `${r1(w)}px ${s[`border${one}Style`]} ${hex(s[`border${one}Color`])}` : '0'
    })
    return sides.every((one) => one === sides[0]) ? sides[0] : sides.join(' | ')
  }
  const found = []
  const candidates = []
  for (const el of document.body.querySelectorAll('*')) {
    if (C.seen.has(el)) continue
    if (el.closest('svg') && el.tagName.toLowerCase() !== 'svg') continue
    const kind = classify(el)
    if (!kind) continue
    const b = visible(el)
    if (!b) continue
    candidates.push([el, kind, b])
  }
  const rowSet = new Set(candidates.filter(([, k]) => k[0] === 'row').map(([el]) => el))
  for (const [el, [cat, by], b] of candidates) {
    if (cat === 'row' && by === 'class' && [...rowSet].some((other) => other !== el && el.contains(other))) continue
    C.seen.add(el)
    const s = getComputedStyle(el)
    const t = tokens(el)
    const kitClass = t.filter((one) => one.startsWith('orden-'))
    const pad = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft].map(r1)
    const look = {
      height: r1(b.height),
      radius: [s.borderTopLeftRadius, s.borderTopRightRadius, s.borderBottomRightRadius, s.borderBottomLeftRadius].map((one) => one.split(' ').map(r1).join('/')).filter((v, i, a) => a.indexOf(v) === i).join(' '),
      font: s.fontFamily.split(',')[0].trim().replace(/["']/g, ''),
      fontSize: r1(s.fontSize),
      weight: s.fontWeight,
      color: hex(s.color),
      bg: hex(s.backgroundColor),
      padding: pad.every((one) => one === pad[0]) ? `${pad[0]}` : pad.join(' '),
      border: border(s),
      shadow: s.boxShadow === 'none' ? 'none' : s.boxShadow.replace(/rgba?\([^)]*\)|oklch\([^)]*\)|color\([^)]*\)/g, (c) => hex(c)),
    }
    C.els.push(el)
    const presses = pressable(el, cat, s)
    found.push({
      pressable: presses,
      before: presses && !el.matches(':hover') ? C.snap(el) : null,
      i: C.els.length - 1,
      surface,
      cat,
      by,
      look,
      fontFull: s.fontFamily,
      kit: kitClass.filter((one) => kit.includes(one)),
      orden: kitClass,
      cls: t.filter((one) => !/^svelte-/.test(one)).join(' '),
      tag: el.tagName.toLowerCase(),
      role: el.getAttribute('role'),
      path: path(el),
      chat: !!el.closest('[data-chat-drop]'),
      svelte: where(el),
      text: (el.getAttribute('aria-label') || el.innerText || el.value || el.placeholder || '').trim().replace(/\s+/g, ' ').slice(0, 40),
      box: [Math.round(b.left), Math.round(b.top), Math.round(b.width), Math.round(b.height)],
    })
  }
  return found
}
"""
HOVER_AT = r"""
(i) => {
  const el = window.__census.els[i]
  if (!el || !el.isConnected) return null
  const b = el.getBoundingClientRect()
  const x = b.left + Math.min(b.width / 2, 24), y = b.top + b.height / 2
  if (x < 0 || y < 0 || x > innerWidth || y > innerHeight) return null
  const hit = document.elementFromPoint(x, y)
  if (!hit || !(el === hit || el.contains(hit))) return null
  return { x, y }
}
"""
HOVER_READ = r"""
([i, before]) => {
  const C = window.__census
  const el = C.els[i]
  if (!el || !el.isConnected) return { hovered: false, changed: false }
  return { hovered: el.matches(':hover'), changed: C.snap(el) !== before }
}
"""
NOTES = """
async () => {
  const ws = window.ordenApp.workspace
  const root = ws.activeSpace.root
  await ws.noteFrom('# Plan\\n\\nThe plan, with [[Ink]] and a #tag.\\n\\n## Steps\\n\\n- [ ] one\\n- [ ] two\\n\\n### Later\\n\\nMore.\\n', root)
  await ws.noteFrom('# Ink\\n\\nBack to [[Plan]].\\n\\n- [ ] buy ink\\n', root)
  await ws.noteFrom('# Paper\\n\\nAbout [[Ink]].\\n', root)
  await ws.noteFrom('# Notes\\n\\nOld notes.\\n', root + '/Old')
  await ws.noteFrom('# Taxes\\n\\nThe receipts.\\n', root + '/Old/2019')
  await ws.noteFrom('# Groceries\\n\\nApples, bread.\\n', root)
  await ws.loadTree()
  return ws.notes.length
}
"""
CHATS = """
async () => {
  await import('/src/lib/chats-client/src/view/host-here.ts')
  const { seeded } = await import('/src/lib/chats-client/src/view/seed.ts')
  const { useStore } = await import('/src/lib/chats-client/src/view/source.svelte.ts')
  const made = seeded()
  const root = window.ordenApp.workspace.activeSpace?.root
  if (root) {
    for (const one of made.store.list) made.store.must(one.id).entry = { ...made.store.must(one.id).entry, root }
    made.store.list = made.store.list.map((one) => ({ ...one, root }))
  }
  useStore(made.store)
  return made.store.list.map((one) => one.name)
}
"""
SECTIONS = ["account", "sync", "space", "members", "general", "editor", "kinds", "shortcuts", "appearance", "browser", "ai", "agents", "terminal", "experimental", "archived", "trash", "import"]
records: list[dict[str, Any]] = []
reached: list[str] = []
missed: list[str] = []
chats: list[str] = []
def place_of(one: dict[str, Any]) -> str:
    at = one.get("svelte")
    if not at:
        return f"no source, {one['path'][-90:]}"
    file = at["file"].split("?")[0]
    whole = Path(file) if os.path.isabs(file) else APP / file
    shown = os.path.relpath(os.path.normpath(whole), ROOT).replace(os.sep, "/")
    return f"{shown}:{at['line']}" + (" (ancestor)" if at["ancestor"] else "")
def name_parts() -> None:
    shared: dict[str, set[str]] = {}
    for one in records:
        mine = set(one["cls"].split())
        shared[one["place"]] = shared.get(one["place"], mine) & mine
    for one in records:
        at = one.get("svelte")
        file = at["file"].split("?")[0].replace("\\", "/").rsplit("/", 1)[-1] if at else "no source"
        role = f"[role={one['role']}]" if one["role"] else ""
        one["part"] = f"{file} {one['tag']}{role}" + "".join(f".{name}" for name in sorted(shared[one["place"]]))
def look_key(one: dict[str, Any]) -> str:
    look = dict(one["look"])
    if one["cat"] in NO_HEIGHT:
        look.pop("height")
    elif look["height"] > TALL:
        look["height"] = "tall"
    return hashlib.sha256(json.dumps(look, sort_keys=True).encode()).hexdigest()[:10]
def collect(page: Page, scheme: str, surface: str, hovers: int = 60) -> int:
    page.wait_for_timeout(450)
    found = page.evaluate(COLLECT, [surface, KIT])
    groups: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for one in found:
        one["scheme"] = scheme
        one["place"] = place_of(one)
        one["key"] = look_key(one)
        if one["pressable"] and one["before"]:
            groups.setdefault((one["key"], one["place"]), []).append(one)
    tried = 0
    for members in groups.values():
        if tried >= hovers:
            break
        for one in members[:2]:
            try:
                at = page.evaluate(HOVER_AT, one["i"])
                if not at:
                    continue
                tried += 1
                page.mouse.move(at["x"], at["y"])
                page.wait_for_timeout(200)
                read = page.evaluate(HOVER_READ, [one["i"], one["before"]])
                if read["hovered"]:
                    one["answers"] = read["changed"]
                    break
            except Exception as error:
                say(f"hover failed on {one['cls']}: {str(error)[:120]}")
    page.mouse.move(2, 2)
    for one in found:
        one.pop("before", None)
    records.extend(found)
    reached.append(f"{scheme}:{surface}:{len(found)}")
    say(f"[{scheme}] {surface}: {len(found)} new elements, {tried} hovered")
    return len(found)
def step(page: Page, scheme: str, name: str, act: Callable[[], object]) -> None:
    try:
        act()
    except BaseException as error:
        missed.append(f"{scheme}:{name}: {str(error)[:200]}")
        say(f"[{scheme}] {name} not reached: {str(error)[:200]}")
        try:
            page.keyboard.press("Escape")
            page.keyboard.press("Escape")
        except Exception:
            pass
def has(page: Page, selector: str, patience: float = 6) -> bool:
    try:
        page.wait_for_selector(selector, timeout=patience * 1000, state="visible")
        return True
    except Exception:
        return False
def scheme_run(browser: Browser, scheme: str) -> None:
    page = DRIVE.page(browser, errors=False, viewport={"width": 1400, "height": 880}, color_scheme=scheme, timezone_id=AFTERNOON)
    DRIVE.open(page)
    DRIVE.sign_in(page)
    page.evaluate(f"() => window.ordenApp.theme.setScheme('{scheme}')")
    say(f"[{scheme}] seeded {page.evaluate(NOTES)} notes")
    def seed() -> None:
        chats[:] = page.evaluate(CHATS)
    step(page, scheme, "chats seed", seed)
    def editor() -> None:
        for name in ("Paper", "Ink", "Plan"):
            DRIVE.open_note(page, name)
        page.evaluate("() => { const ws = window.ordenApp.workspace; if (!ws.openOn('left')) ws.toggleSidebar('left'); ws.showPanel('tree') }")
        page.evaluate("""() => { const ws = window.ordenApp.workspace; for (const path of ws.visibleRows()) if (!path.endsWith('.md')) ws.device.expand(path) }""")
        page.wait_for_timeout(500)
        collect(page, scheme, "editor + left tree + tab strip")
    step(page, scheme, "editor", editor)
    def right() -> None:
        page.evaluate("() => window.ordenApp.workspace.showPanel('outline', 'right')")
        page.wait_for_timeout(600)
        if not page.evaluate("() => !!document.querySelector('.panels.right')"):
            page.evaluate("() => window.ordenApp.workspace.toggleSidebar('right')")
            page.wait_for_timeout(600)
        collect(page, scheme, "right sidebar: outline")
        for panel in ("links",):
            page.evaluate(f"() => window.ordenApp.workspace.showPanel('{panel}', 'right')")
            page.wait_for_timeout(500)
            collect(page, scheme, f"right sidebar: {panel}")
    step(page, scheme, "right sidebar", right)
    def panel(name: str, then: Callable[[], object] | None = None) -> Callable[[], None]:
        def go() -> None:
            page.evaluate(f"() => window.ordenApp.workspace.showPanel('{name}')")
            page.wait_for_timeout(700)
            if then:
                then()
            collect(page, scheme, f"left sidebar: {name}")
        return go
    def searching() -> None:
        field = page.locator("[data-panel='search'] input").first
        field.fill("plan")
        page.wait_for_timeout(900)
    step(page, scheme, "search panel", panel("search", searching))
    step(page, scheme, "tasks panel", panel("tasks"))
    step(page, scheme, "chats panel", panel("chats"))
    def chat_menu() -> None:
        entry = page.locator(".chats .entry", has_text="general")
        entry.click(button="right", force=True, timeout=8000)
        if not has(page, "[role=menuitem]"):
            raise RuntimeError("no menu on a chat entry")
        collect(page, scheme, "context menu: chat entry")
        page.keyboard.press("Escape")
    step(page, scheme, "chat menu", chat_menu)
    step(page, scheme, "ask panel", panel("ask"))
    def tree_menu() -> None:
        page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
        page.wait_for_timeout(400)
        page.locator('.row[data-path$="/Plan.md"]').first.click(button="right", force=True, timeout=8000)
        if not has(page, "[role=menuitem], .rows .orden-row", 3):
            page.locator('.row[data-path$="/Plan.md"]').first.dispatch_event("contextmenu")
        if not has(page, "[role=menuitem], .rows .orden-row"):
            raise RuntimeError("no menu on a tree row")
        collect(page, scheme, "context menu: tree row")
        sub = page.locator("[role=menuitem][aria-haspopup]").first
        if sub.count():
            sub.hover()
            page.wait_for_timeout(500)
            collect(page, scheme, "context menu: submenu")
        page.keyboard.press("Escape")
        page.keyboard.press("Escape")
    step(page, scheme, "tree menu", tree_menu)
    def tab_menu() -> None:
        page.locator(".pick[data-tab]").first.click(button="right", force=True, timeout=8000)
        if not has(page, "[role=menuitem]", 3):
            page.locator(".pick[data-tab]").first.dispatch_event("contextmenu")
        if not has(page, "[role=menuitem]"):
            raise RuntimeError("no menu on a tab")
        collect(page, scheme, "context menu: tab")
        page.keyboard.press("Escape")
    step(page, scheme, "tab menu", tab_menu)
    def palette() -> None:
        page.locator(".cm-content").first.click()
        page.keyboard.press("Control+Shift+P")
        page.wait_for_selector(".palette input", timeout=8000)
        collect(page, scheme, "command palette")
        page.keyboard.type("set", delay=5)
        page.wait_for_timeout(400)
        collect(page, scheme, "command palette: filtered")
        page.keyboard.press("Escape")
    step(page, scheme, "palette", palette)
    def dialog() -> None:
        page.keyboard.press("Control+Shift+P")
        page.wait_for_selector(".palette input", timeout=8000)
        page.keyboard.type("Export", delay=5)
        row = page.locator("[role=option]", has_text="Export…").first
        row.wait_for(timeout=8000)
        row.click()
        if not has(page, "[role=dialog]"):
            raise RuntimeError("no export dialog")
        collect(page, scheme, "dialog: export")
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
    step(page, scheme, "export dialog", dialog)
    def archive_sheet() -> None:
        page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
        page.locator('.row[data-path$="/Old"]').first.click(button="right", force=True, timeout=8000)
        page.locator("[role=menuitem], .rows .orden-row", has_text="Archive").first.click()
        if not has(page, ".sheet[role=dialog], [role=dialog]"):
            raise RuntimeError("no archive question")
        collect(page, scheme, "sheet: archive question")
        page.keyboard.press("Escape")
        page.wait_for_timeout(400)
    step(page, scheme, "archive sheet", archive_sheet)
    def toast() -> None:
        path = page.evaluate("() => window.ordenApp.workspace.notes.find((one) => one.name === 'Groceries.md')?.path")
        page.evaluate("(path) => window.ordenApp.workspace.remove(path, false)", path)
        if not has(page, ".toast"):
            raise RuntimeError("no toast")
        page.hover(".toast")
        collect(page, scheme, "toast")
    step(page, scheme, "toast", toast)
    def tasks_view() -> None:
        page.evaluate("() => window.ordenApp.tasks().then(({ openTodos }) => openTodos())")
        page.wait_for_timeout(1500)
        collect(page, scheme, "tasks view")
    step(page, scheme, "tasks view", tasks_view)
    def graph() -> None:
        page.evaluate("() => window.ordenApp.workspace.openGraph()")
        page.wait_for_timeout(1500)
        collect(page, scheme, "graph")
    step(page, scheme, "graph", graph)
    for name in chats:
        def chat_view(name: str = name) -> None:
            page.evaluate("() => window.ordenApp.workspace.showPanel('chats')")
            page.locator(".chats .entry", has_text=name).first.click()
            page.wait_for_timeout(1200)
            page.evaluate("() => { const s = document.querySelector('.timeline .scroller'); if (s) s.scrollTop = 0 }")
            for _ in range(40):
                page.wait_for_timeout(300)
                collect(page, scheme, f"chat view: {name}")
                if page.evaluate("() => { const s = document.querySelector('.timeline .scroller'); if (!s || s.scrollTop + s.clientHeight >= s.scrollHeight - 2) return true; s.scrollTop += s.clientHeight * 0.7; return false }"):
                    break
        step(page, scheme, f"chat {name}", chat_view)
    def overview() -> None:
        page.locator("body").press("Alt")
        page.keyboard.press("Alt")
        page.keyboard.press("Alt")
        if not has(page, ".caption", 8):
            raise RuntimeError("no overview")
        page.wait_for_timeout(900)
        collect(page, scheme, "overview")
        page.keyboard.press("Escape")
        page.wait_for_timeout(600)
    step(page, scheme, "overview", overview)
    for section in SECTIONS:
        def settings(section: str = section) -> None:
            page.evaluate(f"() => window.ordenApp.settings.show('{section}')")
            if not has(page, ".sheet .pane", 8):
                raise RuntimeError("no settings pane")
            page.wait_for_timeout(500)
            collect(page, scheme, f"settings: {section}")
        step(page, scheme, f"settings {section}", settings)
    def settings_search() -> None:
        page.get_by_placeholder("Search settings").fill("theme")
        page.wait_for_timeout(600)
        collect(page, scheme, "settings: search")
        page.keyboard.press("Escape")
    step(page, scheme, "settings search", settings_search)
    step(page, scheme, "last shot", lambda: DRIVE.shot(page, f"{scheme}-last"))
    page.context.close()
def off_font(scheme: str) -> list[dict[str, Any]]:
    return [
        one
        for one in records
        if one["scheme"] == scheme
        and one["cat"] in CONTROLS
        and one["look"]["font"] != UI_FONT
        and not MONO.search(one["look"]["font"])
    ]
def unanswered(scheme: str) -> dict[str, str]:
    answered: dict[str, bool] = {}
    kinds: dict[str, set[str]] = {}
    for one in records:
        if one["scheme"] == scheme and "answers" in one:
            answered[one["part"]] = answered.get(one["part"], False) or one["answers"]
            kinds.setdefault(one["part"], set()).add(one["cat"])
    return {place: " ".join(sorted(kinds[place])) for place, answers in sorted(answered.items()) if not answers}
def outside(scheme: str) -> Counter[str]:
    return Counter(
        f"{one['cat']} {one['part']}"
        for one in records
        if one["scheme"] == scheme and one["chat"] and one["surface"].startswith("chat view") and one["cat"] in CONTROLS and not one["kit"]
    )
def of(kind: str, scheme: str) -> list[dict[str, Any]]:
    return [one for one in records if one["cat"] == kind and one["scheme"] == scheme]
def measured() -> dict[str, Any]:
    looks: dict[str, dict[str, dict[str, str]]] = {}
    for kind in KINDS:
        looks[kind] = {}
        for scheme in SCHEMES:
            groups: dict[str, list[dict[str, Any]]] = {}
            for one in of(kind, scheme):
                groups.setdefault(one["key"], []).append(one)
            looks[kind][scheme] = {key: f"{len(group)} at {group[0]['place']}" for key, group in sorted(groups.items())}
    return {
        "looks": looks,
        "notGeist": {scheme: len(off_font(scheme)) for scheme in SCHEMES},
        "noHover": {scheme: unanswered(scheme) for scheme in SCHEMES},
    }
def described(kind: str, scheme: str, key: str) -> str:
    mine = of(kind, scheme)
    main = Counter(one["key"] for one in mine).most_common(1)[0][0]
    usual = next(one["look"] for one in mine if one["key"] == main)
    group = [one for one in mine if one["key"] == key]
    look = group[0]["look"]
    differs = ", ".join(f"{name} {value}" for name, value in look.items() if value != usual.get(name)) or "same as the usual look"
    places = ", ".join(dict.fromkeys(one["place"] for one in group).keys())
    return f"{key} ({differs}) at {places}"
def judge() -> None:
    name_parts()
    now = measured()
    DRIVE.shots.mkdir(parents=True, exist_ok=True)
    (DRIVE.shots / BASELINE.name).write_text(json.dumps(now, indent=2) + "\n", encoding="utf-8")
    for kind in KINDS:
        say(f"looks of {kind}: " + ", ".join(f"{len(now['looks'][kind][scheme])} {scheme}" for scheme in SCHEMES))
    say("controls not in " + UI_FONT + ": " + ", ".join(f"{now['notGeist'][scheme]} {scheme}" for scheme in SCHEMES))
    say("pressable places with no answer to the pointer: " + ", ".join(f"{len(now['noHover'][scheme])} {scheme}" for scheme in SCHEMES))
    for scheme in SCHEMES:
        out = outside(scheme)
        if out:
            wrong(f"{sum(out.values())} chat controls in {scheme} wear no kit class; use a kit part: " + "; ".join(f"{part} x{n}" for part, n in out.most_common()))
    for one in missed:
        wrong(f"a surface was not reached, so the census is short: {one}")
    if not BASELINE.exists():
        wrong(f"there is no {BASELINE.name}; the one measured now is {DRIVE.shots / BASELINE.name}")
        return
    was = json.loads(BASELINE.read_text(encoding="utf-8"))
    lower: list[str] = []
    for kind in KINDS:
        for scheme in SCHEMES:
            mine, allowed = now["looks"][kind][scheme], was["looks"].get(kind, {}).get(scheme, {})
            if len(mine) > len(allowed):
                fresh = [described(kind, scheme, key) for key in mine if key not in allowed]
                wrong(
                    f"{kind} in {scheme} has {len(mine)} looks where the baseline allows {len(allowed)}; "
                    f"use a kit look instead. Looks the baseline does not hold: " + "; ".join(fresh)
                )
            elif len(mine) < len(allowed):
                lower.append(f"{kind} looks in {scheme} {len(allowed)} to {len(mine)}")
    for scheme in SCHEMES:
        off, allowed = off_font(scheme), was["notGeist"][scheme]
        if len(off) > allowed:
            counted = Counter(f"{one['look']['font']} at {one['place']}" for one in off)
            wrong(
                f"{len(off)} controls in {scheme} are not drawn in {UI_FONT} where the baseline allows {allowed}: "
                + "; ".join(f"{where} x{n}" for where, n in counted.most_common(12))
            )
        elif len(off) < allowed:
            lower.append(f"controls not in {UI_FONT} in {scheme} {allowed} to {len(off)}")
        still, known = unanswered(scheme), was["noHover"][scheme]
        if len(still) > len(known):
            wrong(
                f"{len(still)} pressable places in {scheme} do not answer the pointer where the baseline allows {len(known)}; "
                f"give them the kit hover. Places the baseline does not hold: "
                + "; ".join(f"{kind} at {place}" for place, kind in still.items() if place not in known)
            )
        elif len(still) < len(known):
            lower.append(f"pressable places with no hover in {scheme} {len(known)} to {len(still)}")
    if lower:
        say("LOWER THE BASELINE: " + "; ".join(lower))
        say(f"copy {DRIVE.shots / BASELINE.name} over {BASELINE.relative_to(ROOT)}")
def drive(browser: Browser) -> None:
    for scheme in SCHEMES:
        try:
            scheme_run(browser, scheme)
        except BaseException as error:
            missed.append(f"{scheme}: whole run: {str(error)[:300]}")
            say(f"[{scheme}] the run stopped: {error}")
    (DRIVE.shots / "census.json").write_text(json.dumps({"reached": reached, "missed": missed, "records": records}), encoding="utf-8")
    judge()
raise SystemExit(DRIVE.run(drive, "every kind keeps to its looks, its font and its hover"))
