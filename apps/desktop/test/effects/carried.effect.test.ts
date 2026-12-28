import { afterEach, beforeEach, describe, expect, onTestFinished, test, vi } from 'vitest'
import { Panes } from '../../src/lib/panes/src/api'
import type { Dropped } from '../../src/lib/workspace/src/api'
import { droppedOnSpace, followTreeDrag, leftSpaces, overSpaces } from '../../src/lib/tab-strip/src/space-drop'

const moved = vi.hoisted((): string[] => [])
vi.mock('../../src/lib/tab-strip/src/to-space', () => ({
  spacesOf: () => [{ id: 'home' }],
  toSpace: (ids: string[], space: string) => {
    moved.push(`${ids.join()} to ${space}`)
    return Promise.resolve(true)
  },
}))
vi.mock('../../src/lib/workspace/src/api', () => ({
  workspace: {
    tabs: [{ id: 't1' }],
    spaces: [
      { id: 'home', root: '/home' },
      { id: 'work', root: '/work' },
    ],
    moveMany: (paths: string[], into: string) => {
      moved.push(`${paths.join()} into ${into}`)
      return Promise.resolve()
    },
  },
}))
describe('a drag over the panes', () => {
  const pointer = (type: string, buttons: number) => () =>
    document.body.dispatchEvent(new MouseEvent(type, { bubbles: true, buttons }))
  test.each([
    ['its end', () => window.dispatchEvent(new Event('dragend'))],
    ['a drop', () => window.dispatchEvent(new Event('drop'))],
    ['a move with no button held, its row gone', pointer('pointermove', 0)],
    ['the next press', pointer('pointerdown', 1)],
    ['a pane that took it', (panes: Panes) => panes.dropped()],
  ])('is over with %s, said once, and leaves no zone lit', (_, ends) => {
    const panes = new Panes(() => undefined)
    const ended: string[] = []
    panes.dragged({ tabId: 'first' }, () => ended.push('first'))
    panes.dragged({ tabId: 't1' }, () => ended.push('t1'))
    panes.landing = { kind: 'pane', paneId: 'p1', zone: 'middle' }
    pointer('pointermove', 1)()
    expect(panes.dragging).toEqual({ tabId: 't1' })
    ends(panes)
    panes.dropped()
    expect(ended).toEqual(['first', 't1'])
    expect(panes.dragging).toBeNull()
    expect(panes.landing).toBeNull()
  })
})
describe('carried onto the space switcher', () => {
  const TAB = { tab: 't1' }
  const ROWS = ['/work/Plan.md', '/work/Trip']
  const lands = () => droppedOnSpace({ paths: ROWS }, { space: under } as Dropped)
  const SPANS = { switcher: [0, 20], list: [20, 200], work: [20, 100], home: [100, 200], pane: [400, 800] } as const
  const byId = (id: string) => document.getElementById(id)!
  let under: keyof typeof SPANS
  const point = () => ({ x: (SPANS[under][0] + SPANS[under][1]) / 2, y: 5 })
  const over = (id: keyof typeof SPANS) => {
    under = id
    return overSpaces(TAB, point())
  }
  function dragged(type: string, id: keyof typeof SPANS): Event {
    under = id
    const { x, y } = point()
    const event = new Event(type, { bubbles: true, cancelable: true })
    Object.assign(event, { clientX: x, clientY: y, dataTransfer: { dropEffect: 'none' } })
    byId(id).dispatchEvent(event)
    return event
  }
  beforeEach(() => {
    vi.useFakeTimers()
    moved.length = 0
    document.body.innerHTML = `
      <button id="switcher" data-space-drop="switcher" aria-expanded="false"></button>
      <div role="menu" id="list" data-spaces-open hidden>
        <button id="work" data-space-drop="work"></button><button id="home" data-space-drop="home"></button>
      </div>
      <main id="pane"></main>`
    byId('switcher').addEventListener('click', () => {
      byId('list').hidden = !byId('list').hidden
      byId('switcher').setAttribute('aria-expanded', String(!byId('list').hidden))
    })
    for (const [id, [left, right]] of Object.entries(SPANS)) {
      byId(id).getBoundingClientRect = () => new DOMRect(left, 0, right - left, 10)
    }
    document.elementsFromPoint = () => [byId(under)]
  })
  afterEach(() => {
    leftSpaces()
    vi.useRealTimers()
  })
  test('a tab held there opens the list, goes to the space it is let go on, and to no other place', () => {
    over('switcher')
    vi.advanceTimersByTime(200)
    over('pane')
    vi.advanceTimersByTime(500)
    expect(byId('list').hidden).toBe(true)
    expect(droppedOnSpace(TAB, { space: under } as Dropped)).toBe(false)
    over('switcher')
    vi.advanceTimersByTime(500)
    expect(byId('list').hidden).toBe(false)
    expect(over('work')).toBe(false)
    expect(over('home')).toBe(true)
    expect(droppedOnSpace(TAB, { space: under } as Dropped)).toBe(true)
    expect(moved).toEqual(['t1 to home'])
    expect(byId('list').hidden).toBe(true)
  })
  test('rows of the file list let go on a space move there, and the drop reaches nothing else', () => {
    followTreeDrag(['/work/Gone.md'], lands)
    followTreeDrag(ROWS, lands)
    expect(dragged('dragover', 'pane').defaultPrevented).toBe(false)
    dragged('dragover', 'switcher')
    vi.advanceTimersByTime(500)
    expect(dragged('dragover', 'home').defaultPrevented).toBe(true)
    const elsewhere = vi.fn()
    byId('home').addEventListener('drop', elsewhere)
    onTestFinished(() => void window.dispatchEvent(new Event('dragend')))
    dragged('drop', 'home')
    expect(elsewhere).not.toHaveBeenCalled()
    expect(moved).toEqual([`${ROWS.join()} into /home`])
  })
  test('a drag of rows ended by Escape moves nothing and is followed no more', () => {
    followTreeDrag(ROWS, lands)
    dragged('dragover', 'switcher')
    vi.advanceTimersByTime(500)
    dragged('dragend', 'home')
    expect(byId('list').hidden).toBe(true)
    expect(dragged('dragover', 'home').defaultPrevented).toBe(false)
    expect(moved).toEqual([])
  })
})
