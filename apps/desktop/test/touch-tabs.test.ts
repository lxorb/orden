import { beforeEach, describe, expect, test, vi } from 'vitest'
import { freshAnswer, memoryStorage } from './disk'
import { withLook } from './look'

const notes = new Map<string, string>()
const text = (value: unknown) => (typeof value === 'string' ? value : '')
vi.mock('../src/lib/pdf/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/pdf/src/api')>()),
  pageSizes: () => Promise.resolve([{ width: 794, height: 1123 }]),
}))
const space = { name: 'space', path: '/space', is_dir: true, modified: 0, created: 0, children: [] }
vi.mock('../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/lib/platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    const path = text(args?.path)
    if (command === 'write_note') {
      notes.set(path, text(args?.content))
      return freshAnswer(args)
    }
    if (command === 'file_stamp') return notes.has(path) || path === '/space/Paper.pdf' ? { modified: 1, len: 1 } : null
    if (command === 'read_note') return notes.get(path) ?? ''
    if (command === 'list_spaces') return [{ name: 'space', path: '/space' }]
    if (command === 'read_tree' && args?.root !== '/space') throw new Error('root is not a directory')
    return command === 'read_tree' ? space : undefined
  }),
}))
vi.stubGlobal('localStorage', memoryStorage())
const { howFor, workspace, acrossStarting } = await import('../src/lib/workspace/src/api')
await (await acrossStarting()).startAcross()
await import('../src/lib/workspace-ports')
const { viewport } = await import('../src/lib/ui-kit/src/viewport.svelte')
const { turnTab } = await (await import('../src/lib/phone/src/api')).tabSwipe()
const holdSpaces = (...spaces: { id: string; name: string; root: string }[]) => workspace.changeSpaces(() => spaces)
const shown = () => workspace.tabs.map((tab) => tab.shown)
const open = async (...names: string[]) => {
  for (const name of names) await workspace.open(`/space/${name}.md`)
}
const tap = (name: string) => workspace.openEntry(`/space/${name}`, { preview: true })
const typed = (words: string) => workspace.active!.note.live.edit([{ from: 0, to: 0, insert: words }])
beforeEach(() => {
  notes.clear()
  for (const name of ['One', 'Two', 'Three']) notes.set(`/space/${name}.md`, `# ${name}`)
  notes.set('/space/Plan.canvas', '{"nodes":[]}')
  holdSpaces({ id: 's', name: 'space', root: '/space' })
  workspace.activeSpaceId = 's'
  workspace.tabs = []
  workspace.previewTabId = null
  workspace.closed.stack = []
  workspace.panes.collapse()
  viewport.device = 'desktop'
})
test('a desktop shows one preview after the other in one tab, keeps what is opened, and can split', async () => {
  for (const name of ['One', 'Two']) await workspace.open(`/space/${name}.md`, { preview: true })
  expect(shown()).toEqual(['Two'])
  await open('Two', 'Three')
  expect(shown()).toEqual(['Two', 'Three'])
  workspace.split('row')
  expect([workspace.panes.count, workspace.tabs.length]).toEqual([2, 3])
})
describe.each(['phone', 'tablet'] as const)('a %s', (device) => {
  beforeEach(() => {
    viewport.device = device
  })
  test('keeps every note, canvas and paper that is opened as a tab, once', async () => {
    await open('One', 'Two', 'One')
    expect([shown(), workspace.active?.shown]).toEqual([['One', 'Two'], 'One'])
    await workspace.openCanvas('/space/Plan.canvas')
    await workspace.openPdf('/space/Paper.pdf')
    expect(shown()).toEqual(['One', 'Two', 'Plan', 'Paper'])
    expect([workspace.active?.kind, workspace.closed.any]).toEqual(['pages', false])
  })
  test('puts what is tapped in the list in the place of the tab shown, saved, unless it is a tab already', async () => {
    await open('One', 'Two')
    workspace.activate(workspace.tabs[0]!.id)
    typed('New words ')
    await tap('Plan.canvas')
    expect([shown(), workspace.active?.kind]).toEqual([['Plan', 'Two'], 'canvas'])
    await vi.waitFor(() => expect(notes.get('/space/One.md')).toBe('New words # One'))
    await tap('Three.md')
    expect([shown(), workspace.previewTabId]).toEqual([['Three', 'Two'], null])
    await tap('One.md')
    expect(workspace.active?.trail).toEqual(['/space/Three.md', '/space/One.md'])
    await tap('Two.md')
    expect([shown(), workspace.active?.shown]).toEqual([['One', 'Two'], 'Two'])
    await workspace.openEntry('/space/Three.md', howFor('front'))
    expect(shown()).toEqual(['One', 'Two', 'Three'])
  })
  test('keeps a draft with words when a note is tapped', async () => {
    workspace.openBlank()
    typed('Words')
    await tap('One.md')
    expect(workspace.tabs).toHaveLength(2)
  })
  test('has one pane, which holds every tab of a session made on a desktop', async () => {
    viewport.device = 'desktop'
    await open('One', 'Two')
    workspace.split('row')
    await open('Three')
    const before = [workspace.tabs.length, workspace.active?.shown]
    viewport.device = device
    workspace.onePane()
    expect(workspace.panes.count).toBe(1)
    expect([workspace.tabs.length, workspace.active?.shown, workspace.closed.any]).toEqual([...before, false])
    expect([workspace.canSplit('row'), workspace.canSplit('column')]).toEqual([false, false])
    expect(workspace.canLand('left', workspace.panes.focusedId, null)).toBe(false)
    workspace.split('row')
    expect([workspace.panes.count, workspace.tabs.length]).toEqual([1, before[0]])
  })
})
test('one sidebar opened on a tablet closes the other', () => {
  viewport.device = 'tablet'
  workspace.right = ['outline', 'links']
  workspace.showPanel('tree')
  workspace.showPanel('outline')
  expect([workspace.panel, workspace.rightPanel]).toEqual([null, 'outline'])
  workspace.toggleSidebar()
  expect([workspace.panel, workspace.rightPanel]).toEqual(['tree', null])
  workspace.toggleSidebar('right')
  expect(workspace.panel).toBeNull()
  workspace.closeRight()
})
test.each<[string, () => unknown]>([
  ['put away by the plus', () => workspace.openBlank()],
  ['left by opening another note', () => open('One')],
  ['left by turning to another tab', () => turnTab(90, 0)],
  ['left for the list', () => workspace.showPanel('tree')],
])('a draft with words on a phone, %s, is written down and stays a tab', async (_what, leave) => {
  viewport.device = 'phone'
  await open('One')
  workspace.openBlank()
  typed('Shopping list\nmilk and eggs')
  await leave()
  await vi.waitFor(() => expect(notes.get('/space/Shopping list.md')).toBe('Shopping list\nmilk and eggs'))
  expect(workspace.tabs.map((tab) => tab.path)).toContain('/space/Shopping list.md')
  expect(workspace.closed.any).toBe(false)
})
test('a draft shown on a phone, or left on a desktop, is not written', async () => {
  const before = notes.size
  workspace.openBlank()
  typed('Desk words')
  workspace.openBlank()
  viewport.device = 'phone'
  workspace.activate(workspace.tabs[0]!.id)
  typed('Phone ')
  await new Promise((done) => setTimeout(done, 50))
  expect([notes.size, workspace.tabs.map((tab) => tab.path)]).toEqual([before, [null, null]])
})
test('on a phone, what is open already comes out from under the list when it is asked for again', async () => {
  viewport.device = 'phone'
  const { openTodos } = await (await import('../src/lib/views/src/api')).baseOpening()
  const ways: (() => unknown)[] = [() => openTodos(), () => tap('One.md'), () => workspace.openGraph()]
  for (const ask of ways) {
    await ask()
    const at = workspace.activeTabId
    workspace.showPanel('tree')
    await ask()
    expect([workspace.panel, workspace.activeTabId]).toEqual([null, at])
  }
})
test('a swipe across the bar walks the tabs, and stops at either end', async () => {
  viewport.device = 'phone'
  await open('One', 'Two', 'Three')
  const turns = [90, 90, 90, -90].map((by) => [turnTab(by, 0), workspace.active?.shown])
  expect(turns).toEqual([
    [true, 'Two'],
    [true, 'One'],
    [false, 'One'],
    [true, 'Two'],
  ])
  expect(shown()).toEqual(['One', 'Two', 'Three'])
})
