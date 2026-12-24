import base64
import json
import re
import zipfile
import zlib

import canvas_kit as ck
import kit
from editor_kit import Note
from harness import Drive

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
DOWNLOADS = {"viewport": {"width": 1200, "height": 820}, "accept_downloads": True}
KESTREL = """# Kestrel

A kestrel hangs on the wind,
**still** above the field.

A ==plain== one, a ==🔴 red== one and a ==🔵 blue== one.

- one
- two
"""
LEGAL = "---\nexport:\n  paper: Legal\n  margin: 15mm\n---\n\n# Legal\n\nThis one says its own paper.\n"
CHARTED = (
    "# Charted\n\nwords\n\n```mermaid\ngraph TD\nA-->B\n```\n\n"
    "```chart\ntype: bar\nlabels: [a,b]\nseries:\n  - name: x\n    data: [1,2]\n```\n\nlast words\n"
)
EACH = (
    ("epub", False, ".epub"),
    ("md", False, ".md"),
    ("md", True, ".md .zip"),
    ("txt", False, ".txt"),
    ("textbundle", False, ".textbundle .zip .textpack"),
    ("html", False, ".html"),
    ("html", True, ".html"),
    ("jpg", False, ".jpg .jpeg"),
)
PRINTED = """window.__sheets.some(({ contentDocument: sheet }) =>
  sheet?.body?.innerText.includes('kestrel hangs') && sheet.querySelector('img')?.naturalWidth > 0)"""
PREVIEW = "document.querySelector('iframe.preview')"
PRINTS = """
() => {
  window.__sheets = []
  window.print = () => undefined
  document.addEventListener('load', ({ target }) => {
    if (target.tagName !== 'IFRAME' || target.classList.contains('preview')) return
    target.contentWindow.print = () => undefined
    window.__sheets.push(target)
  }, true)
}
"""
LOOKED = """
async (encoded) => {
  const bytes = Uint8Array.from(atob(encoded), (one) => one.charCodeAt(0))
  const drawn = await createImageBitmap(new Blob([bytes]))
  const context = new OffscreenCanvas(drawn.width, drawn.height).getContext('2d')
  context.drawImage(drawn, 0, 0)
  const { data } = context.getImageData(0, 0, drawn.width, drawn.height)
  const paper = [...data.slice(0, 3)]
  let [dark, last] = [0, 0]
  for (let at = 0; at < data.length; at += 4) {
    if (data[at] + data[at + 1] + data[at + 2] < 330) dark += 1
    if (paper.reduce((far, one, side) => far + Math.abs(data[at + side] - one), 0) > 30) last = at / 4 / drawn.width
  }
  return { paper, dark, under: drawn.height - last }
}
"""
GROUND = """
async (html) => {
  const frame = document.createElement('iframe')
  frame.srcdoc = html
  const loaded = new Promise((done) => frame.addEventListener('load', done, { once: true }))
  document.body.append(frame)
  await loaded
  const ground = frame.contentWindow.getComputedStyle(frame.contentDocument.body).backgroundColor
  frame.remove()
  return ground
}
"""


def exported(page, kind: str, option: bool = False):
    go = DRIVE.pick_export(page, kind, option)
    with page.expect_download(timeout=40000) as caught:
        go.click()
    return caught.value


def body(page, kind: str) -> bytes:
    return exported(page, kind).path().read_bytes()


def word(page) -> tuple[str, list[str]]:
    with zipfile.ZipFile(exported(page, "docx").path()) as package:
        return package.read("word/document.xml").decode(), package.namelist()


def looks(page, kind: str, light: bool, what: str) -> None:
    seen = page.evaluate(LOOKED, base64.b64encode(body(page, kind)).decode())
    paper = seen["paper"]
    check(min(paper) > 230 if light else max(paper) < 60, f"{what}: the paper is {paper}")
    check(not light or seen["dark"] > 50, f"{what}: only {seen['dark']} dark pixels")
    check(seen["under"] < 300, f"{what}: {seen['under']:.0f}px of empty paper under the last mark")


def stroke(page, across: int, scale: int) -> None:
    box = page.locator(".pages:visible, .canvas:visible").first.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + 250
    page.keyboard.press("d")
    page.mouse.move(x - across, y)
    page.mouse.down()
    page.mouse.move(x + across, y + scale, steps=20)
    page.mouse.up()
    page.keyboard.press("v")


