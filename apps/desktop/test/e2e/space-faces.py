import json
from playwright.sync_api import Browser
import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
say, wrong, shot, wait_for = DRIVE.say, DRIVE.wrong, DRIVE.shot, DRIVE.wait_for
ORIGIN = harness.worker_origin()
OWNER = "studio-owner@example.com"
MEMBER = "studio-member@example.com"
SPACE = "Studio"
ROW = """(name) => {
  const row = [...document.querySelectorAll('[role="menuitem"]')]
    .find((one) => one.querySelector('.orden-row-label')?.textContent.trim() === name)
  if (!row) return null
  return { faces: row.querySelectorAll('.faces, .one').length, people: !!row.querySelector('.shared') }
}"""
class Worker(harness.Worker):
    def __init__(self) -> None:
        super().__init__(DRIVE)
def drive(browser: Browser) -> None:
    worker = Worker()
    worker.start()
    owner = worker.account(OWNER)
    member = worker.account(MEMBER)
    space = worker.request("/v1/spaces", owner, {"name": SPACE})["space"]
    worker.request(f"/v1/spaces/{space['id']}/share/invite", owner, {"email": MEMBER, "role": "write"})
    link = worker.waits_for_mail(MEMBER, r"/join/([a-f0-9]+)", "the invitation").group(1)
    worker.request(f"/v1/join/{link}", member, {})
    say(f"{MEMBER} is in {SPACE}")
    context = browser.new_context(viewport={"width": 1180, "height": 760}, reduced_motion="reduce")
    context.add_init_script(f"localStorage.setItem('orden:session', {json.dumps(member)})")
    page = context.new_page()
    page.goto(ORIGIN, wait_until="domcontentloaded")
    for visit in ("first visit", "after a reload"):
        if visit != "first visit":
            page.reload(wait_until="domcontentloaded")
        wait_for(page, "() => !!window.ordenApp?.workspace.activeSpace", f"{visit}: the app")
        page.keyboard.press("Control+Space")
        wait_for(page, f"() => !!({ROW})({json.dumps(SPACE)})", f"{visit}: the shared space in the list", 60)
        marked = DRIVE.waited(page, f"() => ({ROW})({json.dumps(SPACE)})?.people", f"{visit}: the people icon", 30)
        seen = page.evaluate(ROW, SPACE)
        say(f"{visit}: {SPACE} shows {seen}")
        shot(page, f"space-list-{visit.replace(' ', '-')}")
        if not marked:
            wrong(f"{visit}: {SPACE} shows no people icon")
        if seen and seen["faces"]:
            wrong(f"{visit}: {SPACE} still shows {seen['faces']} faces beside its people icon")
    context.close()
raise SystemExit(DRIVE.run(drive, "a space shared with the reader shows the people icon and no faces (#2644)"))
