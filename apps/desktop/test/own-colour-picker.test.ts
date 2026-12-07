import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { ROOT } from './files'

const SYSTEM_PICKER = /type=["']color["']|\.type\s*=\s*["']color["']|EyeDropper/
test('no part of the app opens the system colour picker; colours are picked with ColourPicker', () => {
  const files = execFileSync('git', ['ls-files', 'apps/desktop/src', 'apps/desktop-electron', 'packages'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((path) => /\.(ts|svelte|html)$/.test(path) && !path.endsWith('adrift.ts'))
  const found = files.filter((path) => SYSTEM_PICKER.test(readFileSync(join(ROOT, path), 'utf8')))
  expect(found).toEqual([])
})
