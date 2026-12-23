import json
import math
import struct
import tempfile
from pathlib import Path

import kit

from harness import Drive

DRIVE = Drive(__file__)
EMBED = r"/!\[\[recording-.*\.(weba|m4a)\]\]/.test(window.orden.state.doc.toString())"
HEARD = "Guten Morgen, wir fangen an."
MODEL = kit.Model(DRIVE)
SOUND = Path(tempfile.gettempdir()) / "orden-microphone.wav"


def tone(path: Path, seconds: int = 4, rate: int = 48_000) -> None:
    waves = (int(12_000 * math.sin(2 * math.pi * 220 * at / rate)) for at in range(seconds * rate))
    body = b"".join(struct.pack("<h", one) for one in waves)
    form = struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16)
    head = b"RIFF" + struct.pack("<I", 36 + len(body)) + b"WAVEfmt " + form
    path.write_bytes(head + b"data" + struct.pack("<I", len(body)) + body)


def runs(page, clock: str) -> None:
    DRIVE.seed(page, "# Recordings\n\nRecord one here:\n")
    DRIVE.open_note(page, "Recordings")
    page.locator(".cm-content").first.focus()
    page.keyboard.press("Control+End")
    page.keyboard.press("Control+O")
    page.locator(".palette input").fill(">Record")
    page.locator("[role=option]").filter(has=page.get_by_text("Record", exact=True)).first.click()
    page.locator(".recording").wait_for()
    DRIVE.wait_for(page, f"/{clock}/.test(document.querySelector('.recording .clock')?.textContent)", "the clock to run")


def plays(page) -> None:
    DRIVE.wait_for(page, EMBED, "the recording in the note")
    page.keyboard.press("Control+Home")
    DRIVE.wait_for(page, "document.querySelector('audio')?.readyState >= 2", "a player that can play it")


def records(page) -> None:
    runs(page, "0:0[2-9]")
    page.locator(".recording button").click()
    page.locator(".recording").wait_for(state="detached")
    plays(page)


@DRIVE.part(bare=True)
def recorded_and_transcribed(browser) -> None:
    page = DRIVE.page(browser, permissions=["microphone"], service_workers="block", **kit.DESK)
    DRIVE.open(page)
    MODEL.ready(page)
    sent = []

    def listens(route) -> None:
        sent.append(len(route.request.post_data_buffer or b""))
        route.fulfill(content_type="application/json", body=json.dumps({"text": HEARD, "language": "de"}))

    page.route("**/audio/transcriptions", listens)
    records(page)
    page.locator("audio").first.click(button="right")
    page.get_by_role("menuitem", name="Transcribe").click()
    DRIVE.wait_for(page, f"window.orden.state.doc.toString().includes({json.dumps(HEARD)})", "the transcript")
    words = page.evaluate("() => window.orden.state.doc.toString()")
    DRIVE.check("> [!quote] Transcript (German)" in words, f"the transcript does not name its language: {words}")
    DRIVE.check(sent and min(sent) > 1000, f"the transcriber was sent {sent} bytes")


@DRIVE.part(bare=True)
def on_a_phone(browser) -> None:
    page = DRIVE.page(browser, permissions=["microphone"], **kit.PHONE)
    DRIVE.open(page)
    records(page)


@DRIVE.part(bare=True)
def a_page_that_dies(browser) -> None:
    page = DRIVE.page(browser, permissions=["microphone"], **kit.DESK)
    DRIVE.open(page)
    runs(page, "0:1[1-9]")
    context = page.context
    page.close()
    again = context.new_page()
    DRIVE.open(again)
    DRIVE.open_note(again, "Recordings")
    plays(again)
    seconds = again.evaluate(
        """async () => {
          const bytes = await (await fetch(document.querySelector('audio').src)).arrayBuffer()
          return (await new OfflineAudioContext(1, 1, 48000).decodeAudioData(bytes)).duration
        }"""
    )
    DRIVE.check(seconds > 9, f"of 11 seconds before the page died, {seconds} can be heard")


tone(SOUND)
raise SystemExit(
    DRIVE.play(
        "a recording lands in the note, plays, and is written out",
        args=[
            "--use-fake-device-for-media-stream",
            "--use-fake-ui-for-media-stream",
            f"--use-file-for-fake-audio-capture={SOUND}",
            "--autoplay-policy=no-user-gesture-required",
        ],
    )
)
