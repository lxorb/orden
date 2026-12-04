import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import Nested from './Nested.svelte'

let app: ReturnType<typeof mount> | undefined
let closed: string[] = []
const at = (selector: string) => document.querySelector<HTMLElement>(selector)
function touched(kind: string, target: Element, x: number): void {
  const event = new Event(kind, { bubbles: true, cancelable: true })
  const touch = { clientX: x, clientY: 40, target }
  Object.assign(event, { touches: kind === 'touchend' ? [] : [touch] })
  target.dispatchEvent(event)
}
function swiped(target: Element, from = 100): void {
  document.elementFromPoint = () => target
  touched('touchstart', target, from)
  touched('touchmove', target, from + 40)
  touched('touchmove', target, from + 180)
  touched('touchend', target, from + 180)
}
beforeEach(() => {
  closed = []
  vi.useFakeTimers()
  const styles = window.getComputedStyle.bind(window)
  vi.spyOn(window, 'getComputedStyle').mockImplementation(
    (one) =>
      new Proxy(styles(one), {
        get: (held, key) => {
          const value: unknown =
            key === 'touchAction' ? (one.hasAttribute('data-own') ? 'pan-y' : 'auto') : Reflect.get(held, key, held)
          return typeof value === 'function' ? (value.bind(held) as unknown) : value
        },
      }),
  )
  app = mount(Nested, { target: document.body, props: { closed: (which: string) => closed.push(which) } })
  flushSync()
})
afterEach(async () => {
  if (app) await unmount(app)
  document.body.replaceChildren()
  vi.useRealTimers()
  vi.restoreAllMocks()
})
describe('a page pushed over a pushed page', () => {
  test('goes back on a swipe by itself, and the page under it stays', async () => {
    const second = at('[data-second]')
    if (!second) throw new Error('the inner page is not drawn')
    swiped(second)
    await elapse(600)
    expect(closed).toEqual(['inner'])
    expect(at('[data-first]')).not.toBeNull()
  })
  test('then the page it covered goes back on a swipe of its own', async () => {
    const second = at('[data-second]')
    if (second) swiped(second)
    await elapse(600)
    const first = at('[data-first]')
    if (!first) throw new Error('the outer page went with the inner one')
    swiped(first)
    await elapse(600)
    expect(closed).toEqual(['inner', 'outer'])
  })
  test('leaves a swipe to a row that moves sideways itself, but not one from the edge', async () => {
    const own = at('[data-own]')
    if (!own) throw new Error('the row is not drawn')
    swiped(own)
    await elapse(600)
    expect(closed).toEqual([])
    swiped(own, 10)
    await elapse(600)
    expect(closed).toEqual(['inner'])
  })
})
