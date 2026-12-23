import { expect, test } from 'vitest'
import { pull } from './drag.svelte'

const pointer = (type: string, pointerId: number, clientX = 0) =>
  new PointerEvent(type, { pointerId, clientX, bubbles: true, cancelable: true })
function pulled() {
  const heard: string[] = []
  pull(pointer('pointerdown', 1), {
    move: (event) => heard.push(`to ${String(event.clientX)}`),
    end: (event, was) => heard.push(event ? `down at ${String(event.clientX)}, ${was}` : 'given up'),
  })
  return heard
}
test('a pull hears its own pointer only, and ends once', () => {
  const heard = pulled()
  window.dispatchEvent(pointer('pointermove', 2, 90))
  window.dispatchEvent(pointer('pointerup', 2, 90))
  window.dispatchEvent(pointer('pointermove', 1, 40))
  window.dispatchEvent(pointer('pointerup', 1, 50))
  window.dispatchEvent(pointer('pointermove', 1, 60))
  expect(heard).toEqual(['to 40', 'down at 50, moved'])
})
test('Escape gives a pull up, and so does the system', () => {
  const heard = pulled()
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
  expect(heard).toEqual(['given up'])
  const other = pulled()
  window.dispatchEvent(pointer('pointercancel', 1))
  expect(other).toEqual(['given up'])
})
