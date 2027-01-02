import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { modes, textSize } from '../src/api'

vi.mock(import('../../platform/src/api'), async (actual) => ({ ...(await actual()), isDesktop: true }))

const { watchTextSize } = await textSize()
let stop: ReturnType<typeof watchTextSize>
const step = vi.spyOn(modes, 'step').mockReturnValue()
beforeEach(() => {
  document.body.innerHTML = '<div class="orden-write"><p></p></div><aside></aside>'
  step.mockClear()
  stop = watchTextSize()
})
afterEach(() => stop())
function turned(over: string, deltaY: number, ctrlKey = true, deltaMode = 0): boolean {
  const event = new WheelEvent('wheel', { ctrlKey, deltaY, deltaMode, bubbles: true, cancelable: true })
  document.querySelector(over)?.dispatchEvent(event)
  return event.defaultPrevented
}
test('a pinch over a note is a step of its text size for each notch it covers, not for each of its events', () => {
  for (let at = 0; at < 10; at++) expect(turned('p', -4.5)).toBe(true)
  expect(step.mock.calls).toEqual([
    ['zoom', 1],
    ['zoom', 1],
  ])
})
test('a notch of a mouse is a step at once, out as well as in, whatever its size', () => {
  turned('p', -53)
  turned('p', -66.667)
  turned('p', -1, true, 1)
  turned('p', 120)
  expect(step.mock.calls).toEqual([
    ['zoom', 1],
    ['zoom', 1],
    ['zoom', 1],
    ['zoom', -1],
  ])
})
test('nowhere else does Ctrl and the wheel do anything, least of all magnify the window', () => {
  expect(turned('aside', -4.5)).toBe(true)
  expect(turned('aside', -100)).toBe(true)
  expect(step).not.toHaveBeenCalled()
})
test('without Ctrl the note scrolls', () => {
  expect(turned('p', -100, false)).toBe(false)
  expect(step).not.toHaveBeenCalled()
})
test('what a surface with a zoom of its own has answered is left alone', () => {
  const p = document.querySelector('p')
  p?.addEventListener('wheel', (event) => event.preventDefault())
  turned('p', -100)
  expect(step).not.toHaveBeenCalled()
})
