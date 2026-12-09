import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT } from './files'

const FOLDERS = [join(ROOT, 'scripts'), join(ROOT, 'apps', 'desktop', 'test', 'e2e')]
const MEASURED = ['essential-gap.py', 'tab-close.py', 'tab-scroll.py', 'tabs-hints.py']
const TAB = /\.pick(?![\w-])|data-tab(?![\w-])|data-box(?![\w-])|\.tab(?![\w-])/
const SAME =
  /(?:locator|querySelector(?:All)?)\([^)]*?(?:\.pick|data-tab|data-box|\.tab)(?![\w-])[^)]*\)[^\n;]*?(?:getBoundingClientRect|bounding_box\()/
function tabBoxes(text: string): number[] {
  const lines = text.split('\n')
  return lines.flatMap((line, at) => {
    const found = TAB.exec(line)
    if (!found) return []
    const after = line.slice(found.index)
    const names = [
      ...[...line.matchAll(/(?:const|let)\s+(\w+)\s*=/g)].map((one) => one[1]),
      ...[...after.matchAll(/\((\w+)\)\s*=>/g)].map((one) => one[1]),
    ]
    const read = (one: string) =>
      names.some((name) => new RegExp(`\\b${name}\\??\\.(?:getBoundingClientRect|bounding_box)\\(`).test(one))
    return SAME.test(line) || lines.slice(at, at + 3).some(read) ? [at + 1] : []
  })
}
const drives = FOLDERS.flatMap((folder) =>
  readdirSync(folder)
    .filter((name) => name.endsWith('.py') && name !== 'tab_press.py')
    .map((name) => ({ name, text: readFileSync(join(folder, name), 'utf8') })),
)
describe('a drive presses a tab only through scripts/tab_press.py', () => {
  test('no drive reads where a tab is to press it itself', () => {
    const own = drives
      .filter(({ name }) => !MEASURED.includes(name))
      .flatMap(({ name, text }) => tabBoxes(text).map((line) => `${name}:${line}`))
    expect(own).toEqual([])
  })
  test('the check sees the ways drives found a tab middle before', () => {
    const before = [
      'const tab = document.querySelector(`.pick[data-tab="${ID}"]`)\nif (!tab) return null\nconst r = tab.getBoundingClientRect()',
      '"const b = document.querySelector(\'.pick[data-tab=\\"%s\\"]\')?.getBoundingClientRect();"',
      '"[...document.querySelectorAll(\'.tab .pick[data-tab]\')].map((one) => {"\n" const r = one.getBoundingClientRect();"',
      'tab = page.locator(".tab", has_text="Loose").first.bounding_box()',
      'grip = page.locator(f\'[data-tab="{tab}"]\').bounding_box()',
    ]
    expect(before.map((one) => tabBoxes(one).length)).toEqual([1, 1, 1, 1, 1])
  })
  test('the measuring drives still read tab boxes, so their exception is not stale', () => {
    const measured = drives.filter(({ name, text }) => MEASURED.includes(name) && tabBoxes(text).length > 0)
    expect(measured.map(({ name }) => name).sort()).toEqual([...MEASURED].sort())
  })
  test('the shared press fails fast and says what covers the tab', () => {
    const said = execFileSync(
      'python3',
      [
        '-c',
        `import sys, time
sys.path.insert(0, sys.argv[1])
import tab_press
clear = lambda code: {"x": 10, "y": 20, "hit": True, "moved": False}
print(tab_press.tab_at(clear, "x"))
started = time.monotonic()
try:
    tab_press.tab_at(lambda code: {"x": 10, "y": 20, "hit": False, "at": "div.drag", "tab": "div.tab.away", "moved": True}, "x", "One", 0.3)
except tab_press.Unpressable as error:
    print(round(time.monotonic() - started), error)
try:
    tab_press.tab_at(lambda code: {"missing": True}, "x", "Two", 0)
except tab_press.Unpressable as error:
    print(error)`,
        join(ROOT, 'scripts'),
      ],
      { encoding: 'utf8' },
    )
    expect(said.trim().split('\n')).toEqual([
      '(10, 20)',
      '0 the tab One cannot be pressed: its middle (10, 20) shows div.drag, the tab is div.tab.away',
      "the tab Two is not on the strip: {'missing': True}",
    ])
  })
})
