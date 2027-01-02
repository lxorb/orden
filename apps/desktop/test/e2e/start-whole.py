import re
from harness import Drive

DRIVE = Drive(__file__)
PAGES = {"/": "#app > *", "/pass.html": "#app > *", "/pass-link.html": "#link > *"}
KEPT = "sessionStorage.getItem('orden:start-tries')"
SAID = "[role=alert]:has-text('Could not load.')"
LOOKS = "async () => document.readyState === 'complete' && [...document.querySelectorAll('link[rel=stylesheet]')].every((one) => one.sheet)"
AGAIN = {"its script": (2,), "a part of its script": (1, 2), "its looks": (1,)}
MOST = 7
LATE = """() => {
  const script = Object.assign(document.createElement('script'), { type: 'module', src: '/assets/late.js' })
  const looks = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/assets/late.css' })
  let left = 2
  const failed = () => { if (!--left) window.lateFailed = performance.now() }
  for (const one of [script, looks]) one.addEventListener('error', failed)
  document.head.append(script, looks)
  dispatchEvent(new Event('vite:preloadError', { cancelable: true }))
}"""
def files(path: str) -> dict[str, str]:
    text = (DRIVE.folder / (path.strip("/") or "index.html")).read_text(encoding="utf-8")
    def last(pattern: str) -> str:
        found = re.findall(pattern, text)
        if not found:
            raise SystemExit(f"{path} asks for nothing like {pattern}")
        return found[-1]
    return {
        "its script": last(r'<script type="module"[^>]* src="(/assets/[^"]+)"'),
        "a part of its script": last(r'<link rel="modulepreload"[^>]* href="(/assets/[^"]+)"'),
        "its looks": last(r'<link rel="stylesheet"[^>]* href="(/assets/[^"]+)"'),
    }
def lost(page, glob: str, times: int) -> list[int]:
    left = [times]
    def answer(route) -> None:
        if left[0] > 0:
            left[0] -= 1
            route.abort("connectionaborted")
        else:
            route.fallback()
    page.context.route(glob, answer)
    return left
def starts(page) -> list[str]:
    seen: list[str] = []
    page.on("request", lambda one: seen.append(one.url) if one.is_navigation_request() else None)
    return seen
def go(page, path: str) -> None:
    page.goto(f"{DRIVE.origin}{path}", wait_until="commit")
def whole(page, path: str, what: str) -> None:
    page.locator(PAGES[path]).first.wait_for(state="attached")
    DRIVE.wait_for(page, LOOKS, f"the looks of {what}")
    DRIVE.check(page.evaluate(KEPT) is None, f"{what}: its tries are still counted")
@DRIVE.part(bare=True)
def one_file_lost(browser) -> None:
    for path in PAGES:
        for name, file in files(path).items():
            page = DRIVE.page(browser)
            seen = starts(page)
            left = lost(page, f"**{file}", 1)
            go(page, path)
            whole(page, path, f"{path} after {name} was lost once")
            DRIVE.check(left == [0] and len(seen) in AGAIN[name], f"{path} without {name} started {len(seen)} times")
            page.context.close()
@DRIVE.part(bare=True)
def parts_lost_after_the_start_come_back(browser) -> None:
    page = DRIVE.page(browser, errors=False)
    away = [False]
    lost_parts: set[str] = set()
    came: set[str] = set()
    def answer(route) -> None:
        name = route.request.url.rsplit("/", 1)[-1]
        if away[0] and name.endswith(".js") and "-worker-" not in name:
            lost_parts.add(name)
            route.abort("connectionaborted")
        else:
            came.add(name)
            route.fallback()
    page.context.route("**/assets/*", answer)
    go(page, "/")
    page.locator(PAGES["/"]).first.wait_for(state="attached")
    away[0] = True
    page.wait_for_function("performance.now() > 8000")
    away[0] = False
    page.evaluate("dispatchEvent(new Event('online'))")
    for _ in range(600):
        if lost_parts <= came:
            break
        DRIVE.settled(page)
    print(f"{len(lost_parts)} parts were lost")
    DRIVE.check(lost_parts and lost_parts <= came, f"of {len(lost_parts)} lost parts these never came: {sorted(lost_parts - came)}")
    page.context.close()
