import { mount, tick, unmount } from 'svelte'
import { providePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { Disk } from '../disk'
import { settle } from './settle'

const disk = new Disk()
providePort('backend.web', {
  invoke: async <T>(command: string, args?: Record<string, unknown>) => (await disk.invoke(command, args)) as T,
})
const placed: unknown[] = []
vi.mock('@orden/editor', async (real) => {
  const editor = await real<typeof import('@orden/editor')>()
  return { ...editor, createEditor: vi.fn(editor.createEditor) }
})
vi.mock('../../src/lib/ui-kit/src/api', async (real) => ({
  ...(await real<object>()),
  scrollbar: () => ({ destroy: () => undefined }),
}))
vi.mock('../../src/lib/views/src/api', async (real) => ({
  ...(await real<object>()),
  baseMounting: () =>
    Promise.resolve({
      basesOf: () => ({
        draw: (_places: unknown, _text: string, from: unknown) => placed.push(from),
        stop: () => undefined,
      }),
    }),
}))
const { workspace } = await import('../../src/lib/workspace/src/api')
const { links } = await import('../../src/lib/link-index/src/api')
const { account } = await import('../../src/lib/accounts/src/api')
const { sharedWithYou } = await import('../../src/lib/sharing/src/api')
const { default: Reading } = await (await import('../../src/lib/reading/src/api')).loadReading()
const { default: Canvas } = await (await import('../../src/lib/canvas/src/api')).loadCanvas()
const { PaneTree } = await import('../../src/lib/pane-tree/src/api')
const { createEditor } = await import('@orden/editor')
void (await import('../../src/lib/launch/src/api')).startup.shown()
await import('../../src/lib/workspace-ports')
account.token = 'guest-session'
account.heardGuest({ id: 'g1', name: 'Windows wren' })
const [WORK, HOME] = ['/spaces/Work', '/spaces/Home']
const SAID = '[[Plan]]\n\n![[Plan]]\n\n```base\nviews: []\n```\n'
const asked = vi.spyOn(sharedWithYou, 'follow').mockResolvedValue()
let shown: ReturnType<typeof mount> | null = null
beforeEach(async () => {
  disk.reset()
  disk.files.set(`${WORK}/Plan.md`, '# My own plan\n')
  disk.files.set(`${HOME}/Day.md`, SAID)
  workspace.changeSpaces(() => [
    { id: 'work', name: 'Work', root: WORK },
    { id: 'home', name: 'Home', root: HOME },
  ])
  workspace.activeSpaceId = 'work'
  await links.build(WORK)
  await workspace.loadTree()
  workspace.openShared({ id: 'theirs', name: 'Day', path: '/Day.md' }, SAID)
})
afterEach(async () => {
  if (shown) await unmount(shown)
  shown = null
  placed.length = 0
  asked.mockClear()
})
async function read() {
  const target = document.body.appendChild(document.createElement('div'))
  shown = mount(Reading, { target, props: { tab: workspace.active!, focused: true } })
  await tick()
  await vi.waitFor(() => expect(placed).toHaveLength(1))
  return target.querySelector('article')!
}
test('a note shared with me draws nothing of my own space', async () => {
  expect((await read()).textContent).not.toContain('My own plan')
})
test('a link in a note shared with me is asked of its owner, and opens nothing of my own', async () => {
  const link = (await read()).querySelector('a.wikilink')
  link?.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
  await workspace.writesSettled()
  expect(workspace.active?.note.shared).toBe('theirs')
  expect(asked).toHaveBeenCalledWith('theirs', 'Plan', expect.anything())
})
test('the editor of a note shared with me offers no note of my own, and asks the owner for a link', async () => {
  const target = document.body.appendChild(document.createElement('div'))
  shown = mount(PaneTree, { target, props: { frame: workspace.panes.frame } })
  await vi.waitFor(() => expect(createEditor).toHaveBeenCalled())
  const { notes, openNote } = vi.mocked(createEditor).mock.lastCall![0]
  expect(notes?.notes).toEqual([])
  openNote?.({ path: null, target: 'Plan', heading: null, block: null, page: null })
  await workspace.writesSettled()
  expect(asked).toHaveBeenCalledWith('theirs', 'Plan', expect.anything())
  expect(workspace.active?.note.shared).toBe('theirs')
})
test('a canvas shared with me draws nothing of my own space', async () => {
  const at = { x: 0, y: 0, width: 300, height: 200 }
  const card = { ...at, id: 'a', type: 'text', text: 'Their words\n\n![[Plan]]' }
  const file = { ...at, id: 'b', type: 'file', file: 'Plan.md', y: 300 }
  workspace.openShared({ id: 'board', name: 'Board', path: '/Board.canvas' }, JSON.stringify({ nodes: [card, file] }))
  const target = document.body.appendChild(document.createElement('div'))
  shown = mount(Canvas, { target, props: { tab: workspace.active!, focused: true } })
  await vi.waitFor(() => expect(target.textContent).toContain('Their words'))
  await settle()
  expect(target.textContent).not.toContain('My own plan')
})
test('a base in a note is read from where that note is', async () => {
  await workspace.open(`${HOME}/Day.md`)
  await read()
  expect(placed).toEqual([`${HOME}/Day.md`])
})