@DRIVE.part(**DOWNLOADS)
def every_format(page) -> None:
    DRIVE.seed(page, KESTREL)
    DRIVE.open_note(page, "Kestrel")
    for kind, option, endings in EACH:
        came = exported(page, kind, option)
        size = came.path().stat().st_size
        check(came.suggested_filename.lower().endswith(tuple(endings.split())), f"{kind} came out as {came.suggested_filename}")
        check(size >= 20, f"{kind} came out as {size} bytes")
    page.keyboard.press("Control+Shift+P")
    page.wait_for_selector(".palette input")
    page.keyboard.type("Export")
    page.locator("[role=option]", has_text="Export…").first.click()
    page.wait_for_selector("[role=dialog] .tile")
    first = page.locator("[role=dialog] .tile").first
    check(first.get_attribute("data-format") == "jpg", "the picker does not show the last format first")
    page.keyboard.press("Escape")
    page.wait_for_selector("[role=dialog] .tile", state="detached")


@DRIVE.part(**DOWNLOADS)
def paper(page) -> None:
    page.evaluate(PRINTS)
    note = Note(DRIVE, page, f"{KESTREL}\n§")
    page.locator(".cm-content").focus()
    note.paste(files=[("perch.png", "image/png", kit.png(40, 30))])
    page.locator(".cm-content img.orden-image").wait_for()
    dialog = page.locator('[role="dialog"][aria-label="Export as PDF"]')
    DRIVE.pick_export(page, "pdf").click()
    dialog.locator('[role="radio"]', has_text="Landscape").click()
    dialog.locator('input[placeholder="${title}"]').fill("Field notes")
    shown = f"{PREVIEW}?.contentDocument?.body?.innerText"
    wait_for(page, f"{shown}?.includes('kestrel hangs') && {shown}.includes('Field notes')", "the page with its header in the preview")
    side = page.locator("iframe.preview").bounding_box()
    check(side["width"] > side["height"], f"a landscape page is shown as {side}")
    dialog.locator("button", has_text="Cancel").click()
    dialog.wait_for(state="detached")
    check(not page.evaluate("() => window.__sheets.length"), "Cancel still sent the note to print")
    DRIVE.pick_export(page, "pdf").click()
    check(dialog.locator('input[placeholder="${title}"]').input_value() == "Field notes", "the dialog forgot its page")
    dialog.locator(".go").click()
    wait_for(page, PRINTED, "the sheet that prints the note with its picture")


@DRIVE.part(**DOWNLOADS)
def documents(page) -> None:
    DRIVE.seed(page, KESTREL, LEGAL)
    DRIVE.open_note(page, "Kestrel")
    text = body(page, "txt").decode()
    check("A kestrel hangs on the wind,\nstill above the field." in text, f"the plain text lost a line's end: {text!r}")
    rtf = body(page, "rtf").decode()
    check("wind,\\line " in rtf, "the RTF joined two lines")
    check("\\paperw11906\\paperh16838" in rtf and "\\landscape" not in rtf, "the RTF is not on upright A4")
    xml, parts = word(page)
    check("<w:br/>" in xml, "the Word document joined two lines")
    for what, tones in (("RTF", re.findall(r"\\highlight(\d+) ", rtf)), ("Word document", re.findall(r'<w:highlight w:val="(\w+)"/>', xml))):
        check(len(tones) == 3 and len(set(tones)) == 3, f"three highlights of the {what} came out as {tones}")
    check(not any(one in text + rtf + xml for one in "🔴🔵"), "a document carries the colour's emoji out of a highlight")
    check(not [one for one in parts if re.match(r"word/(header|footer)", one)], "the Word document has a running text nobody asked for")
    asked = {"paper": "A5", "orientation": "landscape", "margin": "33mm", "header": "${title}", "footer": "page of ${date}"}
    page.evaluate("(page) => window.ordenApp.choices.setPage(page)", asked)
    for name, size, margin in (("Kestrel", (11906, 8391), 1871), ("Legal", (20160, 12240), 850)):
        DRIVE.open_note(page, name)
        rtf = body(page, "rtf").decode()
        for part in (f"\\paperw{size[0]}\\paperh{size[1]}", f"\\margl{margin}", "\\landscape", "{\\header", "{\\footer"):
            check(part in rtf, f"the RTF of {name} has no {part}")
        check(name in rtf and "${title}" not in rtf, f"the RTF's header does not name {name}")
        xml, parts = word(page)
        for part in (f'w:w="{size[0]}"', f'w:h="{size[1]}"', 'w:orient="landscape"', f'w:left="{margin}"'):
            check(part in xml, f"the Word document of {name} has no {part}")
        check(any(one.startswith("word/header") for one in parts), f"the Word document of {name} has no header")


