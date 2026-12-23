import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, test, vi } from 'vitest'

vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
}))
const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const { places } = await import('./places')
const PANEL = readFileSync(join(import.meta.dirname, 'SettingsPanel.svelte'), 'utf8')
const snippet = (name: string) => {
  const start = PANEL.indexOf(`{#snippet ${name}()}`)
  return start < 0 ? '' : PANEL.slice(start, PANEL.indexOf('{/snippet}', start))
}
const named = (source: string) => [...source.matchAll(/<span class="name">([^<{]+)<\/span>/g)].map((hit) => hit[1])
describe('the Theme group in Appearance', () => {
  test('is found by Settings search, and each link lands on a row that carries its name', () => {
    const rows = named(snippet('themeTools'))
    const linked = places()
      .filter((one) => one.section === 'appearance')
      .map((one) => one.label)
    expect(linked).toContain('Themes')
    for (const label of linked) expect(rows).toContain(label)
  })
})
test('every field of a theme not worn reads as its starting value on a fresh profile', async () => {
  await import('../../theme-ports')
  const fields = await (await import('./appearance-pane')).themeDeclarations()
  expect(fields.filter((one) => one.kind === 'switch' && one.initial === true).length).toBeGreaterThan(0)
  for (const one of fields) {
    if (!('initial' in one) || one.initial === undefined) continue
    expect([one.key, one.get()]).toEqual([one.key, one.initial])
  }
})
