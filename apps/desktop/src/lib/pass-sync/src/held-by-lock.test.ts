import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'

const LIB = fileURLToPath(new URL('../..', import.meta.url))
const PASS = ['pass-sync', 'pass-ui', 'pass-links'].map((one) => join(LIB, one, 'src'))
const SHOWS =
  /\b(?:prompt\.(?:ask|confirm|confirmTicking|choose|chooseTicking|find)|menu\.show|layer)\(|<\w*Sheet source=/g
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sources(path)
    return /\.(?:svelte|ts)$/.test(name) && !name.endsWith('.test.ts') ? [path] : []
  })
}
describe('what Pass shows over the window', () => {
  test('says that it is of Pass, so a lock hides it', () => {
    const loose: string[] = []
    for (const path of PASS.flatMap(sources)) {
      const text = readFileSync(path, 'utf8')
      for (const found of text.matchAll(SHOWS)) {
        if (/^\s*(?:'pass'|"pass"|\{ source: [^}]*'pass')/.test(text.slice(found.index + found[0].length))) continue
        const line = text.slice(0, found.index).split('\n').length
        loose.push(`${relative(LIB, path).replace(/\\/g, '/')}:${line}`)
      }
    }
    expect(loose).toEqual([])
  })
})
