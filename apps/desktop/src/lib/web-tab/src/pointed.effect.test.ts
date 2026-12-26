import { expect, test } from 'vitest'
import { pointerMoved, watchOver } from './pointed'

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
    pointerMoved({ tab: 't1', x: 0.5, y: 0.5, at: Date.now() }, placed)
  } finally {
    removeEventListener('pointermove', heard, { capture: true })
    box.remove()
  }
  expect(seen).toEqual(['p2'])
})
test('a pointer gone onto a page leaves what it was over in the app, once, as a pointer leaving it in the app does', () => {
  watchOver()
  const strip = document.createElement('div')
  const tab = document.createElement('button')
  const hole = document.createElement('div')
  strip.append(tab)
  document.body.append(strip, hole)
  const left: string[] = []
  for (const [name, one] of [
    ['strip', strip],
    ['tab', tab],
    ['body', document.body],
  ] as const)
    for (const kind of ['pointerleave', 'mouseleave']) one.addEventListener(kind, () => left.push(`${kind} ${name}`))
  document.elementFromPoint = () => hole
  try {
    tab.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
    pointerMoved({ tab: 't1', x: 0.5, y: 0.5, at: Date.now() }, placed)
    pointerMoved({ tab: 't1', x: 0.6, y: 0.5, at: Date.now() }, placed)
  } finally {
    strip.remove()
    hole.remove()
  }
  expect(left).toEqual(['pointerleave tab', 'mouseleave tab', 'pointerleave strip', 'mouseleave strip'])
})
