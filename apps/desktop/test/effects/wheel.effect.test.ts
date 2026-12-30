import { providePort } from '@orden/contracts'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { EXPERIMENTAL_WORD, hiddenKinds, PASS_WORD } from '../../src/lib/gates/src/api'
import NewHere from '../../src/lib/new-here/src/NewHere.svelte'
import { watchKeyboard } from '../../src/lib/ui-controls/src/api'
import { focusEditor, focusShown, workspace } from '../../src/lib/workspace/src/api'
import { elapse, settle } from './settle'

const on = vi.hoisted(() => ({ desktop: false }))
vi.mock('../../src/lib/platform/src/api', () => ({
  get isDesktop() {
    return on.desktop
  },
  keyboardAgain: () => false,
}))

const nothing = () => Promise.resolve()
const made: string[] = []
const online = () => {
  made.push('online')
  return Promise.resolve()
}
providePort('terminal.making', {
  open: nothing,
  shells: () => Promise.resolve([]),
  warm: nothing,
  pickHost: nothing,
  online,
})
await import('../../src/lib/web-tab/src/api')
Element.prototype.setPointerCapture = () => undefined
let shown: ReturnType<typeof mount> | undefined
beforeEach(() => {
  made.length = 0
  hiddenKinds.change(() => [EXPERIMENTAL_WORD, PASS_WORD])
  vi.spyOn(workspace, 'openBlank').mockImplementation(() => made.push('note') > 0)
  vi.spyOn(workspace, 'newCanvas').mockImplementation(async () => void made.push('canvas'))
  vi.spyOn(workspace, 'newPages').mockImplementation(async () => void made.push('pages'))
  vi.spyOn(workspace, 'focusPane').mockImplementation(() => undefined)
})
afterEach(async () => {
  if (shown) await unmount(shown)
  on.desktop = false
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
function here(chosenOn?: string) {
  const paneId = workspace.panes.focusedId
  const target = document.body.appendChild(document.createElement('div'))
  target.dataset.pane = paneId
  shown = mount(NewHere, { target, props: { paneId, ...(chosenOn && { chosenOn }) } })
  flushSync()
}
const wheel = () => document.querySelector<HTMLElement>('[data-new-here]')
function told() {
  const id = wheel()?.getAttribute('aria-activedescendant')
  return id ? document.getElementById(id)?.getAttribute('aria-label') : null
}
function press(key: string, held: KeyboardEventInit = {}) {
  const at = document.activeElement ?? document.body
  at.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...held }))
  flushSync()
}
const makes = (...kinds: string[]) => vi.waitFor(() => expect(made).toEqual(kinds), { timeout: 3000 })
test('the arrows open a group, walk its kinds and tell a screen reader, and Enter makes the one picked', async () => {
  here()
  expect(document.activeElement).toBe(wheel())
  expect(told()).toBeNull()
  press('ArrowUp')
  expect(told()).toBe('Notes')
  press('ArrowRight')
  expect(told()).toBe('New note')
  press('Escape')
  expect(told()).toBeNull()
  for (const key of ['ArrowUp', 'ArrowRight', 'ArrowRight', 'Enter']) press(key)
  await makes('canvas')
})
test('a group of one kind makes it at once, and a second press while it is on its way makes nothing', async () => {
  here()
  press('ArrowRight')
  press('Enter')
  press('c')
  await makes('online')
  await settle()
  expect(made).toEqual(['online'])
})
test('a letter makes its kind, but never in a field, under a modifier, held down, while words are composed or on a tab behind', async () => {
  const showing = vi.spyOn(workspace, 'showing').mockReturnValue(null)
  here('new-tab')
  press('c')
  showing.mockReturnValue({ id: 'new-tab' } as ReturnType<typeof workspace.showing>)
  press('n', { ctrlKey: true })
  press('n', { repeat: true })
  press('n', { keyCode: 229 })
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  press('n')
  field.remove()
  await settle()
  expect(made).toEqual([])
  press('p')
  await makes('pages')
})
test('while a slow one is on its way another press makes nothing, and the wheel answers again once it is over', async () => {
  vi.useFakeTimers()
  const later = () => elapse(5000)
  let over: () => void = () => undefined
  vi.spyOn(workspace, 'newCanvas').mockImplementation(() => {
    made.push('canvas')
    return new Promise((done) => (over = done))
  })
  here()
  press('c')
  await later()
  press('p')
  await later()
  expect(made).toEqual(['canvas'])
  over()
  await later()
  press('p')
  await later()
  expect(made).toEqual(['canvas', 'pages'])
})
test('a tap after a finger was dragged over the wheel and let go opens the group it lands on', () => {
  const size = { left: 0, top: 0, width: 680, height: 680 } as DOMRect
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(size)
  here()
  const sun = document.querySelector('.sun')
  const point = (type: string, y: number) => {
    sun?.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: 340, clientY: y, buttons: 1, bubbles: true }))
    flushSync()
  }
  point('pointerdown', 240)
  point('pointermove', 210)
  point('pointerup', 210)
  expect(told()).toBeNull()
  point('pointerdown', 240)
  point('pointerup', 240)
  sun?.dispatchEvent(new MouseEvent('click', { clientX: 340, clientY: 240, bubbles: true }))
  flushSync()
  expect(told()).toBe('Notes')
})
test('a pane without its view keeps the keyboard itself, never its status bar, and hands it to the wheel', async () => {
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList)
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  const status = pane.appendChild(document.createElement('footer'))
  status.dataset.region = 'status'
  status.tabIndex = 0
  const card = pane.appendChild(document.createElement('div'))
  card.dataset.region = 'editor'
  card.append(document.createElement('div'))
  expect(focusEditor()).toBe(true)
  expect(document.activeElement).toBe(card)
  shown = mount(NewHere, { target: card, props: { paneId: workspace.panes.focusedId } })
  flushSync()
  expect(document.activeElement).toBe(wheel())
  status.focus()
  expect(focusEditor()).toBe(true)
  expect(document.activeElement).toBe(wheel())
})
test.each([true, false])('a note that leaves hands the keyboard to the wheel of a new tab, desktop %s', async (at) => {
  providePort('shell.focus', { editor: focusEditor, shown: focusShown, inApp: () => undefined })
  await watchKeyboard()
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([new DOMRect()] as unknown as DOMRectList)
  const pane = document.body.appendChild(document.createElement('div'))
  pane.dataset.pane = workspace.panes.focusedId
  pane.appendChild(document.createElement('button'))
  const card = pane.appendChild(document.createElement('div'))
  card.dataset.region = 'editor'
  const note = card.appendChild(document.createElement('textarea'))
  note.focus()
  workspace.openWebsite()
  on.desktop = at
  note.hidden = true
  const props = { paneId: workspace.panes.focusedId, chosenOn: workspace.active?.id ?? '' }
  shown = mount(NewHere, { target: card, props })
  flushSync()
  expect(document.activeElement).toBe(note)
  note.blur()
  await vi.waitFor(() => expect(document.activeElement).toBe(wheel()))
})
test('takes the keyboard from nothing that holds it', async () => {
  const address = document.body.appendChild(document.createElement('input'))
  address.focus()
  here()
  await settle()
  expect(document.activeElement).toBe(address)
})
