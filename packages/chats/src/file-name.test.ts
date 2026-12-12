import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { fileNameOf } from './file-name'

const ROOT = join(import.meta.dirname, '../../..')
const PLACES = ['apps/desktop/src', 'apps/desktop/test', 'packages', 'services']
function sources(): string[] {
  return PLACES.flatMap((place) =>
    readdirSync(join(ROOT, place), { recursive: true, encoding: 'utf8' })
      .map((path) => join(place, path).split('\\').join('/'))
      .filter((path) => /\.(ts|svelte)$/.test(path) && !path.includes('node_modules')),
  )
}
describe('a chat file name (lxorb/orden-issues#2210)', () => {
  it.each([
    ['../x', 'x'],
    ['a/b.pdf', 'b.pdf'],
    ['C:\\x', 'x'],
    ['a\\..\\b', 'b'],
    ['evil\u202Etxt.exe', 'eviltxt.exe'],
    ['bell\u0007.txt', 'bell.txt'],
    ['', 'File'],
    ['.', 'File'],
    ['..', 'File'],
    ['a/..', 'File'],
    ['/', 'File'],
    ['\\', 'File'],
    ['\u202E', 'File'],
    [`${'d/'.repeat(120)}x.pdf`, 'x.pdf'],
    ['ملف\u200Cنص.txt', 'ملف\u200Cنص.txt'],
    ['.env', '.env'],
    [' a. ', ' a. '],
    ['CON', 'CON'],
    ['.. ', 'File'],
    ['...', 'File'],
    ['. .', 'File'],
    ['a\u2028b\u2029.txt', 'ab.txt'],
    ['a:b.txt', 'a:b.txt'],
  ])('%j is named %j', (given, named) => {
    expect(fileNameOf(given)).toBe(named)
    expect(fileNameOf(fileNameOf(given))).toBe(named)
  })
  it('is made only by fileNameOf: no code outside file-name.ts says a name is one, and no code that is not a test says a file is', () => {
    const said = sources().filter((path) => {
      if (/packages\/chats\/src\/file-name(\.test)?\.ts$/.test(path)) return false
      const text = readFileSync(join(ROOT, path), 'utf8')
      const tested = path.endsWith('.test.ts') || path.includes('/test/')
      const named = /\bas\s+(?:unknown\s+as\s+)?FileName\b|<FileName>/.test(text)
      return named || (!tested && /\bas\s+(?:unknown\s+as\s+)?FileRef\b/.test(text))
    })
    expect(said).toEqual([])
  })
  it('is cleaned by code whose own text holds no hidden or control character', () => {
    const text = readFileSync(join(import.meta.dirname, 'file-name.ts'), 'utf8')
    expect(text.match(/\p{Cf}|\p{Zl}|\p{Zp}|(?!\n)\p{Cc}/gu)).toBeNull()
  })
})
