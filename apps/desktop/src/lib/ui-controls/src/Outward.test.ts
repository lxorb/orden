import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, test } from 'vitest'
import { render } from 'svelte/server'
import Outward from './Outward.svelte'

const LIB = fileURLToPath(new URL('../../', import.meta.url))
const sources = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((one) =>
    one.isDirectory() ? sources(join(dir, one.name)) : one.name.endsWith('.svelte') ? [join(dir, one.name)] : [],
  )
const components = sources(LIB).map((path) => ({
  path: path.slice(LIB.length),
  text: readFileSync(path, { encoding: 'utf8' }),
}))
describe('the arrow', () => {
  const body = render(Outward).body
  test('is the shared mark, glued to the word before it', () => {
    expect(body).toContain('orden-mark')
    expect(body).toContain('⁠<svg')
  })
  test('points along the line', () => {
    expect(body).toContain('d="M6 3h7v7M13 3L5 11"')
  })
  test('is a drawing a screen reader passes over: the link says where it goes', () => {
    expect(body).toContain('aria-hidden="true"')
  })
})
describe('every link that leaves the app', () => {
  test('carries the one arrow, not a drawing or a character of its own', () => {
    for (const one of components) {
      if (one.path === 'ui-controls/src/Outward.svelte') continue
      expect(one.text, one.path).not.toContain('M6 3h7v7M13 3L5 11')
      expect(one.text, one.path).not.toMatch(/↗/)
    }
    expect(components.filter((one) => one.text.includes('<Outward />')).length).toBeGreaterThan(2)
  })
  test('writes it straight after the last word: a space there would widen the gap', () => {
    for (const one of components) {
      expect(one.text, one.path).not.toMatch(/\s<Outward\b/)
    }
  })
})
