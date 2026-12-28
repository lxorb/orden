import base64
import io
import json
import wave
import zipfile

import kit
from editor_kit import Note
from harness import Drive, complete_import

DRIVE = Drive(__file__)
check, wait_for = DRIVE.check, DRIVE.wait_for
WORKERLESS = {"service_workers": "block"}
SCRIPT = "document.title = 'ran ' + localStorage.length"
SHEET = "[role=dialog][aria-label=Crop]"
STILL = (
    f"[...document.querySelectorAll('{SHEET}')].some((sheet) => sheet.querySelector('img')?.complete"
    " && sheet.getAnimations({ subtree: true }).every((one) => one.playState !== 'running'))"
    " && document.querySelectorAll('.orden-scrim').length === 1"
)
DRAWN = """(selector) => [...document.querySelectorAll(selector)]
  .filter((one) => one.getClientRects().length && one.complete && one.naturalWidth > 1 && one.src.startsWith('blob:'))
  .map((one) => one.naturalWidth)"""
HELD = """
(path) => new Promise((done) => {
  const one = document.createElement('img')
  one.hidden = true
  one.addEventListener('error', () => { if (one.src.startsWith('blob:')) done(one.src) })
  one.src = window.ordenApp.assetUrl(path)
  document.body.append(one)
  const look = setInterval(() => { if (one.src.startsWith('blob:')) { clearInterval(look); done(one.src) } }, 50)
})
"""
TOLD = "() => new BroadcastChannel('orden:windows').postMessage({ kind: 'rows', from: 'another' })"
GRADED = """
async ([width, height, type]) => {
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')
  const part = context.createImageData(width, height)
  for (let at = 0; at < width * height; at++) {
    const [x, y] = [at % width, Math.floor(at / width)]
    const clear = type === 'image/png' && x < 40 && y < 40
    part.data.set([(x / width) * 255, (y / height) * 255, 90, clear ? 0 : 255], at * 4)
  }
  context.putImageData(part, 0, 0)
  const bytes = new Uint8Array(await (await canvas.convertToBlob({ type, quality: 0.95 })).arrayBuffer())
  return btoa(Array.from(bytes, (one) => String.fromCharCode(one)).join(''))
}
"""
CORNERS = """
async (selector) => {
  const image = [...document.querySelectorAll(selector)].find((one) => one.getClientRects().length > 0)
  const drawn = await createImageBitmap(await (await fetch(image.src)).blob())
  const context = new OffscreenCanvas(drawn.width, drawn.height).getContext('2d')
  context.drawImage(drawn, 0, 0)
  const at = (x, y) => [...context.getImageData(x, y, 1, 1).data]
  return [drawn.width, drawn.height, at(0, 0), at(drawn.width - 1, drawn.height - 1)]
}
"""
COUNTED = """
window.__read = 0
for (const name of ['get', 'getAll', 'openCursor']) {
  const real = IDBObjectStore.prototype[name]
  IDBObjectStore.prototype[name] = function (...given) {
    const asked = real.apply(this, given)
    const tally = (one) => { if (typeof one?.data === 'string') window.__read += 1 }
    if (this.name === 'assets') asked.addEventListener('success', () => {
      const found = asked.result
      Array.isArray(found) ? found.forEach(tally) : tally(found && 'continue' in found ? found.value : found)
    })
    return asked
  }
}
"""
IN_NOTE, ON_CANVAS = ".cm-content img.orden-image", ".canvas img.picture"


def root(page) -> str:
    return page.evaluate("() => window.ordenApp.workspace.activeSpace.root.replace(/\\/+$/, '')")


def draws(page, selector: str, widths: list[int], where: str) -> None:
    drawn = f"({DRAWN})({json.dumps(selector)}).join() === '{','.join(map(str, widths))}'"
    if not DRIVE.waited(page, drawn, f"{where}: pictures {widths} wide", 15):
        DRIVE.say(f"drawn: {page.evaluate(DRAWN, selector)}")


def pasted(note: Note, name: str, kind: str, body: bytes) -> None:
    note.page.locator(".cm-content:visible").focus()
    note.paste(files=[(name, kind, body)])


def board(page, text: str = '{"nodes":[],"edges":[]}') -> None:
    page.evaluate(
        """async ([path, text]) => {
          const ws = window.ordenApp.workspace
          await (await window.ordenApp.tasks()).writeFile(path, text)
          await ws.loadTree()
          await ws.openEntry(path, { activate: true })
        }""",
        [f"{root(page)}/Board.canvas", text],
    )
    page.locator(".canvas:visible").first.wait_for()


