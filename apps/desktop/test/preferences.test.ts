import { expect, onTestFinished, test, vi } from 'vitest'
import type { Pane } from '../src/lib/settings/src/preferences'
import { memoryStorage } from './disk'

vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
const { preferences } = await import('../src/lib/settings/src/preferences')
const { search } = await import('../src/lib/settings/src/settings-search')
const { theme } = await import('../src/lib/theme/src/theme.svelte')
await (await import('@orden/contracts')).registered()

const fieldsOf = (panes: Pane[]) => panes.flatMap((one) => one.groups.flatMap((group) => group.fields))
const named = (panes: Pane[], label: string) => fieldsOf(panes).find((one) => one.label === label)

test('a hint is one plain sentence, all a tooltip has room for, that says more than the name', () => {
  const said = fieldsOf(preferences()).filter((one) => one.hint)
  expect(said.length).toBeGreaterThan(10)
  const wrong = said.filter(({ hint = '', label }) => {
    const sentence = hint.replace(/\d\.\d?/g, '')
    return !/^[^.]*\.$/.test(sentence) || hint.length >= 110 || hint.toLowerCase() === label.toLowerCase()
  })
  expect(wrong.map((one) => one.label)).toEqual([])
})
test('the last note type left on cannot be turned off, and the pane is found by the new tab', () => {
  const kinds = fieldsOf(preferences().filter((one) => one.id === 'kinds')).filter((one) => one.kind === 'switch')
  const last = kinds.at(-1)
  expect(kinds.length).toBeGreaterThan(2)
  onTestFinished(() => kinds.forEach((one) => one.set(true)))
  for (const one of kinds.slice(0, -1)) one.set(false)
  expect([last?.get(), last?.locked?.()]).toEqual([true, true])
  kinds[0]?.set(true)
  expect(last?.locked?.()).toBe(false)
  for (const query of ['Ctrl+T', 'new tab'])
    expect(search(query, preferences(), []).some((hit) => hit.kind === 'field' && hit.pane.id === 'kinds')).toBe(true)
})
test('the modes a theme cannot show are disabled, and the one it can is in force', () => {
  const mode = () => {
    const found = named(preferences(), 'Mode')
    return found?.kind === 'segmented' ? [found.get(), found.options.map((one) => one.disabled)] : null
  }
  expect(mode()).toEqual(['system', [false, false, false]])
  const style = { setProperty: () => undefined, removeProperty: () => undefined }
  const none = () => null
  vi.stubGlobal('document', { documentElement: { dataset: {}, style }, querySelector: none, getElementById: none })
  onTestFinished(() => {
    theme.select('default')
    Reflect.deleteProperty(globalThis, 'document')
  })
  theme.files = [{ id: 'file:warm-paper', name: 'Warm Paper', variants: ['light'], css: '' }]
  theme.select('file:warm-paper')
  expect(mode()).toEqual(['light', [true, true, false]])
})
test('the release channel is offered only where Orden can install a version, the web version only on the web', async () => {
  const shown = (panes: Pane[]) => ['Release channel', 'Web version'].map((label) => named(panes, label)?.initial)
  expect(shown(preferences())).toEqual([undefined, 'stable'])
  vi.resetModules()
  vi.doMock('../src/lib/platform/src/tauri', async (original) => ({
    ...(await original<typeof import('../src/lib/platform/src/tauri')>()),
    isDesktop: true,
    isNative: true,
  }))
  onTestFinished(() => void vi.resetModules())
  expect(shown((await import('../src/lib/settings/src/preferences')).preferences())).toEqual(['stable', undefined])
})
