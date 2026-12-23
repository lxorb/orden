import { expect, test } from 'vitest'
import { pull } from './drag.svelte'

const pointer = (type: string, pointerId: number, clientX = 0) =>
  new PointerEvent(type, { pointerId, clientX, bubbles: true, cancelable: true })
function pulled(id = 1) {
  const heard: string[] = []
  pull(pointer('pointerdown', id), {
    move: (event) => heard.push(`to ${String(event.clientX)}`),
    end: (event, was) => heard.push(event ? `down at ${String(event.clientX)}, ${was}` : 'given up'),
  })
  return heard
}
test('a pull hears its own pointer only, ends once, and no other begins before', () => {
  const heard = pulled()
  const second = pulled(2)
  window.dispatchEvent(pointer('pointermove', 2, 90))
  window.dispatchEvent(pointer('pointerup', 2, 90))
  window.dispatchEvent(pointer('pointermove', 1, 40))
  window.dispatchEvent(pointer('pointerup', 1, 50))
  window.dispatchEvent(pointer('pointermove', 1, 60))
  expect(heard).toEqual(['to 40', 'down at 50, moved'])
  expect(second).toEqual([])
})
test('Escape gives a pull up, and so does the system', () => {
  const heard = pulled()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(heard).toEqual(['given up'])
  const other = pulled()
  window.dispatchEvent(pointer('pointercancel', 1))
  expect(other).toEqual(['given up'])
})
