import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { code, walk } from './files'

const SOURCE = fileURLToPath(new URL('../src/lib/', import.meta.url))
const using = (pattern: RegExp) =>
  walk(SOURCE, code)
    .filter((path) => pattern.test(readFileSync(path, 'utf8')))
    .map((path) => relative(SOURCE, path).replace(/\\/g, '/'))
    .sort()
describe('the words of a note written by anything but its own editor', () => {
  test('go through the one edit that passes a shut protected note by', () => {
    expect(using(/import \{[^}]*\bwrite(InTurn|Taking)\b[^}]*\} from '|\.saveNow\(/)).toEqual([
      'file-writes/src/api.ts',
      'link-index/src/links.svelte.ts',
      'link-index/src/retarget.ts',
      'scratchpad/src/pad.ts',
      'web-tab/src/keep.ts',
      'workspace/src/copying.ts',
      'workspace/src/note-text.ts',
      'workspace/src/undoing.ts',
      'workspace/src/workspace.svelte.ts',
      'workspace/src/write-at.ts',
    ])
  })
  test('and a shortcut kept or a copy relinked leaves a shut protected note alone', () => {
    for (const path of ['web-tab/src/keep.ts', 'workspace/src/copying.ts']) {
      expect(readFileSync(`${SOURCE}${path}`, 'utf8'), path).toContain('protection.locked(')
    }
  })
  test('and only a change made for every note alike may go through its lock', () => {
    expect(using(/throughLocks: true/)).toEqual(['workspace/src/own-keys-moved.ts', 'workspace/src/setext.ts'])
  })
})
