import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const ROOT = fileURLToPath(new URL('../../..', import.meta.url))
const TAKEN_ON_ENTER = /on(?:mouse|pointer)enter=\{\(\) => \((?:cursor|active|lit|hovered|at) =/u
function walkedLists(): string[] {
  const listed = execFileSync('git', ['ls-files', '-c', '-o', '--exclude-standard', '-z', '--', '*.svelte'], {
    cwd: ROOT,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
  })
  return listed
    .split('\0')
    .filter((path) => path.startsWith('apps/desktop/src/') || path.startsWith('packages/'))
    .filter((path) => readFileSync(join(ROOT, path), 'utf8').includes('ArrowDown'))
}
test('a list walked by keys moves its cursor to a row only when the pointer moves, never when a row slides under a pointer at rest', () => {
  const found = walkedLists().flatMap((path) =>
    readFileSync(join(ROOT, path), 'utf8')
      .split('\n')
      .flatMap((line, at) => (TAKEN_ON_ENTER.test(line) ? [`${path}:${at + 1}`] : [])),
  )
  expect(walkedLists().length).toBeGreaterThan(5)
  expect(found).toEqual([])
})
