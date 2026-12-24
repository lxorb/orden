import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import type { EditorView } from '@orden/editor'
import { beforeEach, describe, expect, test, vi } from 'vitest'
vi.stubGlobal('localStorage', memoryStorage())
const readOnly = new SpaceRoles()

const { workspace } = await import('../../workspace/src/api')
const { prompt } = await import('../../ui-kit/src/api')
const { composerCommands } = await import('./composer-commands')
const note = (name: string) => ({ path: `/space/${name}`, name })
const editor = (locked: boolean, rest = 'some words') =>
  ({
    state: {
      readOnly: locked,
      selection: { main: { empty: false, head: 0, from: 0, to: 4 } },
      doc: { sliceString: () => rest },
    },
  }) as unknown as EditorView
function open(path: string) {
  vi.spyOn(workspace, 'active', 'get').mockReturnValue({ path, note: { path, shared: null } } as never)
}
const offered = (view: EditorView | undefined = editor(false)) =>
  composerCommands(view).flatMap((one) => (one.disabled ? [] : [one.id]))
beforeEach(() => {
  readOnly.clear()
  workspace.changeSpaces(() => [
    { id: 's', name: 'space', root: '/space' },
    { id: 'o', name: 'other', root: '/other' },
  ])
  workspace.activeSpaceId = 's'
  vi.spyOn(workspace, 'notes', 'get').mockReturnValue([note('a.md'), note('b.md'), note('Team.chat')] as never)
  open('/space/a.md')
})
const CARVES = ['split-at-caret', 'extract-selection']
describe('merging and carving', () => {
  test('are offered for a note of the open space, merging also with no editor on it', () => {
    expect(offered()).toEqual(['merge-into', ...CARVES])
    expect(composerCommands()[0]?.disabled).toBe(false)
  })
  test('carve beside a note of another space, which is merged into nothing here', () => {
    open('/other/a.md')
    expect(offered()).toEqual(CARVES)
  })
  test.each(['Lecture.pages', 'Board.canvas', 'Site.url', 'Books.base', 'custom.css', 'notes.txt'])(
    'are not offered for %s, which is no markdown note',
    (name) => {
      open(`/space/${name}`)
      expect(offered()).toEqual([])
    },
  )
  test('are not offered where nothing may be typed', () => {
    expect(offered(editor(true))).toEqual([])
    readOnly.add('/space')
    expect(offered()).toEqual([])
  })
  test('split only where words follow the caret', () => {
    expect(offered(editor(false, ' \n'))).toEqual(['merge-into', 'extract-selection'])
  })
})
test('a note merges into another markdown note, and never into a chat', async () => {
  const find = vi.spyOn(prompt, 'find').mockResolvedValue('/space/b.md')
  const merged = vi.spyOn(workspace, 'mergeInto').mockResolvedValue(undefined)
  composerCommands()[0]?.run()
  await vi.waitFor(() => expect(merged).toHaveBeenCalledWith('/space/a.md', '/space/b.md'))
  expect(find.mock.calls[0]?.[0].options.map((one) => one.id)).toEqual(['/space/b.md'])
  vi.spyOn(workspace, 'notes', 'get').mockReturnValue([note('a.md'), note('Team.chat')] as never)
  expect(offered()).toEqual(CARVES)
})
