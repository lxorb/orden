import { beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

const state = vi.hoisted(() => ({
  focused: 'a',
  follows: true,
  carried: [] as string[],
  web: null as string | null,
  activated: [] as string[],
}))
vi.mock('../../platform/src/tauri', () => ({
  isDesktop: true,
  invoke: () => Promise.resolve(true),
}))
vi.mock('./workspace.svelte', () => ({
  workspace: {
    device: {
      get paneFollowsPointer() {
        return state.follows
      },
    },
    panes: {
      count: 2,
      get focusedId() {
        return state.focused
      },
      keyed: { id: 'a', activeTabId: null },
      get dragging() {
        return state.carried.length ? { tabId: state.carried[0] } : null
      },
      pointAt: (id: string) => (state.focused = id),
      focusToward: (toward: string) => {
        const next = toward === 'right' && state.focused === 'a' ? 'b' : null
        if (next) state.focused = next
        return next ? { id: next } : null
      },
    },
    focusPane: (id: string) => (state.focused = id),
    isNewTab: () => false,
    tabById: () => null,
    activate: (id: string) => state.activated.push(id),
    get active() {
      return state.focused === state.web ? { id: `tab-${state.focused}`, kind: 'web' } : { kind: 'note' }
    },
  },
}))
const { movePane } = await import('./api')
const { followPointer, keyboardStays } = await import('./pane-moves')
followPointer()
Element.prototype.getClientRects = () => [new DOMRect()] as unknown as DOMRectList
function panes() {
  document.body.innerHTML =
    ['a', 'b']
      .map(
        (id) =>
          `<div data-pane="${id}"><button class="tab">${id}</button><div data-region="editor"><div class="cm-content" contenteditable="true" tabindex="0"></div></div></div>`,
      )
      .join('') + '<aside><input class="search"></aside>'
}
const note = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${id}"] .cm-content`)!
const tab = (id: string) => document.querySelector<HTMLElement>(`[data-pane="${id}"] .tab`)!
const over = (target: Element, init: PointerEventInit = {}) =>
  target.dispatchEvent(new PointerEvent('pointermove', { bubbles: true, pointerType: 'mouse', ...init }))
beforeEach(() => {
  panes()
  state.focused = 'a'
  state.follows = true
  state.carried = []
  state.web = null
  state.activated = []
})
describe('Alt and a way', () => {
  test('takes the focus and the keyboard into the pane next over', () => {
    note('a').focus()
    movePane('right')
    expect(state.focused).toBe('b')
    expect(document.activeElement).toBe(note('b'))
  })
  test('into the shown terminal, never one kept hidden before it in the same pane', () => {
    const box = document.querySelector('[data-pane="b"] [data-region]')!
    box.innerHTML =
      '<div class="kept" hidden inert><div class="xterm"><textarea class="away"></textarea></div></div>' +
      '<div class="xterm"><textarea class="here"></textarea></div>'
    movePane('right')
    expect(document.activeElement).toBe(box.querySelector('.here'))
  })
  test('into a web page, by the crate, which holds its keyboard', async () => {
    state.web = 'b'
    movePane('right')
    await settle()
    expect(state.activated).toEqual(['tab-b'])
  })
  test('at the window edge moves nothing', () => {
    note('a').focus()
    movePane('left')
    expect(state.focused).toBe('a')
    expect(document.activeElement).toBe(note('a'))
  })
  test('into the column in use of a pane that stacks its notes, not into its first', () => {
    const column = (name: string) =>
      `<div class="column ${name}"><div class="cm-content" contenteditable="true" tabindex="0"></div></div>`
    const box = document.querySelector('[data-pane="b"] [data-region]')!
    box.innerHTML = column('first') + column('is-active')
    movePane('right')
    expect(document.activeElement).toBe(box.querySelector('.is-active .cm-content'))
  })
})
describe('the pointer over another pane', () => {
  test('makes it the active pane, and leaves the keyboard in the note being written', () => {
    note('a').focus()
    over(tab('b'))
    expect(state.focused).toBe('b')
    expect(document.activeElement).toBe(note('a'))
  })
  test('takes the keyboard along out of a pane nobody was typing in', () => {
    tab('a').focus()
    over(note('b'))
    expect(state.focused).toBe('b')
    expect(document.activeElement).toBe(note('b'))
  })
  test('leaves the keyboard in the sidebar, and in a web page', () => {
    const search = document.querySelector<HTMLElement>('.search')!
    search.focus()
    over(tab('b'))
    expect(document.activeElement).toBe(search)
    state.focused = 'a'
    const page = document.querySelector('[data-pane="a"]')!.appendChild(document.createElement('embed'))
    page.tabIndex = -1
    page.focus()
    expect(keyboardStays('a')).toBe(true)
  })
  test('does nothing with the setting off, a button held, a finger, or a drag', () => {
    state.follows = false
    over(tab('b'))
    state.follows = true
    over(tab('b'), { buttons: 1 })
    over(tab('b'), { pointerType: 'touch' })
    state.carried = ['x']
    over(tab('b'))
    expect(state.focused).toBe('a')
  })
})
