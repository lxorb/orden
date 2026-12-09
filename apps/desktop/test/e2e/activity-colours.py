import json
from typing import Any
import harness
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
GATE = "try { localStorage.setItem('orden:hidden-kinds', JSON.stringify(['experimental', 'experimental-time'])) } catch {}"
TIME = "window.ordenTime"
PICKED = {"#ffff00": "yellow", "#000080": "blue"}
CONTRAST = """(selector) => {
  const rgb = (text) => (text.match(/[\\d.]+/g) || []).slice(0, 3).map(Number)
  const lit = ([r, g, b]) => {
    const one = (v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }
    return 0.2126 * one(r) + 0.7152 * one(g) + 0.0722 * one(b)
  }
  const dot = document.querySelector(selector)
  let ground = dot.closest('[data-activity]')
  while (ground && getComputedStyle(ground).backgroundColor.replace(/\\s/g, '').endsWith(',0)')) ground = ground.parentElement
  const [a, b] = [lit(rgb(getComputedStyle(dot).backgroundColor)), lit(rgb(getComputedStyle(ground || document.body).backgroundColor))]
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)
}"""
def engine(play: Any, kind: str) -> None:
    browser = harness.answering(getattr(play, kind).launch())
    try:
        for scheme in ("light", "dark"):
            page = DRIVE.page(browser, viewport={"width": 1280, "height": 820}, color_scheme=scheme)
            page.add_init_script(GATE)
            DRIVE.open(page)
            page.evaluate("async () => { window.ordenTime = await window.ordenApp.time() }")
            wait_for(page, f"{TIME}.ready", "the time store")
            name = f"Study {scheme}"
            row_id = page.evaluate(f"() => {TIME}.addActivity({name!r}, 'violet').id")
            page.evaluate(
                "() => window.ordenApp.workspace.openUnsaved('time', JSON.stringify({ view: 'day' }), 'Time tracker')"
            )
            page.wait_for_selector("[data-time-tab] [data-time-now]", timeout=30000)
            page.locator("[data-time-tab] button[aria-label=More]").first.click()
            page.locator("[role=menu] [role=menuitem]", has_text="Activities").click()
            dot = f'[data-activity="{row_id}"] [data-activity-colour]'
            page.locator(dot).click()
            layer = page.locator(".swatch-layer")
            layer.locator("[aria-label='Another colour']").click()
            for hex, near in PICKED.items():
                field = layer.locator("input[aria-label=Hex]")
                field.fill(hex)
                field.press("Enter")
                kept = f"{TIME}.activities.find((one) => one.name === {name!r})"
                wait_for(page, f"{kept}?.tint === {hex!r}", f"{kind} {scheme}: {hex} kept")
                if not layer.is_visible():
                    wrong(f"{kind} {scheme}: the colours closed after a typed colour")
                ratio = page.evaluate(CONTRAST, f'[data-activity="{row_id}"] .mark .dot')
                if ratio < 3:
                    wrong(f"{kind} {scheme}: {hex} stands {ratio:.2f}:1 from the page")
                else:
                    say(f"{kind} {scheme}: {hex} shows at {ratio:.1f}:1 from the page and syncs as {near}")
                ledger = page.evaluate(f"() => {TIME}.ledger.get('activity', {json.dumps(row_id)})?.value")
                if not ledger or ledger.get("colour") != hex or ledger.get("tint") != near:
                    wrong(f"{kind} {scheme}: {hex} is written as {ledger}")
            width = page.evaluate("() => document.querySelector('.swatch-layer').getBoundingClientRect().width")
            if width > 400:
                wrong(f"{kind} {scheme}: the colours open {width:.0f}px wide")
            DRIVE.shot(page, f"{kind}-{scheme}")
            page.keyboard.press("Escape")
            page.context.close()
    finally:
        browser.close()
def drive(play: Any) -> None:
    engine(play, "firefox")
    engine(play, "chromium")
raise SystemExit(
    DRIVE.run(drive, "an activity takes any colour, typed as a hex, in Firefox and Chromium, light and dark", playwright=True)
)
