from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
SECTIONS = ["general", "ai", "shortcuts"]
LIT = ".sheet .pane .card :is(.orden-action, button.orden-setting, .orden-setting.pressable):not(:has(.orden-switch))"
MEASURE = """(row) => {
  const card = row.closest('.card')
  const edge = card.getBoundingClientRect()
  const inner = { left: edge.left + card.clientLeft, top: edge.top + card.clientTop }
  inner.right = inner.left + card.clientWidth
  inner.bottom = inner.top + card.clientHeight
  const box = row.getBoundingClientRect()
  const style = getComputedStyle(row)
  const reach = [...style.boxShadow.matchAll(/(-?[\\d.]+)px\\s+(-?[\\d.]+)px\\s+(-?[\\d.]+)px\\s+(-?[\\d.]+)px/g)]
    .reduce((far, [, x, , , spread]) => ({
      left: Math.max(far.left, -Number(x) + Number(spread)),
      right: Math.max(far.right, Number(x) + Number(spread)),
    }), { left: 0, right: 0 })
  const rows = [...card.querySelectorAll('.orden-setting, .orden-action')].filter((one) => one.offsetParent)
  const cardStyle = getComputedStyle(card)
  return {
    said: row.innerText.split('\\n')[0].slice(0, 40),
    lit: style.backgroundColor !== 'rgba(0, 0, 0, 0)' && style.backgroundColor !== 'transparent',
    light: { left: box.left - reach.left, right: box.right + reach.right, top: box.top, bottom: box.bottom },
    inner,
    first: rows[0] === row,
    last: rows.at(-1) === row,
    clipped: cardStyle.overflowX === 'clip' || cardStyle.overflowX === 'hidden',
    rounded: parseFloat(cardStyle.borderTopLeftRadius) > 0,
  }
}"""
def drive(browser: Browser) -> None:
    for scheme in ("light", "dark"):
        page = DRIVE.page(browser, viewport={"width": 1180, "height": 820}, color_scheme=scheme)
        DRIVE.open(page)
        for section in SECTIONS:
            page.evaluate(f"() => window.ordenApp.settings.show({section!r})")
            fills(page, scheme, section)
        page.get_by_placeholder("Search settings").fill("theme")
        fills(page, scheme, "search")
        page.close()
def fills(page: Page, scheme: str, section: str) -> None:
    wait_for(page, "!!document.querySelector('.sheet .pane .card')", f"[{scheme}] the {section} cards")
    page.wait_for_timeout(400)
    rows = page.locator(LIT)
    count = rows.count()
    say(f"[{scheme}] {section}: {count} rows that light")
    if not count:
        wrong(f"[{scheme}] {section}: no row lights, so nothing was measured")
    for index in range(count):
        row = rows.nth(index)
        if not row.is_visible():
            continue
        row.scroll_into_view_if_needed()
        row.hover()
        page.wait_for_timeout(180)
        seen = row.evaluate(MEASURE)
        where = f"[{scheme}] {section} {seen['said']!r}"
        if not seen["lit"]:
            wrong(f"{where} does not light under the pointer")
            continue
        light, inner = seen["light"], seen["inner"]
        for side in ("left", "right"):
            if abs(light[side] - inner[side]) > 0.5:
                wrong(f"{where}: the light's {side} edge is at {light[side]}, the card's inner edge at {inner[side]}")
        if seen["first"] and abs(light["top"] - inner["top"]) > 0.5:
            wrong(f"{where}: the first row's light starts {light['top'] - inner['top']}px below the card's top")
        if seen["last"] and abs(light["bottom"] - inner["bottom"]) > 0.5:
            wrong(f"{where}: the last row's light ends {inner['bottom'] - light['bottom']}px above the card's bottom")
        if (seen["first"] or seen["last"]) and not (seen["clipped"] and seen["rounded"]):
            wrong(f"{where}: the card does not round the light of its first and last rows")
        if index == count - 1:
            DRIVE.shot(page, f"{scheme}-{section}")
    page.mouse.move(0, 0)
raise SystemExit(DRIVE.run(drive, "a row in a settings card lights from edge to edge of its card, in light and dark"))
