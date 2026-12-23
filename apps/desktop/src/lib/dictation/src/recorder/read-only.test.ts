import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const readOnly = vi.hoisted(() => new Set<string>())
const editor = vi.hoisted(() => ({ readOnly: false }))
vi.mock('../../../sharing/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../sharing/src/sharing.svelte')>()),
  canWriteAt: (path: string) => ![...readOnly].some((root) => path === root || path.startsWith(`${root}/`)),
}))
vi.mock('./container', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./container')>()),
  canRecordHere: () => true,
}))
vi.mock('../../../panes/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../panes/src/api')>()),
  views: { of: () => ({ state: { readOnly: editor.readOnly, field: () => null } }) },
}))
const { workspace } = await import('../../../workspace/src/api')
const { canRecord } = await import('./commands')
const { noteToRecordInto } = await import('./note')
const THEIRS = '/theirs'
const MINE = '/mine'
type View = Parameters<typeof canRecord>[0]
const view = (locked: boolean) => ({ state: { readOnly: locked } }) as unknown as View
function inFront(root: string, path: string | null) {
  vi.spyOn(workspace, 'activeSpace', 'get').mockReturnValue({ id: root, name: root, root })
  const tab = path && { kind: 'note', path, note: { path }, paneId: 'p' }
  vi.spyOn(workspace, 'active', 'get').mockReturnValue(tab as unknown as typeof workspace.active)
  workspace.tabs = (tab ? [tab] : []) as unknown as typeof workspace.tabs
  vi.spyOn(workspace, 'showing').mockImplementation(() => workspace.tabs[0] ?? null)
}
beforeEach(() => {
  readOnly.clear()
  readOnly.add(THEIRS)
  editor.readOnly = false
})
afterEach(() => {
  vi.restoreAllMocks()
  workspace.tabs = []
})
describe('Record', () => {
  test.each([
    [MINE, 'a.md', false, true],
    [THEIRS, 'a.md', true, false],
    [THEIRS, 'a.md', undefined, false],
    [MINE, 'a.md', true, false],
    [THEIRS, null, undefined, false],
  ])('in %s over %s, Read-only %s, is offered: %s', (root, note, locked, offered) => {
    inFront(root, note && `${root}/${note}`)
    expect(canRecord(locked === undefined ? undefined : view(locked))).toBe(offered)
  })
})
describe('the note a recording goes into', () => {
  test('is none in a space shared to be read, and none is made there', async () => {
    const create = vi.spyOn(workspace, 'createNote').mockResolvedValue(undefined)
    inFront(THEIRS, null)
    expect(await noteToRecordInto()).toBeNull()
    expect(create).not.toHaveBeenCalled()
  })
  test('is not a note there either, nor one in Read-only mode', async () => {
    inFront(THEIRS, `${THEIRS}/a.md`)
    expect(await noteToRecordInto()).toBeNull()
    inFront(MINE, `${MINE}/a.md`)
    editor.readOnly = true
    expect(await noteToRecordInto()).toBeNull()
  })
  test('is a new one over a file that is not Markdown', async () => {
    inFront(MINE, `${MINE}/data.json`)
    const create = vi.spyOn(workspace, 'createNote').mockImplementation(() => {
      inFront(MINE, `${MINE}/Recording.md`)
      return Promise.resolve(undefined)
    })
    expect((await noteToRecordInto())?.path).toBe(`${MINE}/Recording.md`)
    expect(create).toHaveBeenCalledOnce()
  })
})
