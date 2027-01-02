import json
import os
import statistics
import kit
from harness import Drive

DRIVE = Drive(__file__)
WHICH = os.environ.get("ORDEN_DIST", "dist")
LATE = "requestIdleCallback = (go, how) => (how?.timeout ? go() : 0)"
SEEN = """
window.first = null
const look = () => {
  const line = document.querySelector('[data-pane] .cm-content .cm-line')
  if (!window.first && line?.textContent) window.first = performance.now()
  if (!window.first) requestAnimationFrame(look)
}
requestAnimationFrame(look)
"""
WS = "window.ordenApp.workspace"
NOTE = "# Ledger\n\nThe wind cost us a tag:mast today.\n\nA second block stands here.\n"
OTHER = "# Talk\n\nSomebody named the Ledger here without a link, and [[Ledger]] with one.\n\nLedger again.\n"
TOPS = "() => [...document.querySelectorAll('[data-pane] .cm-line')].map((one) => [Math.round(one.getBoundingClientRect().left), Math.round(one.getBoundingClientRect().top)])"
FIELD = "aside input[aria-label='Search this space']"


def say(name, value) -> None:
    print("PROBE", WHICH, name, json.dumps(value), flush=True)


def slow(page, latency: int, mbit: float, cpu: int = 1):
    tools = page.context.new_cdp_session(page)
    tools.send("Network.enable")
    tools.send("Network.setCacheDisabled", {"cacheDisabled": True})
    tools.send("Network.emulateNetworkConditions", {"offline": False, "latency": latency, "downloadThroughput": mbit * 125000, "uploadThroughput": mbit * 125000})
    tools.send("Emulation.setCPUThrottlingRate", {"rate": cpu})
    return tools


def seeded(page) -> None:
    DRIVE.seed(page, NOTE, OTHER)
    DRIVE.open_note(page, "Ledger")
    page.wait_for_timeout(2500)


def again(page) -> None:
    page.reload(wait_until="commit")
    page.wait_for_function("() => window.first", timeout=60000)
    page.wait_for_function(f"() => window.ordenApp && {WS}.activeSpace", timeout=60000)


def took(page, started: float, expression: str, what: str):
    try:
        page.wait_for_function(expression, timeout=20000, polling="raf")
    except Exception:
        DRIVE.wrong(f"never came: {what}")
        return None
    return round(page.evaluate("() => performance.now()") - started)


def now(page) -> float:
    return page.evaluate("() => performance.now()")


@DRIVE.part(**kit.DESK)
def first_screen(page) -> None:
    page.add_init_script(SEEN)
    seeded(page)
    slow(page, 150, 10, 4)
    times, paints, sizes = [], [], []
    for _ in range(9):
        again(page)
        times.append(round(page.evaluate("() => window.first")))
        paints.append(round(page.evaluate("() => performance.getEntriesByName('first-contentful-paint')[0]?.startTime ?? 0")))
        sizes.append(page.evaluate("() => performance.getEntriesByType('resource').filter((one) => one.name.endsWith('.js') && one.responseEnd < window.first).reduce((sum, one) => sum + one.decodedBodySize, 0)"))
        page.wait_for_timeout(1500)
    say("first", {"median": statistics.median(times), "all": times, "paint": statistics.median(paints), "js": statistics.median(sizes)})


@DRIVE.part(**kit.DESK)
def search_of_the_words_selected(page) -> None:
    page.add_init_script(SEEN)
    page.add_init_script(LATE)
    seeded(page)
    slow(page, 700, 20)
    for select in (True, False):
        again(page)
        page.locator("[data-pane] .cm-line", has_text="tag:mast").first.click()
        was = page.evaluate("() => document.querySelector('[data-pane] .cm-content').textContent")
        if select:
            page.keyboard.press("Home")
            for _ in range(len("The wind cost us a ")):
                page.keyboard.press("ArrowRight")
            page.keyboard.press("Shift+Control+ArrowRight")
            page.keyboard.press("Shift+Control+ArrowRight")
            page.keyboard.press("Shift+Control+ArrowRight")
        picked = page.evaluate("() => getSelection().toString()")
        loaded = page.evaluate("() => !!window.ordenApp.search")
        started = now(page)
        page.keyboard.press("Control+Shift+F")
        page.keyboard.type(" more")
        came = took(page, started, f"() => document.querySelector({json.dumps(FIELD)})", "the search field")
        page.keyboard.type(" on")
        page.wait_for_timeout(1500)
        say("search", {
            "picked": picked, "loaded at the press": loaded, "ms": came,
            "field": page.evaluate(f"() => document.querySelector({json.dumps(FIELD)})?.value"),
            "focus in field": page.evaluate(f"() => document.activeElement === document.querySelector({json.dumps(FIELD)})"),
            "note same": page.evaluate("() => document.querySelector('[data-pane] .cm-content').textContent") == was,
        })


@DRIVE.part(**kit.DESK)
def handles(page) -> None:
    page.add_init_script(SEEN)
    page.add_init_script(LATE)
    seeded(page)
    slow(page, 700, 20)
    page.mouse.move(2, 2)
    again(page)
    page.wait_for_timeout(300)
    before = page.evaluate(TOPS)
    there = page.evaluate("() => document.querySelectorAll('.orden-block-handle').length")
    box = page.locator("[data-pane] .cm-line", has_text="second block").first.bounding_box()
    started = now(page)
    page.mouse.move(box["x"] + 60, box["y"] + box["height"] / 2)
    shown = "() => [...document.querySelectorAll('.cm-line:hover .orden-block-handle')].some((one) => getComputedStyle(one).opacity === '1')"
    came = took(page, started, shown, "the handle under the pointer")
    say("handle", {"there before": there, "ms": came, "lines stay": page.evaluate(TOPS) == before})
    page.screenshot(path=str(DRIVE.shots / f"{WHICH}-handle.png"))


@DRIVE.part(**kit.DESK)
def links_and_graph(page) -> None:
    page.add_init_script(SEEN)
    page.add_init_script(LATE)
    seeded(page)
    slow(page, 700, 20)
    again(page)
    started = now(page)
    page.keyboard.press("Control+Shift+B")
    came = took(page, started, "() => [...document.querySelectorAll('aside')].some((one) => /Mentions/.test(one.textContent))", "the mentions")
    say("mentions", {"ms": came, "said": page.evaluate("() => [...document.querySelectorAll('aside')].map((one) => one.innerText).join(' | ').replaceAll('\\n', ' ')")[-260:]})
    again(page)
    started = now(page)
    page.evaluate(f"() => void {WS}.openGraph()")
    came = took(page, started, "() => document.querySelector('.graph canvas')?.width > 50", "the graph")
    say("graph", {"ms": came})


@DRIVE.part(**kit.DESK)
def plain(page) -> None:
    page.add_init_script(SEEN)
    seeded(page)
    again(page)
    page.locator("[data-pane] .cm-line", has_text="tag:mast").first.click()
    started = now(page)
    page.keyboard.press("Control+Shift+F")
    page.keyboard.type("wind")
    came = took(page, started, f"() => document.querySelector({json.dumps(FIELD)})?.value === 'wind'", "the words typed at once")
    say("search at once, no slowness", {"ms": came})


raise SystemExit(DRIVE.play("probed"))
