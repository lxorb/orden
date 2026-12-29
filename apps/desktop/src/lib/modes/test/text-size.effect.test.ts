import { expect, test, vi } from 'vitest'
import { modes, watchTextSize } from '../src/api'

vi.mock(import('../../platform/src/api'), async (actual) => ({ ...(await actual()), isDesktop: true }))

function pinched(over: Element): boolean {
  const event = new WheelEvent('wheel', { ctrlKey: true, deltaY: -1.5, bubbles: true, cancelable: true })
  over.dispatchEvent(event)
  return event.defaultPrevented
}
test('a pinch over a note is a step of its text size, and nowhere does it magnify the window', () => {
  document.body.innerHTML = '<div class="orden-write"><p></p></div><aside></aside>'
  const [note, aside] = [document.querySelector('p'), document.querySelector('aside')]
  if (!note || !aside) throw new Error('nothing drawn')
  const step = vi.spyOn(modes, 'step').mockReturnValue()
  const stop = watchTextSize()
  expect(pinched(aside)).toBe(true)
  expect(step).not.toHaveBeenCalled()
  expect(pinched(note)).toBe(true)
  expect(step.mock.calls).toEqual([['zoom', 1]])
  stop()
})