@DRIVE.part(color_scheme="dark", **DOWNLOADS)
def pictures(page) -> None:
    DRIVE.seed(page, KESTREL, CHARTED)
    DRIVE.open_note(page, "Kestrel")
    looks(page, "jpg", True, "a JPG from a dark app")
    DRIVE.open_note(page, "Charted")
    looks(page, "png", True, "a chart and a diagram from a dark app")
    page.evaluate("() => { window.ordenApp.choices.setExportAppearance('dark') }")
    looks(page, "png", False, "Appearance dark")
    page.evaluate("() => { const app = window.ordenApp; app.theme.select('graphite'); app.theme.setScheme('dark'); app.choices.setExportAppearance('app') }")
    worn = "getComputedStyle(document.documentElement).getPropertyValue('--bg').trim()"
    wait_for(page, f"{worn} === '#16181a'", "dark Graphite")
    html = body(page, "html").decode()
    ground = page.evaluate(GROUND, html)
    check(ground == "rgb(22, 24, 26)", f"an HTML as the app looks has a ground of {ground}")
    paper = page.context.new_page()
    paper.set_content(html)
    paper.emulate_media(media="print")
    inks = paper.evaluate("() => [document.documentElement, document.querySelector('#write')].map((one, at) => getComputedStyle(one)[at ? 'color' : 'backgroundColor'])")
    paper.close()
    check(inks == ["rgb(255, 255, 255)", "rgb(29, 32, 35)"], f"that HTML printed has the ground and ink {inks}")


@DRIVE.part(color_scheme="dark", **DOWNLOADS)
def drawings(page) -> None:
    page.evaluate("() => { const ws = window.ordenApp.workspace; return ws.createCanvas(ws.activeSpace.root, 'Plane.canvas') }")
    page.locator(".canvas:visible").first.wait_for()
    stroke(page, 100, 60)
    looks(page, "png", True, "a canvas from a dark app")
    page.evaluate("() => { window.ordenApp.choices.setExportAppearance('app') }")
    looks(page, "png", False, "a canvas as the dark app is")
    page.evaluate(PRINTS)
    page.keyboard.press("Control+p")
    wait_for(page, "window.__sheets.some((one) => one.srcdoc.includes('<svg'))", "the printed canvas")
    fill = page.evaluate(
        """() => {
          const sheet = window.__sheets.find((one) => one.srcdoc.includes('<svg')).srcdoc
          return new DOMParser().parseFromString(sheet, 'text/html').querySelector('svg > rect')?.getAttribute('fill')
        }"""
    )
    check((fill or "").lower() in ("#fbfcfd", "#fbfbfd", "#ffffff", "#fff"), f"a printed canvas has paper of {fill}")
    page.evaluate("() => { const ws = window.ordenApp.workspace; return ws.createPages(ws.activeSpace.root) }")
    page.locator(".pages:visible").first.wait_for()
    stroke(page, 150, 60)
    drawn = len(body(page, "pdf"))
    check(drawn >= 800, f"a PDF asked for right after a stroke has {drawn} bytes, so not the stroke")
    plane = ck.saved(page)
    plane["nodes"].append(ck.card("tasks", "- [ ] open\n- [x] done\n\nlast", -300, 60, 300, 200))
    page.evaluate(ck.WRITE, ["Tasks.pages", json.dumps(plane)])
    ck.ready(DRIVE, page, "pages")
    shown = page.locator(".pages:visible .node .tick path")
    streams = re.findall(rb"stream\r?\n(.*?)\r?\nendstream", body(page, "pdf"), re.DOTALL)
    written = b"".join(zlib.decompressobj().decompress(one) for one in streams if one[:1] == b"x").decode("latin-1")
    for at in range(2):
        point = re.findall(r"M([\d.]+) ([\d.]+)", shown.nth(at).get_attribute("d"))[-1]
        check(written.count(f"{point[0]} {point[1]} m") == 1, f"box {at + 1} of a checklist is not in the PDF as on the screen")
    lines = [float(one) for one in re.findall(r"1 0 0 1 \S+ (-\d[\d.]*) Tm", written)]
    check(lines and min(lines) > -150, f"words after a list stand at {lines} in the PDF")


raise SystemExit(DRIVE.play("a note, a canvas and a notebook come out in every format as they were asked for"))
