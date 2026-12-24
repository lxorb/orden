import { describe, expect, test } from 'vitest'
import {
  type Along,
  canSplit,
  type Frame,
  type HeldTab,
  moveDivider,
  nextPane,
  pane,
  paneIn,
  panesIn,
  placesIn,
  settled,
  settledAll,
  splitsIn,
  topRow,
  tracks,
  withoutPane,
  withSplit,
} from './pane-tree'

const WIDE = { width: 3440, height: 1440 }
const sharesOf = (frame: Frame) => (frame.kind === 'split' ? frame.parts.map((each) => each.share) : [])
function split(frame: Frame, id: string, along: Along, made: string): Frame {
  return withSplit(frame, id, along, pane(made), `s-${made}`)
}
const one = () => pane('a')
function beside(): Frame {
  return split(one(), 'a', 'row', 'b')
}
function four(): Frame {
  let frame = beside()
  frame = split(frame, 'a', 'column', 'c')
  return split(frame, 'b', 'column', 'd')
}
describe('splitting a pane', () => {
  test('puts the new pane on the far side of it', () => {
    const frame = beside()
    expect(frame.kind).toBe('split')
    expect(panesIn(frame).map((each) => each.id)).toEqual(['a', 'b'])
  })
  test('leaves the panes it was not asked about alone', () => {
    const frame = split(beside(), 'b', 'column', 'c')
    expect(panesIn(frame).map((each) => each.id)).toEqual(['a', 'b', 'c'])
    expect(paneIn(frame, 'a')).toEqual(pane('a'))
  })
  test('opens with both sides the same', () => {
    expect(sharesOf(beside())).toEqual([0.5, 0.5])
  })
  test('does nothing for a pane that is not there', () => {
    const frame = split(one(), 'nowhere', 'row', 'b')
    expect(frame).toEqual(one())
  })
  test('puts the new pane on the near side when asked to', () => {
    const frame = withSplit(one(), 'a', 'row', pane('b'), 's-b', true)
    expect(panesIn(frame).map((each) => each.id)).toEqual(['b', 'a'])
  })
  test('reaches a pane on the near side of a split it is already in', () => {
    const beside = withSplit(one(), 'a', 'row', pane('b'), 's-b', true)
    const frame = withSplit(beside, 'a', 'column', pane('c'), 's-c', true)
    expect(panesIn(frame).map((each) => each.id)).toEqual(['b', 'c', 'a'])
  })
  test('beside others makes the whole row even, whatever it was', () => {
    const [row] = splitsIn(beside())
    if (!row) throw new Error('no split')
    moveDivider(row, 0, 0.8, 3440)
    expect(sharesOf(split(row, 'a', 'row', 'c'))).toEqual([1 / 3, 1 / 3, 1 / 3])
  })
})
describe('how far a pane may split', () => {
  test('as far as each pane that comes out of it still has the room to work in', () => {
    expect(canSplit(beside(), 'a', 'row', { width: 960, height: 400 })).toBe(true)
    expect(canSplit(beside(), 'a', 'row', { width: 950, height: 400 })).toBe(false)
    expect(canSplit(beside(), 'a', 'column', { width: 400, height: 440 })).toBe(true)
    expect(canSplit(beside(), 'a', 'column', { width: 400, height: 430 })).toBe(false)
    expect(canSplit(one(), 'nowhere', 'row', WIDE)).toBe(false)
  })
  test('into two in a window of any size', () => {
    for (const along of ['row', 'column'] as const) {
      expect(canSplit(one(), 'a', along, { width: 300, height: 200 })).toBe(true)
    }
  })
  test('not held back by a pane elsewhere that was made narrow by hand', () => {
    const [row] = splitsIn(split(beside(), 'a', 'column', 'c'))
    if (!row) throw new Error('no split')
    moveDivider(row, 0, 1, 1720)
    expect(canSplit(row, 'a', 'row', { width: 1720, height: 700 })).toBe(true)
    expect(canSplit(row, 'b', 'column', { width: 1720, height: 700 })).toBe(true)
  })
  test('every arrangement splits and closes lead to has only panes of a working size, and no row in a row', () => {
    const room = { width: 1000, height: 500 }
    const shape = (frame: Frame): string =>
      frame.kind === 'pane' ? '.' : `${frame.along}(${frame.parts.map((each) => shape(each.frame)).join()})`
    const seen = new Set<string>()
    const next: Frame[] = [one()]
    for (let frame = next.pop(); frame; frame = next.pop()) {
      if (seen.has(shape(frame))) continue
      seen.add(shape(frame))
      for (const each of splitsIn(frame)) {
        expect(sharesOf(each).reduce((sum, share) => sum + share, 0)).toBeCloseTo(1)
        for (const { frame: inner } of each.parts) expect(inner).not.toMatchObject({ along: each.along })
      }
      for (const { id } of panesIn(frame)) {
        next.push(withoutPane(frame, id))
        for (const along of ['row', 'column'] as const) {
          if (!canSplit(frame, id, along, room)) continue
          const made = split(frame, id, along, `${seen.size}-${next.length}`)
          for (const { width, height } of placesIn(made, room)) {
            expect(along === 'row' ? width : height).toBeGreaterThanOrEqual(along === 'row' ? 320 : 220)
          }
          next.push(made)
        }
      }
    }
    expect(seen.size).toBeGreaterThan(20)
  })
})
describe('closing a pane', () => {
  test('shares its room out among those that stay beside it', () => {
    expect(sharesOf(withoutPane(split(beside(), 'b', 'row', 'c'), 'b'))).toEqual([0.5, 0.5])
  })
})
describe('moving the focus', () => {
  test('goes round the panes in the order they are laid out', () => {
    const frame = four()
    const order = ['a', 'c', 'b', 'd']
    for (const [at, id] of order.entries()) {
      expect(nextPane(frame, id)?.id).toBe(order[(at + 1) % order.length])
    }
  })
  test('answers the first pane when the one asked about has gone', () => {
    expect(nextPane(beside(), 'gone')?.id).toBe('a')
  })
  test('answers the one pane there is', () => {
    expect(nextPane(one(), 'a')?.id).toBe('a')
  })
})
describe('a divider', () => {
  const [three] = splitsIn(split(beside(), 'b', 'row', 'c'))
  const moved = (at: number, to: number, room: number) => {
    const row = structuredClone(three)
    if (!row) throw new Error('no split')
    moveDivider(row, at, to, room)
    return sharesOf(row).map((share) => Math.round(share * room))
  }
  test('changes the two panes it is between and no other', () => {
    expect(moved(0, 0.5, 3000)).toEqual([1500, 500, 1000])
    expect(moved(1, 0.5, 3000)).toEqual([1000, 500, 1500])
  })
  test('leaves both of them something to show', () => {
    expect(moved(1, 0, 3000)).toEqual([1000, 220, 1780])
    expect(moved(1, 1, 3000)).toEqual([1000, 1780, 220])
  })
  test('stays in the middle of two that have no room left between them', () => {
    expect(moved(1, 0, 600)).toEqual([200, 200, 200])
  })
})
const topIds = (frame: Frame) => panesIn(topRow(frame)).map((one) => one.id)
describe('the top row', () => {
  test('is the one pane there is', () => {
    expect(topIds(pane('a'))).toEqual(['a'])
  })
  test('holds both panes side by side, with the share the split gives them', () => {
    const frame = split(pane('a'), 'a', 'row', 'b')
    expect(topIds(frame)).toEqual(['a', 'b'])
    expect(sharesOf(topRow(frame))).toEqual([0.5, 0.5])
  })
  test('holds only the upper of two panes one above the other', () => {
    expect(topIds(split(pane('a'), 'a', 'column', 'b'))).toEqual(['a'])
  })
  test('holds the top two of a 2x2 split either way first', () => {
    const across = split(split(split(pane('a'), 'a', 'row', 'b'), 'a', 'column', 'c'), 'b', 'column', 'd')
    expect(topIds(across)).toEqual(['a', 'b'])
    const down = split(split(split(pane('a'), 'a', 'column', 'c'), 'a', 'row', 'b'), 'c', 'row', 'd')
    expect(topIds(down)).toEqual(['a', 'b'])
  })
  test("keeps the panes themselves, so a strip over one is that pane's", () => {
    const frame = split(pane('a'), 'a', 'column', 'b')
    expect(topRow(frame)).toBe(panesIn(frame)[0])
  })
})
describe('the tracks of a split', () => {
  test('share what is left once the room between the cards is taken', () => {
    const [row] = splitsIn(beside())
    expect(row && tracks(row)).toBe('minmax(0, 0.50000fr) var(--card-gap) minmax(0, 0.50000fr)')
  })
})
const PANES = 4
function everyFrame(): Frame[] {
  const all = new Map<string, Frame>()
  const next: Frame[] = [pane('0')]
  for (let frame = next.pop(); frame; frame = next.pop()) {
    const panes = panesIn(frame)
    const shape = JSON.stringify(frame, (key, value: unknown) => (key === 'id' ? undefined : value))
    if (all.has(shape)) continue
    all.set(shape, frame)
    if (panes.length === PANES) continue
    for (const { id } of panes)
      for (const along of ['row', 'column'] as const)
        for (const near of [true, false])
          next.push(withSplit(frame, id, along, pane(`${panes.length}`), `s${panes.length}`, near))
  }
  return [...all.values()]
}
const strips = [0, 1, 2].flatMap((strip) => [0, 1, 2].map((kept) => ({ strip, kept })))
function tabsOf(paneId: string, { strip, kept }: { strip: number; kept: number }): HeldTab[] {
  const some = (count: number, essential: string | null) =>
    Array.from({ length: count }, (_, at) => ({ id: `${paneId}${essential ?? 'strip'}${at}`, paneId, essential }))
  return [...some(strip, null), ...some(kept, 'kept')]
}
test('whatever leaves a pane, every tab stands in one pane, no pane beside others is empty, and each shows its own', () => {
  let seen = 0
  for (const frame of everyFrame()) {
    const ids = panesIn(frame).map((one) => one.id)
    for (const left of ids)
      for (const holds of strips)
        for (const front of [null, 'gone', ...tabsOf(left, holds).map((one) => one.id)])
          for (const focusedId of ids) {
            const now = structuredClone(frame)
            const tabs = ids.flatMap((id) => tabsOf(id, id === left ? holds : { strip: 1, kept: 0 }))
            for (const one of panesIn(now)) one.activeTabId = one.id === left ? front : `${one.id}strip0`
            const was = structuredClone(now)
            const desk = settled({ frame: now, focusedId }, left, tabs, (strip) => strip.at(-1) ?? null)
            const panes = panesIn(desk.frame)
            const stays = panes.some((one) => one.id === left)
            const empty = holds.strip === 0 && !front?.startsWith(`${left}kept`)
            expect(stays).toBe(!empty || ids.length === 1)
            expect(panes.map((one) => one.id)).toEqual(ids.filter((id) => stays || id !== left))
            expect(panes.some((one) => one.id === desk.focusedId)).toBe(true)
            if (stays || focusedId !== left) expect(desk.focusedId).toBe(focusedId)
            for (const tab of tabs) expect(panes.filter((one) => one.id === tab.paneId)).toHaveLength(1)
            for (const one of panes) {
              const before = panesIn(was).find((other) => other.id === one.id)?.activeTabId ?? null
              const held = tabs.some((tab) => tab.id === before && tab.paneId === one.id)
              if (held || before === null) expect(one.activeTabId).toBe(before)
              else expect(one.activeTabId).toBe(holds.strip ? `${one.id}strip${holds.strip - 1}` : null)
            }
            seen += 1
          }
  }
  expect(seen).toBeGreaterThan(10_000)
})
test('a whole window settles to the panes that hold something, or to one', () => {
  for (const frame of everyFrame()) {
    const ids = panesIn(frame).map((one) => one.id)
    for (let full = 0; full < 2 ** ids.length; full += 1) {
      const kept = ids.filter((_, at) => full & (1 << at))
      const tabs = kept.flatMap((id) => tabsOf(id, { strip: 1, kept: 0 }))
      const desk = settledAll({ frame: structuredClone(frame), focusedId: ids[0] ?? '' }, tabs, () => null)
      expect(panesIn(desk.frame).map((one) => one.id)).toEqual(kept.length ? kept : ids.slice(-1))
    }
  }
})
