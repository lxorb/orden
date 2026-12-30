import { flushSync, mount, unmount } from 'svelte'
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
Element.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { cycleTab, essentials, focusEditor, tabCycle, workspace } = await import('../../src/lib/workspace/src/api')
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
const front = () => ({ space: workspace.activeSpaceId, pane: workspace.panes.focusedId, tab: workspace.activeTabId })
const moved: string[] = []
let tabs: string[]
function open(...names: string[]) {
  for (const name of names) workspace.openBlank(name, name)
  tabs = workspace.sets.tabsOf(workspace.sets.on).map((one) => one.id)
}
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.closeRight()
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.panes.used = []
  workspace.changeSpaces(() => [
    { id: 's', name: 'Space', root: '/space' },
    { id: 'away', name: 'Away', root: '/away' },
  ])
  workspace.activeSpaceId = 'away'
  workspace.openBlank('There', 'There')
  workspace.activeSpaceId = 's'
  workspace.panes.used = []
  open('One', 'Two', 'Three')
})
test('a bookmark is ready to open once its letter is heard', async () => {
  await tabNumbers()
  expect(essentials.here).toBe(true)
})
function drawn() {
  const target = document.body.appendChild(document.createElement('div'))
  const shown = mount(PaneTree, {
    target,
    props: {
      get frame() {
        return workspace.panes.frame
      },
    },
  })
  onTestFinished(async () => {
    await unmount(shown)
    target.remove()
  })
  return target
}
const caretLine = () => getSelection()?.anchorNode?.parentElement?.closest('.cm-line')?.textContent
const nextTask = () =>
  new Promise<void>((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => {
      port1.close()
      done()
    }
    port2.postMessage(null)
  })
test.each([
  { keys: 'Ctrl+Tab', pressed: { key: 'Tab', code: 'Tab' }, brought: 'One' },
  { keys: 'Ctrl+Shift+.', pressed: { key: '>', code: 'Period', shiftKey: true }, brought: 'There' },
])('the key after $keys is typed into the note it brought', async ({ pressed, brought }) => {
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const target = drawn()
  await vi.waitFor(() => {
    flushSync()
    target.querySelector<HTMLElement>('.cm-content')?.focus()
    expect(document.activeElement?.textContent).toContain('Three')
  })
  shortcuts.handle(
    new KeyboardEvent('keydown', { ...pressed, ctrlKey: true, bubbles: true, cancelable: true }),
    context,
  )
  await nextTask()
  expect(document.activeElement?.className).toContain('cm-content')
  expect(caretLine()).toBe(brought)
})
test('the note given the keyboard has its caret with it, so the next key has a place', async () => {
  const target = drawn()
  const note = await vi.waitFor(() => {
    flushSync()
    const found = target.querySelector<HTMLElement>('.cm-content')
    if (!found) throw new Error('no editor yet')
    return found
  })
  note.blur()
  getSelection()?.removeAllRanges()
  focusEditor()
  expect(document.activeElement).toBe(note)
  expect(caretLine()).toBe('Three')
})
const mayAskFirst = ['app.close', 'app.close-all', 'pane.move-tab', 'app.random-note', 'time.start']
const commands = SHORTCUTS.filter((one) => one.scope === 'app' && offeredHere(one)).map((one) => one.id)
test.each(commands.filter((id) => !mayAskFirst.includes(id)))(
  '%s puts an open tab, pane or space in front at once',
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
    if (Object.entries(before).some(([part, was]) => then[part as keyof typeof then] !== was)) moved.push(id)
    await settle()
    if (tabs.includes(front().tab ?? '')) expect(front()).toEqual(then)
  },
)
test('the commands that turn to another tab, pane or space did so here', () => {
  const turning = [
    ...['app.next-note', 'app.previous-note', 'app.note-1', 'pane.focus-next', 'pane.focus-right'],
    ...['app.tasks', 'app.pass', 'app.graph', 'app.settings', 'app.scratchpad', 'time.tab'],
    ...['space.next', 'space.previous'],
  ]
  expect(turning.filter((id) => !moved.includes(id))).toEqual([])
})
test('a space whose tabs are still being read is on screen at once, and says so', async () => {
  workspace.activeSpaceId = 'away'
  const draft = workspace.layout()
  workspace.activeSpaceId = 's'
  workspace.tabs = workspace.sets.tabsOf('s')
  workspace.sets.forget('away')
  workspace.sets.drafted = { away: draft }
  const target = drawn()
  const before = front()
  const says = () => {
    flushSync()
    return target.querySelector('.coming')?.textContent
  }
  runEntry('space.next', context)
  expect(front()).toMatchObject({ space: 'away', tab: null })
  expect(says()).toBe('Loading…')
  runEntry('space.next', context)
  expect(front()).toEqual(before)
  await settle()
  expect(front()).toEqual(before)
  expect(workspace.sets.tabsOf('away').map((one) => one.doc)).toEqual(['There'])
  runEntry('space.next', context)
  expect(says()).toBeUndefined()
  expect(workspace.active?.doc).toBe('There')
})
test.each([true, false])('a page that had the keyboard has it again with its space, and only then: %s', async (had) => {
  const takes = vi.spyOn(workspace.sets, 'takes').mockReturnValue()
  const inPage = (on: boolean) => document.documentElement.toggleAttribute('data-keyboard-in-page', on)
  onTestFinished(() => {
    takes.mockRestore()
    inPage(false)
  })
  workspace.openWebsite()
  inPage(had)
  runEntry('space.next', context)
  inPage(false)
  await settle()
  takes.mockClear()
  runEntry('space.next', context)
  await settle()
  expect(workspace.active?.kind).toBe('web')
  expect(takes).toHaveBeenCalledTimes(had ? 1 : 0)
})
test('the scratchpad asked for while its card is open is the card, never the tab of it', async () => {
  const { shown } = await import('../../src/lib/scratchpad/src/api')
  onTestFinished(() => {
    shown.on = false
    shown.calling = false
  })
  workspace.openUnsaved('note', '').path = '/app/Scratchpad.md'
  open('Four')
  const before = front()
  shown.on = true
  runEntry('app.scratchpad', context)
  expect(front()).toEqual(before)
  await vi.waitFor(() => expect(shown.calling).toBe(true))
  expect(front()).toEqual(before)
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
