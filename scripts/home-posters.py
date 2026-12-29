#!/usr/bin/env python3
import io
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit
from PIL import Image
from playwright.sync_api import sync_playwright

DIST, OUT = Path(sys.argv[1]), Path(sys.argv[2])
PAGE = Path(__file__).resolve().parent.parent / "apps/desktop/home.html"
SCENES = list(dict.fromkeys(re.findall(r'data-scene="(\w+)"', PAGE.read_text())))
SIZES = {"desktop": (1280, 800), "phone": (390, 844)}
SITE, APP = "https://orden.so", "https://app.orden.so"
FRAME = '<body style="margin:0"><iframe style="border:0;width:100vw;height:100vh;display:block" src="%s/?demo=%s&loop&hold%s"></iframe>'
HEARD = """window.__ready = false
addEventListener('message', (event) => {
  if (event.data && event.data.orden === 'demo' && event.data.ready === true) window.__ready = true
})"""
def served(route):
    file = DIST / (urlsplit(route.request.url).path.strip("/") or "index.html")
    route.fulfill(path=file) if file.is_file() else route.fulfill(status=404)
OUT.mkdir(parents=True, exist_ok=True)
with sync_playwright() as p:
    browser = p.chromium.launch()
    for device, (wide, tall) in SIZES.items():
        for theme in ("light", "dark"):
            context = browser.new_context(viewport={"width": wide, "height": tall}, color_scheme=theme, device_scale_factor=2, service_workers="block")
            context.route(f"{APP}/**", served)
            context.add_init_script(HEARD)
            for scene in SCENES:
                page = context.new_page()
                phone = "&phone" if device == "phone" else ""
                page.route(f"{SITE}/", lambda route: route.fulfill(content_type="text/html", body=FRAME % (APP, scene, phone)))
                page.goto(f"{SITE}/", wait_until="load")
                page.wait_for_function("window.__ready === true", timeout=60000)
                page.wait_for_timeout(1500)
                shot = Image.open(io.BytesIO(page.screenshot()))
                shot.convert("RGB").save(OUT / f"{scene}-{device}-{theme}.webp", "WEBP", quality=80,method=6)
                print(scene, device, theme, flush=True)
                page.close()
            context.close()
    browser.close()
