import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { viewport } from '../../ui-kit/src/api'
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
function dragged(target: Element, from = 100): void {
  document.elementFromPoint = () => target
  touched('touchstart', target, from)
  touched('touchmove', target, from + 40)
  touched('touchmove', target, from + 180)
}
function swiped(target: Element, from = 100): void {
  dragged(target, from)
  touched('touchend', target, from + 180)
}
function drawnAt(node: HTMLElement, x: number, goal: number): void {
  let left = x
  node.getBoundingClientRect = () => new DOMRect(left)
  node.getAnimations = () => [{ finish: () => (left = goal) } as unknown as Animation]
}
async function phoneBack(): Promise<void> {
  const heard = new Promise((done) => window.addEventListener('popstate', done, { once: true }))
  history.back()
  await elapse(1)
  await heard
  flushSync()
}
beforeEach(() => {
  closed = []
  viewport.device = 'phone'
  vi.useFakeTimers()
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockReturnValue(200)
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
  viewport.device = 'desktop'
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
  test("goes back on the phone's Back, the topmost first, and one that turned into another page goes back again", async () => {
    for (const count of [1, 2, 3, 4]) {
      await phoneBack()
      expect(closed).toEqual(['inner', 'outer', 'below', 'below'].slice(0, count))
    }
  })
  test('has an arrow of its own that goes back, and the page at the root has none', () => {
    const arrows = [...document.querySelectorAll('[data-phone-header]')].map((one) => one.querySelector('button'))
    expect(arrows.map((one) => one !== null)).toEqual([false, true, true])
    arrows[2]?.click()
    expect(closed).toEqual(['outer'])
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
  test("goes back once when the phone's Back comes while a swipe still settles, and the next page swipes too", async () => {
    await phoneBack()
    await phoneBack()
    const below = at('[data-pushed="below"] [data-phone-header]')
    if (!below) throw new Error('the page below is not drawn')
    swiped(below)
    await phoneBack()
    await elapse(600)
    expect(closed).toEqual(['inner', 'outer', 'below'])
    swiped(below)
    await elapse(600)
    expect(closed).toEqual(['inner', 'outer', 'below', 'below'])
  })
  test('is taken by a second swipe from where it settles, which can bring it back', async () => {
    const second = at('[data-second]')
    const over = second?.closest<HTMLElement>('[data-push-over]')
    if (!second || !over) throw new Error('the inner page is not drawn')
    swiped(second)
    flushSync()
    expect(at('[data-first]')?.closest('[inert]')).toBeNull()
    drawnAt(over, 150, 200)
    touched('touchstart', second, 300)
    touched('touchmove', second, 280)
    flushSync()
    expect(over.style.transform).toBe('translateX(130px)')
    expect(at('[data-first]')?.closest('[inert]')).not.toBeNull()
    await elapse(600)
    expect(closed).toEqual([])
    touched('touchmove', second, 100)
    touched('touchend', second, 100)
    await elapse(600)
    expect(closed).toEqual([])
    expect(over.style.transform).toBe('')
  })
  test('is taken from where it slides in, and the slide does not go on under the finger', () => {
    const second = at('[data-second]')
    const over = second?.closest<HTMLElement>('[data-push-over]')
    if (!second || !over) throw new Error('the inner page is not drawn')
    drawnAt(over, 120, 0)
    touched('touchstart', second, 100)
    touched('touchmove', second, 80)
    flushSync()
    expect(over.style.transform).toBe('translateX(100px)')
    expect(over.getBoundingClientRect().left).toBe(0)
  })
  test('stays when the phone takes the finger away, and settles when the row under the finger is gone', async () => {
    const [second, own] = [at('[data-second]'), at('[data-own]')]
    if (!second || !own) throw new Error('the inner page is not drawn')
    dragged(second)
    touched('touchcancel', second, 280)
    await elapse(600)
    expect(closed).toEqual([])
    dragged(second)
    second.remove()
    touched('touchend', second, 280)
    await elapse(600)
    expect(closed).toEqual(['inner'])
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
