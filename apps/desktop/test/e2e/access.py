from typing import Any
import harness
import kit
from harness import Drive
from look_kit import PALETTE, SETTINGS, furnished, sides, still, walk

DRIVE = Drive(__file__)
AXE = harness.APP / "node_modules" / "axe-core" / "axe.min.js"
CALM = {"reduced_motion": "reduce"}
AUDIT = """
async ([scope, thumb]) => {
  const root = scope ? [...document.querySelectorAll(scope)].find((one) => one.checkVisibility()) : document.body
  const named = (one) => `${one.tagName.toLowerCase()}.${[...one.classList].filter((c) => !c.startsWith('svelte-')).slice(0, 2).join('.')}`
    + ` "${(one.getAttribute('aria-label') ?? one.textContent).trim().slice(0, 24)}"`
  const said = []
  const found = await window.axe.run(scope ? root : document, {
    resultTypes: ['violations'],
    rules: { 'color-contrast': { enabled: false }, 'scrollable-region-focusable': { enabled: false } },
  })
  for (const one of found.violations)
    if (['critical', 'serious'].includes(one.impact)) said.push(`${one.id} at ${one.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ')}`)

  const stops = [...root.querySelectorAll('button, a[href], input, select, textarea, summary, [tabindex]:not([tabindex="-1"]), [contenteditable=true]')]
    .filter((one) => one.getClientRects().length && !one.closest('[inert]') && one.checkVisibility({ visibilityProperty: true }))
  const nameless = stops.filter((one) => !one.textContent.trim() && !one.getAttribute('aria-label')?.trim() && !one.getAttribute('aria-labelledby')
    && !one.title.trim() && !one.placeholder?.trim() && ![...(one.labels ?? [])].some((label) => label.textContent.trim()))
  if (nameless.length) said.push(`controls with no name: ${nameless.slice(0, 5).map(named)}`)

  if (thumb) {
    const floor = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--touch-target')) - 0.5
    const small = stops.filter((one) => one.matches('button, a[href], [role=tab], input') && !one.closest('[aria-hidden=true], .orden-fold-hinge, .orden-task-box'))
      .filter((one) => { const box = one.getBoundingClientRect(); return box.width && box.height && (box.width < floor || box.height < floor) })
    if (!(floor > 30)) said.push(`the floor for a thumb is ${floor}px`)
    if (small.length) said.push(`too small for a thumb: ${small.slice(0, 5).map(named)}`)
  }
  const ring = (s) => (s.outlineStyle === 'none' ? '' : s.outlineWidth + s.outlineColor)
  const look = (one) => {
    const s = getComputedStyle(one)
    const within = [...one.children].map((child) => ring(getComputedStyle(child, '::after')))
    return [ring(s), s.borderColor, s.borderWidth, s.boxShadow, s.backgroundColor, ...within].join()
  }
  const was = document.activeElement
  was?.blur?.()
  const rest = new Map(stops.map((one) => [one, look(one)]))
  const typed = (one) => one.isContentEditable || one.matches('textarea, input:not([type=range], [type=checkbox], [type=radio], [type=color], [type=file], [type=button], [type=submit])')
  const blind = stops.filter((one) => {
    one.focus({ preventScroll: true })
    return document.activeElement === one && one.matches(':focus-visible') && !typed(one) && look(one) === rest.get(one)
  })
  was?.focus?.({ preventScroll: true })
  if (blind.length) said.push(`nothing shows that the keyboard is on: ${blind.slice(0, 5).map(named)}`)
  return said
}
"""
AT = "() => { const on = document.activeElement; return [on?.closest('[data-region]')?.dataset.region ?? '', (on?.getAttribute('aria-label') ?? on?.textContent ?? '').trim()] }"
HELD = "() => !!document.activeElement?.closest('[role=dialog], [role=menu], [role=region][aria-label=Settings]')"
def audited(browser: Any, phone: bool) -> None:
    page = DRIVE.page(browser, **(kit.PHONE if phone else kit.DESK), **CALM)
    path = furnished(DRIVE, page, signed_in=True)
    DRIVE.inject(page, AXE)
    for surface, scope in walk(page, path, phone):
        page.keyboard.press("Insert")
        still(page)
        thumb = phone and surface in ("the window", "panel tree")
        for one in page.evaluate(AUDIT, [scope, thumb]):
            DRIVE.wrong(f"{'phone' if phone else 'desktop'}, {surface}: {one}")
@DRIVE.part(bare=True)
def every_screen_on_a_desktop(browser: Any) -> None:
    audited(browser, phone=False)
@DRIVE.part(bare=True)
def every_screen_on_a_phone(browser: Any) -> None:
    audited(browser, phone=True)
