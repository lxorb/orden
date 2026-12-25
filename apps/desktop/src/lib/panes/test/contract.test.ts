import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tick } from 'svelte'
import { describe, expect, test } from 'vitest'
import { closedAround, Panes, pane, panesIn, paneToward, successor } from '../src/api'

const SRC = join(import.meta.dirname, '../src')
describe('the module stands on its own', () => {
  test('reaches no app module but the platform', () => {
    const reached = readdirSync(SRC)
      .filter((name) => name.endsWith('.ts') && !name.includes('.test.'))
      .flatMap((name) =>
        [...readFileSync(join(SRC, name), 'utf8').matchAll(/from '(\.\.[^']*)'/g)].map((found) => found[1]),
      )
    expect([...new Set(reached)]).toEqual(['../../platform/src/api'])
  })
})
describe('the panes of a window', () => {
  test('one pane splits beside itself, is found toward its side, and closes back to one', () => {
    let changed = 0
    const panes = new Panes(() => (changed += 1))
    const first = panesIn(panes.frame)[0]?.id ?? ''
    const made = panes.split('row', first)?.id ?? ''
    expect(panesIn(panes.frame).map((one) => one.id)).toEqual([first, made])
    expect(paneToward(panes.frame, first, 'right')?.id).toBe(made)
    panes.left(made, [])
    expect(panesIn(panes.frame).map((one) => one.id)).toEqual([first])
    panes.left(first, [])
    expect(panesIn(panes.frame).map((one) => one.id)).toEqual([first])
    expect(changed).toBe(3)
  })
  test('tabs put away together leave without their way out being shown', async () => {
    const panes = new Panes(() => undefined)
    let during = false
    panes.swapped(() => (during = panes.swapping))
    expect([during, panes.swapping]).toEqual([true, true])
    await tick()
    await Promise.resolve()
    expect(panes.swapping).toBe(false)
  })
  test('a pane fills the window while it is worked in and shows something, and not again by itself', () => {
    const tabs = ['a', 'b'].map((id) => ({ id, paneId: id, essential: null }))
    function filled() {
      const panes = new Panes(() => undefined)
      const [left, right] = [pane('a', 'a'), pane('b', 'b')]
      panes.restore(
        { kind: 'split', id: 's', along: 'row', parts: [left, right].map((frame) => ({ share: 0.5, frame })) },
        'a',
        false,
      )
      panes.fills = 'a'
      return panes
    }
    const ends: ((panes: Panes) => unknown)[] = [
      (panes) => panes.focus('b'),
      (panes) => panes.split('row', 'a'),
      (panes) => panes.deselect('a'),
      (panes) => panes.left('a', tabs.slice(1)),
      (panes) => panes.restore(pane('a', null), 'a', false),
      (panes) => panes.restore(pane('c', 'c'), 'c', false),
    ]
    for (const end of ends) {
      const panes = filled()
      end(panes)
      expect(panes.fills).toBeNull()
      panes.focus('a')
      panes.activate('a', 'a')
      expect(panes.fills).toBeNull()
    }
    const holds: ((panes: Panes) => unknown)[] = [
      (panes) => panes.focus('a'),
      (panes) => panes.activate('a', 'c'),
      (panes) => panes.left('b', tabs.slice(0, 1)),
      (panes) => panes.collapse(),
    ]
    for (const hold of holds) {
      const panes = filled()
      hold(panes)
      expect(panes.fills).toBe('a')
    }
  })
  test('folding every pane into one keeps the one kept as it was, its stacked tabs too', () => {
    const panes = new Panes(() => undefined)
    const first = panesIn(panes.frame)[0]?.id ?? ''
    const made = panes.split('row', first)?.id ?? ''
    panes.activate(made, 't')
    panes.setStacked(made, true)
    panes.collapse()
    expect(panesIn(panes.frame)).toEqual([{ kind: 'pane', id: made, activeTabId: 't', linked: false, stacked: true }])
  })
  test('a lone pane has nothing toward any side', () => {
    expect(paneToward(pane('a'), 'a', 'left')).toBeNull()
  })
  test('closing around a tab keeps the side it was asked to keep', () => {
    const strip = ['a', 'b', 'c', 'd'].map((id) => ({ id }))
    expect(closedAround(strip, 'b', 'others').map((one) => one.id)).toEqual(['a', 'c', 'd'])
    expect(closedAround(strip, 'b', 'right').map((one) => one.id)).toEqual(['c', 'd'])
    expect(closedAround(strip, 'x', 'others')).toEqual([])
  })
  test('the tab shown after one closes is the last seen still open', () => {
    expect(successor(['a', 'c'], ['b', 'c', 'a'])).toBe('c')
    expect(successor(['a', 'c'], [], 1)).toBe('c')
  })
})
