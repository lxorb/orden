import json
import struct
import tempfile
import unicodedata
import zipfile
import zlib
from pathlib import Path
from playwright.sync_api import Browser, Page
from harness import complete_import, Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
def png(width: int) -> bytes:
    def chunk(kind: bytes, body: bytes) -> bytes:
        return struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    rows = (b"\0" + bytes((40, 160, 90)) * width) * 20
    head = struct.pack(">IIBBBBB", width, 20, 8, 2, 0, 0, 0)
    return (
        b"\x89PNG\r\n\x1a\n"
        + chunk(b"IHDR", head)
        + chunk(b"IDAT", zlib.compress(rows, 9))
        + chunk(b"IEND", b"")
    )
APART = unicodedata.normalize("NFD", "Übersicht.png")
PICTURES = {
    "Bilder/Inbox/Pasted image 20241023153012.png": 101,
    "Bilder/Inbox/alias.png": 102,
    "Bilder/Inbox/sized.png": 103,
    "Bilder/Inbox/heading.png": 104,
    "Bilder/Inbox/Photo.PNG": 105,
    f"Bilder/Inbox/{APART}": 106,
    "Bilder/Inbox/Bild (1).png": 107,
    "Bilder/Inbox/50% & mehr.png": 108,
    "Bilder/Alt/same.png": 110,
    "Reise/same.png": 111,
    "Bilder/Inbox/tief/nur hier.png": 112,
    "Bilder/Inbox/markdown name.png": 113,
    "Bilder/Inbox/pfad.png": 114,
}
WRITTEN = [
    ("![[Pasted image 20241023153012.png]]", 101),
    ("![[alias.png|Ein Bild]]", 102),
    ("![[sized.png|90]]", 103),
    ("![[heading.png#right|90x60]]", 104),
    ("![[photo.png]]", 105),
    ("![[Übersicht.png]]", 106),
    ("![[Bild (1).png]]", 107),
    ("![[50% & mehr.png]]", 108),
    ("![[same.png]]", 111),
    ("![[Alt/same.png]]", 110),
    ("![[nur hier.png]]", 112),
    ("![](markdown%20name.png)", 113),
    ("![[Bilder/Inbox/pfad.png]]", 114),
]
NOTE = "\n\n".join(link for link, _ in WRITTEN)
EXPECTED = sorted(width for _, width in WRITTEN)
def vault(into: Path) -> Path:
    path = into / "Notizen.zip"
    with zipfile.ZipFile(path, "w") as zip_file:
        zip_file.writestr(".obsidian/app.json", json.dumps({"attachmentFolderPath": "Bilder/Inbox"}))
        zip_file.writestr("Reise/Tag eins.md", NOTE)
        for name, width in PICTURES.items():
            zip_file.writestr(name, png(width))
    return path
OPEN = """
async () => {
  const ws = window.ordenApp.workspace
  const found = ws.notes.find((one) => one.path.endsWith('Tag eins.md'))
  if (!found) return null
  await ws.openEntry(found.path, { activate: true })
  return found.path
}
"""
DRAWN = """
() => [...document.querySelectorAll('img')]
  .filter((one) => one.getClientRects().length > 0 && one.naturalHeight === 20)
  .map((one) => one.naturalWidth)
  .sort((one, other) => one - other)
"""
def expect_all(page: Page, where: str) -> None:
    ready = f"JSON.stringify(({DRAWN})()) === '{json.dumps(EXPECTED, separators=(',', ':'))}'"
    if DRIVE.waited(page, ready, f"[{where}] every picture", 8):
        say(f"[{where}] all {len(EXPECTED)} pictures are drawn")
    else:
        wrong(f"{where}: drew {page.evaluate(DRAWN)}, expected {EXPECTED}")
    shot(page, where.replace(" ", "-"))
def into_space(page: Page, path: Path) -> None:
    page.wait_for_function("() => !!window.ordenApp.importing", timeout=20000)
    page.evaluate("() => window.ordenApp.importing.show()")
    page.wait_for_selector("button.drop")
    page.wait_for_timeout(450)
    with page.expect_file_chooser() as chooser:
        page.click("button.drop")
    chooser.value.set_files(str(path))
    page.wait_for_function("() => window.ordenApp.importing.stage === 'ready'", timeout=30000)
    page.click("button.orden-button")
    complete_import(page)
def looked_at(page: Page, where: str) -> None:
    wait_for(page, "window.ordenApp.workspace.notes.some((one) => one.path.endsWith('Tag eins.md'))", "the note")
    say(f"[{where}] {page.evaluate(OPEN)}")
    expect_all(page, where)
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    expect_all(page, f"{where} read")
    page.evaluate("() => window.ordenApp.workspace.toggleReading()")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    page.evaluate(OPEN)
    expect_all(page, f"{where} after a reload")
def made_smaller(page: Page) -> None:
    frame = page.locator(".orden-image-frame").nth(1)
    frame.locator("img").click()
    box = frame.locator('[data-corner="se"]').bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - 51, y, steps=4)
    page.mouse.up()
    written = "window.ordenApp.workspace.active.doc.includes('![[alias.png|Ein Bild|51]]')"
    DRIVE.waited(page, written, "a picture dragged to half its width to be written so", 5)
    shot(page, "made-smaller")
def drive(browser: Browser, path: Path) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 2600})
    DRIVE.choosers(page)
    DRIVE.open(page)
    into_space(page, path)
    looked_at(page, "a folder of a space")
    made_smaller(page)
    page.context.close()
def main() -> int:
    with tempfile.TemporaryDirectory() as made, DRIVE.session() as browser:
        drive(browser, vault(Path(made)))
    return DRIVE.verdict("every picture an Obsidian vault names shows")
raise SystemExit(main())
