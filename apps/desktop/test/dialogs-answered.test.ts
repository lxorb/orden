import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { code, walk } from './files'

const SOURCE = join(fileURLToPath(new URL('..', import.meta.url)), 'src')
const IMPORTS = /^import\b[^;]*?\bfrom\s+'[^']+'/gm
const PASSED = /\banswer\??: DialogAnswer(?: \| undefined)?(?=\s*[,)])/g
const MADE_HERE = /\bconst answer: DialogAnswer = /g
const ITS_SHAPE = /\(\s*\w+\s*:\s*boolean\s*\)\s*=>\s*Promise<\s*string\s*\|\s*null\s*>/
const AHEAD = /\b(?:dialogAnswer|answerNextDialog)\b/
function heldElsewhere(text: string): boolean {
  const rest = text.replace(IMPORTS, '').replace(PASSED, '').replace(MADE_HERE, '')
  return /\bDialogAnswer\b/.test(rest) || ITS_SHAPE.test(rest) || AHEAD.test(rest)
}
describe('a file dialog', () => {
  test('is answered only by an answer passed as a parameter or made in the call that hands it on, never one kept between calls', () => {
    const kept = walk(SOURCE, code)
      .filter((path) => heldElsewhere(readFileSync(path, 'utf8')))
      .map((path) => relative(SOURCE, path))
    expect(kept).toEqual([])
  })
})
