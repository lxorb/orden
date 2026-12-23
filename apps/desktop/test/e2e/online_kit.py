from __future__ import annotations

import hashlib
import json
import re
import time
import uuid
from collections.abc import Callable, Mapping
from typing import Any

import harness
import kit

AWAKE = [
    "--disable-background-timer-throttling",
    "--disable-backgrounding-occluded-windows",
    "--disable-renderer-backgrounding",
]
HERE = """async () => {
  const ws = window.ordenApp.workspace
  await ws.writesSettled()
  await ws.loadTree()
  const base = ws.activeSpace.root.replace(/\\/+$/, '') + '/'
  const out = {}
  for (const note of ws.notes) out[note.path.slice(base.length)] = await ws.noteText(note.path)
  return out
}"""
OPEN = """async (path) => {
  const ws = window.ordenApp.workspace
  await ws.loadTree()
  const at = ws.activeSpace.root.replace(/\\/+$/, '') + '/' + path
  return ws.entryAt(at) ? (await ws.openEntry(at, { activate: true }), true) : false
}"""
DO = """async (script) => {
  const ws = window.ordenApp.workspace
  await ws.loadTree()
  const at = (path) => ws.activeSpace.root.replace(/\\/+$/, '') + '/' + path
  await new Function('ws', 'at', `return (async () => { ${script} })()`)(ws, at)
  await ws.loadTree()
}"""
JOIN = r"/join/([a-f0-9]+)"
WORDS = "() => window.orden?.state.doc.toString() ?? ''"


