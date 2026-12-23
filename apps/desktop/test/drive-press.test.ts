import { execFileSync, spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { expect, test } from 'vitest'
import { ROOT } from './files'

const SCRIPTS = join(ROOT, 'scripts')
const PRESS = execFileSync(
  'python3',
  ['-c', 'import sys; sys.path.insert(0, sys.argv[1]); import native_app; print(native_app.PRESS)', SCRIPTS],
  { encoding: 'utf8' },
)
const go = (style = '', inside = 'go', more = '') =>
  `<button class="go" ${more} style="left:10px;top:10px;${style}">${inside}</button>`
const veil = (style: string) => `<div class="veil" style="left:0;top:0;${style}"></div>`
const second = go('left:300px')
const SVG = '<svg width="120" height="40"><rect width="120" height="40"/></svg>'
const scroller = (smooth: string) =>
  `<div style="position:absolute;left:0;top:0;width:200px;height:100px;overflow:auto${smooth}"><div style="height:2000px;position:relative">${go('top:1500px')}</div></div>`
const CASES: [string, string, string?][] = [
  ['covered', go() + veil('width:300px;height:300px')],
  ['left third covered', go() + veil('width:40px;height:300px')],
  ['an svg at its middle', go('', SVG)],
  ['a veil that takes no pointer', go() + veil('width:300px;height:300px;pointer-events:none')],
  ['the first hidden, the second shown', go('visibility:hidden') + second],
  ['the first covered, the second free', go() + veil('width:200px;height:200px') + second],
  ['opacity 0', go('opacity:0')],
  ['display none', go('display:none')],
  ['zero size', go('width:0;height:0;padding:0;border:0', '')],
  ['disabled', go('', 'go', 'disabled')],
  ['in a disabled fieldset', `<fieldset disabled>${go()}</fieldset>`],
  ['under an inert parent', `<div inert>${go()}</div>`],
  ['scrolled out of its box', scroller('')],
  ['scrolled out of a smooth box', scroller(';scroll-behavior:smooth')],
  ['nothing', go().replace('"go"', '"stay"')],
  ['drawn late', go('display:none')],
  ['the only one with the words, disabled', go() + go('left:300px', 'Stop', 'disabled'), 'Stop'],
]
const PAGE = `<!doctype html><style>body{margin:0} button,.veil{position:absolute} button{width:120px;height:40px}</style><body><pre id="out"></pre><script>
const run = (press) => Object.fromEntries(CASES.map(([name, html, words = '']) => {
  const box = document.createElement('div')
  box.innerHTML = html
  document.body.appendChild(box)
  let clicks = 0
  for (const one of box.querySelectorAll('button')) one.addEventListener('click', () => clicks++)
  const said = [press('button.go', words)]
  if (name === 'drawn late') {
    box.querySelector('.go').style.display = ''
    said.push(press('button.go'))
  }
  box.remove()
  return [name, said.map((one) => JSON.stringify(one)).join(' then ') + ' clicks=' + clicks]
}))
document.getElementById('out').textContent = JSON.stringify({ press: run(PRESSED), unhit: run(UNHIT), undisabled: run(UNDISABLED) })
</script>`
function chrome(): string {
  const found = [process.env.CHROME, 'google-chrome', 'chromium'].find(
    (one) => one && spawnSync(one, ['--version']).status === 0,
  )
  if (!found) throw new Error('no Chrome to press in: set CHROME to one')
  return found
}
type Said = Record<string, Record<string, string>>
function pressed(variants: Record<string, string>): Said {
  const folder = mkdtempSync(join(tmpdir(), 'press-'))
  try {
    let page = PAGE.replace('CASES', () => JSON.stringify(CASES))
    for (const [name, code] of Object.entries(variants)) page = page.replace(name, () => code)
    writeFileSync(join(folder, 'index.html'), page)
    const flags = ['--headless', '--no-sandbox', '--disable-gpu', '--window-size=800,600', '--dump-dom']
    const dom = execFileSync(
      chrome(),
      [...flags, `--user-data-dir=${join(folder, 'profile')}`, pathToFileURL(join(folder, 'index.html')).href],
      { encoding: 'utf8', timeout: 25000, stdio: ['ignore', 'pipe', 'ignore'] },
    )
    return JSON.parse(/<pre id="out">([\s\S]*?)<\/pre>/.exec(dom)?.[1] ?? '') as Said
  } finally {
    rmSync(folder, { recursive: true, force: true })
  }
}
const HIT = "return top === one || one.contains(top) ? '' : `its middle shows ${named(top)}`"
const DISABLED = /\n\s*if \(one\.matches\(':disabled[^\n]*/
test('the press, run in Chrome, presses the first one a person could press and says why the first could not', () => {
  const unhit = PRESS.replace(HIT, "return ''")
  const undisabled = PRESS.replace(DISABLED, '')
  expect([unhit, undisabled].map((one) => one === PRESS)).toEqual([false, false])
  const said = pressed({ PRESSED: PRESS, UNHIT: unhit, UNDISABLED: undisabled })
  const cannot = (why: string) => `"the first of the 1 it names cannot be pressed: ${why}" clicks=0`
  expect(said.press).toEqual({
    covered: cannot('its middle shows div.veil'),
    'left third covered': 'true clicks=1',
    'an svg at its middle': 'true clicks=1',
    'a veil that takes no pointer': 'true clicks=1',
    'the first hidden, the second shown': 'true clicks=1',
    'the first covered, the second free': 'true clicks=1',
    'opacity 0': cannot('it is not drawn'),
    'display none': cannot('it is not drawn'),
    'zero size': cannot('it is not drawn'),
    disabled: cannot('it is disabled'),
    'in a disabled fieldset': cannot('it is disabled'),
    'under an inert parent': cannot('it is disabled'),
    'scrolled out of its box': 'true clicks=1',
    'scrolled out of a smooth box': 'true clicks=1',
    nothing: '"nothing on the screen is it" clicks=0',
    'the only one with the words, disabled': cannot('it is disabled'),
    'drawn late': '"the first of the 1 it names cannot be pressed: it is not drawn" then true clicks=1',
  })
  expect([said.unhit?.covered, said.undisabled?.disabled]).toEqual(['true clicks=1', 'true clicks=0'])
})
test('the press waits for what it presses, presses it once and fails plainly when it is not there or does nothing', () => {
  const said = execFileSync(
    'python3',
    [
      '-c',
      `import sys
sys.path.insert(0, sys.argv[1])
import native_app
class App(native_app.App):
    def __init__(self, drawn, done):
        super().__init__(0, "")
        self.drawn, self.done, self.pressed = drawn, done, 0
    def eval(self, code, seconds=None):
        given = self.drawn if code.startswith("return ((what, words)") else self.done
        said = given.pop(0) if len(given) > 1 else given[0]
        self.pressed += said is True and given is self.drawn
        return said
late = App(["nothing on the screen is it", "the first of the 1 it names cannot be pressed: its middle shows div.veil", True], [False, None, True])
native_app.press(late, "button.go", "gone()")
print("pressed", late.pressed)
for drawn, done in ((["the first of the 2 it names cannot be pressed: it is not drawn"], [False]), ([{"error": "the app is gone"}], [None]), ([True], [False]), ([True], [True])):
    app = App(drawn, done)
    try:
        native_app.press(app, "button.go", "gone()", 0.3)
    except SystemExit as error:
        print(app.pressed, error)`,
      SCRIPTS,
    ],
    { encoding: 'utf8' },
  )
  expect(said.trim().split('\n')).toEqual([
    'pressed 1',
    '0 button.go could not be pressed within 0.3 s: the first of the 2 it names cannot be pressed: it is not drawn',
    '0 button.go could not be pressed within 0.3 s: the app is gone',
    '1 button.go was pressed, but what that should do (gone()) did not hold within 0.3 s',
    '0 button.go: what pressing it should do (gone()) holds before it is pressed, so the press would show nothing',
  ])
})
