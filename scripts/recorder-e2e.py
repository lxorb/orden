from __future__ import annotations
import argparse
import pathlib
import sys
from native_app import Driven, pictured, run, waited

SHOTS = pathlib.Path("target/recorder-e2e/shots")
HAS_INPUT = """
return await navigator.mediaDevices.enumerateDevices().then((all) => ({
  inputs: all.filter((one) => one.kind === 'audioinput').length,
  secure: isSecureContext,
  origin: location.origin,
}))
"""
OPENS = """
const began = Date.now()
try {
  const stream = await Promise.race([
    navigator.mediaDevices.getUserMedia({ audio: true }),
    new Promise((_ok, no) => setTimeout(() => no(new Error('never answered')), 25000)),
  ])
  const tracks = stream.getAudioTracks().map((one) => one.label || 'an input')
  for (const track of stream.getTracks()) track.stop()
  return { ms: Date.now() - began, tracks }
} catch (error) {
  return { ms: Date.now() - began, refused: String(error && error.message ? error.message : error) }
}
"""
PILL = "const one = document.querySelector('.recording')?.textContent.trim(); return one && !/0:0[0-3]/.test(one) ? one : null"
EMBED = "const text = orden.workspace.active?.doc ?? ''; return text.includes('![[recording-') ? text : null"
def record(app: Driven) -> None:
    said = app.answer("", 60, "commands.run", {"id": "record"})
    if not said.get("ok"):
        raise SystemExit(f"the Record command would not run: {said}")
def walk(app: Driven, args: argparse.Namespace) -> None:
    app.env["ORDEN_TRACE_STARTUP"] = "1"
    app.start()
    listed = app.eval(HAS_INPUT, 60)
    print(f"the page says {listed}", flush=True)
    opened = app.eval(OPENS, 60)
    trace = app.log()[0].parent / "startup-trace.log"
    if trace.exists():
        print("\n".join(one for one in trace.read_text(encoding="utf-8", errors="replace").splitlines() if "microphone" in one), flush=True)
    if not isinstance(opened, dict) or "ms" not in opened:
        raise SystemExit(f"the window said nothing about the microphone: {opened!r}")
    print(f"asked for the microphone: {opened}", flush=True)
    if "refused" in opened:
        if opened["ms"] > 24000:
            app.wrong.append(f"the microphone request never settled: {opened}")
        if isinstance(listed, dict) and listed.get("inputs"):
            app.wrong.append(f"the microphone was refused although the machine has one: {listed}")
        pictured(app.pid, SHOTS / "01-refused.png")
        return
    if opened["ms"] > 20000:
        app.wrong.append(f"opening the microphone took {opened['ms']} ms")
    root = pathlib.Path(app.space("Recordings"))
    note = app.eval("await orden.workspace.createNote(orden.workspace.activeSpace.root); return orden.workspace.active?.path ?? null", 30)
    print(f"recording into {note!r}", flush=True)
    record(app)
    if not isinstance(pill := app.until(PILL, 20), str):
        app.wrong.append("nothing is recording, or its clock never moved: " + str(app.eval("return document.querySelector('.recording')?.textContent ?? 'no pill'")))
    print(f"the pill says {pill!r}", flush=True)
    pictured(app.pid, SHOTS / "02-recording.png")
    record(app)
    if not isinstance(app.until(EMBED, 30), str):
        app.wrong.append("the note holds no embed, so nothing was written")
    pictured(app.pid, SHOTS / "03-written.png")
    sounds = waited(lambda: sorted(root.rglob("recording-*.*")) or None, 20)
    if not sounds:
        raise SystemExit(f"no recording was written under {root}")
    for one in sounds:
        size = one.stat().st_size
        print(f"{one.name} is {size} bytes", flush=True)
        if size < 2000:
            app.wrong.append(f"{one.name} is {size} bytes, which is a header and no sound")
        if one.suffix not in {".weba", ".m4a"}:
            app.wrong.append(f"{one.name} is not a sound file")
if __name__ == "__main__":
    if sys.platform != "win32":
        raise SystemExit("this drive drives a Windows build")
    run(walk)
