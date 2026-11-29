import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import lucideLock from 'lucide/dist/esm/icons/lock.mjs'
import { LOCK_MARK } from '../src/lib/sharing/src/protect/entries'
import { code, walk } from './files'

const SOURCE = fileURLToPath(new URL('../src/lib/', import.meta.url))
const files = walk(SOURCE, code)
  .filter((path) => !path.endsWith('.test.ts'))
  .map((path) => ({ at: relative(SOURCE, path).replace(/\\/g, '/'), text: readFileSync(path, 'utf8') }))
const PENS = /lucide\/dist\/esm\/icons\/(?:pen|pencil|square-pen|pen-line|pencil-line)[^'"]*\.mjs/
describe('a lock, wherever Orden draws one', () => {
  test('is the one lock drawing, the same as the lock the icon set draws', () => {
    expect(LOCK_MARK).toEqual(lucideLock)
  })
  test('is never drawn by a module of its own', () => {
    const own = files
      .filter(
        (one) =>
          /\bconst [A-Z_]*LOCK[A-Z_]* = '[Mm]\s*[\d.-]/.test(one.text) || one.text.includes('icons/lock-keyhole'),
      )
      .map((one) => one.at)
    expect(own).toEqual([])
  })
  test('is how a locked or archived page shows itself, and never a pen', () => {
    const showing = files.filter((one) => one.text.includes("page-lock/src/api'") || one.at.startsWith('page-lock/'))
    expect(showing.length).toBeGreaterThan(0)
    for (const one of showing) {
      expect(PENS.test(one.text), one.at).toBe(false)
      expect(one.text.includes('icons/lock.mjs'), one.at).toBe(false)
    }
    const drawn = showing.filter((one) => one.at.endsWith('.svelte') && /['">](?:Unlock|Locked)['"<]/.test(one.text))
    expect(drawn.map((one) => one.at)).toEqual(
      expect.arrayContaining(['page-lock/src/Unlocking.svelte', 'web-tab/src/WebBar.svelte']),
    )
    for (const one of drawn) expect(one.text, one.at).toMatch(/\bLOCK_MARK\b|UNARCHIVE_MARK/)
  })
})
