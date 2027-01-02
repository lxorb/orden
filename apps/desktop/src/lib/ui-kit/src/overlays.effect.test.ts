import { afterEach, expect, test } from 'vitest'
import { layer, overlays } from './api'

afterEach(() => document.body.replaceChildren())
function page(within: Element): HTMLEmbedElement {
  const one = within.appendChild(document.createElement('embed'))
  one.tabIndex = -1
  return one
}
test('a page that takes the keyboard closes what stands over it, and a page in a layer only what stands over that layer', () => {
  const bubble = document.body.appendChild(document.createElement('div'))
  const field = document.body.appendChild(document.createElement('input'))
  const shut: string[] = []
  layer(
    'app',
    true,
    () => shut.push('bubble'),
    () => [bubble],
    null,
    true,
  )
  layer(
    'app',
    true,
    () => shut.push('menu'),
    () => [document.createElement('div')],
    null,
  )
  field.focus()
  expect(shut).toEqual([])
  page(bubble).focus()
  expect(shut).toEqual(['menu'])
  page(document.body).focus()
  expect(shut).toEqual(['menu', 'bubble'])
  expect(overlays.depth).toBe(0)
})
