// @vitest-environment jsdom
import { afterEach, describe, expect, test, vi } from 'vitest'
import { hang, inSight, layerHolds, placeOf, portal } from './portal'

const at = { left: 100, top: 100, right: 300, bottom: 120 }
const size = { width: 150, height: 40 }
const room = { left: 8, top: 8, right: 992, bottom: 792 }
const below = { side: 'below', gap: 6, inset: -3 } as const
describe('where a bubble goes', () => {
  test('under the element, its start edge in from the element’s', () => {
    expect(placeOf(at, size, room, below, false)).toMatchObject({ left: 97, top: 126, side: 'below' })
  })
  test('from the right under an interface that reads right to left', () => {
    expect(placeOf(at, size, room, below, true).left).toBe(300 + 3 - 150)
  })
  test('over the element where it is asked to be', () => {
    expect(placeOf(at, size, room, { ...below, side: 'above' }, false)).toMatchObject({
      left: 97,
      top: 100 - 6 - 40,
      side: 'above',
    })
  })
  test('turned over to the other side where there is no room on its own', () => {
    const low = { left: 100, top: 770, right: 300, bottom: 790 }
    expect(placeOf(low, size, room, below, false)).toMatchObject({ left: 97, top: 724, side: 'above' })
    const high = { left: 100, top: 10, right: 300, bottom: 30 }
    expect(placeOf(high, size, room, { ...below, side: 'above' }, false).side).toBe('below')
  })
  test('kept inside the window', () => {
    const edge = { left: 940, top: 100, right: 990, bottom: 120 }
    expect(placeOf(edge, size, room, below, false).left).toBe(1000 - 8 - 150)
    const start = { left: 2, top: 100, right: 40, bottom: 120 }
    expect(placeOf(start, size, room, below, false).left).toBe(8)
  })
  test('beside the element, level with its middle, and on the other side where there is no room', () => {
    const beside = { side: 'right', gap: 6, inset: 0, align: 'middle' } as const
    expect(placeOf(at, size, room, beside, false)).toMatchObject({ left: 306, top: 90, side: 'right' })
    const edge = { left: 940, top: 780, right: 990, bottom: 792 }
    expect(placeOf(edge, size, room, beside, false)).toMatchObject({ left: 784, top: 752, side: 'left' })
  })
  test('shorter, on the side with more room, where neither side has room for it, and never over the element', () => {
    const tall = { width: 150, height: 700 }
    const middle = { left: 100, top: 380, right: 300, bottom: 400 }
    expect(placeOf(middle, tall, room, below, false)).toEqual({ left: 97, top: 406, side: 'below', most: 386 })
    const low = { left: 100, top: 420, right: 300, bottom: 440 }
    expect(placeOf(low, tall, room, below, false)).toEqual({ left: 97, top: 8, side: 'above', most: 406 })
  })
  test('on its own side while something of it fits there, when the other side holds what it is about', () => {
    const tall = { width: 150, height: 300 }
    const above = { ...below, side: 'above' as const, firm: true }
    const under = (top: number) => placeOf({ left: 100, top, right: 300, bottom: top + 20 }, tall, room, above, false)
    expect(under(200)).toMatchObject({ side: 'above', top: 8, most: 186 })
    expect(under(100).side).toBe('below')
  })
  test('whole at a point, which nothing can cover', () => {
    const point = { left: 100, top: 400, right: 100, bottom: 400 }
    const { top, most } = placeOf(point, { width: 150, height: 700 }, room, { ...below, gap: 0 }, false)
    expect([top, most]).toEqual([92, 784])
  })
  test('end aligned, its end edge in from the element’s, and still inside the window (#2258)', () => {
    const end = { ...below, align: 'end' } as const
    expect(placeOf(at, size, room, end, false).left).toBe(300 + 3 - 150)
    expect(placeOf(at, size, room, end, true).left).toBe(97)
    const right = { left: 900, top: 100, right: 992, bottom: 120 }
    expect(placeOf(right, size, room, { ...end, inset: 0 }, false).left).toBe(992 - 150)
    const left = { left: 2, top: 100, right: 40, bottom: 120 }
    expect(placeOf(left, size, room, end, false).left).toBe(8)
    const edge = { left: 940, top: 100, right: 990, bottom: 120 }
    expect(placeOf(edge, size, room, end, true).left).toBe(1000 - 8 - 150)
    expect(placeOf(at, size, room, { ...below, align: 'start' }, false)).toEqual(placeOf(at, size, room, below, false))
  })
})
describe('whether the element is in sight', () => {
  test('while any of it is left inside every box that clips it', () => {
    expect(inSight(at, [{ left: 0, top: 0, right: 500, bottom: 110 }])).toBe(true)
    expect(inSight(at, [{ left: 0, top: 0, right: 500, bottom: 90 }])).toBe(false)
    const joiner = { left: 200, top: 100, right: 200, bottom: 120 }
    expect(inSight(joiner, [{ left: 0, top: 0, right: 500, bottom: 500 }])).toBe(true)
    expect(inSight(at, [])).toBe(true)
  })
})
describe('the action', () => {
  afterEach(() => document.body.replaceChildren())
  function holder() {
    const layer = document.createElement('div')
    layer.style.position = 'fixed'
    const row = document.createElement('div')
    row.style.overflow = 'hidden'
    const label = document.createElement('span')
    label.style.position = 'relative'
    const bubble = document.createElement('span')
    bubble.className = 'orden-bubble'
    label.append(bubble)
    row.append(label)
    layer.append(row)
    document.body.append(layer)
    return { row, label, bubble }
  }
  test('takes the bubble out of every holder, onto the window', () => {
    const { row, bubble } = holder()
    const hung = hang(bubble, below)
    expect(bubble.parentElement).toBe(document.body)
    expect(row.contains(bubble)).toBe(false)
    expect(bubble.style.position).toBe('fixed')
    hung.destroy?.()
    expect(bubble.isConnected).toBe(false)
  })
  test.each([
    ['portalled', portal],
    ['hung', (node: HTMLElement) => hang(node, below)],
  ])('a field in a %s layer hears that it is left before the layer goes', (_how, action) => {
    const { bubble } = holder()
    const layer = action(bubble)
    const field = bubble.appendChild(document.createElement('input'))
    const left = vi.fn(() => field.isConnected)
    field.addEventListener('blur', left)
    field.focus()
    layer.destroy?.()
    expect(left.mock.results).toEqual([{ type: 'return', value: true }])
  })
  test('leaves the bubble untouched when it is placed again where it already is', async () => {
    const { bubble } = holder()
    const hung = hang(bubble, { ...below, stretch: true })
    const touched: string[] = []
    const watcher = new MutationObserver((records) => {
      for (const one of records) touched.push(one.attributeName ?? '')
    })
    watcher.observe(bubble, { attributes: true })
    hung.update?.({ ...below, stretch: true })
    await new Promise((done) => requestAnimationFrame(() => done(undefined)))
    await Promise.resolve()
    expect(touched).toEqual([])
    watcher.disconnect()
    hung.destroy?.()
  })
})
describe('Tab through what hangs from a key', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })
  test('goes from the end of a layer in a layer to what follows its key there, and from the last one to the page', () => {
    vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
    document.body.innerHTML = `
      <button id="first"></button><button id="custom"></button><button id="after"></button>
      <div id="outer"><button id="from"></button><button id="to"></button></div>
      <div id="inner"><button id="day"></button></div>`
    const get = (id: string) => document.getElementById(id)!
    const outer = hang(get('outer'), { from: get('custom') })
    const inner = hang(get('inner'), { from: get('from') })
    const tab = (from: string) => {
      get(from).focus()
      get(from).dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab', bubbles: true, cancelable: true }))
      return document.activeElement?.id
    }
    expect(['custom', 'from', 'day', 'to'].map(tab)).toEqual(['from', 'day', 'to', 'after'])
    inner.destroy?.()
    outer.destroy?.()
  })
})
describe('what a layer holds', () => {
  afterEach(() => document.body.replaceChildren())
  test('a list hung from inside it, a menu hung from that list and a portalled sheet, never a stranger', () => {
    const popover = document.createElement('div')
    const field = document.createElement('div')
    const list = document.createElement('ul')
    const option = document.createElement('li')
    const deeper = document.createElement('div')
    const sheet = document.createElement('div')
    list.append(option)
    field.append(list)
    popover.append(field, sheet)
    document.body.append(popover)
    const lists = hang(list, { from: field })
    option.append(deeper)
    const menus = hang(deeper, { from: option })
    const sheets = portal(sheet)
    const stranger = document.createElement('div')
    document.body.append(stranger)
    expect(popover.contains(option)).toBe(false)
    expect(layerHolds(popover, option)).toBe(true)
    expect(layerHolds(popover, deeper)).toBe(true)
    expect(layerHolds(popover, sheet)).toBe(true)
    expect(layerHolds(field, sheet)).toBe(false)
    expect(layerHolds(popover, stranger)).toBe(false)
    expect(layerHolds(null, option)).toBe(false)
    menus.destroy?.()
    lists.destroy?.()
    sheets.destroy()
  })
})
