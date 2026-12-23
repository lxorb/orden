from __future__ import annotations
import itertools
import json
import time
from collections.abc import Callable
from typing import Any
import harness

PEOPLE = ("Emil", "Lucile", "Mia")
SHOWN = """(id) => {
  const { workspace, sync } = window.ordenApp
  const space = workspace.spaces.find((one) => sync.remoteIdFor(one.root) === id)
  if (space) void workspace.showSpace(space.id)
  return !!space
}"""
class Team:
    def __init__(self, drive: harness.Drive) -> None:
        self.drive = drive
        self.worker: Any = None
        self.tokens: dict[str, str] = {}
        self.ids: dict[str, str] = {}
        self.space = ""
        self.count = itertools.count(1)
    def start(self, started: Any = None) -> None:
        self.worker = started or harness.Worker(self.drive)
        if not started:
            self.worker.start()
        for who in PEOPLE:
            self.tokens[who] = self.worker.account(f"{who.lower()}@example.com", who)
            self.ids[who] = f"user:{self.ask('/v1/me', who)['user']['id']}"
        self.space = self.room("Team", Lucile="write", Mia="read")
    def ask(self, path: str, who: str = "Emil", body: Any = None, method: str | None = None) -> Any:
        return self.worker.request(path, self.tokens[who], body, method)
    def room(self, name: str, **roles: str) -> str:
        space = str(self.ask("/v1/spaces", body={"name": name})["space"]["id"])
        self.worker.chats_on(self.tokens["Emil"], space)
        for who, role in roles.items():
            address, after = f"{who.lower()}@example.com", len(self.worker.written())
            self.ask(f"/v1/spaces/{space}/share/invite", body={"email": address, "role": role})
            link = self.worker.waits_for_mail(address, r"/join/([a-f0-9]+)", f"{who}'s invitation", after).group(1)
            self.ask(f"/v1/join/{link}", who, {})
        return space
    def note(self, path: str, words: str, space: str = "") -> None:
        self.ask(f"/v1/spaces/{space or self.space}/notes", body={"path": path, "content": words})
    def chat(self, name: str, space: str = "") -> str:
        chat = str(self.ask("/v2/chats", body={"space": space or self.space})["chat"])
        self.note(f"{name}.chat", json.dumps({"v": 1, "chat": chat}) + "\n", space)
        return chat
    def post(self, who: str, chat: str, body: str, **more: Any) -> dict[str, Any]:
        at = next(self.count)
        said = {"kind": "post", "id": f"01EVT{at:021d}", "message": f"01MSG{at:021d}", "body": body, **more}
        return {"message": said["message"], **self.ask(f"/v2/chats/{chat}/events", who, {"events": [said]})["results"][0]}
    def says(self, who: str, chat: str, body: str, **more: Any) -> str:
        placed = self.post(who, chat, body, **more)
        if "refused" in placed:
            raise SystemExit(f"the account refused {body!r}: {placed}")
        return str(placed["message"])
    def messages(self, chat: str, who: str = "Emil") -> list[dict[str, Any]]:
        return list(self.ask(f"/v2/chats/{chat}/state", who)["messages"])
    def bodies(self, chat: str, who: str = "Emil") -> list[str]:
        return [str(one["body"]) for one in self.messages(chat, who)]
    def until(self, fine: Callable[[], object], what: str, patience: float = 40) -> None:
        end = time.monotonic() + patience
        while not fine():
            if time.monotonic() > end:
                raise SystemExit(f"gave up waiting for {what}")
            time.sleep(0.3)
    def page(self, browser: Any, who: str, **options: Any) -> Any:
        return self.worker.page(browser, self.tokens[who], **options)
    def shows(self, page: Any, space: str = "") -> None:
        self.drive.wait_for(page, f"({SHOWN})({json.dumps(space or self.space)})", "the shared space", 60)
