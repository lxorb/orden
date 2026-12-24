import type { EditorView } from '@orden/editor'
import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { beforeEach, expect, test, vi } from 'vitest'
vi.stubGlobal('localStorage', memoryStorage())
const readOnly = new SpaceRoles()

const { links } = await import('../../link-index/src/api')
const { workspace } = await import('../../workspace/src/api')
const { appCommands } = await import('./api')
const { EXPERIMENTAL_WORD, BASES_WORD, hiddenKinds } = await import('../../gates/src/api')
hiddenKinds.change(() => [EXPERIMENTAL_WORD, BASES_WORD])
vi.spyOn(links, 'websiteNotes', 'get').mockReturnValue(true)
vi.spyOn(workspace, 'canRenameFromTab').mockReturnValue(true)
workspace.changeSpaces(() => [
  { id: 'theirs', name: 'Theirs', root: '/Theirs' },
  { id: 'mine', name: 'Mine', root: '/Mine' },
])
workspace.activeSpaceId = 'theirs'
function open(path: string) {
  const tab = { id: 'plan', kind: 'note', path, doc: '', name: 'Plan.md', note: { path, kind: 'note', text: '' } }
  vi.spyOn(workspace, 'active', 'get').mockReturnValue(tab as never)
}
const row = (id: string, view?: EditorView) => appCommands(view).find((one) => one.id === id)
const offered = (id: string, view?: EditorView) => row(id, view)?.disabled === false
beforeEach(() => {
  readOnly.clear()
  open('/Theirs/Plan.md')
})
test.each([
  ...['new-unique', 'new-canvas', 'new-pages', 'new-database', 'new-from-template'],
  ...['convert-syntax', 'convert-website-notes', 'rename'],
])('%s is offered in a space that may be written in, and not in one shared to be read', (id) => {
  expect(offered(id)).toBe(true)
  readOnly.add('/Theirs')
  expect(offered(id)).toBe(false)
})
test('a note shared to be read has no row that moves it', () => {
  expect(row('move-note')).toBeDefined()
  readOnly.add('/Theirs')
  expect(row('move-note')).toBeUndefined()
})
test('Rename promises no key, since that one only works on a focused tab', () => {
  expect(row('rename')?.hint).toBeFalsy()
})
test('tidying up is offered for a note that can be typed in, and not for another file', () => {
  const view = (locked: boolean) => ({ state: { readOnly: locked } }) as EditorView
  expect([offered('reformat', view(false)), offered('reformat', view(true)), offered('reformat')]).toEqual([
    true,
    false,
    false,
  ])
  open('/Theirs/custom.css')
  expect(offered('reformat', view(false))).toBe(false)
})
