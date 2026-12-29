import base64
import hashlib
import json
import tempfile
import time
import unicodedata
import zipfile
from pathlib import Path
from typing import Any
import harness
import kit
from harness import Drive, open_imported
from tree_kit import files

DRIVE = Drive(__file__)
WORKER = harness.Worker(DRIVE)
HELD = tempfile.TemporaryDirectory(prefix="orden-import-")
DRIVE.later(HELD.cleanup)
FIXTURES = Path(HELD.name)
PLAN = "1a2b3c4d5e6f78901a2b3c4d5e6f7890"
KIT = "aaaabbbbccccddddeeeeffff00001111"
TASKS = "99998888777766665555444433332222"
NOTION = {
    f"Plan {PLAN}.md": f"# Plan\nStatus: Done\n\nThe trip. See [Kit list](Plan%20{PLAN}/Kit%20list%20{KIT}.md).\n",
    f"Plan {PLAN}/Kit list {KIT}.md": f"# Kit list\n\nA tent and a stove.\n\n![](tent%20{KIT}.png)\n",
    f"Plan {PLAN}/tent {KIT}.png": kit.png(41, 20),
    f"Tasks {TASKS}.csv": "Name,Status\nOne,Done\n",
    f"Tasks {TASKS}_all.csv": "Name,Status,Notes\nOne,Done,Nothing left\nTwo,Doing,Still going\n",
}
GLACIER = kit.png(42, 20)
EVERNOTE = f"""<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE en-export SYSTEM "http://xml.evernote.com/pub/evernote-export4.dtd">
<en-export export-date="20260101T090000Z" application="Evernote"><note><title>Trip to Iceland</title>
<content><![CDATA[<en-note><div>We flew on <b>Monday</b>.</div><div><en-todo checked="true"/>Passport</div>
<div><en-todo/>Socks</div>
<div><en-media type="image/png" hash="{hashlib.md5(GLACIER).hexdigest()}"/></div></en-note>]]></content>
<created>20260102T120000Z</created><resource><data encoding="base64">{base64.b64encode(GLACIER).decode()}</data>
<mime>image/png</mime><resource-attributes><file-name>glacier.png</file-name></resource-attributes></resource>
</note></en-export>"""
BOOKS = 'Name,Status,Pages\nDune,Read,412\nUbik,Reading,224\n'
DUE = "📅 2026-10-06"
SHIP = f"The plan.\n\n- [ ] Ship it {DUE}\n- [ ] Water the plants 🔁 every day {DUE}\n"
PICTURES = {
    "![[.dots/dot.png]]": (".dots/dot.png", 51),
    "![[alias.png|A picture]]": ("Inbox/alias.png", 52),
    "![[photo.png]]": ("Inbox/Photo.PNG", 53),
    "![[Übersicht.png]]": (f"Inbox/{unicodedata.normalize('NFD', 'Übersicht.png')}", 54),
    "![[50% & more (1).png]]": ("Inbox/deep/50% & more (1).png", 55),
    "![](two%20words.png)": ("Inbox/two words.png", 56),
}
VAULT = {
    "Home.md": "See [[Plan]].\n\n" + "\n\n".join(PICTURES),
    "Projects/Plan.md": SHIP,
    "Extras/Templates/Meeting.md": "# {{title}}\n",
    "Extras/Report.docx": "PK a document",
    **{path: kit.png(width, 20) for path, width in PICTURES.values()},
}
SETTINGS = {".obsidian/app.json": "{}", ".obsidian/templates.json": '{"folder":"Extras/Templates"}'}
HOUSEKEEPING = [".trash/Old.md", ".git/HEAD", ".gitignore", ".DS_Store", "Projects/Thumbs.db", "Projects/node_modules/x/README.md"]
DEADLINES = "[...document.querySelectorAll('.orden-task-chip')].filter((one) => one.textContent.includes('⚑')).length"
TEXT = "() => window.ordenApp.workspace.active.doc"
def folder(name: str, held: dict[str, Any]) -> Path:
    root = FIXTURES / name
    for path, body in held.items():
        (root / path).parent.mkdir(parents=True, exist_ok=True)
        (root / path).write_bytes(body if isinstance(body, bytes) else body.encode())
    return root
