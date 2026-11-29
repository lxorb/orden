import json
from playwright.sync_api import Browser, Page
from harness import Drive

DRIVE = Drive(__file__)
say, wrong, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.wait_for
def long(name: str) -> str:
    return f"# {name}\n\n" + "\n\n".join(f"{name} line {at} runs on past the fold." for at in range(1, 200))
TABS = """() => window.ordenApp.workspace.tabs.filter((one) => one.kind === 'note').map((one) => [one.note?.name ?? one.path, one.id])"""
def front(page: Page, name: str) -> None:
    wait_for(
        page,
        f"window.orden?.dom.isConnected && window.orden.state.doc.toString().startsWith({json.dumps(name + ' line 1 ')})"
        " && window.orden.scrollDOM.clientHeight > 0",
        f"{name} in front",
    )
    page.wait_for_timeout(400)
def scrolled(page: Page) -> int:
    return int(page.evaluate("() => Math.round(window.orden.scrollDOM.scrollTop)"))
def scroll(page: Page, name: str, top: int) -> int:
    page.evaluate("(top) => { window.orden.scrollDOM.scrollTop = top }", top)
    page.wait_for_timeout(600)
    now = scrolled(page)
    say(f"{name} scrolled to {now}")
    return now
def switch(page: Page, name: str, how: str) -> None:
    if how == "tab":
        tabs = dict(page.evaluate(TABS))
        found = next(id for named, id in tabs.items() if named.startswith(name))
        page.evaluate("(id) => window.ordenApp.workspace.activate(id)", found)
    else:
        DRIVE.open_note(page, name)
    front(page, name)
def check(page: Page, name: str, was: int, how: str) -> None:
    now = scrolled(page)
    say(f"back on {name} by {how}: {now}, was {was}")
    if abs(now - was) > 4:
        wrong(f"{name} came back by {how} at {now}, not where it was left at {was}")
def drive(browser: Browser) -> None:
    page = DRIVE.page(browser, viewport={"width": 1100, "height": 760})
    DRIVE.open(page)
    DRIVE.seed(page, long("Alder"), long("Birch"), long("Cedar"))
    DRIVE.open_note(page, "Alder")
    front(page, "Alder")
    alder = scroll(page, "Alder", 1800)
    DRIVE.open_note(page, "Birch")
    front(page, "Birch")
    birch = scroll(page, "Birch", 900)
    for how in ("tab", "open", "tab"):
        switch(page, "Alder", how)
        check(page, "Alder", alder, how)
        switch(page, "Birch", how)
        check(page, "Birch", birch, how)
    DRIVE.open_note(page, "Cedar")
    front(page, "Cedar")
    switch(page, "Alder", "tab")
    check(page, "Alder", alder, "tab after a third note")
raise SystemExit(DRIVE.run(drive, "every note comes back where it was scrolled after switching away and back"))
