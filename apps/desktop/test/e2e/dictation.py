from __future__ import annotations
import json
import math
import struct
import tempfile
import wave
from pathlib import Path
from typing import Any
import kit
from ai_kit import FIELD, panel
from harness import Drive

DRIVE = Drive(__file__)
LIVE = "Kannst du"
WHOLE = "Kannst du bitte den Pull Request reviewen?"
MIC = ".ask .composer button.mic"
QUICK = ".quick input.field"
SOUND = Path(tempfile.mkdtemp()) / "microphone.wav"
def recorded() -> None:
    rate = 48_000
    loud = [0.35 * math.sin(2 * math.pi * 200 * at / rate) if at < rate * 4 else 0.0 for at in range(int(rate * 5.5))]
    with wave.open(str(SOUND), "wb") as made:
        made.setnchannels(1)
        made.setsampwidth(2)
        made.setframerate(rate)
        made.writeframes(b"".join(struct.pack("<h", int(one * 32_000)) for one in loud))
class Transcriber:
    def __init__(self, page: Any) -> None:
        self.heard: list[bytes] = []
        self.final = False
        self.refuses = False
        page.route("**/audio/transcriptions", self.listen)
    def listen(self, route: Any) -> None:
        self.heard.append(route.request.post_data_buffer or b"")
        body = json.dumps({"text": WHOLE if self.final else LIVE})
        route.fulfill(status=401 if self.refuses else 200, content_type="application/json", body=body)
def live(page: Any, field: str) -> None:
    DRIVE.wait_for(page, f"document.querySelector('{field}').value.includes('{LIVE}')", "live words in the field")
def settled(page: Any, field: str, words: str) -> None:
    DRIVE.wait_for(page, f"document.querySelector('{field}').value === {json.dumps(words)}", "the final words alone")
def heard(browser: Any) -> tuple[Any, Transcriber]:
    page = DRIVE.page(browser, **kit.DESK, permissions=["microphone"])
    DRIVE.open(page)
    kit.Model(DRIVE).ready(page)
    return page, Transcriber(page)
@DRIVE.part(bare=True)
def composer(browser: Any) -> None:
    page, transcriber = heard(browser)
    panel(page)
    page.locator(FIELD).click()
    page.keyboard.type("Frage: ")
    page.locator(MIC).click()
    chooser = page.locator("[role=dialog][aria-label='Dictate with'] button", has_text="Stays on this computer")
    chooser.wait_for()
    DRIVE.check(not transcriber.heard, "the voice went out before an engine was chosen")
    chooser.click()
    live(page, FIELD)
    transcriber.final = True
    page.locator(MIC).click()
    settled(page, FIELD, f"Frage: {WHOLE}")
    DRIVE.check(b"Frage:" in transcriber.heard[-1], "the final pass was not told what stands before the caret")
    transcriber.final = False
    page.locator(FIELD).focus()
    page.keyboard.press("Alt+V")
    DRIVE.wait_for(page, f"document.querySelector('{FIELD}').value.length > {len(f'Frage: {WHOLE}') + 5}", "live words again")
    page.keyboard.press("Escape")
    settled(page, FIELD, f"Frage: {WHOLE}")
    page.locator(FIELD).fill("")
    page.keyboard.down("Alt")
    page.keyboard.down("v")
    live(page, FIELD)
    transcriber.final = True
    page.keyboard.up("v")
    page.keyboard.up("Alt")
    settled(page, FIELD, WHOLE)
@DRIVE.part(bare=True)
def quick_add(browser: Any) -> None:
    page, transcriber = heard(browser)
    page.evaluate("() => localStorage.setItem('orden:dictation-engine', 'provider')")
    page.reload()
    DRIVE.ready(page)
    page.keyboard.press("Control+Alt+Space")
    page.locator(".quick button.mic").click()
    live(page, QUICK)
    transcriber.refuses = True
    page.locator(".quick button.mic").click()
    again = page.locator(".quick button.mic[aria-label='Try again']")
    again.wait_for()
    transcriber.refuses, transcriber.final = False, True
    again.click()
    settled(page, QUICK, WHOLE)
recorded()
raise SystemExit(
    DRIVE.play(
        "dictation writes live and final words into the AI panel and quick add",
        args=[
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            f"--use-file-for-fake-audio-capture={SOUND}",
        ],
    )
)
