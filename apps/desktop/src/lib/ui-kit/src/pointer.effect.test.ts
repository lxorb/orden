import { createRequire } from 'node:module'
import { join } from 'node:path'
import { on } from 'svelte/events'
import { beforeEach, expect, test } from 'vitest'
import { pointerToPage } from './api'

const { implForWrapper } = createRequire(join(process.cwd(), 'package.json'))('jsdom/lib/generated/idl/utils.js') as {
  implForWrapper: (wrapper: unknown) => { _dispatch: (event: unknown) => boolean }
}
const row = document.createElement('button')
document.body.append(row)
const heard: string[] = []
let everywhere = 0
for (const type of ['pointermove', 'mousemove', 'pointerover'] as const)
  row.addEventListener(type, () => heard.push(type))
on(window, 'pointermove', () => (everywhere += 1), { capture: true })
function trusted(event: Event): void {
  const said = implForWrapper(event)
  Object.assign(said, { isTrusted: true, timeStamp: performance.now() })
  implForWrapper(row)._dispatch(said)
}
function pointer(screenX: number, more: PointerEventInit = {}): string[] {
  heard.length = 0
  const init = { screenX, screenY: 50, bubbles: true, pointerType: 'mouse', ...more }
  trusted(new PointerEvent('pointermove', init))
  trusted(new MouseEvent('mousemove', init))
  return [...heard]
}
const BOTH = ['pointermove', 'mousemove']
beforeEach(() => {
  pointer(1)
  pointer(2)
})
test('a mouse that lies where it lay chooses nothing, and one that went anywhere does', () => {
  expect(pointer(2)).toEqual([])
  expect(pointer(3)).toEqual(BOTH)
  expect(pointer(3)).toEqual([])
})
test('a mouse back from a page has not moved until it goes on, whichever way the app heard it had gone', () => {
  pointerToPage(0)
  expect(pointer(9)).toEqual([])
  expect(pointer(10)).toEqual(BOTH)
  trusted(new PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse', relatedTarget: null }))
  expect(pointer(20)).toEqual([])
  expect(pointer(21)).toEqual(BOTH)
})
test('a pen, a finger, a drag and what the app makes itself are never held back', () => {
  for (const pointerType of ['pen', 'touch'])
    for (const pressure of [0.2, 0.4]) expect(pointer(2, { pointerType, pressure })).toEqual(BOTH)
  expect(pointer(2, { buttons: 1 })).toEqual(BOTH)
  heard.length = 0
  row.dispatchEvent(new PointerEvent('pointermove', { screenX: 2, screenY: 50, bubbles: true, pointerType: 'mouse' }))
  expect(heard).toEqual(['pointermove'])
})
test('what is only told where the mouse is hears of one that rests, and a row still learns that it is under it', () => {
  everywhere = 0
  heard.length = 0
  trusted(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse', relatedTarget: null }))
  expect([...heard]).toEqual(['pointerover'])
  expect(pointer(2)).toEqual([])
  expect(everywhere).toBe(1)
})