@DRIVE.part(bare=True)
def part_asked_late_lost(browser) -> None:
    page = DRIVE.page(browser, errors=False)
    held = set(re.findall(r"/assets/[^\"]+", (DRIVE.folder / "pass.html").read_text(encoding="utf-8")))
    seen = starts(page)
    dropped: list[str] = []
    def answer(route) -> None:
        name = "/assets/" + route.request.url.rsplit("/", 1)[-1]
        if name in held or not name.endswith(".js") or len(seen) > 1:
            route.fallback()
        else:
            dropped.append(name)
            route.abort("connectionaborted")
    page.context.route("**/assets/*", answer)
    go(page, "/pass.html")
    whole(page, "/pass.html", "Orden Pass after parts asked for late were lost")
    DRIVE.check(dropped and len(seen) == 2, f"{len(dropped)} parts asked for late were lost and Orden Pass started {len(seen)} times")
    page.context.close()
@DRIVE.part(bare=True)
def lost_after_the_start(browser) -> None:
    page = DRIVE.page(browser, errors=False)
    seen = starts(page)
    go(page, "/")
    DRIVE.ready(page)
    asked = lost(page, "**/assets/*", 1000)
    page.evaluate(LATE)
    DRIVE.wait_for(page, "window.lateFailed", "the late files to fail")
    page.wait_for_function("performance.now() > window.lateFailed + 1000")
    DRIVE.check(asked[0] < 1000 and len(seen) == 1, f"a file lost after the start started the page {len(seen)} times")
    page.context.close()
@DRIVE.part(bare=True)
def never_there(browser) -> None:
    page = DRIVE.page(browser)
    seen = starts(page)
    lost(page, f"**{files('/')['its script']}", 1000)
    go(page, "/")
    page.locator(SAID).wait_for(timeout=60_000)
    tries = len(seen)
    DRIVE.check(1 < tries <= MOST, f"the app started {tries} times before it said so")
    DRIVE.shot(page, "could-not-load")
    page.context.unroute_all()
    page.locator(SAID).get_by_role("button", name="Reload").click()
    DRIVE.ready(page)
    whole(page, "/", "the app after Reload")
    DRIVE.check(len(seen) == tries + 1, "it went on starting after it said so")
    page.context.close()
@DRIVE.part(bare=True)
def never_ends_arriving(browser) -> None:
    page = DRIVE.page(browser)
    held: list = []
    page.context.route(f"**{files('/')['its script']}", held.append)
    page.clock.install()
    go(page, "/")
    for _ in range(600):
        if held:
            break
        DRIVE.settled(page)
    page.clock.run_for(59_000)
    DRIVE.check(page.locator(SAID).count() == 0, "a page that is only slow was said not to load")
    page.clock.run_for(2_000)
    page.locator(SAID).wait_for()
    for route in held:
        route.fallback()
    whole(page, "/", "the app after its script came late")
    page.locator(SAID).wait_for(state="detached")
    page.context.close()
@DRIVE.part(bare=True)
def broken_script(browser) -> None:
    page = DRIVE.page(browser, errors=False)
    seen = starts(page)
    page.context.route(
        f"**{files('/')['its script']}",
        lambda route: route.fulfill(content_type="text/javascript", body="await 0; throw new Error('broken')"),
    )
    go(page, "/")
    page.locator(SAID).wait_for()
    DRIVE.check(len(seen) <= 1, f"a script that throws was started {len(seen)} times")
    page.context.close()
raise SystemExit(DRIVE.play("a page starts whole, starts again by itself, or says it could not load"))
