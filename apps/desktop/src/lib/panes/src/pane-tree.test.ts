import { describe, expect, test } from 'vitest'
import {
  type Along,
  canSplit,
  type Frame,
  moveDivider,
  nextPane,
  pane,
  paneIn,
  panesIn,
  placesIn,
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
  test('gives the room to the pane beside it', () => {
    const frame = withoutPane(beside(), 'b')
    expect(frame).toEqual(pane('a'))
  })
  test('leaves the last pane standing, since a window needs one', () => {
    expect(withoutPane(one(), 'a')).toEqual(one())
  })
  test('takes a whole side of a 2x2 back to three', () => {
    const frame = withoutPane(four(), 'c')
    expect(panesIn(frame).map((each) => each.id)).toEqual(['a', 'b', 'd'])
  })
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
