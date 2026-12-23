import os
import shutil
import subprocess
import tempfile
from pathlib import Path
from playwright.sync_api import Browser, Page
import harness
from harness import Drive, Worker, worker_origin
from kit import DESK

DRIVE = Drive(__file__, served=False)
ROW = ".sheet .orden-segmented[aria-label='Web version']"
def folder(name: str) -> Path:
    made = Path(tempfile.mkdtemp(prefix=name)) / "dist"
    DRIVE.later(lambda: shutil.rmtree(made.parent, ignore_errors=True))
    return made
def both_builds(worker: Worker) -> Path:
    worker.prepare()
    edge, both = folder("orden-web-edge-"), folder("orden-web-channel-")
    said = os.environ.get("VITE_ORDEN_CHANNEL", "")
    os.environ["VITE_ORDEN_CHANNEL"] = "unstable"
    try:
        harness.build(edge, served_by_worker=True)
    finally:
        os.environ["VITE_ORDEN_CHANNEL"] = said
    shutil.copytree(harness.WORKER_DIST, both)
    subprocess.run(
        ["bash", str(harness.ROOT / "scripts" / "web-channels.sh"), str(both), str(edge)], timeout=120, check=True
    )
    return both
def says(page: Page, wanted: str) -> None:
    DRIVE.wait_for(page, "window.ordenApp?.workspace.activeSpace", "the app", 60)
    page.evaluate("() => window.ordenApp.settings.show('general')")
    page.locator(f"{ROW} [aria-checked=true]", has_text=wanted).wait_for()
    cookie = {one["name"]: one["value"] for one in page.context.cookies()}.get("orden-channel", "")
    DRIVE.check(cookie == ("unstable" if wanted == "Unstable" else ""), f"on {wanted} the cookie says {cookie!r}")
    DRIVE.check("channel=" not in page.url, f"the address keeps the choice: {page.url}")
def choose(page: Page, label: str) -> None:
    with page.expect_navigation():
        page.locator(ROW).get_by_role("radio", name=label, exact=True).click()
    says(page, label)
@DRIVE.part(bare=True)
def between_the_two_builds(browser: Browser) -> None:
    worker = Worker(DRIVE)
    worker.start(assets=both_builds(worker))
    page = DRIVE.page(browser, **DESK)
    page.goto(worker_origin(), wait_until="domcontentloaded")
    says(page, "Stable")
    choose(page, "Unstable")
    choose(page, "Stable")
raise SystemExit(DRIVE.play("the web app moves between its two builds from Settings"))
