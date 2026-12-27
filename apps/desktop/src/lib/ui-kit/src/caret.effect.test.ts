import { expect, test, vi } from 'vitest'
import { asks, frontTakes, handedBack, layer, roving } from './api'

Element.prototype.scrollIntoView = () => undefined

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
test('a list in a layer is walked to choose from it, and what is chosen takes the keyboard from the field before', () => {
  document.body.innerHTML = '<input /><button></button><div><i class="orden-row"></i><i class="orden-row"></i></div>'
  const [field, front, list] = [...document.body.children] as HTMLElement[]
  if (!field || !front || !list) throw new Error('nothing to stand on')
  const walk = roving(list)
  const shut = layer(true, () => undefined)
  asks()
  key(list, 'ArrowDown')
  expect(list.contains(document.activeElement)).toBe(true)
  shut()
  handedBack(() => field.focus())
  frontTakes(front)
  expect(document.activeElement).toBe(front)
  walk.destroy?.()
  document.body.replaceChildren()
})
