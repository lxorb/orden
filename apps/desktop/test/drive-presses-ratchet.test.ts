import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'
import { presses } from '../../../scripts/ratchets/drive-presses'

test('no drive presses by its own means more often than its baseline', async () => {
  expect(explain('drive-presses', await held('drive-presses'))).toBe('')
})
test('the count sees the three ways drives pressed before', () => {
  const before = [
    `app.eval("document.querySelector('button.orden-glyph.overview')?.click(); return true")`,
    `"const one = [...document.querySelectorAll(%s)].find((one) => one.offsetParent !== null); one?.click(); return !!one"`,
    'app.eval("HTMLElement.prototype.click.call(one)")',
    `screen.dispatchEvent(new MouseEvent('contextmenu', { clientX: 40, button: 2, bubbles: true }))`,
    `one.dispatchEvent(new PointerEvent('pointerenter', { pointerType: 'mouse' }))`,
    'one.dispatchEvent(new window.MouseEvent("click"))',
    'one.dispatchEvent(new Event("click", {bubbles: true}))',
    'page.call("Input.dispatchMouseEvent", {"type": "mousePressed"})',
    'posted(Quartz.CGEventCreateMouseEvent(None, kind, (x, y), Quartz.kCGMouseButtonLeft))',
    'user32.mouse_event(LEFTDOWN, 0, 0, 0, 0)',
    'one.u.mi = MOUSEINPUT(dx=0, dy=0, mouseData=0, dwFlags=flag, time=0, dwExtraInfo=0)',
    'mi = _MOUSEINPUT(dx=0)',
    'user32.PostMessageW(h, WM_LBUTTONDOWN, 1, at)',
    'xtest.fake_input(self.d, self.X.ButtonPress if press else self.X.ButtonRelease, number)',
    'xdo("click", "1")',
    'subprocess.run(["xdotool", "mousedown" if press else "mouseup", str(number)], check=False)',
    'run([XDOTOOL, "click", "1"])',
    `PAGE = "<html><script>"\napp.eval("document.querySelector('b').click()")\nTAIL = "</script></html>"`,
  ]
  expect(before.map(presses)).toEqual(before.map(() => 1))
})
test('a test page clicking in its own script, a key sent, a class and a word in a message are not counted', () => {
  const unseen = [
    `"<a id=next href=other.html>next</a><script>"\n" addEventListener('load', () => document.getElementById('next').click())</script>"`,
    'xtest.fake_input(display, X.KeyPress, code)',
    'class MOUSEINPUT(ctypes.Structure):',
    'say(f"right click at {at}")',
  ]
  expect(unseen.map(presses)).toEqual(unseen.map(() => 0))
})
