import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import type { PlaneSurface } from '@orden/markdown/plane'
import { rooms, working } from '../../src/lib/collab/src/api'

let node: HTMLElement
let note: string | null = 'note'
let stop: () => void
const worked = vi.spyOn(rooms, 'worksIn').mockImplementation(() => undefined)
const focus = vi.spyOn(document, 'hasFocus')
beforeEach(() => {
  note = 'note'
  worked.mockClear()
  focus.mockReturnValue(true)
  node = document.createElement('div')
  node.append(document.createElement('p'))
  node.firstChild?.addEventListener('keydown', (event) => event.stopPropagation())
  stop = working(node, () => note).destroy
})
afterEach(() => {
  stop()
  rooms.drawing('note', null)
})
const does = (type: string) => node.firstChild?.dispatchEvent(new Event(type, { bubbles: true }))
test.each(['keydown', 'beforeinput', 'pointerdown', 'pointerup', 'wheel'])('a %s in the note is work in it', (type) => {
  does(type)
  expect(worked.mock.calls).toEqual([['note']])
})
test('a pointer passing over is work on a plane, not in words', () => {
  does('pointermove')
  expect(worked).not.toHaveBeenCalled()
  rooms.drawing('note', {} as PlaneSurface)
  does('pointermove')
  expect(worked).toHaveBeenCalledOnce()
})
test('nothing in a pane without the focus is work, nor a wheel over a window behind another', () => {
  note = null
  does('wheel')
  note = 'note'
  focus.mockReturnValue(false)
  does('wheel')
  expect(worked).not.toHaveBeenCalled()
  does('pointerdown')
  expect(worked).toHaveBeenCalledOnce()
})
test('a window that loses the focus has nobody at work in it', () => {
  window.dispatchEvent(new Event('blur'))
  expect(worked.mock.calls).toEqual([[null]])
})
