import http.server
import json
import subprocess
import sys
import time
from typing import Any
from playwright.sync_api import Page
import harness
from harness import Drive

DRIVE = Drive(__file__, served=False)
say, wrong = DRIVE.say, DRIVE.wrong
OWNER, MEMBER, OTHER = "emil@example.com", "lucile@example.com", "mia@example.com"
NAMES = {OWNER: "Emil", MEMBER: "Lucile", OTHER: "Mia"}
SENT: list[str] = []
QUIET = 3.0
class Fcm(http.server.BaseHTTPRequestHandler):
    def do_POST(self) -> None:  # noqa: N802 - the handler's name
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        if self.path == "/token":
            answer: dict[str, Any] = {"access_token": "drive-access", "expires_in": 3600}
        else:
            SENT.append(json.loads(body)["message"]["token"])
            answer = {"name": "projects/orden-drive/messages/1"}
        raw = json.dumps(answer).encode()
        self.send_response(200)
        self.send_header("content-type", "application/json")
        self.send_header("content-length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)
    def log_message(self, *_args: object) -> None:
        return
def service_account(fcm: str) -> str:
    made = subprocess.run(
        ["openssl", "genpkey", "-algorithm", "RSA", "-pkeyopt", "rsa_keygen_bits:2048"],
        capture_output=True,
        text=True,
        check=True,
    )
    return json.dumps(
        {
            "client_email": "drive@orden-drive.iam.gserviceaccount.com",
            "private_key": made.stdout,
            "project_id": "orden-drive",
            "token_uri": f"{fcm}/token",
        }
    )
COUNT = 0
def post(body: str, **extra: Any) -> dict[str, Any]:
    global COUNT  # noqa: PLW0603 - ids of this run
    COUNT += 2
    return {"kind": "post", "id": f"01PBLK{COUNT:020d}", "message": f"01PBLK{COUNT + 1:020d}", "body": body, **extra}
LISTEN = """
([label, url, token]) => new Promise((done, failed) => {
  window.heard = window.heard ?? {}
  window.sockets = window.sockets ?? {}
  window.heard[label] = []
  const socket = new WebSocket(url, ['orden.token.' + token])
  window.sockets[label] = socket
  socket.onopen = () => { socket.send(JSON.stringify({ t: 'hello', since: 0 })); done(true) }
  socket.onerror = () => failed(new Error(label + ' could not open the chat'))
  socket.onmessage = (frame) => {
    const said = JSON.parse(frame.data)
    if (said.t === 'events') for (const one of said.events) if (one.kind === 'post') window.heard[label].push(one.body)
  }
})
"""
CLOSE = "() => Promise.all(Object.values(window.sockets).map((one) => new Promise((done) => { one.onclose = done; one.close() })))"
def heard(page: Page, label: str) -> list[str]:
    return page.evaluate("(label) => window.heard[label]", label)  # type: ignore[no-any-return]
def main() -> int:
    with DRIVE.session() as browser:
        fcm = DRIVE.side(Fcm)
        worker = harness.Worker(DRIVE, {"FCM_SERVICE_ACCOUNT": service_account(fcm), "FCM_ORIGIN": fcm})
        worker.start()
        tokens = {email: worker.account(email) for email in NAMES}
        ids = {}
        for email, name in NAMES.items():
            worker.request("/v1/me", tokens[email], {"name": name}, method="PATCH")
            ids[email] = worker.request("/v1/me", tokens[email])["user"]["id"]
        space = worker.request("/v1/spaces", tokens[OWNER], {"name": "Team"})["space"]
        for email in (MEMBER, OTHER):
            worker.request(f"/v1/spaces/{space['id']}/share/invite", tokens[OWNER], {"email": email, "role": "write"})
            link = worker.waits_for_mail(email, r"/join/([a-f0-9]+)", f"{email}'s invitation").group(1)
            worker.request(f"/v1/join/{link}", tokens[email], {})
        worker.chats_on(tokens[OWNER], space["id"])
        chat = worker.request("/v2/chats", tokens[OWNER], {"space": space["id"]})["chat"]
        for email, name in ((MEMBER, "lucile-chat"), (OTHER, "mia-chat")):
            worker.request("/v2/push/targets", tokens[email], {"kind": "fcm", "token": name, "app": "chat"})
        page = browser.new_context().new_page()
        socket = f"{harness.worker_origin().replace('http', 'ws')}/v2/chats/{chat}/socket"

        def listen() -> None:
            for label, email in (("lucile", MEMBER), ("mia", OTHER)):
                page.evaluate(LISTEN, [label, socket, tokens[email]])

        emil = f"user:{ids[OWNER]}"

        def says(email: str, event: dict[str, Any]) -> None:
            result = (worker.request(f"/v2/chats/{chat}/events", tokens[email], {"events": [event]}).get("results") or [{}])[0]
            if "refused" in result:
                wrong(f"the account refused {event['body']}: {result}")

        def settled() -> list[str]:
            time.sleep(QUIET)
            return SENT[:]

        def mentions(email: str) -> int:
            listed = worker.request("/v2/chats", tokens[email])["chats"]
            return next((one["mentions"] for one in listed if one["id"] == chat), -1)

        def bodies(email: str, what: str) -> list[str]:
            if what == "events":
                return [one["body"] for one in worker.request(f"/v2/chats/{chat}/events", tokens[email])["events"] if one["kind"] == "post"]
            return [one["body"] for one in worker.request(f"/v2/chats/{chat}/state", tokens[email])["messages"]]

        plan = post("Plan for Friday?")
        says(MEMBER, plan)
        worker.request(f"/v2/chats/blocks/{emil}", tokens[MEMBER], method="PUT")
        say("Lucile blocked Emil")
        SENT.clear()
        says(OWNER, post("Lucile, Mia: buy my course", mentions=[f"user:{ids[MEMBER]}", f"user:{ids[OTHER]}"]))
        pushes = settled()
        if pushes != ["mia-chat"]:
            wrong(f"Emil's mention was pushed to {pushes}")
        else:
            say(f"Emil's mention was pushed to Mia alone: {pushes}")
        listen()
        says(OWNER, post("Last chance"))
        says(OWNER, post("Friday is fine", parent=plan["message"]))
        time.sleep(QUIET)
        if heard(page, "lucile") != ["Plan for Friday?"] or "Last chance" not in heard(page, "mia"):
            wrong(f"live, Lucile heard {heard(page, 'lucile')} and Mia {heard(page, 'mia')}")
        else:
            say(f"live, Lucile heard {heard(page, 'lucile')} and Mia {heard(page, 'mia')}")
        until = time.monotonic() + 15
        while time.monotonic() < until and mentions(OTHER) < 1:
            time.sleep(0.5)
        counted = (mentions(MEMBER), mentions(OTHER))
        if counted != (0, 1):
            wrong(f"the mentions counted for Lucile and Mia are {counted}")
        for what in ("events", "state"):
            got = (bodies(MEMBER, what), bodies(OTHER, what))
            if got[0] != ["Plan for Friday?"] or len(got[1]) != 4:
                wrong(f"the {what} page holds for Lucile {got[0]} and for Mia {got[1]}")
            else:
                say(f"the {what} page holds for Lucile {got[0]} and for Mia {got[1]}")
        replies = {
            email: next(one["replies"] for one in worker.request(f"/v2/chats/{chat}/state", tokens[email])["messages"] if one["id"] == plan["message"])
            for email in (MEMBER, OTHER)
        }
        if (replies[MEMBER], replies[OTHER]) != (0, 1):
            wrong(f"Lucile's question counts {replies[MEMBER]} replies for her and {replies[OTHER]} for Mia")
        else:
            say("Lucile's question counts no reply for her and one for Mia")
        page.evaluate(CLOSE)
        time.sleep(QUIET)
        worker.request(f"/v2/chats/blocks/{emil}", tokens[MEMBER], method="DELETE")
        say("Lucile took the block off")
        SENT.clear()
        says(OWNER, post("Lucile, sorry", mentions=[f"user:{ids[MEMBER]}"]))
        pushes = settled()
        if pushes != ["lucile-chat"]:
            wrong(f"once unblocked, Emil's mention was pushed to {pushes}")
        else:
            say("once unblocked, Emil's next mention was pushed to Lucile")
        listen()
        says(OWNER, post("Welcome back"))
        time.sleep(QUIET)
        if "Welcome back" not in heard(page, "lucile"):
            wrong(f"once unblocked, Lucile heard {heard(page, 'lucile')}")
        else:
            say(f"once unblocked, Lucile heard Emil live: {heard(page, 'lucile')}")
        back = bodies(MEMBER, "state")
        if "Lucile, Mia: buy my course" not in back:
            wrong(f"once unblocked, Lucile's copy holds {back}")
        else:
            say(f"once unblocked, Lucile's copy holds what Emil wrote while blocked: {back}")
    return DRIVE.verdict("a blocked person's messages, mentions and pushes do not reach the blocker, and do again once unblocked")
sys.exit(main())
