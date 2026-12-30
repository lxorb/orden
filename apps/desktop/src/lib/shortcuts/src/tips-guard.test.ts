import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { describe, expect, test } from 'vitest'

const LIB = join(import.meta.dirname, '../..')
const NATIVE = [
  /\btitle=\{[^}\n]*shortcuts\./,
  /\btitle=\{[^}\n]*\b(?:hint|keyFor)\(/,
  /\buse:tip=\{[^}\n]*shortcuts\./,
  /\.tooltip\(/,
  /setAttribute\(\s*['"]title['"][^)\n]*shortcuts\./,
]
const MARK_TITLES = [/<[\w.:]+(?=[^<>]*\brole="img")[^<>]*\btitle=/, /<svg\b(?=[^<>]*\brole="img")[^<>]*>\s*<title>/]
function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return name === 'node_modules' ? [] : sources(path)
    return /\.(ts|svelte)$/.test(name) && !name.includes('.test.') ? [path] : []
  })
}
test('a mark says its name in the Orden tooltip, never in the browser’s own title', () => {
  expect(MARK_TITLES.map((one) => one.test('<svg role="img" title="Private">\n  <title>Private</title>'))).toEqual([
    true,
    true,
  ])
  const files = sources(LIB).filter((path) => path.endsWith('.svelte'))
  const found = files.filter((path) => MARK_TITLES.some((rule) => rule.test(readFileSync(path, 'utf8'))))
  expect(found.map((path) => relative(LIB, path))).toEqual([])
})
describe('a shortcut on a button', () => {
  test('is shown by the Orden tooltip, never by the browser’s own title', () => {
    const files = sources(LIB)
    expect(files.length).toBeGreaterThan(500)
    const found = files.flatMap((path) =>
      readFileSync(path, 'utf8')
        .split('\n')
        .flatMap((line, at) =>
          NATIVE.some((rule) => rule.test(line)) ? [`${relative(LIB, path)}:${at + 1}: ${line.trim()}`] : [],
        ),
    )
    expect(found).toEqual([])
  })
})