def bring(page: Any, path: Path, form: str | None = None) -> None:
    page.evaluate("() => window.ordenApp.importing.show()")
    with page.expect_file_chooser() as chooser:
        page.locator("button.drop").click()
    chooser.value.set_files(str(path))
    if form:
        page.get_by_role("button", name=form, exact=True).click()
    open_imported(page)
def bring_vault(page: Any, root: Path) -> None:
    page.evaluate("() => window.ordenApp.settings.show('import')")
    with page.expect_file_chooser() as chooser:
        page.locator(".orden-setting", has_text="Obsidian").get_by_role("button", name="Import").click()
    chooser.value.set_files(str(root))
    page.locator(".import .actions").get_by_role("button", name="Open", exact=True).wait_for(timeout=60000)
    failed = page.locator(".import .row.failed").all_inner_texts()
    DRIVE.check(not failed, f"the look back over what was written found {failed}")
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    open_imported(page)
def reads(page: Any, name: str, *words: str) -> None:
    DRIVE.wait_for(page, f"window.ordenApp.workspace.notes.some((one) => one.name === '{name}.md')", f"{name} in the list")
    DRIVE.open_note(page, name)
    for one in words:
        DRIVE.waited(page, f"document.querySelector('.cm-content').textContent.includes({json.dumps(one)})", f"{one!r} in {name}")
def pictured(page: Any, *widths: int) -> None:
    drawn = "[...document.querySelectorAll('.cm-content img')].map((one) => one.naturalWidth).filter(Boolean).sort().join()"
    DRIVE.waited(page, f"{drawn} === '{','.join(map(str, widths))}'", f"the pictures {widths}")
@DRIVE.part(**kit.DESK)
def exports(page) -> None:
    DRIVE.choosers(page)
    archive = FIXTURES / "Export-9f1c2d3e.zip"
    with zipfile.ZipFile(archive, "w") as made:
        for path, body in NOTION.items():
            made.writestr(path, body)
    bring(page, archive)
    reads(page, "Plan", "The trip.")
    DRIVE.check("status: Done" in page.evaluate(TEXT), "a Notion property did not come in")
    page.locator(".cm-content .orden-link", has_text="Kit list").click(modifiers=["Control"])
    reads(page, "Kit list", "A tent and a stove.")
    pictured(page, 41)
    reads(page, "Tasks")
    DRIVE.check("note.status" in page.evaluate(TEXT), "a Notion database lost its table")
    for name, words in (("One", "Nothing left"), ("Two", "Still going")):
        reads(page, name)
        DRIVE.check(words in page.evaluate(TEXT), f"the row {name} of a Notion database lost {words!r}")
    travel = FIXTURES / "Travel.enex"
    travel.write_text(EVERNOTE, encoding="utf-8")
    bring(page, travel)
    reads(page, "Trip to Iceland", "We flew on", "Passport", "Socks")
    boxes = page.locator(".cm-content .orden-checkbox")
    DRIVE.check([boxes.nth(at).is_checked() for at in range(boxes.count())] == [True, False], "the ticks of Evernote's boxes changed")
    pictured(page, 42)
    before = files(page)
    books = FIXTURES / "Books.csv"
    books.write_text(BOOKS, encoding="utf-8")
    for name in ("Books", "Books 2"):
        bring(page, books, "As a table")
        opened = f"window.ordenApp.workspace.active?.path?.endsWith('/{name}/Books.md') && !!document.activeElement?.closest('.cm-content')"
        DRIVE.wait_for(page, opened, f"the table open in a folder {name} of its own")
    DRIVE.check("| Dune | Read | 412 |" in page.evaluate(TEXT), "a table lost its rows")
    bring(page, books, "One note per row")
    reads(page, "Dune")
    DRIVE.check("status: Read\npages: '412'" in page.evaluate(TEXT), "a row's note does not hold its columns")
    rows = {"Books 3/Books/Dune.md", "Books 3/Books/Ubik.md", "Books 3/Books.base"}
    DRIVE.check(rows <= set(files(page)), "a table brought in a note per row did not make one for each")
    for left in (2, 1, 0):
        page.locator("aside .row[data-path]").first.focus()
        page.keyboard.press("Control+z")
        DRIVE.waited(page, f"window.ordenApp.workspace.files.length === {len(before) + left}", "the import undone")
    DRIVE.check(files(page) == before, "undoing an import took or left other files")
