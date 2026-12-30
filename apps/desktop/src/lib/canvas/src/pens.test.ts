import { beforeEach, describe, expect, test } from 'vitest'
import { penWidth } from '../../pen-button/src/api'
import { INK_STYLES } from '../../plane/src/api'
import {
  carriedMiddle,
  type Dock,
  drawnWidth,
  LEAST_RUB,
  LEAST_WIDTH,
  MOST_RECENT,
  MOST_RUB,
  MOST_WIDTH,
  nearestDock,
  nibFor,
  pens,
  readPens,
  shownWidth,
} from './pens.svelte'

const tools = (saved: unknown) => readPens(saved).pens.map((one) => one.tool)
beforeEach(() => {
  localStorage.clear()
  penWidth.set('page')
  pens.keep({})
})
describe('the pens a device keeps', () => {
  test('are a fine pen, a pencil and a highlighter to begin with, with the stroke eraser (#1738)', () => {
    for (const nothing of [null, 7, 'pens']) expect(tools(nothing)).toEqual(['pen', 'pencil', 'highlighter'])
    expect(readPens(null).pens[0]).toMatchObject({ tool: 'pen', size: 2 })
    expect(pens.eraser.whole).toBe(true)
  })
  test('come back as they went in', () => {
    const saved = {
      pens: [
        { tool: 'marker', size: 5, opacity: 0.4, colour: '#abcdef' },
        { tool: 'pen', size: 2, opacity: 1, colour: 'ink' },
        { tool: 'brush', size: 8, opacity: 1, colour: '1' },
      ],
      at: 1,
      recent: ['#abcdef'],
      dock: 'top',
      shut: true,
      area: true,
      rub: 24,
      strokeRub: 6,
      straighten: false,
      box: true,
      partly: true,
    }
    expect(readPens(saved)).toEqual(saved)
  })
  test('are always three, a broken one dropped and its slot filled', () => {
    expect(tools({ pens: Array.from({ length: 8 }, () => ({ tool: 'marker' })) })).toHaveLength(3)
    expect(tools({ pens: [{ tool: 'pen' }, { tool: 'nonsense' }, 7, null, { tool: 'brush' }] })).toEqual([
      'pen',
      'brush',
      'highlighter',
    ])
  })
  test('are brought back into range where a value was missing or no pen could have it', () => {
    expect(readPens({ pens: [{ tool: 'marker' }] }).pens[0]).toEqual(nibFor('marker'))
    expect(readPens({ pens: [{ tool: 'pen', size: 9999, opacity: 40 }] }).pens[0]).toMatchObject({
      size: MOST_WIDTH,
      opacity: 1,
    })
    expect(readPens({ at: 6 }).at).toBe(2)
    expect(readPens({ at: -3 }).at).toBe(0)
    expect(readPens({ recent: ['#111111', 4, null] }).recent).toEqual(['#111111'])
    expect(readPens({ dock: 'sideways' }).dock).toBe('bottom')
  })
  test('hold the area eraser only where it was chosen since the stroke eraser came first', () => {
    expect(readPens({ whole: false, rub: 24 }).area).toBe(false)
    pens.keep({ area: true })
    expect(readPens(JSON.parse(localStorage.getItem('orden:pens') ?? '{}')).area).toBe(true)
  })
})
describe('the pen in hand', () => {
  test('is the only one a change is made to, and always one the row has', () => {
    pens.keep({ at: 1 })
    pens.set({ size: 9 })
    expect(pens.held.pens.map((one) => one.size)).toEqual([INK_STYLES.pen.size, 9, INK_STYLES.highlighter.size])
    pens.keep({ at: 9 })
    expect(pens.held.at).toBe(2)
  })
  test('remembers the colours somebody mixed, each once and the newest first, and no preset', () => {
    const mixed = Array.from({ length: MOST_RECENT + 2 }, (_one, at) => `#00000${at}`)
    for (const colour of [...mixed, '3', 'ink', mixed[4]!]) pens.set({ colour })
    expect(pens.held.recent).toEqual(['#000004', '#000007', '#000006', '#000005', '#000003', '#000002'])
  })
})
test('the eraser keeps a width a finger can judge', () => {
  pens.keep({ rub: 9999, strokeRub: 0 })
  expect(pens.eraser).toMatchObject({ size: MOST_RUB, stroke: LEAST_RUB })
})
describe('which edge the bar lands on', () => {
  test('is the one it was let go nearest, measured rather than guessed from halves', () => {
    expect(nearestDock('top', { x: 500, y: 660 }, 1000, 700)).toBe('bottom')
    expect(nearestDock('bottom', { x: 970, y: 350 }, 1000, 700)).toBe('right')
    expect(nearestDock('bottom', { x: 480, y: 300 }, 1000, 700)).toBe('top')
    expect(nearestDock('right', { x: 300, y: 480 }, 700, 1000)).toBe('left')
  })
  test.each([
    ['bottom', 'right', 1000, 700],
    ['right', 'top', 1000, 700],
    ['top', 'left', 400, 800],
    ['left', 'bottom', 400, 800],
  ] as const)(
    'changes once from %s to %s, however the hand shakes on its way (lxorb/orden-issues#3448)',
    (from, to, width, height) => {
      const middle = {
        left: [0, height / 2],
        right: [width, height / 2],
        top: [width / 2, 0],
        bottom: [width / 2, height],
      }
      const [[ax = 0, ay = 0], [bx = 0, by = 0]] = [middle[from], middle[to]]
      const seen = [from as string]
      let held: Dock = from
      for (let step = 0; step <= 400; step += 1) {
        const far = step / 400 + 0.03 * Math.sin(step)
        held = nearestDock(held, { x: ax + (bx - ax) * far, y: ay + (by - ay) * far }, width, height)
        if (held !== seen.at(-1)) seen.push(held)
      }
      expect(seen).toEqual([from, to])
    },
  )
  test.each([
    { size: 'phone', width: 412, height: 844, grip: [23, 815], middle: [206, 815] },
    { size: 'wide pane', width: 1400, height: 700, grip: [485, 680], middle: [700, 680] },
  ])('follows a carry by the handle at the end of the bar to every edge of a $size', (one) => {
    const [gx = 0, gy = 0] = one.grip
    const [mx = 0, my = 0] = one.middle
    const to = (x: number, y: number, held: Dock = 'bottom') =>
      nearestDock(
        held,
        { x: carriedMiddle(x, gx, mx, one.width), y: carriedMiddle(y, gy, my, one.height) },
        one.width,
        one.height,
      )
    expect(to(gx, 34)).toBe('top')
    expect(to(12, one.height / 2)).toBe('left')
    expect(to(one.width - 12, one.height / 2)).toBe('right')
    expect(to(gx, gy, 'top')).toBe('bottom')
  })
})
test('a pen keeps its width on the page, or on the screen when told so, and never finer than a file keeps', () => {
  expect(drawnWidth(3, 4)).toBe(3)
  expect(shownWidth(3, 4)).toBe(3)
  penWidth.set('screen')
  for (const scale of [0.04, 0.25, 1, 4]) {
    for (const size of [LEAST_WIDTH, 7.5, MOST_WIDTH]) {
      expect(shownWidth(drawnWidth(size, scale), scale)).toBeCloseTo(size, 1)
    }
  }
  expect(drawnWidth(nibFor('pen').size / 4, 32)).toBe(0.1)
})
