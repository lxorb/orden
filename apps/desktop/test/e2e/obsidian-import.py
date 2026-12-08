import tempfile
import zipfile
from pathlib import Path
from playwright.sync_api import Browser, Page
from harness import complete_import, Drive

DRIVE = Drive(__file__)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
DOT = b'<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="teal"/></svg>'
OWN = {
    "Home.md": b"# Home\n\n![](.attachments/dot.svg)\n\nSee [[Plan]].\n",
    "Projects/Plan.md": b"The plan.\n\n- [ ] Ship it \xf0\x9f\x93\x85 2026-10-06\n",
    "Extras/Vorlagen/Meeting.md": b"# {{title}}\n",
    "Extras/Report.docx": b"PK\x03\x04 a document",
    ".NET tips.md": b"Use LINQ\n",
    ".attachments/dot.svg": DOT,
}
HOUSEKEEPING = [
    ".obsidian/app.json",
    ".obsidian/appearance.json",
    ".obsidian/core-plugins.json",
    ".obsidian/graph.json",
    ".obsidian/workspace.json",
    ".obsidian/snippets/wide.css",
    ".obsidian/plugins/dataview/main.js",
    ".obsidian/themes/Minimal/theme.css",
    ".trash/Old.md",
    ".git/HEAD",
    ".git/objects/ab/cdef",
    ".gitignore",
    ".smart-env/multi/Home.ajson",
    ".DS_Store",
    "Projects/.DS_Store",
    "Projects/Thumbs.db",
    "Projects/desktop.ini",
    "Projects/node_modules/x/README.md",
    "Old vault/.obsidian/app.json",
]
EXPECTED = [
    "Extras/Report.docx",
    "Extras/Vorlagen/Meeting.md",
    "Home.md",
    "Projects/Plan.md",
    "_NET tips.md",
    "_attachments/dot.svg",
]
def vault(into: Path) -> Path:
    root = into / "Brain"
    files = {**OWN, **dict.fromkeys(HOUSEKEEPING, b"{}"), ".obsidian/templates.json": b'{"folder":"Extras/Vorlagen"}'}
    for name, body in files.items():
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_bytes(body)
    return root
def zipped(root: Path) -> Path:
    path = root.parent / "Brain.zip"
    with zipfile.ZipFile(path, "w") as zip_file:
        for one in sorted(root.rglob("*")):
            if one.is_file():
                zip_file.write(one, one.relative_to(root.parent))
        zip_file.writestr("__MACOSX/Brain/._Home.md", b"fork")
    return path
EVERYTHING = """
async (under) => {
  const ws = window.ordenApp.workspace
  ws.treeOptions = { ...ws.treeOptions, showHidden: true, every: true, papers: true }
  await ws.loadTree()
  const root = ws.activeSpace.root + under
  return ws.files.map((one) => one.path).filter((one) => one.startsWith(root + '/'))
    .map((one) => one.slice(root.length + 1)).sort()
}
"""
DRAWN = "() => [...document.querySelectorAll('.cm-content img')].some((one) => one.naturalWidth === 40)"
def same(page: Page, where: str, under: str, expected: list[str]) -> None:
    found = page.evaluate(EVERYTHING, under)
    if found == expected:
        say(f"[{where}] holds exactly {found}")
    else:
        wrong(f"{where}: holds {found}, expected {expected}")
OPEN = """
(name) => {
  const ws = window.ordenApp.workspace
  return ws.openEntry(ws.notes.find((one) => one.path.endsWith('/' + name)).path, { activate: true })
}
"""
def pictured(page: Page, where: str) -> None:
    page.evaluate(OPEN, "Home.md")
    DRIVE.waited(page, f"({DRAWN})()", f"[{where}] the picture from the hidden folder", 8)
    shot(page, where.replace(" ", "-"))
def checked(page: Page, where: str) -> None:
    page.locator(".import .actions button", has_text="Complete Import").wait_for(state="visible", timeout=60000)
    failed = page.locator(".import .row.failed").all_inner_texts()
    if failed:
        wrong(f"{where}: the check after writing reports {failed}")
    else:
        say(f"[{where}] every file reads back as it was written")
def deadline(page: Page, when: str) -> None:
    page.evaluate(OPEN, "Plan.md")
    flagged = "[...document.querySelectorAll('.orden-task-chip')].some((one) => one.textContent.includes('⚑'))"
    DRIVE.waited(page, flagged, f"the vault's due date to be a deadline {when}", 8)
def template(page: Page, when: str) -> None:
    page.keyboard.press("Control+O")
    page.keyboard.type(">template", delay=40)
    page.wait_for_timeout(500)
    page.keyboard.press("Enter")
    offered = "[...document.querySelectorAll('[role=option], [role=menuitem]')].some((one) => one.textContent.includes('Meeting'))"
    DRIVE.waited(page, offered, f"the template from the vault's own folder {when}", 8)
    shot(page, "templates-" + when.replace(" ", "-"))
    page.keyboard.press("Escape")
def as_folder(page: Page, root: Path) -> None:
    page.evaluate("() => window.ordenApp.settings.show('import')")
    row = page.locator(".orden-setting", has_text="Obsidian").get_by_role("button", name="Import")
    with page.expect_file_chooser() as chooser:
        row.click()
    chooser.value.set_files(str(root))
    checked(page, "a vault picked as a folder")
    shot(page, "review")
    page.evaluate("() => { window.ordenApp.settings.open = false }")
    complete_import(page)
    same(page, "a vault picked as a folder", "", [".vault.json", *EXPECTED])
    pictured(page, "a vault picked as a folder")
    deadline(page, "right after the import")
    template(page, "right after the import")
    page.reload(wait_until="domcontentloaded")
    DRIVE.ready(page)
    wait_for(page, "window.ordenApp.workspace.notes.some((one) => one.path.endsWith('/Plan.md'))", "the vault's notes")
    deadline(page, "after a restart")
    template(page, "after a restart")
def as_zip(page: Page, path: Path) -> None:
    page.wait_for_function("() => !!window.ordenApp.importing", timeout=20000)
    page.evaluate("() => window.ordenApp.importing.show()")
    page.wait_for_selector("button.drop")
    page.wait_for_timeout(450)
    with page.expect_file_chooser() as chooser:
        page.click("button.drop")
    chooser.value.set_files(str(path))
    page.wait_for_function("() => window.ordenApp.importing.stage === 'ready'", timeout=30000)
    page.click("button.orden-button")
    checked(page, "a vault picked as a zip")
    complete_import(page)
    same(page, "a vault picked as a zip", "/Brain", EXPECTED)
    pictured(page, "a vault picked as a zip")
def drive(browser: Browser, bring, path: Path) -> None:
    page = DRIVE.page(browser, viewport={"width": 1180, "height": 800})
    DRIVE.choosers(page)
    DRIVE.open(page)
    bring(page, path)
    page.context.close()
def main() -> int:
    with tempfile.TemporaryDirectory() as made, DRIVE.session() as browser:
        root = vault(Path(made))
        drive(browser, as_folder, root)
        drive(browser, as_zip, zipped(root))
    return DRIVE.verdict("an Obsidian vault arrives without what Obsidian and the system keep in it")
raise SystemExit(main())
