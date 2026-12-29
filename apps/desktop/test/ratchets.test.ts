import { readdirSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { explain, held } from '../../../scripts/ratchet'
import { presses } from '../../../scripts/ratchets/drive-presses'
import { cuts } from '../../../scripts/ratchets/path-cuts'
import { silenced } from '../../../scripts/ratchets/silenced'
import { ticks } from '../../../scripts/ratchets/tick-waits'
import { pinned, unpinned } from '../../../scripts/ratchets/unpinned-fetches'
import { ROOT } from './files'

const RATCHETS = readdirSync(join(ROOT, 'scripts/ratchets')).map((name) => name.replace('.ts', ''))
test.each(RATCHETS)('no file has more of what %s counts than its baseline', async (name) => {
  expect(explain(name, await held(name))).toBe('')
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
test('an empty return in a Rust test or a macro is counted in each form it has, and no other return', () => {
  const counted = (name: string, line: string) =>
    silenced(`mod tests {\n    ${name}\n    fn one() {\n        ${line}\n    }\n}\n`, 'a.rs')
  const empty = [
    'return;',
    'let Some(it) = found() else { return };',
    'Err(_) => return,',
    'Err(_) => { return }',
    'if none() { return; }',
  ]
  expect(empty.map((line) => counted('#[test]', line))).toEqual(empty.map(() => 1))
  expect(counted('macro_rules! needs {', 'return;')).toBe(1)
  expect(counted('#[test]', 'return Some(1);') + counted('#[inline]', 'return;')).toBe(0)
})
const TICK = ['await', 'Promise.resolve()'].join(' ')
test('a run of awaited ticks, with only comments between, and a for, while or do loop of them are counted', () => {
  const at = (written: string) => written.replaceAll('TICK', TICK)
  expect(ticks(at('TICK\n  TICK;\n'))).toBe(1)
  expect(ticks(at('TICK\n// more\nTICK'))).toBe(1)
  expect(ticks(at('await Promise.resolve(1)\nawait void 0'))).toBe(1)
  expect(ticks(at('for (let turn = 0; turn < count(); turn++) TICK'))).toBe(1)
  expect(ticks(at('while (!seen(one)) {\n  await null\n}'))).toBe(1)
  expect(ticks(at('do {\n  TICK\n} while (!done)'))).toBe(1)
})
test('a path put together from what is left behind a number of characters is counted, and one from its names is not', () => {
  const counted = [
    'const to = `${now.path}${one.local_path.slice(was.path.length)}`',
    'const now = (path: string) => `${to}${path.slice(from.length)}`',
    'const path = to + entry.path.slice(from.length)',
  ]
  expect(counted.map(cuts)).toEqual([1, 1, 1])
  expect(cuts('const to = rerooted(path, from, now)\nconst said = lead + line.slice(mark.length)')).toBe(0)
})
test('one tick, a wait on a state and ticks in a string are not', () => {
  expect(ticks(`${TICK}\nexpect(one).toBe(1)\nawait settle()`)).toBe(0)
  expect(ticks('await vi.waitFor(() => expect(one).toBe(1))')).toBe(0)
  expect(ticks(`const said = '${TICK} ${TICK}'`)).toBe(0)
})
test('a fetch is counted unless a commit, a version or the checksum table pins it', () => {
  const sums = pinned()
  const HASH = '3e280d1b2270fecfcb2c2c823b490c782ecf1277'
  const RAW = 'curl -o q.sh https://raw.githubusercontent.com/o/r'
  const CLONE = 'git clone https://github.com/o/r.git src'
  for (const [moving, pin] of [
    [`${RAW}/refs/heads/main/q.sh`, `${RAW}/${HASH}/q.sh`],
    ['curl -o t https://github.com/o/r/releases/latest/download/t', [...sums].join('\n')],
    ['      - uses: actions/checkout@v4', `      - uses: actions/checkout@${HASH}`],
    ['pip install foo==1.0 bar', 'pip install -r requirements.txt pillow==12.0.0 --quiet'],
    ['choco install ffmpeg -y', 'choco install ffmpeg --version 7.1.1 -y'],
    [CLONE, `${CLONE} && git -C src checkout ${HASH}`],
    ['curl -L https://github.com/o/r/archive/HEAD.tar.gz | tar xz', '      - uses: ./.github/actions/desktop-setup'],
    ['npx --yes some-tool run', 'exec npx --yes "@tauri-apps/cli@$pin" "$@"'],
    ['npm i -g some-tool', 'npm install --global some-tool@1.2.3'],
    ['cargo install some-tool', 'cargo install some-tool --version 1.2.3 --locked'],
  ] as const) {
    expect(unpinned(moving, sums), moving).toBe(1)
    expect(unpinned(pin, sums), pin).toBe(0)
  }
})
