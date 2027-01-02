import { afterEach, expect, test, vi } from 'vitest'

interface Seen {
  target: Element
  contentRect: { width: number; height: number }
}
interface World {
  watched: Set<Element>
  tell?: (all: unknown[]) => void
}
const world = vi.hoisted((): World => ({ watched: new Set() }))
globalThis.ResizeObserver = class {
  constructor(heard: ResizeObserverCallback) {
    world.tell = (all) => {
      heard(all as ResizeObserverEntry[], this)
    }
  }
  observe = (one: Element) => void world.watched.add(one)
  unobserve = (one: Element) => void world.watched.delete(one)
  disconnect = () => undefined
}
const { pages } = await import('./api')
const hole = document.body.appendChild(document.createElement('div'))
const all = () => [...document.querySelectorAll('embed')]
const sized = (target: Element, width: number, height: number) =>
  world.tell?.([{ target, contentRect: { width, height } } satisfies Seen])
const page = pages.of('t')
const inTab = { hole, onScreen: true, covered: false, lent: false, posing: false, surface: 'a' }
afterEach(() => {
  page.put({ surface: null })
  expect(all()).toEqual([])
  expect(world.watched.size).toBe(0)
})
test('a page has one element from its birth to its end, in every order of where it is wanted', () => {
  const ways = [null, hole].flatMap((where) =>
    [false, true].flatMap((onScreen) =>
      [false, true].flatMap((lent) => [false, true].map((posing) => ({ hole: where, onScreen, lent, posing }))),
    ),
  )
  for (const from of ways)
    for (const to of ways) {
      page.put({ ...from, surface: 'a' })
      const [element] = all()
      page.put(to)
      expect(all()).toEqual([element])
      expect(element?.parentElement === hole).toBe(to.hole !== null)
      const drawn = !to.onScreen && (to.lent || to.posing)
      expect(element?.style.visibility).toBe(to.onScreen || drawn ? 'visible' : 'hidden')
      expect(element?.style.transform).toBe(drawn ? 'scale(0.0001)' : '')
      const { position, left, top } = element!.style
      expect([position, left, top]).toEqual(drawn ? ['absolute', '0px', '0px'] : ['', '', ''])
      page.put({ surface: null })
      expect(all()).toEqual([])
    }
})
test('a tab taken over by another pane is let go by the one before it, and its page stays', () => {
  const next = document.body.appendChild(document.createElement('div'))
  const gone = page.standIn(hole)
  page.put({ onScreen: true, surface: 'a' })
  const goes = page.standIn(next)
  pages.hide('t', hole)
  gone()
  expect([page.onScreen, all()[0]?.parentElement]).toEqual([true, next])
  pages.hide('t', next)
  goes()
  expect([page.onScreen, page.stance.hole]).toEqual([false, null])
})
test('another page in the same tab has an element of its own, and the one before is gone', () => {
  page.put(inTab)
  const [before] = all()
  page.put({ surface: 'b' })
  expect(all().map((one) => one.dataset.contentId)).toEqual(['b'])
  expect(before?.isConnected).toBe(false)
})
test('a page whose tab is gone keeps its last size, and one lent to an agent has a whole window', () => {
  page.put(inTab)
  const [element] = all()
  sized(element!, 640, 480)
  page.put({ hole: null, onScreen: false })
  expect([element?.width, element?.height]).toEqual(['640', '480'])
  page.put({ lent: true })
  expect([element?.width, element?.height]).toEqual(['1280', '800'])
})
test('a page stays where it stands in its tab while it leaves, poses for its picture and comes back', () => {
  page.put(inTab)
  const moved = vi.spyOn(hole, 'insertBefore')
  const [element] = all()
  for (const as of [
    { onScreen: false, posing: true },
    { posing: false },
    { lent: true },
    { lent: false, onScreen: true },
  ]) {
    page.put(as)
    expect(element?.parentElement).toBe(hole)
  }
  expect(moved).not.toHaveBeenCalled()
  moved.mockRestore()
})
test('a layer that hides does not hide the page in it: the page poses without one hidden moment', () => {
  page.put(inTab)
  const seen = () => getComputedStyle(all()[0]!).visibility
  hole.style.visibility = 'hidden'
  expect(seen()).toBe('visible')
  page.put({ onScreen: false, posing: true })
  expect(seen()).toBe('visible')
  page.put({ posing: false })
  expect(seen()).toBe('hidden')
  hole.style.visibility = ''
  expect(seen()).toBe('hidden')
})
test('a page under a card of its tab is not seen', () => {
  page.put({ ...inTab, covered: true })
  expect(all()[0]?.style.visibility).toBe('hidden')
  page.put({ covered: false })
  expect(all()[0]?.style.visibility).toBe('visible')
})
test('a page that leaves its tab leaves the keyboard', () => {
  page.put(inTab)
  all()[0]?.focus()
  expect(document.activeElement).toBe(all()[0])
  page.put({ onScreen: false, posing: true })
  expect(document.activeElement).toBe(document.body)
})
test('a press in the interface that leaves the page the keyboard tells the engine so', () => {
  page.put(inTab)
  const [element] = all()
  const field = document.body.appendChild(document.createElement('input'))
  const heard: string[] = []
  for (const kind of ['focus', 'blur']) element?.addEventListener(kind, () => heard.push(kind))
  const press = () => document.body.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }))
  element?.focus()
  expect(heard).toEqual(['focus'])
  press()
  expect(heard).toEqual(['focus', 'blur', 'focus'])
  field.focus()
  press()
  expect(heard).toEqual(['focus', 'blur', 'focus', 'blur'])
  expect(document.activeElement).toBe(field)
  field.remove()
})
test('a pane without room, as in a window put away, leaves the page the size it had', () => {
  page.put(inTab)
  const element = all()[0]!
  sized(element, 640, 480)
  sized(element, 0, 480)
  expect([element.width, element.height]).toEqual(['640', '480'])
})
