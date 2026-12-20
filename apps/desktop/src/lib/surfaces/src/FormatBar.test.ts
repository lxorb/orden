import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test } from 'vitest'

const style = (readFileSync(join(import.meta.dirname, 'FormatBar.svelte'), 'utf8').split('<style>')[1] ?? '').replace(
  /\/\*[\s\S]*?\*\//g,
  '',
)
const rule = (selector: string) => {
  const found = [...style.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find((one) => one[1]?.trim() === selector)
  return Object.fromEntries(
    (found?.[2] ?? '')
      .split(';')
      .map((one) => one.split(':').map((part) => part.trim()))
      .filter((pair) => pair.length === 2 && pair[0]),
  ) as Record<string, string>
}
describe('the phone bar (#2581, #2286)', () => {
  test('gives every button a whole touch target and never shrinks one', () => {
    const button = rule('.docked button')
    expect(button['min-width']).toBe('var(--touch-target)')
    expect(button.height).toBe('var(--touch-target)')
    expect(button.flex).toMatch(/^\d+ 0 var\(--touch-target\)$/)
    expect(button.width ?? '').not.toMatch(/\d+px/)
  })
  test('scrolls across where a narrow screen cannot hold them all', () => {
    const row = rule('.row')
    expect(row['overflow-x']).toBe('auto')
    expect(row['flex-wrap'] ?? 'nowrap').toBe('nowrap')
    expect(rule('.docked .row').gap).toBe('0')
  })
})