@DRIVE.part(**kit.DESK, **CALM)
def by_keyboard_alone(page: Any) -> None:
    for note in ("Kestrel", "Ledger", "Reading list", "Sketches"):
        DRIVE.seed(page, f"# {note}\n\nWords.\n")
    DRIVE.open_note(page, "Kestrel")
    sides(page, "tree", "outline")
    page.locator(".cm-content").first.click()
    def round_by(key: str, times: int) -> list[str]:
        seen = []
        for _ in range(times):
            page.keyboard.press(key)
            seen.append(page.evaluate(AT)[0])
        return seen
    there = round_by("F6", 9)
    DRIVE.check(len(set(there)) >= 4 and there[0] in there[1:], f"F6 does not walk round the window: {there}")
    back = round_by("Shift+F6", 3)
    DRIVE.check(back[:2] == there[-2:-4:-1], f"Shift+F6 after {there} walks {back}")
    page.keyboard.press("Control+Shift+E")
    DRIVE.wait_for(page, "document.activeElement?.closest('[data-region=list]')", "the keyboard in the list")
    row = "document.activeElement?.matches('.row[data-path]')"
    for _ in range(4):
        if page.evaluate(f"() => {row}"):
            break
        page.keyboard.press("Tab")
    DRIVE.check(page.evaluate(f"() => {row}"), f"the keyboard does not reach a file, only {page.evaluate(AT)}")
    stops = page.locator("[data-region=list] .row[data-path][tabindex='0']").count()
    DRIVE.check(stops == 1, f"Tab stops at {stops} files of the list, not at one")
    page.keyboard.press("Home")
    first = page.evaluate(AT)[1]
    page.keyboard.press("ArrowDown")
    DRIVE.check(page.evaluate(AT)[1] != first, "an arrow stays on the same file")
    page.keyboard.type("reading", delay=40)
    DRIVE.wait_for(page, f"{row} && document.activeElement.textContent.includes('Reading list')", "a name typed to find its file")
    for keys, name in (
        ("Control+o", "the palette"), ("Control+Shift+Slash", "the shortcuts"),
        ("Control+Comma", "the settings"), ("Control+Shift+Space", "the spaces"),
    ):
        page.locator(".row[data-path*='Reading']").first.focus()
        page.keyboard.press(keys)
        DRIVE.wait_for(page, f"({HELD})()", f"the keyboard in {name}")
        page.keyboard.press("Tab")
        DRIVE.check(page.evaluate(HELD), f"Tab walks out of {name}")
        page.keyboard.press("Escape")
        still(page)
        DRIVE.check(page.evaluate("() => document.activeElement !== document.body"), f"closing {name} leaves the keyboard nowhere")
@DRIVE.part(**kit.DESK, **CALM, forced_colors="active")
def in_the_colours_of_the_system(page: Any) -> None:
    looks = """([one, other]) => [one, other].map((selector) => {
      const s = getComputedStyle([...document.querySelectorAll(selector)].find((found) => found.checkVisibility()))
      return [s.backgroundColor, s.outlineStyle === 'none' ? '' : s.outlineColor].join()
    })"""
    def apart(one: str, other: str, what: str) -> None:
        still(page)
        seen = page.evaluate(looks, [one, other])
        DRIVE.check(seen[0] != seen[1], f"{what} looks like every other: {seen}")
    DRIVE.seed(page, "# Plan\n\n==a mark== and words\n\nThe end\n")
    DRIVE.open_note(page, "Plan")
    page.keyboard.press("Control+End")
    apart(".cm-content .orden-highlight", ".cm-content", "a highlight")
    page.evaluate("() => window.ordenApp.settings.show('editor')")
    page.wait_for_selector(f"{SETTINGS} .orden-switch.on")
    apart(f"{SETTINGS} .orden-switch.on", f"{SETTINGS} .orden-switch:not(.on)", "a switch that is on")
    edge = page.locator(f"{SETTINGS} .orden-switch:not(.on)").first.evaluate("(one) => getComputedStyle(one).borderTopWidth")
    DRIVE.check(edge != "0px", "a switch that is off has no edge")
    page.evaluate("() => window.ordenApp.settings.show('general')")
    page.wait_for_selector(f"{SETTINGS} .orden-segmented button.on")
    apart(f"{SETTINGS} .orden-segmented button.on", f"{SETTINGS} .orden-segmented button:not(.on)", "the choice made")
    page.evaluate("() => window.ordenApp.settings.show('appearance')")
    rings = [page.locator(f"{SETTINGS} .looks {one} .ring").first for one in (".on", "button:not(.on)")]
    rings[0].wait_for()
    still(page)
    DRIVE.check(rings[0].screenshot() != rings[1].screenshot(), "the mode chosen looks like every other")
    page.locator(f"{SETTINGS} nav .search input").focus()
    page.keyboard.type("x")
    apart(f"{SETTINGS} nav .search", f"{SETTINGS} nav", "the field being typed in")
    page.keyboard.press("Control+Shift+P")
    page.wait_for_selector(f"{PALETTE} .orden-row.is-lit")
    apart(f"{PALETTE} .orden-row.is-lit", f"{PALETTE} .orden-row:not(.is-lit)", "the current row of the palette")
raise SystemExit(DRIVE.play("every screen answers a keyboard, a screen reader and a thumb"))