class Online(harness.Worker):
    def until(self, page: Any, came: Callable[[], Any], what: str, patience: float = 60) -> Any:
        end = time.monotonic() + patience
        while not (answer := came()):
            if time.monotonic() > end:
                raise SystemExit(f"gave up waiting for {what}")
            page.wait_for_timeout(100)
        return answer

    def people(self, *names: str) -> list[str]:
        now, rows, tokens = int(time.time() * 1000), ["update sync_rollout set value = 'new' where key = 'mode';"], []
        for name in names:
            user, token = str(uuid.uuid4()), uuid.uuid4().hex + uuid.uuid4().hex
            rows.append(
                "insert into users (id, email, name, created_at, sync_version)"
                f" values ('{user}', '{name.lower()}@example.com', '{name}', {now}, 2);"
            )
            rows.append(harness.session_row(hashlib.sha256(token.encode()).hexdigest(), user, now))
            tokens.append(token)
        self.sql(" ".join(rows))
        return tokens

    def space(self, token: str, name: str, notes: Mapping[str, str]) -> tuple[str, dict[str, str]]:
        space = self.request("/v1/spaces", token, {"name": name})["space"]["id"]
        made = {
            path: self.request(f"/v1/spaces/{space}/notes", token, {"path": path, "content": words})["note"]["id"]
            for path, words in notes.items()
        }
        return space, made

    def member(self, space: str, name: str, item: str = "", role: str = "write") -> None:
        now = int(time.time() * 1000)
        self.sql(
            "insert into space_members (space_id, email, item, role, joined_at, created_at)"
            f" values ('{space}', '{name.lower()}@example.com', '{item}', '{role}', {now}, {now})"
        )

    def link(self, token: str, space: str, item: str = "", role: str = "write", mode: str = "open") -> str:
        only = f"?item={item}" if item else ""
        self.request(f"/v1/spaces/{space}/share/link{only}", token, {"role": role, "mode": mode}, method="PUT")
        found = re.search(JOIN, self.request(f"/v1/spaces/{space}/share{only}", token)["link"]["url"])
        if not found:
            raise SystemExit("the account gave no join link")
        return found.group(1)

    def enters(self, page: Any, token: str) -> None:
        page.context.add_init_script(
            f"if (window === top) localStorage.setItem('orden:session', {json.dumps(token)})"
        )

    def page(self, browser: Any, token: str = "", **options: Any) -> Any:
        page = self.drive.page(browser, **options)
        if token:
            self.enters(page, token)
        self.drive.open(page, origin=self.origin)
        if token:
            self.drive.wait_for(page, "window.ordenApp.account.signedIn", "the account")
        return page

    def follows(self, browser: Any, link: str, token: str = "", **options: Any) -> Any:
        page = self.drive.page(browser, **(options or kit.DESK))
        if token:
            self.enters(page, token)
        page.goto(f"{self.origin}/join/{link}", wait_until="domcontentloaded")
        self.drive.wait_for(page, "window.ordenApp", "the app")
        return page

    def held(self, token: str, space: str) -> dict[str, str]:
        rows, since, more = {}, 0, True
        while more:
            said = self.request(f"/v1/spaces/{space}/changes?since={since}", token)
            rows.update({one["id"]: one for one in said["notes"]})
            since, more = said["cursor"], said["more"]
        live = [one for one in rows.values() if not one["deleted"]]
        return {one["path"]: self.request(f"/v1/notes/{one['id']}", token)["content"] for one in live}

    def agreed(self, token: str, space: str, *pages: Any, patience: float = 90) -> dict[str, str]:
        end, last = time.monotonic() + patience, None
        while True:
            for page in pages:
                page.evaluate("() => window.ordenApp.sync.nudge()")
            pages[0].wait_for_timeout(1500)
            kept = {path: words for path, words in self.held(token, space).items() if path.endswith(".md")}
            seen = [page.evaluate(HERE) for page in pages] + [kept]
            if seen == last and all(one == seen[0] for one in seen):
                return seen[0]
            if time.monotonic() > end:
                raise SystemExit(f"the devices and the account never agreed: {json.dumps(seen)[:3000]}")
            last = seen

    def signs_in(self, page: Any, address: str) -> None:
        field = page.locator("input[type=email]")
        field.wait_for()
        already = len(self.written())
        field.fill(address)
        page.get_by_role("button", name="Continue").click()
        self.types_code(page, address, already)

    def types_code(self, page: Any, address: str, already: int) -> None:
        code = self.waits_for_mail(address, r"(\d{6}) is your Orden code", "the sign-in code", already).group(1)
        page.locator(".digits input").first.fill(code)
        self.drive.wait_for(page, "window.ordenApp.account.signedIn", "the session")

    def at(self, browser: Any, token: str, space: str, note: str = "", **options: Any) -> Any:
        page = self.page(browser, token, **(options or kit.DESK))
        self.into(page, space)
        if note:
            self.opens(page, note)
        return page

    def into(self, page: Any, space: str) -> None:
        named = f"window.ordenApp.workspace.spaces.find((one) => one.name === {json.dumps(space)})"
        self.drive.wait_for(page, f"!!{named}", f"the space {space}")
        page.evaluate(f"async () => {{ await window.ordenApp.workspace.selectSpace({named}.id) }}")
        page.evaluate("() => { const ws = window.ordenApp.workspace; if (ws.panel !== 'tree') ws.showPanel('tree') }")

    def opens(self, page: Any, path: str) -> None:
        self.until(page, lambda: page.evaluate(OPEN, path), f"{path} in the file list")
        name = json.dumps(path.split("/")[-1])
        ready = f"window.ordenApp.workspace.active?.name === {name} && !window.ordenApp.workspace.active.coming"
        self.drive.wait_for(page, ready, f"{path} open")
        if path.endswith(".md"):
            page.locator(".cm-content").first.wait_for()

    def types(self, page: Any, words: str, top: bool = False) -> None:
        page.locator(".cm-content").first.focus()
        page.keyboard.press("Control+Home" if top else "Control+End")
        page.keyboard.type(words, delay=5)

    def words(self, page: Any) -> str:
        return str(page.evaluate(WORDS))

    def reads(self, page: Any, *wanted: str, patience: float = 60) -> None:
        self.until(
            page, lambda: all(one in self.words(page) for one in wanted), f"{wanted} on screen", patience
        )

    def keeps(self, page: Any, token: str, space: str, *wanted: str) -> dict[str, str]:
        def kept() -> dict[str, str] | None:
            held = self.held(token, space)
            return held if all(any(one in words for words in held.values()) for one in wanted) else None

        return self.until(page, kept, f"the account to keep {wanted}")

    def does(self, page: Any, script: str) -> None:
        page.evaluate(DO, script)
