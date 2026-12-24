import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { ROOT } from './files'

const missing = (...folders: string[]) => {
  const ran = spawnSync('python3', [join(ROOT, 'scripts', 'borrowed-names.py'), ...folders], { encoding: 'utf8' })
  expect(ran.stderr).toBe('')
  return ran.stdout.trim().split('\n').filter(Boolean)
}
const LENT = `import sys
if sys.platform == "win32":
    def press(): pass
class Desk:
    inner = 1
def late():
    global COUNT
    COUNT = 1
`
const BORROWS = `import importlib
from kit import here, gone
import kit as tools
lent = importlib.import_module("the-lent")
lent.press(), lent.Desk, lent.COUNT, lent.__file__, tools.lent.press, lent.sys.platform
lent.SHOWN
lent.inner
tools.lent.TOGGLE
importlib.import_module("the-lent").Hand
importlib.import_module("the-moved")
importlib.util.spec_from_file_location("lent", "the-lent.py")
`
describe('a drive reads from another drive only what that one has (lxorb/orden-issues#2497)', () => {
  test('every name a Python file borrows is at the top level of the file it borrows from', () => {
    const tests = join(ROOT, 'apps', 'desktop', 'test')
    expect(missing(join(ROOT, 'scripts'), join(tests, 'e2e'), join(tests, 'agents'))).toEqual([])
  }, 60_000)
  test('the check finds a name that is gone, a file that is gone and a borrowing it cannot follow', () => {
    const folder = mkdtempSync(join(tmpdir(), 'orden-names-'))
    writeFileSync(join(folder, 'the-lent.py'), LENT)
    writeFileSync(join(folder, 'kit.py'), 'import importlib\nhere = 1\nlent = importlib.import_module("the-lent")\n')
    writeFileSync(join(folder, 'drive.py'), BORROWS)
    const said = missing(folder).map((one) => one.slice(join(folder, 'drive.py:').length))
    rmSync(folder, { recursive: true })
    const borrow = 'borrow a file here with importlib.import_module("its-name")'
    expect(said.sort()).toEqual(
      [
        '2: kit.py has no gone',
        '6: the-lent.py has no SHOWN',
        '7: the-lent.py has no inner',
        '8: the-lent.py has no TOGGLE',
        '9: the-lent.py has no Hand',
        `10: ${borrow}`,
        `11: ${borrow}`,
      ].sort(),
    )
  })
})

const WORKSPACE = join(ROOT, 'apps/desktop/src/lib/workspace/src/workspace.svelte.ts')
const MEMBER = /^ {2}(?:(?:private|protected|readonly|async|static|get|set) )*\*?(\w+)(?=[\s(<:=?!])/gm
const ASKED = /(?<![\w/-]|[^.]\.)(?:(?:window\.)?orden(?:App)?\??\.)?(?:workspace|ws|\{WS\})\??\.([A-Za-z_]\w*)/g
const CALLED = /\b(\w+) = ["'`]?(?:window\.)?orden(?:App)?\.workspace\b(?![?.])/g
const TAKEN = /\{([\w\s,:]+)\}+ = (?:window\.)?orden(?:App)?\.workspace\b(?!\.)/g
function gone(drive: string, members: ReadonlySet<string>): string[] {
  const asked = [...drive.matchAll(ASKED)].map((found) => found[1] ?? '')
  const taken = [...drive.matchAll(TAKEN)].flatMap((found) =>
    (found[1] ?? '').split(',').map((one) => one.replace(/:.*/s, '').trim()),
  )
  const called = [...drive.matchAll(CALLED)].flatMap((found) =>
    /^(?:ws|WS)$/.test(found[1] ?? '') ? [] : [`${found[1]}, not ws`],
  )
  return [...[...asked, ...taken].filter((one) => one && !members.has(one)), ...called]
}
describe('a drive asks the workspace only for what it has', () => {
  const body = /\nclass Workspace \{\n(.*?)\n\}/s.exec(readFileSync(WORKSPACE, 'utf8'))?.[1] ?? ''
  const members = new Set([...body.matchAll(MEMBER)].map((found) => found[1] ?? ''))
  test('every name is a member of the workspace', () => {
    const lost = ['scripts', 'apps/desktop/test/e2e', 'apps/desktop/test/agents'].flatMap((folder) =>
      readdirSync(join(ROOT, folder), { recursive: true, encoding: 'utf8' })
        .filter((name) => /\.(?:py|json)$/.test(name) && !name.includes('node_modules'))
        .flatMap((name) =>
          gone(readFileSync(join(ROOT, folder, name), 'utf8'), members).map((one) => `${name}: ${one}`),
        ),
    )
    expect(lost).toEqual([])
  })
  test('the check finds a name that is gone, however it is asked for', () => {
    const drive = `orden.workspace.front(1); ordenApp?.workspace?.activeTab; ws.setSort(); ws.changeText()
      const { workspace } = window.ordenApp; workspace.activeRoot; workspace.active
      const { bookmarks, follow: one } = window.ordenApp.workspace
      const w = orden.workspace; [...ws.lost]; {WS}.left
      WORK = "window.ordenApp.workspace"`
    expect(gone(drive, members)).toEqual([
      'front',
      'activeTab',
      'setSort',
      'changeText',
      'activeRoot',
      'lost',
      'left',
      'follow',
      'w, not ws',
      'WORK, not ws',
    ])
  })
})
