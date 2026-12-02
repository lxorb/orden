import { createRawSnippet, flushSync, mount, unmount } from 'svelte'
import { afterEach, expect, test, vi } from 'vitest'
import { PushStack } from '../../src/lib/phone-kit/src/api'

Element.prototype.animate = () => ({ finished: Promise.resolve(), cancel: () => undefined }) as unknown as Animation
document.elementFromPoint = () => null
let shown: ReturnType<typeof mount> | undefined
afterEach(() => {
  if (shown) void unmount(shown)
  shown = undefined
  vi.useRealTimers()
})
const drawn = (html: string) => createRawSnippet(() => ({ render: () => html }))
function stack(over: string) {
  const onback = vi.fn()
  const host = document.createElement('div')
  document.body.append(host)
  shown = mount(PushStack, {
    target: host,
    props: { shown: true, onback, under: drawn('<p>root</p>'), over: drawn(over), name: 'page' },
  })
  flushSync()
  return { host, onback }
}
function finger(on: Element, type: string, x: number) {
  const event = new Event(type, { bubbles: true, cancelable: true })
  Object.assign(event, { touches: [{ clientX: x, clientY: 200 }] })
  on.dispatchEvent(event)
  flushSync()
}
function swipes(on: Element) {
  vi.useFakeTimers()
  finger(on, 'touchstart', 10)
  for (const x of [40, 120, 240, 300]) finger(on, 'touchmove', x)
  finger(on, 'touchend', 300)
  vi.advanceTimersByTime(1000)
}
test('a page swiped from its own words goes back', () => {
  const { host, onback } = stack('<p class="words">page</p>')
  swipes(host.querySelector('.words')!)
  expect(onback).toHaveBeenCalledTimes(1)
})
test('a swipe on a page pushed inside it moves that page alone', () => {
  const { host, onback } = stack('<div data-push-over><p class="inner">deeper</p></div>')
  swipes(host.querySelector('.inner')!)
  expect(onback).not.toHaveBeenCalled()
})
test('a page under nothing carries no transform, so what is fixed in it stays with the window', () => {
  const host = document.createElement('div')
  document.body.append(host)
  shown = mount(PushStack, {
    target: host,
    props: { shown: null, onback: () => undefined, under: drawn('<p>root</p>'), over: drawn('<p></p>') },
  })
  flushSync()
  expect(host.querySelector<HTMLElement>('.under')!.style.transform).toBe('')
})
