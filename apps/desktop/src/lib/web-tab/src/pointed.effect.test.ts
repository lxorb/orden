import { expect, test } from 'vitest'
import { pointerMoved } from './pointed'

const placed = (tab: string) => (tab === 't1' ? { x: 0, y: 40, width: 800, height: 600 } : null)
test('a pointer moved on a page reaches the element under it, as a pointer moved in the app does', () => {
  const box = document.createElement('div')
  box.dataset.pane = 'p2'
  document.body.append(box)
  const seen: (string | undefined)[] = []
  const heard = (event: Event) => {
    const at = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-pane]') : null
    seen.push(at?.dataset.pane)
  }
  addEventListener('pointermove', heard, { capture: true })
  document.elementFromPoint = () => box
  try {
    pointerMoved({ tab: 't1', x: 0.5, y: 0.5 }, placed)
  } finally {
    removeEventListener('pointermove', heard, { capture: true })
    box.remove()
  }
  expect(seen).toEqual(['p2'])
})
