import { flushSync, mount, tick, unmount } from 'svelte'
import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { machine } from '../machine'
import { settle } from './settle'

vi.mock('../../src/lib/platform/src/api', () => machine())
vi.mock('../../src/lib/windows/src/api', () => ({
  hearHere: () => Promise.resolve(() => undefined),
  hearPresses: () => Promise.resolve(),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ onFocusChanged: () => Promise.resolve(() => undefined) }),
}))
Element.prototype.scrollIntoView = () => undefined
Object.defineProperty(HTMLElement.prototype, 'isContentEditable', {
  configurable: true,
  get(this: HTMLElement) {
    return this.closest('[contenteditable="true"]') !== null
  },
})
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { cycleTab, essentials, tabCycle, workspace } = await import('../../src/lib/workspace/src/api')
const { offeredHere, runEntry, SHORTCUTS, shortcuts } = await import('../../src/lib/shortcuts/src/api')
const { EXPERIMENTAL_WORD, hiddenKinds, KINDS_KEY, PASS_WORD, TIME_WORD } = await import('../../src/lib/gates/src/api')
const { tabNumbers } = await import('../../src/lib/tab-strip/src/api')
const { baseOpening } = await import('../../src/lib/views/src/api')
const { viewport } = await import('../../src/lib/ui-kit/src/api')
const { PaneTree } = await import('../../src/lib/pane-tree/src/api')
await import('../../src/lib/features')
await import('../../src/lib/workspace-ports')
localStorage.setItem(KINDS_KEY, JSON.stringify([EXPERIMENTAL_WORD, PASS_WORD, TIME_WORD]))
hiddenKinds.restore()
workspace.restored = true
const context = { palette: () => undefined, fullscreen: () => undefined }
const front = () => ({ pane: workspace.panes.focusedId, tab: workspace.activeTabId })
const moved: string[] = []
let tabs: string[]
function open(...names: string[]) {
  for (const name of names) workspace.openBlank(name, name)
  tabs = workspace.tabs.map((one) => one.id)
}
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.closeRight()
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.panes.used = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  open('One', 'Two', 'Three')
})
test('a bookmark is ready to open once its letter is heard', async () => {
  await tabNumbers()
  expect(essentials.here).toBe(true)
})
test('the key after Ctrl+Tab is typed into the note it brought', async () => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const target = document.body.appendChild(document.createElement('div'))
  const shown = mount(PaneTree, { target, props: { frame: workspace.panes.frame } })
  onTestFinished(async () => {
    await unmount(shown)
    target.remove()
  })
  await vi.waitFor(() => {
    flushSync()
    target.querySelector<HTMLElement>('.cm-content')?.focus()
    expect(document.activeElement?.textContent).toBe('Three')
  })
  const key = { key: 'Tab', code: 'Tab', ctrlKey: true, bubbles: true, cancelable: true }
  shortcuts.handle(new KeyboardEvent('keydown', key), context)
  await tick()
  expect(document.activeElement?.textContent).toBe('One')
})
const mayAskFirst = ['app.close', 'app.close-all', 'pane.move-tab', 'app.random-note', 'time.start']
const commands = SHORTCUTS.filter((one) => one.scope === 'app' && offeredHere(one)).map((one) => one.id)
test.each(commands.filter((id) => !mayAskFirst.includes(id)))(
  '%s puts an open tab or pane in front at once',
  async (id) => {
    workspace.split('row')
    for (const kind of ['pass', 'time', 'settings'] as const) workspace.openUnsaved(kind, '')
    await baseOpening().then((one) => one.openTodos())
    workspace.openGraph()
    workspace.openUnsaved('note', '').path = '/app/Scratchpad.md'
    open('Four')
    workspace.activate(tabs[1] ?? '')
    const before = front()
    runEntry(id, context)
    const then = front()
    if (then.pane !== before.pane || then.tab !== before.tab) moved.push(id)
    await settle()
    if (tabs.includes(front().tab ?? '')) expect(front()).toEqual(then)
  },
)
test('the commands that turn to another tab or pane did so here', () => {
  const turning = [
    ...['app.next-note', 'app.previous-note', 'app.note-1', 'pane.focus-next', 'pane.focus-right'],
    ...['app.tasks', 'app.pass', 'app.graph', 'app.settings', 'app.scratchpad', 'time.tab'],
  ]
  expect(turning.filter((id) => !moved.includes(id))).toEqual([])
})
test('Ctrl+Tab goes along the strip and round its end', () => {
  const at = () => tabs.indexOf(workspace.activeTabId ?? '')
  cycleTab(1)
  expect(at()).toBe(0)
  cycleTab(-1)
  cycleTab(-1)
  expect(at()).toBe(1)
})
test('Ctrl+Tab comes back to the tabs when none is in front', () => {
  workspace.panes.used = []
  workspace.panes.focused.activeTabId = null
  cycleTab(1)
  expect(workspace.activeTabId).toBe(tabs[0])
  workspace.panes.used = []
  workspace.panes.focused.activeTabId = null
  cycleTab(-1)
  expect(workspace.activeTabId).toBe(tabs[2])
})
test('by use, one step without Ctrl held is done at once', () => {
  tabCycle.setByUse(true)
  onTestFinished(() => tabCycle.setByUse(false))
  const [one = '', two = '', three = ''] = tabs
  for (const id of [one, two, three]) workspace.activate(id)
  cycleTab(1, true)
  expect(workspace.panes.used).toEqual([two, three, one])
  cycleTab(1, true)
  expect(workspace.activeTabId).toBe(three)
})
test('by use, Ctrl+Tab walks on while Ctrl stays down and remembers where it was let go', () => {
  tabCycle.setByUse(true)
  onTestFinished(() => tabCycle.setByUse(false))
  const [one = '', two = '', three = ''] = tabs
  for (const id of [one, two, three]) workspace.activate(id)
  const ctrl = (type: string, ctrlKey: boolean) =>
    document.body.dispatchEvent(new KeyboardEvent(type, { key: 'Control', ctrlKey, bubbles: true }))
  ctrl('keydown', true)
  cycleTab(1, true)
  expect(workspace.activeTabId).toBe(two)
  cycleTab(1, true)
  expect(workspace.activeTabId).toBe(one)
  ctrl('keyup', false)
  expect(workspace.panes.used).toEqual([one, three, two])
  cycleTab(1, true)
  expect(workspace.activeTabId).toBe(three)
})
