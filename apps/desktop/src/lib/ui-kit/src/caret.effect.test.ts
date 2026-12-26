import { expect, test, vi } from 'vitest'
import { asks, front, frontTakes } from './api'

test.each([
  ['the same note is still in front', null, false, true],
  ['another came in front by itself', 'another', false, false],
  ['another was chosen', 'another', true, true],
])('a field written in is gone, and %s: the note in front may take the keyboard', (_, now, chosen, taken) => {
  const field = document.body.appendChild(document.createElement('input'))
  field.focus()
  key(field, 'm')
  front.shown = () => now
  if (chosen) asks()
  field.remove()
  key(document.body, 'm')
  const focus = vi.fn()
  frontTakes({ focus })
  expect(focus).toHaveBeenCalledTimes(Number(taken))
  front.shown = () => null
})
const key = (at: Element, name: string) => at.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }))
test.each<[string, boolean, (field: HTMLElement, row: HTMLElement) => void]>([
  ['in use keeps the keyboard', false, () => undefined],
  ['left by a choice gives it up', true, () => asks()],
  ['written in since the choice keeps it', false, (field) => (asks(), key(field, 'm'))],
  ['whose menu was left with Escape keeps it', false, (_, row) => (asks(), key(row, 'Escape'))],
  ['that is going away gives it up', true, (field) => (field.inert = true)],
])('a field %s when something comes in front by itself, in its own pane as in another', (_, taken, acts) => {
  const [pane, field, row] = (['div', 'input', 'button'] as const).map((name) => document.createElement(name))
  if (!pane || !field || !row) throw new Error('nothing to stand on')
  pane.dataset.pane = 'one'
  document.body.append(pane, row)
  for (const place of [document.body, pane]) {
    place.append(field)
    field.inert = false
    field.focus()
    acts(field, row)
    const focus = vi.spyOn(pane, 'focus')
    frontTakes(pane)
    expect(focus).toHaveBeenCalledTimes(Number(taken))
    focus.mockRestore()
  }
  pane.remove()
  row.remove()
})