def everywhere(page) -> None:
    note = Note(DRIVE, page, "Paste one here:\n\n§")
    pasted(note, "pasted.png", "image/png", kit.png(220, 150))
    draws(page, IN_NOTE, [220], "a pasted picture")
    path = note.read().split("![](")[1].split(")")[0]
    check(path.startswith("assets/"), f"the paste wrote {path!r}, not a path beside the note")
    page.evaluate("() => window.ordenApp.links.build(window.ordenApp.workspace.activeSpace.root)")
    name = path.split("/")[-1]
    note.write(f'![said]({path})\n\n![[{name}]]\n\n<img src="{path}" width="120">\n\nend§')
    draws(page, ".cm-content img", [220] * 3, "three spellings in the editor")
    DRIVE.reading(page)
    draws(page, "article#write img", [220] * 3, "three spellings when read")
    wide = page.evaluate("() => document.querySelector('.scroller:has(article.orden-write)').scrollWidth - innerWidth")
    check(wide <= 0, f"pictures push the note {wide}px past the window")
    page.wait_for_function("async () => ((await window.ordenApp.workspace.noteText(window.ordenApp.workspace.active.path)) ?? '').includes('width=')")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.open_note(page, "Page")
    draws(page, ".cm-content img, article#write img", [220] * 3, "after a reload")
    held = io.BytesIO()
    plan, tent = "1a2b3c4d5e6f78901a2b3c4d5e6f7890", "aaaabbbbccccddddeeeeffff00001111"
    with zipfile.ZipFile(held, "w") as made:
        made.writestr(f"Plan {plan}.md", f"# Plan\n\nSee [Kit list](Plan%20{plan}/Kit%20list%20{tent}.md).\n")
        made.writestr(f"Plan {plan}/Kit list {tent}.md", f"# Kit list\n\n![](tent%20{tent}.png)\n")
        made.writestr(f"Plan {plan}/tent {tent}.png", kit.png(200, 130))
    page.wait_for_function("() => !!window.ordenApp.importing")
    page.evaluate("() => window.ordenApp.importing.show()")
    with page.expect_file_chooser() as chooser:
        page.locator("button.drop").click()
    chooser.value.set_files({"name": "Export-4b7c1d2e.zip", "mimeType": "application/zip", "buffer": held.getvalue()})
    wait_for(page, "window.ordenApp.importing.stage === 'ready'", "the export to be read")
    page.locator("button.orden-button").first.click()
    complete_import(page)
    DRIVE.open_note(page, "Kit list")
    draws(page, ".cm-content img, article#write img", [200], "an imported note")


@DRIVE.part(**kit.DESK, **WORKERLESS)
def everywhere_desk(page) -> None:
    DRIVE.choosers(page)
    everywhere(page)
    board(page)
    dropped = """([body, box]) => {
      const data = new DataTransfer()
      data.items.add(new File([Uint8Array.from(atob(body), (one) => one.charCodeAt(0))], 'dropped.png', { type: 'image/png' }))
      const plane = [...document.querySelectorAll('.canvas')].find((one) => one.getClientRects().length)
      plane.dispatchEvent(new DragEvent('drop', { dataTransfer: data, bubbles: true, cancelable: true, clientX: box[0], clientY: box[1] }))
    }"""
    page.evaluate(dropped, [base64.b64encode(kit.png(180, 180)).decode(), [700, 400]])
    draws(page, ON_CANVAS, [180], "a picture dropped on a canvas")


@DRIVE.part(**kit.PHONE, **WORKERLESS)
def everywhere_phone(page) -> None:
    DRIVE.choosers(page)
    everywhere(page)


