import json
import sys
import urllib.request
import harness
from harness import Drive

DRIVE = Drive(__file__)
say = DRIVE.say
ORIGIN = DRIVE.origin
SHOTS = DRIVE.shots
APP = harness.APP
REGISTRY = "https://orden.so/themes"
SHOOT = [("file:newsprint", None), ("graphite", "blue"), ("graphite", "orange")]
GONE = {"github", "pixyll"}
DESKTOP_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko)"
    " Chrome/140.0.0.0 Safari/537.36"
)
SEED = """
async () => {
  const ws = window.ordenApp.workspace
  await ws.noteFrom('# Kestrel notes\\n\\nA kestrel hangs on the wind.\\n\\n| Platform | Sync |\\n| --- | --- |\\n| Desktop | yes |\\n| Phone | yes |\\n')
  await ws.noteFrom('# Reading list\\n\\nA paper about ink.')
  await ws.loadTree()
  const first = ws.notes.find((one) => one.name.startsWith('Kestrel'))
  if (first) await ws.openEntry(first.path, { activate: true })
  return ws.files.length
}
"""
WEAR = """
async ([id, scheme, accent]) => {
  const store = window.ordenApp.themeStore
  await store.load(true)
  const stem = id.replace(/^file:/, '')
  const one = store.themes.find((theme) => theme.id === stem)
  if (one && !store.installed(stem)) await store.install(one)
  const theme = window.ordenApp.theme
  theme.select(id)
  theme.setScheme(scheme)
  if (accent) theme.setAccent(accent)
  await new Promise((done) => setTimeout(done, 300))
  return {
    id: theme.id,
    scheme: document.documentElement.dataset.theme,
    accent: getComputedStyle(document.body).getPropertyValue('--accent').trim(),
    own: theme.accentIsTheme,
  }
}
"""
def fetch(url: str) -> str:
    ask = urllib.request.Request(url, headers={"user-agent": DESKTOP_AGENT})
    with urllib.request.urlopen(ask, timeout=30) as answer:
        return answer.read().decode("utf8")
def main() -> int:
    try:
        index = json.loads(fetch(f"{REGISTRY}/index.json"))
    except Exception as why:  # noqa: BLE001 - a scratch drive says what it could not reach
        say(f"the catalogue could not be read: {why}")
        return 1
    themes = {one["id"]: one for one in index.get("themes", [])}
    say(f"the catalogue holds {len(themes)}: {', '.join(themes)}")
    if GONE & set(themes):
        DRIVE.wrong(f"the catalogue still holds {', '.join(sorted(GONE & set(themes)))}")
    for name in ("newsprint", "graphite"):
        if set(themes.get(name, {}).get("variants", [])) != {"light", "dark"}:
            DRIVE.wrong(f"{name} is not light and dark")
    if any("--accent" in palette for palette in themes.get("graphite", {}).get("palettes", {}).values()):
        DRIVE.wrong("graphite still sets an accent of its own")
    seen: dict[tuple[str, str], set[str]] = {}
    with DRIVE.session() as browser:
        for worn_id, accent in SHOOT:
            name = worn_id.removeprefix("file:")
            for scheme in ("light", "dark"):
                context = browser.new_context(
                    viewport={"width": 1280, "height": 820},
                    user_agent=DESKTOP_AGENT,
                    color_scheme=scheme,
                    device_scale_factor=2,
                )
                page = context.new_page()
                page.on("pageerror", lambda error: DRIVE.wrong(f"page error: {error}"))
                DRIVE.open(page)
                page.evaluate(SEED)
                page.evaluate("() => window.ordenApp.workspace.showPanel('tree')")
                worn = page.evaluate(WEAR, [worn_id, scheme, accent])
                say(f"{name} {scheme} {accent or 'own accent'}: {worn}")
                if worn["id"] != worn_id or worn["scheme"] != scheme:
                    DRIVE.wrong(f"{name} is not worn in its {scheme}")
                if worn["own"] != (accent is None):
                    DRIVE.wrong(f"{name} {'hides' if accent else 'offers'} the accent setting")
                seen.setdefault((name, scheme), set()).add(worn["accent"])
                page.wait_for_timeout(600)
                label = f"{name}-{scheme}" + (f"-{accent}" if accent else "")
                page.screenshot(path=str(SHOTS / f"{label}.png"))
                say(f"shot {label}.png")
                context.close()
    for scheme in ("light", "dark"):
        if len(seen.get(("graphite", scheme), set())) != 2:
            DRIVE.wrong(f"graphite in its {scheme} does not follow the accent")
    return DRIVE.verdict()
sys.exit(main())
