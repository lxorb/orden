import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { drags, type Grip, isThumbCarrying } from './drags'

let told: string[]
let nodes: { node: HTMLElement; held: ReturnType<typeof drags> }[]
beforeEach(() => {
  vi.useFakeTimers()
  told = []
  nodes = []
})
afterEach(() => {
  for (const { node, held } of nodes) {
    held.destroy()
    node.remove()
  }
  vi.useRealTimers()
})
function made(name: string, grip: Omit<Grip, 'lift'>, into: HTMLElement = document.body): HTMLElement {
  const node = into.appendChild(document.createElement('div'))
  const lift = () => {
    told.push(`${name} lifted`)
    return {
      move: (to: PointerEvent) => told.push(`${name} to ${String(to.clientX)}`),
      drop: (at: PointerEvent) => told.push(`${name} dropped at ${String(at.clientX)}`),
      undone: () => told.push(`${name} undone`),
    }
  }
  nodes.push({ node, held: drags(node, { ...grip, lift }) })
  return node
}
const point = (type: string, x = 0, more: PointerEventInit = {}, on: EventTarget = window) =>
  on.dispatchEvent(
    new PointerEvent(type, {
      ...{ pointerId: 1, isPrimary: true, bubbles: true, cancelable: true, clientX: x, pointerType: 'touch' },
      ...{ buttons: type === 'pointerup' ? 0 : 1, ...more },
    }),
  )
const second = { pointerId: 2, isPrimary: false }
const escape = () => window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', cancelable: true }))
const STARTS: [string, Omit<Grip, 'lift'>][] = [
  ['begun at once', {}],
  ['begun past its slop', { slop: 10 }],
  ['lifted by a held finger', { hold: 300 }],
]
const ENDS: [string, (node: HTMLElement) => unknown, 'dropped at 40' | 'undone'][] = [
  ['the release', () => point('pointerup', 40), 'dropped at 40'],
  ['a move that shows a release nobody saw', () => point('pointermove', 40, { buttons: 0 }), 'dropped at 40'],
  ['the system taking the pointer', () => point('pointercancel'), 'undone'],
  ['Escape', escape, 'undone'],
  ['the next press', () => point('pointerdown'), 'undone'],
  ['the screen turned', () => window.dispatchEvent(new Event('orientationchange')), 'undone'],
  ['its element unmounted', () => nodes[0]?.held.destroy(), 'undone'],
  ['its element no longer draggable', () => nodes[0]?.held.update(null), 'undone'],
  ['its element on the way out', (node) => node.setAttribute('inert', ''), 'undone'],
  ['its element taken from the page', (node) => node.remove(), 'undone'],
  [
    'the page hidden',
    () => {
      const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true)
      document.dispatchEvent(new Event('visibilitychange'))
      hidden.mockRestore()
    },
    'undone',
  ],
]
describe.each(STARTS)('a drag %s', (_, grip) => {
  test.each(ENDS)('ends once with %s, and leaves nothing held', async (_, ends, end) => {
    const node = made('a', grip)
    point('pointerdown', 0, {}, node)
    vi.advanceTimersByTime(300)
    if (grip.slop) point('pointermove', 5)
    point('pointermove', 30)
    point('pointerdown', 90, second)
    point('pointermove', 90, second)
    point('pointerup', 90, second)
    expect(isThumbCarrying()).toBe(true)
    ends(node)
    await Promise.resolve()
    expect(told).toEqual(['a lifted', 'a to 30', `a ${end}`])
    expect(isThumbCarrying()).toBe(false)
    expect(document.documentElement.classList.contains('orden-unselectable')).toBe(false)
    point('pointermove', 50)
    escape()
    point('pointerup', 50)
    expect(told).toHaveLength(3)
  })
})
test('a press that lifted nothing is a click, and the click after a drag is not', () => {
  const node = made('a', { slop: 10 })
  const clicked = vi.fn()
  node.addEventListener('click', clicked)
  const press = (to: number) => {
    point('pointerdown', 0, {}, node)
    point('pointermove', to)
    point('pointerup', to)
    node.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
  }
  press(5)
  expect([told, clicked.mock.calls.length]).toEqual([[], 1])
  press(20)
  expect(clicked).toHaveBeenCalledTimes(1)
  press(0)
  expect(clicked).toHaveBeenCalledTimes(2)
})
test('what is dragged alone is heard by nothing it lies on until its pointer is up', () => {
  const page = document.createElement('div')
  const node = made('a', { alone: true }, document.body.appendChild(page))
  const heard = vi.fn()
  for (const type of ['pointermove', 'pointerup', 'pointercancel']) page.addEventListener(type, heard)
  for (const ends of [() => undefined, escape]) {
    point('pointerdown', 0, {}, node)
    point('pointermove', 20, {}, node)
    ends()
    point('pointermove', 30, {}, node)
    point('pointerup', 30, {}, node)
  }
  expect(heard).not.toHaveBeenCalled()
  point('pointermove', 40, {}, node)
  expect(heard).toHaveBeenCalledTimes(1)
  page.remove()
})
test('a second finger makes of a press a pinch, and nothing is lifted', () => {
  const node = made('a', { hold: 300 })
  point('pointerdown', 0, {}, node)
  point('pointerdown', 90, second, node)
  vi.advanceTimersByTime(300)
  point('pointermove', 60)
  expect(told).toEqual([])
})
test('held and let go in its place, it is put back', () => {
  const node = made('a', { hold: 300 })
  point('pointerdown', 0, {}, node)
  vi.advanceTimersByTime(300)
  point('pointermove', 6)
  point('pointerup', 6)
  expect(told).toEqual(['a lifted', 'a undone'])
})
test('a menu asked for by the same finger puts back what lay still, and waits for nothing that moves', () => {
  const asked = () => new Event('contextmenu', { bubbles: true, cancelable: true })
  const node = made('a', { hold: 300 })
  const opened = vi.fn()
  node.addEventListener('contextmenu', opened)
  point('pointerdown', 0, {}, node)
  vi.advanceTimersByTime(300)
  node.dispatchEvent(asked())
  expect([told, opened.mock.calls.length]).toEqual([['a lifted', 'a undone'], 1])
  point('pointerup')
  point('pointerdown', 0, {}, node)
  vi.advanceTimersByTime(300)
  point('pointermove', 30)
  node.dispatchEvent(asked())
  expect(opened).toHaveBeenCalledTimes(1)
})
test('of two that could begin with one press, only the first that does has it', () => {
  const page = made('page', { slop: 12, along: 'x' })
  const card = made('card', { hold: 300 }, page)
  point('pointerdown', 0, {}, card)
  point('pointermove', 30)
  vi.advanceTimersByTime(300)
  point('pointerup', 70)
  expect(told.splice(0)).toEqual(['page lifted', 'page to 30', 'page dropped at 70'])
  point('pointerdown', 0, {}, card)
  vi.advanceTimersByTime(300)
  point('pointermove', 30)
  point('pointerup', 70)
  expect(told).toEqual(['card lifted', 'card to 30', 'card dropped at 70'])
})
