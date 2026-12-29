from typing import Any
import kit
import look_kit
from harness import Drive, floats_clear
from look_kit import SETTINGS

DRIVE = Drive(__file__)
CALM = {"reduced_motion": "reduce", "color_scheme": "light"}
WINDOWS = ((1280, 800), (960, 800), (720, 800), (520, 800), (640, 400))
SCROLLED = """
(scope) => {
  const box = [...document.querySelectorAll(scope)].find((one) => one.checkVisibility())
  if (!box || box.scrollTop + box.clientHeight >= box.scrollHeight - 1) return false
  box.scrollTop += Math.max(100, box.clientHeight * 0.85)
  return true
}
"""
def look(page: Any, where: str, scope: str | None) -> None:
    look_kit.still(page)
    found = page.evaluate(look_kit.CHECK, scope) + ([] if scope else floats_clear(page, True))
    for one in found:
        DRIVE.wrong(f"{where}: {one}")
    if found:
        DRIVE.shot(page, where.replace(" ", "-"))
def sweep(page: Any, path: str, size: str, phone: bool) -> None:
    for surface, scope in look_kit.walk(page, path, phone):
        look(page, f"{size} {surface}", scope)
        for _ in range(12):
            if not surface.startswith("settings") or not page.evaluate(SCROLLED, f"{SETTINGS} .body"):
                break
            look(page, f"{size} {surface}", scope)
def windows(browser: Any, sizes: tuple[tuple[int, int], ...]) -> None:
    for width, height in sizes:
        page = DRIVE.page(browser, viewport={"width": width, "height": height}, **CALM)
        sweep(page, look_kit.furnished(DRIVE, page, signed_in=True), f"{width}x{height}", phone=False)
        page.context.close()
@DRIVE.part(bare=True)
def wide(browser: Any) -> None:
    windows(browser, WINDOWS[:2])
@DRIVE.part(bare=True)
def narrow(browser: Any) -> None:
    windows(browser, WINDOWS[2:])
@DRIVE.part(bare=True)
def phone(browser: Any) -> None:
    page = DRIVE.page(browser, **kit.PHONE, **CALM)
    sweep(page, look_kit.furnished(DRIVE, page, signed_in=True), "phone", phone=True)
@DRIVE.part(bare=True)
def signed_out(browser: Any) -> None:
    for name, options in (("desktop", kit.DESK), ("phone", kit.PHONE)):
        page = DRIVE.page(browser, **options, **CALM)
        path = look_kit.furnished(DRIVE, page, signed_in=False)
        wanted = ("the window", "panel tree", "sign in", "settings", "settings account", "three notices")
        for surface, scope in look_kit.walk(page, path, name == "phone", (look_kit.SIGN_IN,)):
            if surface in wanted:
                look(page, f"signed out {name} {surface}", scope)
        page.context.close()
raise SystemExit(DRIVE.play("on every width and screen no control is covered, cut off, out of the window or out of reach"))
