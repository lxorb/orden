import '../../no-workspace-ports'
import { hash32 } from '@orden/sync-core'
import { beforeEach, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', () => machine())
const { asidesBack } = await (await import('./api')).asides()
const ROOT = '/space'
const ID = 'c81e728d-9d4c-4f6b-a1b2-3c4d5e6f7a8b'
const note = (id: string) => ({ id, version: 1, hash: `h-${id}` })
const left = (paths: Record<string, string>) => ({
  spaceId: 's1',
  root: ROOT,
  cursor: 1,
  shared: false,
  notes: Object.fromEntries(Object.entries(paths).map(([path, id]) => [path, note(id)])),
})
const holds = (files: Record<string, string>) => {
  for (const [path, words] of Object.entries(files)) disk.files.set(`${ROOT}/${path}`, words)
}
const shown = () => Object.fromEntries([...disk.files].map(([path, words]) => [path.slice(ROOT.length + 1), words]))
beforeEach(() => disk.reset())
test.each([`.nib-moving-${ID}-A b-c.md`, `.orden-moving-${hash32(ID).toString(36)}-A b-c.md`])(
  'a note left waiting aside as %s has its own name again',
  async (aside) => {
    holds({ [`folder/${aside}`]: 'mine\n' })
    const { notes } = await asidesBack(ROOT, left({ [`folder/${aside}`]: ID }))
    expect([shown(), notes]).toEqual([{ 'folder/A b-c.md': 'mine\n' }, { 'folder/A b-c.md': note(ID) }])
  },
)
test('and stands beside another file that has its name by now', async () => {
  const aside = `.nib-moving-${ID}-A.md`
  holds({ [aside]: 'mine\n', 'A.md': 'other\n' })
  const { notes } = await asidesBack(ROOT, left({ [aside]: ID, 'A.md': 'n2' }))
  expect(shown()).toEqual({ 'A.md': 'other\n', 'A 2.md': 'mine\n' })
  expect(notes).toEqual({ 'A.md': note('n2'), 'A 2.md': note(ID) })
})
test('a rename cut short after the file moved is known by the place the file is at', async () => {
  holds({ 'New.md': 'mine\n' })
  const moving = { id: ID, from: 'Old.md', to: 'New.md' }
  expect((await asidesBack(ROOT, { ...left({ 'Old.md': ID }), moving })).notes).toEqual({ 'New.md': note(ID) })
  holds({ 'Old.md': 'mine\n' })
  expect((await asidesBack(ROOT, { ...left({ 'Old.md': ID }), moving })).notes).toEqual({ 'Old.md': note(ID) })
})