@DRIVE.part(**WORKERLESS)
def files_alone(page) -> None:
    page.evaluate("() => localStorage.setItem('orden:drive-secret', 'kept')")
    held = io.BytesIO()
    with wave.open(held, "wb") as sound:
        sound.setnchannels(1)
        sound.setsampwidth(2)
        sound.setframerate(8000)
        sound.writeframes(b"\0\0" * 48000)
    drawing = f'<svg xmlns="http://www.w3.org/2000/svg"><script>{SCRIPT}</script><rect width="9" height="9"/></svg>'
    markup = f"<!doctype html><title>page</title><script>{SCRIPT}</script>"
    files = {"drawing.svg": ("", drawing), "page.html": ("text/html", markup), "page": ("text/html", markup)}
    for name, (kind, body) in files.items():
        path = f"{root(page)}/assets/{name}"
        kit.put(page, path, body.encode(), kind)
        page.evaluate(TOLD)
        url = page.evaluate(HELD, path)
        if name.endswith(".svg"):
            shown = "async (url) => { const one = new Image(); one.src = url; await one.decode(); return one.naturalWidth > 0 }"
            check(page.evaluate(shown, url), "a drawing no longer shows as a picture")
        else:
            as_kind = page.evaluate("(url) => fetch(url).then((one) => one.headers.get('content-type'))", url)
            check(as_kind == "application/octet-stream", f"{name} is held as {as_kind!r}, which opens as a page of the app")
        with page.context.expect_page() as opening:
            page.evaluate("(url) => { window.open(url) }", url)
        alone = opening.value
        try:
            alone.wait_for_timeout(500)
            check(not alone.title().startswith("ran"), f"{name} opened alone ran its script as the app")
            check(not name.endswith(".svg") or alone.url.startswith("blob:"), f"{name} was never opened alone: {alone.url!r}")
            alone.close()
        except Exception as gone:
            if "closed" not in str(gone):
                raise
    path = f"{root(page)}/assets/tone.wav"
    kit.put(page, path, held.getvalue(), "")
    page.evaluate(TOLD)
    sought = page.evaluate(
        """(path) => new Promise((done) => {
          const player = document.createElement('audio')
          setTimeout(() => done(`stood at ${player.currentTime}, ${player.error?.message}`), 10000)
          player.addEventListener('loadedmetadata', () => { player.currentTime = 3 })
          player.addEventListener('seeked', () => done(Math.abs(player.currentTime - 3) < 0.5 ? '' : `stood at ${player.currentTime}`))
          player.preload = 'auto'
          player.src = window.ordenApp.assetUrl(path)
          document.body.append(player)
        })""",
        path,
    )
    check(not sought, f"a recording cannot be moved to its middle: {sought}")


@DRIVE.part(**kit.DESK, **WORKERLESS)
def only_what_is_shown(page) -> None:
    here = root(page)
    kit.put(page, f"{here}/assets/pic.png", kit.png(220, 150), "image/png")
    for at in range(40):
        kit.put(page, f"{here}/assets/more-{at}.bin", bytes(range(256)) * 40, "")
    DRIVE.seed(page, "# Many\n\n![](assets/pic.png)\n")
    page.context.add_init_script(COUNTED)
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    DRIVE.open_note(page, "Many")
    draws(page, IN_NOTE, [220], "the one picture of the note")
    read = page.evaluate("() => window.__read")
    check(read == 1, f"a note with one picture read {read} attachments of the space")
    node = {"x": -400, "width": 240, "height": 200}
    nodes = [
        {"id": "a", "type": "text", "text": "A card\n\n![](assets/pic.png)", "y": -240, **node},
        {"id": "b", "type": "file", "file": "assets/pic.png", "y": 20, **node},
    ]
    board(page, json.dumps({"nodes": nodes, "edges": []}))
    draws(page, ".canvas img", [220, 220], "the card and the file on a canvas")
    old = page.evaluate("() => document.querySelector('.canvas img').src")
    kit.put(page, f"{here}/assets/pic.png", kit.png(90, 60), "image/png")
    page.evaluate(TOLD)
    draws(page, ".canvas img", [90, 90], "a picture written over, on a canvas")
    check(page.evaluate("(url) => fetch(url).then(() => false, () => true)", old), "the old picture was never let go")
    DRIVE.open_note(page, "Many")
    draws(page, IN_NOTE, [90], "a picture written over, in its note")


def cropping(page, selector: str) -> tuple[dict, dict]:
    page.locator(selector).locator("visible=true").first.click(button="right")
    page.get_by_role("menuitem", name="Crop", exact=True).click()
    wait_for(page, STILL, "the crop sheet")
    window, frame = (page.locator(f"{SHEET} {one}").bounding_box() for one in (".window", ".frame"))
    check(all(abs(frame[one] - window[one]) < 1 for one in frame), f"the first frame {frame} is not the picture {window}")
    return window, frame


def cut(page, selector: str, size: tuple[int, int], box: tuple[int, int, int, int], most: float) -> list:
    left, top, right, bottom = box
    came = f"[...document.querySelectorAll('{selector}')].some((one) => Math.abs(one.naturalWidth - {right - left}) <= 1)"
    wait_for(page, came, f"the cut {box}")
    width, height, first, last = page.evaluate(CORNERS, selector)
    check(abs(height - bottom + top) <= 1, f"the cut {box} is {width} by {height}")
    for pixel, (x, y) in ((first, (left, top)), (last, (right - 1, bottom - 1))):
        wanted = (x / size[0] * 255, y / size[1] * 255)
        check(not pixel[3] or all(abs(a - b) <= most for a, b in zip(pixel, wanted)), f"the cut {box} holds {pixel}, not {wanted}")
    return first


