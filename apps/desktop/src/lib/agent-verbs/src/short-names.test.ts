import { expect, test, vi } from 'vitest'

const app = { __TAURI_INTERNALS__: {}, __TAURI_OS_PLUGIN_INTERNALS__: { platform: 'windows' } }
vi.stubGlobal('window', Object.assign(new EventTarget(), app))
const { judged } = await import('../../reader-verbs/src/api')
const placeAt = (root: string) => ({ space: { id: 'work', name: 'Work', root }, open: true })
test('an agent names a note in full, never by the short name Windows also opens it by', () => {
  const folder = placeAt('/spaces/Work')
  expect(() => judged(folder, 'PRIVAT~1/Diary.md')).toThrow(/short name/)
  expect(() => judged(folder, 'THERAP~1.MD')).toThrow(/short name/)
  expect(() => judged(folder, 'Private::$INDEX_ALLOCATION/Diary.md')).toThrow(/colon/)
  expect(judged(folder, 'Private Journal/Diary.md')).toBe('Private Journal/Diary.md')
})
test('and by any name it has in a space Orden keeps, where no name has a second', () => {
  const kept = placeAt('/spaces/.orden/Work/Work')
  for (const said of ['PRIVAT~1/Diary.md', 'Talk: part 2.md']) expect(judged(kept, said)).toBe(said)
})
