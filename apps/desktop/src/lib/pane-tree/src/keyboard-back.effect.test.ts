import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'
import { disk, machine } from '../../../../test/machine'

vi.mock('../../platform/src/tauri', () => machine())
vi.mock('../../windows/src/api', () => ({
  hearHere: () => Promise.resolve(() => undefined),
  hearPresses: () => Promise.resolve(),
}))
Element.prototype.scrollIntoView = () => undefined
Element.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList
Range.prototype.getClientRects = () => [] as unknown as DOMRectList
Range.prototype.getBoundingClientRect = () => new DOMRect()
const { providePort } = await import('@orden/contracts')
const { cycleTab, focusShown, keyboard, workspace } = await import('../../workspace/src/api')
const { asks } = await import('../../ui-kit/src/api')
const { viewport } = await import('../../ui-kit/src/viewport.svelte')
const Pane = (await import('./Pane.svelte')).default
let target: HTMLElement
let shown: ReturnType<typeof mount> | null = null
let unport: () => void
const asked = vi.spyOn(disk, 'invoke')
const realFocus = document.hasFocus.bind(document)
beforeEach(() => {
  viewport.device = 'desktop'
  workspace.panes.collapse()
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 's', name: 'Space', root: '/space' }])
  workspace.activeSpaceId = 's'
  for (const name of ['A', 'B', 'Closed']) disk.files.set(`/space/${name}.md`, `Words of ${name}.`)
  target = document.createElement('div')
  document.body.append(target)
  document.hasFocus = () => false
  unport = providePort('shell.focus', { editor: () => false, shown: () => false, inApp: (has) => keyboard.inApp(has) })
})
afterEach(() => {
  if (shown) void unmount(shown, { outro: false })
  shown = null
  target.remove()
  workspace.tabs = []
  document.hasFocus = realFocus
  unport()
})
function onAPage(): { one: string; two: string; page: string } {
  workspace.openBlank('One', 'The first note.')
  const one = workspace.active?.id ?? ''
  workspace.openBlank('Two', 'The second note.')
  const two = workspace.active?.id ?? ''
  workspace.openPage('https://example.com/')
  const page = workspace.tabs.find((tab) => tab.kind === 'web')?.id ?? ''
  workspace.activate(page)
  shown = mount(Pane, { target, props: { pane: workspace.panes.focused } })
  flushSync()
  asked.mockClear()
  return { one, two, page }
}
const wants = async (): Promise<unknown> => {
  flushSync()
  await settle()
  const said = asked.mock.calls.filter(([command]) => command === 'keyboard_wants').at(-1)
  return said ? (said[1]?.tab ?? 'the app') : 'nothing new'
}
test.each<[string, (tabs: { one: string }) => unknown]>([
  ['a press on its tab or a pick in the overview', ({ one }) => workspace.activate(one)],
  ['Ctrl+Tab', () => cycleTab(-1)],
  ['a new note', () => workspace.openBlank('Three', '')],
  [
    'a terminal',
    () => workspace.openUnsaved('terminal', JSON.stringify({ shell: 'bash', folder: null, key: 'k' }), 'Shell'),
  ],
  ['quick open', () => workspace.openEntry('/space/Closed.md')],
  ['a click in the list', () => workspace.openEntry('/space/Closed.md', { preview: true })],
])('a switch from a web page by %s takes the keyboard from the page at once', async (_, go) => {
  const tabs = onAPage()
  await go(tabs)
  expect(await wants()).toBe('the app')
})
test('a web page brought in front from a button is given the keyboard, and nothing of the app takes it on the way', async () => {
  const { one, page } = onAPage()
  workspace.activate(one)
  flushSync()
  const button = document.body.appendChild(document.createElement('button'))
  onTestFinished(() => button.remove())
  button.focus()
  asks()
  const took = vi.fn()
  document.addEventListener('focusin', took)
  onTestFinished(() => document.removeEventListener('focusin', took))
  workspace.activate(page)
  expect(await wants()).toBe(page)
  expect(took).not.toHaveBeenCalled()
  expect(document.activeElement).toBe(document.body)
})
test('the keyboard is wanted for the page in front of the pane in use, however it came to be that, but for a field one writes in', async () => {
  const { one, page } = onAPage()
  workspace.split('row', page)
  const beside = workspace.active?.id
  expect(beside).not.toBe(page)
  expect(await wants()).toBe(beside)
  workspace.activate(page)
  expect(await wants()).toBe(page)
  workspace.focusPane(workspace.tabs.find((tab) => tab.id === beside)?.paneId ?? '')
  expect(await wants()).toBe(beside)
  const other = workspace.tabs.find((tab) => tab.id === page)?.paneId ?? ''
  workspace.panes.pointAt(other)
  flushSync()
  expect(workspace.panes.focusedId).toBe(other)
  expect(await wants()).toBe(beside)
  asked.mockClear()
  focusShown()
  expect(await wants()).toBe(beside)
  expect(workspace.panes.focusedId).toBe(other)
  workspace.activate(page)
  expect(await wants()).toBe(page)
  workspace.activate(beside ?? '')
  expect(await wants()).toBe(beside)
  keyboard.inApp(true)
  expect(await wants()).toBe('the app')
  workspace.activate(beside ?? '')
  expect(await wants()).toBe(beside)
  keyboard.inApp(true)
  expect(await wants()).toBe('the app')
  keyboard.inApp(false)
  expect(await wants()).toBe(beside)
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  keyboard.inApp(true)
  workspace.activate(page)
  expect(await wants()).toBe('the app')
  asks()
  workspace.activate(page)
  expect(await wants()).toBe(page)
  field.remove()
  workspace.activate(one)
  expect(await wants()).toBe('the app')
})
test('a press on a field over the page of another pane never sends the keyboard to that page', async () => {
  const { page } = onAPage()
  workspace.split('row', page)
  await wants()
  asked.mockClear()
  const field = document.body.appendChild(document.createElement('input'))
  onTestFinished(() => field.remove())
  field.dispatchEvent(new Event('pointerdown', { bubbles: true }))
  keyboard.inApp(true)
  workspace.focusPane(workspace.tabs.find((tab) => tab.id === page)?.paneId ?? '')
  expect(await wants()).toBe('the app')
  expect(asked.mock.calls.filter(([command, args]) => command === 'keyboard_wants' && args?.tab === page)).toEqual([])
})
test('a keyboard that lost its place goes back to the note it was in, not to the pane under the pointer', () => {
  workspace.openBlank('One', 'The first note.')
  const written = workspace.panes.focusedId
  workspace.split('row')
  const pointed = workspace.panes.focusedId
  target.innerHTML = [written, pointed]
    .map(
      (id) =>
        `<div data-pane="${id}"><div data-region="editor"><div class="cm-content" contenteditable="true" tabindex="0"></div></div></div>`,
    )
    .join('')
  workspace.focusPane(written)
  workspace.panes.pointAt(pointed)
  expect(focusShown()).toBe(true)
  expect(document.activeElement).toBe(target.querySelector(`[data-pane="${written}"] .cm-content`))
  expect(workspace.panes.focusedId).toBe(pointed)
})
test('a note opened in the pane under the pointer takes the keyboard there, and a lost keyboard goes back to it', async () => {
  const { page } = onAPage()
  workspace.split('row', page)
  const pointed = workspace.panes.focusedId
  workspace.activate(page)
  expect(await wants()).toBe(page)
  workspace.panes.pointAt(pointed)
  flushSync()
  workspace.openBlank('New', '')
  expect(await wants()).toBe('the app')
  expect(workspace.panes.keyed.id).toBe(pointed)
  asked.mockClear()
  focusShown()
  expect(await wants()).toBe('nothing new')
})
