import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const LIB = join(import.meta.dirname, '..', 'src', 'lib')
const read = (path: string) => readFileSync(join(LIB, path), 'utf8')
const WHOLE = "from '@orden/editor'"
describe('what the chat apps carry of the editor (lxorb/orden-issues#2012)', () => {
  test('the message view takes only the editor’s light parts, never the whole editor', () => {
    for (const path of [
      'chat-kit/src/markdown-view.svelte.ts',
      'highlight/src/highlight.ts',
      'fences/src/before-render.ts',
      'fences/src/diagrams.ts',
    ]) {
      expect(read(path).includes(WHOLE), path).toBe(false)
    }
  })
  test('the composer loads the editor once a chat is open, so the chat draws first', () => {
    const composer = read('chats-client/src/view/Composer.svelte')
    expect(composer).toContain("import('@orden/editor')")
    expect(composer.split('\n').filter((line) => line.includes(WHOLE) && !line.includes('import type'))).toEqual([])
  })
})
