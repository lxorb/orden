from __future__ import annotations
import argparse
import json
import pathlib
from typing import Any
from urllib.parse import parse_qs, urlparse
from native_app import Driven, press, run, waited

OWN = "3f9a0c17e2b4d685"
def page(asked: Any) -> tuple[int, dict[str, Any], bytes]:
    who = parse_qs(urlparse(asked.path).query).get("set", [""])[0]
    cookie = {"set-cookie": f"who={who}; Path=/; Max-Age=86400; HttpOnly"} if who else {}
    return 200, {"cache-control": "no-store", **cookie}, f"<!doctype html><title>cookie:{asked.headers.get('Cookie') or 'none'}|{asked.path}</title>page".encode()
def named(name: str) -> str:
    return f"orden.workspace.tabs.find((one) => one.kind === 'web' && one.path?.replace(/\\\\/g, '/').endsWith({json.dumps(f'/{name}.url')}))"
def tab_of(app: Driven, name: str) -> dict[str, Any]:
    said = app.until(
        f"const tab = {named(name)}, page = tab && orden.pages.of(tab.id); return page?.live ?"
        " { id: tab.id, store: page.life.store, essential: tab.essential, inStrip: orden.workspace.tabsIn(tab.paneId).includes(tab) } : null",
        60,
    )
    if not isinstance(said, dict):
        raise SystemExit(f"the page of {name} never came up: {app.eval('orden.workspace.tabs.map((one) => one.path)')}")
    return said
def seen(app: Driven, tab: str, url: str, path: str) -> str:
    app.eval(f"await orden.pages.go({json.dumps(tab)}, {json.dumps(url + path)}); return true")
    title = app.until(f"const page = orden.pages.of({json.dumps(tab)}); return page.title.endsWith({json.dumps(f'|/{path}')}) ? page.title : null", 20)
    if not isinstance(title, str):
        raise SystemExit(f"{path} never showed: {title}")
    return title.split("|")[0]
def opened(app: Driven, name: str) -> dict[str, Any]:
    def ask() -> dict[str, Any]:
        return app.answer("", verb="open", args={"path": f"{name}.url"})
    if not waited(lambda: ask().get("ok") is True, 60):
        raise SystemExit(f"{name}.url did not open: {ask()}")
    return tab_of(app, name)
def keep(app: Driven, name: str) -> None:
    app.eval(
        f"const ws = orden.workspace; ws.bookmarks.toggle(ws.bookmarks.forEntry({{ path: `${{ws.activeSpace.root}}/{name}.url`, is_dir: false }})); return true"
    )
def walk(app: Driven, _args: argparse.Namespace) -> None:
    site = app.site(page).url
    app.start()
    space = app.space("Notes")
    for name, more in (("Apart", f"Orden-Data={OWN}\r\n"), ("Shared", "")):
        app.written(pathlib.Path(space) / f"{name}.url", f"[InternetShortcut]\r\nURL={site}page\r\nTitle={name}\r\nOrden-Added=2026-09-13T08:00:00.000Z\r\n{more}")
    def expected(what: str, got: object, wanted: object) -> None:
        print(f"{what}: {got}", flush=True)
        if got != wanted:
            app.wrong.append(f"{what}: {got}, not {wanted}")
    def placed(what: str, name: str, essential: bool) -> dict[str, Any]:
        tab = tab_of(app, name)
        expected(f"{what}, {name} is an essential", (tab["essential"] is not None, tab["inStrip"]), (essential, not essential))
        return tab
    tile = '.orden-tile[aria-label="Apart"]'
    shared = opened(app, "Shared")
    keep(app, "Apart")
    press(app, tile, f"{named('Apart')} ? true : null")
    apart = placed("opened from its tile", "Apart", True)
    expected("the store of the essential", apart["store"], OWN)
    expected("the store of a normal web tab", shared["store"], None)
    seen(app, apart["id"], site, "page?set=apart")
    seen(app, shared["id"], site, "page?set=shared")
    expected("the sign-in the essential sees", seen(app, apart["id"], site, "page?read=1"), "cookie:who=apart")
    expected("the sign-in a normal web tab sees", seen(app, shared["id"], site, "page?read=2"), "cookie:who=shared")
    app.eval(f"orden.workspace.close({named('Apart')}.id); return true")
    strip = opened(app, "Apart")
    press(app, tile, f"{named('Apart')}?.essential != null || null")
    moved = placed("in the strip and then pressed on its tile", "Apart", True)
    expected("the same tab became the essential", moved["id"], strip["id"])
    expected("its store as an essential", moved["store"], OWN)
    expected("the sign-in it sees as an essential", seen(app, moved["id"], site, "page?read=3"), "cookie:who=apart")
    keep(app, "Apart")
    app.until(f"{named('Apart')}?.essential == null || null")
    back = placed("taken out of the Essentials", "Apart", False)
    expected("the same tab is back in the strip", back["id"], moved["id"])
    expected("its store back in the strip", back["store"], OWN)
    expected("the sign-in it sees back in the strip", seen(app, back["id"], site, "page?read=4"), "cookie:who=apart")
    expected("the space at the end", app.eval("return orden.workspace.activeSpace?.root"), space)
if __name__ == "__main__":
    run(walk)
