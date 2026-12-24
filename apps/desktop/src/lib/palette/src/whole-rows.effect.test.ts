import { afterEach, expect, test } from 'vitest'
import { wholeRows } from './whole-rows'

const HEADS = [27, 106]
const BOTTOMS = [27, 55, 83, 106, 134, 162, 190]
const TOP = 100
function cut(room: number, scale = 1, bottoms = BOTTOMS): string {
  const list = document.createElement('ul')
  list.style.paddingBottom = '4px'
  for (const bottom of bottoms) {
    const row = document.createElement('li')
    row.classList.toggle('orden-section', HEADS.includes(bottom))
    row.getBoundingClientRect = () => new DOMRect(0, TOP, 300, bottom * scale)
    list.append(row)
  }
  const height = (bottoms.at(-1) ?? 0) + 4
  for (const [key, value] of Object.entries({ clientHeight: room, offsetHeight: room, scrollHeight: height }))
    Object.defineProperty(list, key, { value })
  list.getBoundingClientRect = () => new DOMRect(0, TOP, 300, room * scale)
  document.body.append(list)
  wholeRows(list).destroy()
  return list.style.maxHeight
}
afterEach(() => document.body.replaceChildren())
test('a list ends at a whole row that is no heading, however much room there is', () => {
  for (const [room, height] of [
    [194, ''],
    [188, '166px'],
    [110, '87px'],
    [20, ''],
  ] as const)
    expect(cut(room), String(room)).toBe(height)
  expect(cut(100, 1, [])).toBe('')
})
test('is cut where it would be at its full size while its layer still grows into place', () => {
  expect(cut(188, 0.97)).toBe('166px')
})
