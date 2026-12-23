import { expect, test, vi } from 'vitest'
import { memoryStorage } from './disk'

const writeNow = vi.fn(() => Promise.resolve())
const note = { path: null as string | null, shared: null, kind: 'note' }
vi.mock('../src/lib/workspace/src/api', () => ({
  workspace: { writeNow, fileOps: { follow: () => () => undefined }, active: { id: 'tab', note } },
}))
const askPlace = vi.fn()
vi.mock('../src/lib/save-place/src/ask', () => ({ askPlace }))
vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' })
vi.stubGlobal('localStorage', memoryStorage())
const { shortcuts } = await import('../src/lib/shortcuts/src/shortcuts.svelte')

test.each([
  ['writes a note with a file now', '/s/a.md', 'note', {}, 'written'],
  ['asks where a note with no file goes', null, 'note', {}, 'asked'],
  ['asks where a web tab nobody kept goes', null, 'web', {}, 'asked'],
  ['does nothing with Shift', '/s/a.md', 'note', { shiftKey: true }, null],
  ['does nothing where the press was answered already', '/s/a.md', 'note', { defaultPrevented: true }, null],
])('Ctrl+S %s', async (_name, path, kind, how, does) => {
  Object.assign(note, { path, kind })
  writeNow.mockClear()
  askPlace.mockClear()
  const preventDefault = vi.fn()
  const event = { key: 's', code: 'KeyS', ctrlKey: true, metaKey: false, shiftKey: false, altKey: false }
  const press = { ...event, defaultPrevented: false, preventDefault, ...how } as unknown as KeyboardEvent
  expect(shortcuts.writeKey(press)).toBe(does !== null)
  expect(preventDefault).toHaveBeenCalledTimes(does ? 1 : 0)
  await vi.waitFor(() => expect(askPlace.mock.calls).toEqual(does === 'asked' ? [['tab']] : []))
  expect(writeNow).toHaveBeenCalledTimes(does === 'written' ? 1 : 0)
})
