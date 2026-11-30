import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const BASE = readFileSync(join(ROOT, 'packages/themes/src/base.css'), 'utf8')
const SWITCH = readFileSync(join(ROOT, 'apps/desktop/src/lib/ui-controls/src/Switch.svelte'), 'utf8')
function svelteFiles(): string[] {
  const listed = execFileSync('git', ['ls-files', '-c', '-o', '--exclude-standard', '-z', '--', '*.svelte'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  return listed.split('\0').filter((path) => path.startsWith('apps/desktop/src/'))
}
test('a settings row that holds a switch never lights up as a whole under the pointer (lxorb/orden-issues#1939)', () => {
  const lit = /([^{}]*)\{\s*background: var\(--row-lit, none\);/u.exec(BASE)?.[1] ?? ''
  expect(lit).toContain('.orden-setting.pressable')
  expect(lit).toMatch(/:not\([^{]*:has\(\.orden-switch\)\s*\)\s*$/u)
  expect(SWITCH).toMatch(/<span\s+class="orden-switch"/u)
})
test('every switch a settings row holds is the one the row light leaves alone (lxorb/orden-issues#1939)', () => {
  const files = svelteFiles()
  const strays = files.filter((path) => {
    const text = readFileSync(join(ROOT, path), 'utf8')
    const rowSwitch = /class="orden-setting[^"]*"[^>]*role="switch"|role="switch"[^>]*class="orden-setting/u.test(text)
    return rowSwitch && !text.includes('class="orden-switch"')
  })
  expect(files.length).toBeGreaterThan(100)
  expect(strays).toEqual([])
})