@DRIVE.part(viewport={"width": 1180, "height": 900})
def crop(page) -> None:
    note = Note(DRIVE, page, "A photo\n\n§")
    pasted(note, "photo.jpg", "image/jpeg", base64.b64decode(page.evaluate(GRADED, [400, 600, "image/jpeg"])))
    draws(page, IN_NOTE, [400], "a pasted photo")
    before = note.read()
    cropping(page, IN_NOTE)
    page.get_by_role("radio", name="1:1", exact=True).click()
    note.keys("Escape")
    page.wait_for_selector(SHEET, state="detached")
    note.reads(before, "Escape crops nothing")
    window, frame = cropping(page, IN_NOTE)
    right, low = frame["x"] + frame["width"], frame["y"] + frame["height"]
    note.drag((right - 2, low - 2), (right - 82, low - 122))
    note.drag((frame["x"] + 60, frame["y"] + 90), (frame["x"] + 110, frame["y"] + 160))
    frame = page.locator(f"{SHEET} .frame").bounding_box()
    scale = window["width"] / 400
    left, top = (frame["x"] - window["x"]) / scale, (frame["y"] - window["y"]) / scale
    box = (round(left), round(top), round(left + frame["width"] / scale), round(top + frame["height"] / scale))
    check(abs(left * scale - 50) < 1 and abs(top * scale - 70) < 1, f"the dragged frame stands at {box}")
    page.get_by_role("button", name="Crop", exact=True).click()
    page.wait_for_selector(SHEET, state="detached")
    cut(page, IN_NOTE, (400, 600), box, 6)
    after = note.read()
    DRIVE.waited(page, "window.orden.hasFocus", "the note to have the keyboard after a crop", 5)
    check(after != before and after.count("![") == 1, f"after the crop the note says {after!r}")
    note.keys("Control+z")
    note.reads(before, "one undo takes the crop back")
    draws(page, IN_NOTE, [400], "the photo before its crop")
    note.keys("Control+Shift+Z")
    note.reads(after, "redo crops again")
    note.write("![](data:image/png;base64," + base64.b64encode(kit.png(30, 30)).decode() + ")\n\n![](https://example.com/cat.png)\n\nend§")
    for at in range(2):
        page.locator(".cm-content .orden-image-frame").nth(at).click(button="right", force=True)
        page.get_by_role("menuitem", name="Copy picture", exact=True).wait_for()
        check(not page.get_by_role("menuitem", name="Crop", exact=True).count(), f"picture {at}, which is no file here, offers Crop")
        note.keys("Escape")
        page.get_by_role("menuitem", name="Copy picture", exact=True).wait_for(state="hidden")
    board(page)
    body = base64.b64decode(page.evaluate(GRADED, [480, 300, "image/png"]))
    page.locator(".canvas:visible").first.focus()
    note.paste(files=[("shot.png", "image/png", body)])
    draws(page, ON_CANVAS, [480], "a picture pasted on a canvas")
    was = page.locator(ON_CANVAS).bounding_box()
    cropping(page, ON_CANVAS)
    page.get_by_role("radio", name="1:1", exact=True).click()
    page.locator(f"{SHEET} [role=group][aria-label=Crop]").focus()
    note.keys("ArrowLeft " * 100)
    wait_for(page, STILL, "the frame to land")
    note.keys("Enter")
    page.wait_for_selector(SHEET, state="detached")
    check(cut(page, ON_CANVAS, (480, 300), (0, 0, 300, 300), 1)[3] == 0, "a clear corner was filled in")
    now = page.locator(ON_CANVAS).bounding_box()
    check(abs(now["width"] - was["width"]) <= 1 and abs(now["height"] - was["width"]) <= 1, f"the card went from {was} to {now}")
    note.keys("Control+z")
    draws(page, ON_CANVAS, [480], "one undo on the canvas")


@DRIVE.part(**kit.PHONE)
def crop_by_finger(page) -> None:
    note = Note(DRIVE, page, "A photo\n\n§")
    pasted(note, "photo.jpg", "image/jpeg", base64.b64decode(page.evaluate(GRADED, [400, 600, "image/jpeg"])))
    draws(page, IN_NOTE, [400], "a pasted photo")
    _, frame = cropping(page, IN_NOTE)
    cdp = page.context.new_cdp_session(page)
    x, y = frame["x"] + frame["width"] + 4, frame["y"] + frame["height"] / 2
    for kind, points in (("touchStart", [x]), ("touchMove", [x - 40]), ("touchMove", [x - 90]), ("touchEnd", [])):
        cdp.send("Input.dispatchTouchEvent", {"type": kind, "touchPoints": [{"x": one, "y": y} for one in points]})
    pulled = frame["width"] - page.locator(f"{SHEET} .frame").bounding_box()["width"]
    check(abs(pulled - 90) < 2, f"a finger pulled the frame {pulled}px, not 90")


