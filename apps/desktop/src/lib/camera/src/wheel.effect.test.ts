import { afterEach, expect, test } from 'vitest'
import { cameraWheel } from './api'

const key = (kind: string, ctrlKey: boolean) =>
  window.dispatchEvent(new KeyboardEvent(kind, { key: 'Control', ctrlKey }))
afterEach(() => void key('keyup', false))
function turn(box: HTMLElement, deltaY: number, ctrlKey = false): boolean {
  const event = new WheelEvent('wheel', { deltaY, ctrlKey, cancelable: true })
  box.dispatchEvent(event)
  return event.defaultPrevented
}
function surface() {
  const box = document.createElement('div')
  const went: string[] = []
  const unheard = cameraWheel(box, { scrolls: () => went.push('pan'), zoom: () => went.push('zoom') })
  return { box, went, unheard }
}
test('a touchpad taken for a mouse goes back to where it began and pans from there', () => {
  const box = document.createElement('div')
  const went: string[] = []
  const unheard = cameraWheel(box, {
    scrolls: (_dx, dy) => went.push(`pan ${String(dy)}`),
    zoom: () => went.push('zoom'),
    back: () => () => went.push('back'),
  })
  expect([turn(box, 60), turn(box, 60), turn(box, 7), turn(box, 5)]).toEqual([true, true, true, true])
  expect(went).toEqual(['zoom', 'zoom', 'back', 'pan -7', 'pan -5'])
  unheard()
  expect(turn(box, 5)).toBe(false)
})
test('a glide in parts of a pixel is no pinch while the Ctrl key is down, and stays what it was', () => {
  const { box, went, unheard } = surface()
  turn(box, 15.2)
  key('keydown', true)
  turn(box, 9.6, true)
  turn(box, 4.8, true)
  expect(went).toEqual(['pan', 'pan', 'pan'])
  unheard()
})
test('a zoom with the Ctrl key goes on in the glide once the key is let go', () => {
  const { box, went, unheard } = surface()
  key('keydown', true)
  turn(box, 15.2, true)
  key('keyup', false)
  turn(box, 9.6)
  expect(went).toEqual(['zoom', 'zoom'])
  unheard()
})
test.each(['keyup', 'blur'])('a pinch is one again after %s', (kind) => {
  const { box, went, unheard } = surface()
  key('keydown', true)
  if (kind === 'blur') window.dispatchEvent(new Event('blur'))
  else key('keyup', false)
  turn(box, 9.6)
  turn(box, 4.8, true)
  expect(went).toEqual(['pan', 'zoom'])
  unheard()
})
