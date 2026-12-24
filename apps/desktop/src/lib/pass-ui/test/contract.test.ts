import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'
import { code, walk } from '../../../../test/files'
const HERE = join(import.meta.dirname, '..')
const SRC = join(HERE, 'src')
describe('the module stands on its own', () => {
  test('nothing under src stores a secret in the browser', () => {
    const storing = walk(SRC, code).filter((file) =>
      /\b(?:localStorage|sessionStorage|indexedDB)\b/.test(readFileSync(file, 'utf8')),
    )
    expect(storing.map((file) => relative(SRC, file))).toEqual([])
  })
})