@DRIVE.part(viewport={"width": 1180, "height": 1400})
def vault(page) -> None:
    DRIVE.choosers(page)
    bring_vault(page, folder("Brain", {**VAULT, **SETTINGS, **dict.fromkeys(HOUSEKEEPING, "{}")}))
    DRIVE.check(page.evaluate("() => window.ordenApp.workspace.activeSpace.name") == "Brain", "the vault is no space of its own")
    page.evaluate("async () => { const ws = window.ordenApp.workspace; Object.defineProperty(ws, 'treeOptions', { value: { showHidden: true, every: true, papers: true } }); await ws.loadTree() }")
    came = {unicodedata.normalize("NFC", one) for one in files(page)} - {".vault.json"}
    want = {unicodedata.normalize("NFC", one).replace(".dots", "_dots") for one in VAULT}
    DRIVE.check(came == want, f"the vault left out {want - came} and brought {came - want}")
    for when in ("", " after a restart"):
        reads(page, "Home", "See")
        pictured(page, *(width for _path, width in PICTURES.values()))
        reads(page, "Plan", "Ship it")
        DRIVE.waited(page, f"{DEADLINES} >= 2", f"the vault's due dates as deadlines{when}")
        DRIVE.check(page.evaluate(TEXT) == SHIP, "the import changed the words of a note")
        page.keyboard.press("Control+O")
        page.locator(".palette input").fill(">template")
        page.locator(".palette [role=option]", has_text="template").first.click()
        page.locator("[role=option], [role=menuitem]").filter(has_text="Meeting").first.wait_for()
        page.keyboard.press("Escape")
        if not when:
            page.reload(wait_until="domcontentloaded")
            DRIVE.ready(page)
@DRIVE.part(bare=True)
def synced(browser) -> None:
    WORKER.start()
    token = WORKER.account("vault@example.com")
    desk = WORKER.page(browser, token, **kit.DESK)
    DRIVE.choosers(desk)
    bring_vault(desk, folder("Shared brain", {"Plan.md": SHIP, "Extras/Templates/Meeting.md": "x\n", **SETTINGS}))
    def words() -> str:
        rows = WORKER.query("select id from notes where path = 'Plan.md' and deleted = 0")
        return WORKER.request(f"/v1/notes/{rows[0]['id']}", token)["content"] if rows else ""
    def until(look: Any, what: str) -> None:
        end = time.monotonic() + 60
        while not look():
            if time.monotonic() > end:
                raise SystemExit(f"gave up waiting for {what}")
            desk.wait_for_timeout(500)
    until(lambda: DUE in words(), "the note on the account")
    until(lambda: WORKER.query("select vault from spaces where name = 'Shared brain'")[0]["vault"], "the account to know the vault")
    other = WORKER.page(browser, token, **kit.DESK)
    here = "window.ordenApp.workspace.spaces.find((one) => one.name === 'Shared brain')"
    DRIVE.wait_for(other, here, "the space on another device", 60)
    other.evaluate(f"() => window.ordenApp.workspace.showSpace({here}.id)")
    reads(other, "Plan", "Ship it")
    DRIVE.waited(other, f"{DEADLINES} >= 2", "the due dates as deadlines on another device")
    boxes = other.locator(".cm-content .orden-checkbox")
    boxes.nth(1).click()
    boxes.nth(0).click()
    until(lambda: words().count("- [x]") == 2, "both ticks on the account")
    DRIVE.check(words() == SHIP.replace("[ ]", "[x]"), f"ticking on another device rewrote the dates: {words()!r}")
raise SystemExit(DRIVE.play("what other apps wrote comes in whole, and goes again with one undo"))
