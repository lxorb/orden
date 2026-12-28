import { flushSync, mount, unmount } from 'svelte'
import { expect, onTestFinished, test } from 'vitest'
import LongRows from '../../../../test/effects/LongRows.svelte'
import { type LongList, measuredRow } from '../src/api'

const ROOM = 200
interface Rows {
  long: LongList<string>
  lose: (item: string) => void
}
type Shown = Partial<{ count: number; tall: (line: number) => number; across: number; stays: number[] }>
function shown({ count = 1000, ...rest }: Shown = {}) {
  const box = document.createElement('div')
  box.style.overflowY = 'auto'
  Object.defineProperty(box, 'clientHeight', { value: ROOM })
  document.body.append(box)
  const items = Array.from({ length: count }, (_, at) => `Row ${String(at)}`)
  const rows = mount(LongRows, { target: box, props: { items, ...rest } }) as Rows
  const list = box.querySelector('ul')
  if (!list) throw new Error('no list')
  list.getBoundingClientRect = () => new DOMRect(0, -box.scrollTop, 100, 0)
  const rolled = (top = box.scrollTop) => {
    box.scrollTop = top
    box.dispatchEvent(new Event('scroll'))
    flushSync()
  }
  const drawn = (which = '') =>
    [...box.querySelectorAll<HTMLElement>(`li${which}`)].map((one) => Number(one.dataset.row))
  const button = (at: number) => box.querySelector<HTMLElement>(`li[data-row="${String(at)}"] button`)
  rolled(0)
  onTestFinished(async () => {
    await unmount(rows)
    box.remove()
  })
  return { ...rows, box, list, rolled, drawn, button }
}
const run = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, at) => from + at)
test('only the rows in view and a few beyond them are drawn, and the rest stands above and below as height', () => {
  const { list, rolled, drawn } = shown()
  expect(drawn()).toEqual(run(0, 15))
  rolled(4000)
  expect(drawn()).toEqual(run(195, 215))
  expect(list.style.paddingBlock).toBe('3900px 15680px')
  rolled(1000 * 20 - ROOM)
  expect(drawn()).toEqual(run(985, 999))
  expect(drawn('[data-away]')).toEqual([])
})
test('the row the keyboard is on stays drawn at its own height however far the list rolls, until the keyboard leaves', () => {
  const { box, rolled, drawn, button } = shown()
  button(3)?.focus()
  rolled(8000)
  expect(drawn('[data-away]')).toEqual([3])
  expect(document.activeElement).toBe(button(3))
  expect(box.querySelector<HTMLElement>('[data-away]')?.style.cssText).toBe(
    'position: absolute; inset-inline: 0px; top: 60px;',
  )
  button(3)?.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  flushSync()
  expect(document.activeElement).toBe(button(3))
  button(3)?.blur()
  flushSync()
  expect(drawn('[data-away]')).toEqual([])
})
test('the keyboard goes from one control to the next in a row far out of view, and the row is there for it', () => {
  const { box, rolled, drawn, button } = shown()
  button(3)?.focus()
  rolled(8000)
  const next = button(3)?.nextElementSibling as HTMLElement
  box.addEventListener('focusout', () => {
    flushSync()
  })
  next.focus()
  expect([next.isConnected, document.activeElement]).toEqual([true, next])
  expect(drawn('[data-away]')).toEqual([3])
  next.blur()
  expect(drawn('[data-away]')).toEqual([])
})
test('a row that goes while the keyboard is on it is held no longer, though the browser says so while the list is drawn', () => {
  const { lose, rolled, drawn, button } = shown()
  const row = button(3)?.closest('li')
  if (!row) throw new Error('no row')
  row.remove = () => {
    button(3)?.blur()
    Element.prototype.remove.call(row)
  }
  const wrong: string[] = []
  const hear = ({ message }: ErrorEvent) => wrong.push(message)
  window.addEventListener('error', hear)
  onTestFinished(() => window.removeEventListener('error', hear))
  button(3)?.focus()
  lose('Row 3')
  flushSync()
  expect([row.isConnected, wrong]).toEqual([false, []])
  rolled(8000)
  expect(drawn('[data-away]')).toEqual([])
})
test('wherever the keyboard stands, the row before it and the row after it are there to go to', () => {
  const { long, rolled, drawn, button } = shown({ count: 300, tall: (line) => (line % 7 === 0 ? 90 : 20) })
  const missing: number[] = []
  for (const at of [...run(0, 299), ...run(0, 299).reverse()]) {
    long.reach(at)
    rolled()
    button(at)?.focus()
    const there = new Set(drawn())
    if (!long.sees(at)) missing.push(at)
    for (const next of [at - 1, at, at + 1]) if (next >= 0 && next < 300 && !there.has(next)) missing.push(next)
  }
  expect(missing).toEqual([])
})
test('a row that has no height is not drawn, unless it is held', () => {
  const tall = (line: number) => (line >= 3 && line <= 5 ? 0 : 20)
  expect(shown({ count: 8, tall }).drawn()).toEqual([0, 1, 2, 6, 7])
  const held = shown({ count: 8, tall, stays: [4, 4, -1, 99] })
  expect([held.drawn(), held.drawn('[data-away]')]).toEqual([[0, 1, 2, 4, 6, 7], [4]])
})
test('several to a line are drawn a line at a time, and none past the last', () => {
  const { long, box, rolled, drawn } = shown({ count: 100, across: 3, tall: () => 50 })
  expect(drawn()).toEqual(run(0, 20))
  long.reach(99)
  rolled()
  expect(box.scrollTop).toBe(34 * 50 - ROOM)
  expect(drawn().at(-1)).toBe(99)
})
test('a row is measured on one that stands in the list, and not at all when there is none', () => {
  const li = (height: number, ...said: string[]) => {
    const one = document.createElement('li')
    one.getBoundingClientRect = () => new DOMRect(0, 0, 0, height)
    for (const name of said) one.setAttribute(name, '')
    return one
  }
  const list = (...rows: HTMLElement[]) => {
    const ul = document.createElement('ul')
    ul.append(...rows)
    return ul
  }
  expect(measuredRow(list(li(300), li(46, 'data-row', 'data-away'), li(52, 'data-row')))).toBe(52)
  expect(measuredRow(list(li(300)))).toBe(0)
})
