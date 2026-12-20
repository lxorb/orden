import { afterEach, expect, test } from 'vitest'
import { pull } from './api'

let stop: () => void = () => undefined
afterEach(() => {
  stop()
  pull.at = 0
  document.body.replaceChildren()
})
function touch(on: Element, kind: string, y: number) {
  const event = new Event(kind, { bubbles: true, cancelable: true })
  on.dispatchEvent(Object.assign(event, { touches: [{ clientX: 0, clientY: y }] }))
}
test.each([
  ['at its top', 0, true],
  ['scrolled down', 120, false],
])('a pull starts inside a list of its own only when that list is %s', (_, down, pulls) => {
  const scroller = document.createElement('div')
  const list = scroller.appendChild(document.createElement('div'))
  const row = list.appendChild(document.createElement('p'))
  Object.defineProperty(list, 'scrollTop', { value: down })
  document.body.append(scroller)
  stop = pull.follow(scroller)
  touch(row, 'touchstart', 100)
  touch(row, 'touchmove', 300)
  expect(pull.at > 0).toBe(pulls)
})
