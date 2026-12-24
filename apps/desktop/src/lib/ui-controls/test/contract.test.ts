import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'
import { percent, tidyPath } from '../src/api'
import { putsAway } from '../src/sheet-pull'

const SRC = join(import.meta.dirname, '../src')
describe('a fraction', () => {
  test('is written as a whole percentage', () => {
    expect(percent(0.456)).toBe('46%')
  })
})
describe('a sheet pulled down', () => {
  test('goes away on a flick or past a quarter of its height, never on a twitch', () => {
    expect(putsAway(5, 800, 2)).toBe(false)
    expect(putsAway(30, 800, 0.9)).toBe(true)
    expect(putsAway(119, 800, 0)).toBe(false)
    expect(putsAway(120, 800, 0)).toBe(true)
    expect(putsAway(60, 200, 0)).toBe(true)
  })
})
describe('picked paths', () => {
  test('are tidied to forward slashes with nothing in front', () => {
    expect(tidyPath('.\\Notes\\a.md')).toBe('Notes/a.md')
    expect(tidyPath('//a/b')).toBe('a/b')
  })
})
describe('a scrim', () => {
  test('is clear or has the box over it marked, so a page under it is never cut whole', () => {
    const unmarked = readdirSync(SRC)
      .filter((name) => name.endsWith('.svelte'))
      .flatMap((name) => {
        const text = readFileSync(join(SRC, name), 'utf8')
        return [...text.matchAll(/class="orden-scrim([^"]*)"[\s\S]*?<\/div>/g)]
          .filter((found) => !(found[1] ?? '').includes('is-clear'))
          .filter((found) => {
            const after = text.slice(found.index + found[0].length)
            const box = after.slice(0, after.indexOf('>', after.indexOf('<div')) + 1)
            return !/orden-screen|orden-layer|data-covers/.test(box)
          })
          .map(() => name)
      })
    expect(unmarked).toEqual([])
  })
})