@DRIVE.part(**kit.DESK)
def drawings_without_a_size(page) -> None:
    drawing = '<svg xmlns="http://www.w3.org/2000/svg" {} viewBox="0 0 400 250"><rect width="400" height="250" fill="teal"/></svg>'
    for name, size in (("free", ""), ("small", 'width="120" height="75"')):
        kit.put(page, f"{root(page)}/{name}.svg", drawing.format(size).encode(), "image/svg+xml")
    page.evaluate(TOLD)
    words = "# Drawings\n\n![free](free.svg)\n\n![small](small.svg)\n\n| a | b |\n| - | - |\n| ![cell](free.svg) | words |\n\n"
    DRIVE.seed(page, words + '<img src="free.svg" alt="half" style="zoom:50%">\n\nend\n')
    DRIVE.open_note(page, "Drawings")
    size = """(name) => { const one = [...document.querySelectorAll(`img[alt="${name}"]`)].find((one) => one.checkVisibility())
      const { width, height } = one?.getBoundingClientRect() ?? {}; return [width ?? 0, height ?? 0] }"""
    wait_for(page, "document.querySelectorAll('.orden-image-frame:not(.is-loading) img.orden-image').length >= 4", "the drawings")
    page.wait_for_timeout(600)
    line = page.locator(".cm-line", has_text="end").last.bounding_box()["width"]
    for name, least, most in (("free", line - 40, line), ("small", 119, 121), ("half", line / 2 - 20, line / 2), ("cell", 90, line)):
        width, height = page.evaluate(size, name)
        check(least <= width <= most, f"{name} is {width}px wide of {line}, not {least} to {most}")
        check(abs(width / max(height, 1) - 1.6) < 0.05, f"{name} is drawn {width} by {height}")
    DRIVE.shot(page, "drawings")
    page.locator(".cm-content img[alt=free]").first.dblclick()
    page.locator(".lightbox img").wait_for()
    page.wait_for_timeout(500)
    box = page.locator(".lightbox img").bounding_box()
    check(box["width"] > 800 and abs(box["width"] / box["height"] - 1.6) < 0.05, f"the large view draws it {box}")
    DRIVE.shot(page, "drawing-large")
    page.mouse.click(box["x"] / 2, box["y"] + box["height"] / 2)
    page.locator(".lightbox").wait_for(state="detached")
    page.locator(".cm-content img[alt=free]").first.click()
    corner = page.locator(".orden-image-frame.is-selected [data-corner=ne]").bounding_box()
    x, y = corner["x"] + corner["width"] / 2, corner["y"] + corner["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x - line / 2, y, steps=5)
    dragged = page.evaluate(size, "free")[0]
    page.mouse.up()
    page.wait_for_timeout(600)
    check('alt="free" style="zoom:50%;"' in page.evaluate("() => window.orden.state.doc.toString()"), "half a line was not written as 50%")
    check(max(abs(one - line / 2) for one in (dragged, page.evaluate(size, "free")[0])) < 8, f"pulled to {dragged}px of {line}")


@DRIVE.part(**kit.DESK)
def face(page) -> None:
    DRIVE.sign_in(page)
    page.evaluate("() => window.ordenApp.settings.show('account')")
    page.get_by_role("button", name="Change picture", exact=True).click()
    with page.expect_file_chooser() as chosen:
        page.get_by_role("menuitem", name="Upload picture").click()
    chosen.value.set_files({"name": "me.png", "mimeType": "image/png", "buffer": kit.png(600, 400)})
    drawn = page.locator(".window canvas")
    drawn.wait_for()
    box, was = page.locator(".window").bounding_box(), drawn.bounding_box()
    x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
    page.mouse.move(x, y)
    page.mouse.down()
    page.mouse.move(x + 30, y, steps=4)
    page.mouse.up()
    moved = drawn.bounding_box()["x"] - was["x"]
    check(abs(moved - 30) < 1, f"the face was dragged {moved}px, not 30")
    page.mouse.wheel(0, -120)
    DRIVE.waited(page, f"document.querySelector('.window canvas').getBoundingClientRect().width > {was['width'] + 20}", "the wheel to zoom", 5)


raise SystemExit(DRIVE.play("a picture pasted, named, imported and dropped draws everywhere, runs nothing and is cropped"))
