import { beforeEach, describe, expect, test, vi } from 'vitest'
import { penWidth } from '../../pen-button/src/api'
import { INK_STYLES } from '../../plane/src/api'
import { parsed } from '../../platform/src/api'
import { memoryStorage } from '../../../../test/disk'
import {
  carriedMiddle,
  clampRub,
  clampSize,
  DOCKS,
  drawnWidth,
  LEAST_RUB,
  LEAST_WIDTH,
  MOST_RECENT,
  MOST_RUB,
  MOST_WIDTH,
  nearestDock,
  nibFor,
  PEN_SLOTS,
  pens,
  readPens as readSaved,
  shownWidth,
  STROKE_RUB,
  upright,
} from './pens.svelte'

const readPens = (text: string | null) => readSaved(parsed(text))
beforeEach(() => {
  vi.stubGlobal('localStorage', memoryStorage())
  penWidth.set('page')
  pens.rubbing({})
})
describe('a pen as it comes', () => {
  test('takes the width and the alpha its own kind of nib has', () => {
    for (const [tool, style] of Object.entries(INK_STYLES)) {
      const nib = nibFor(tool as keyof typeof INK_STYLES)
      expect(nib.size, tool).toBe(style.size)
      expect(nib.opacity, tool).toBe(style.opacity)
    }
  })
  test('writes in the same ink the words are set in unless told otherwise', () => {
    expect(nibFor('pen').colour).toBe('ink')
    expect(nibFor('pen', '#ff0000').colour).toBe('#ff0000')
  })
})
describe('the row a device starts with', () => {
  test('holds something to write, sketch and mark with', () => {
    expect(pens.list.map((one) => one.tool)).toEqual(['pen', 'pencil', 'highlighter'])
    expect(pens.at).toBe(0)
    expect(pens.current.tool).toBe('pen')
  })
  test('sits against the bottom edge, unfolded, rubbing out a whole stroke at a touch', () => {
    expect(pens.dock).toBe('bottom')
    expect(pens.shut).toBe(false)
    expect(pens.whole).toBe(true)
  })
})
describe('picking a pen up', () => {
  test('takes the one asked for', () => {
    pens.pick(2)
    expect(pens.current.tool).toBe('highlighter')
  })
  test('ignores an index the row does not have', () => {
    pens.pick(9)
    expect(pens.at).toBe(0)
    pens.pick(-1)
    expect(pens.at).toBe(0)
  })
})
describe('setting the pen in hand', () => {
  test('changes that pen and no other', () => {
    pens.pick(1)
    pens.set({ size: 9 })
    expect(pens.list[1]?.size).toBe(9)
    expect(pens.list[0]?.size).toBe(INK_STYLES.pen.size)
    expect(pens.list[2]?.size).toBe(INK_STYLES.highlighter.size)
  })
  test('turns it into another kind of nib when asked', () => {
    pens.set(nibFor('calligraphy', '#123456'))
    expect(pens.current.tool).toBe('calligraphy')
    expect(pens.current.size).toBe(INK_STYLES.calligraphy.size)
    expect(pens.current.colour).toBe('#123456')
  })
  test('remembers a colour somebody mixed', () => {
    pens.set({ colour: '#abcdef' })
    expect(pens.recent).toEqual(['#abcdef'])
  })
  test('does not remember the presets, which are always on screen', () => {
    pens.set({ colour: '3' })
    pens.set({ colour: 'ink' })
    expect(pens.recent).toEqual([])
  })
  test('puts a colour used again at the front rather than twice in the row', () => {
    pens.set({ colour: '#111111' })
    pens.set({ colour: '#222222' })
    pens.set({ colour: '#111111' })
    expect(pens.recent).toEqual(['#111111', '#222222'])
  })
  test('remembers only as many colours as the row shows', () => {
    for (let one = 0; one < MOST_RECENT + 4; one++) {
      pens.set({ colour: `#0000${one.toString(16).padStart(2, '0')}` })
    }
    expect(pens.recent).toHaveLength(MOST_RECENT)
  })
})
describe('the three slots', () => {
  test('are what a device starts with and what it keeps', () => {
    expect(pens.list).toHaveLength(PEN_SLOTS)
  })
  test('are three however many pens the store held before', () => {
    const many = Array.from({ length: PEN_SLOTS + 5 }, () => ({ tool: 'marker' }))
    expect(readPens(JSON.stringify({ pens: many })).pens).toHaveLength(PEN_SLOTS)
  })
  test('are filled out of the box where the store held fewer', () => {
    const one = readPens(JSON.stringify({ pens: [{ tool: 'brush' }] }))
    expect(one.pens.map((pen) => pen.tool)).toEqual(['brush', 'pencil', 'highlighter'])
  })
  test('each hold a pen of their own, set the way it was set', () => {
    pens.pick(2)
    pens.set({ size: 22 })
    pens.pick(0)
    expect(pens.current.size).toBe(INK_STYLES.pen.size)
    pens.pick(2)
    expect(pens.current.size).toBe(22)
  })
})
test('the lasso and what it catches is a loop until somebody asks for a box', () => {
  expect(pens.box).toBe(false)
  pens.catching({ box: true, partly: true })
  expect(pens.box).toBe(true)
  expect(pens.partly).toBe(true)
})
test('straightening is on to begin with and can be turned off', () => {
  expect(pens.straighten).toBe(true)
  pens.straightening(false)
  expect(pens.straighten).toBe(false)
})
describe('the eraser', () => {
  test('says how it is set the way the pointer machine asks', () => {
    pens.rubbing({ whole: true, rub: 30 })
    expect(pens.eraser).toEqual({ whole: true, size: 30, stroke: STROKE_RUB })
  })
  test('keeps its width inside what a finger can judge', () => {
    pens.rubbing({ rub: 9999 })
    expect(pens.rub).toBe(MOST_RUB)
    pens.rubbing({ rub: 0 })
    expect(pens.rub).toBe(LEAST_RUB)
  })
})
test('where the bar sits moves to an edge and folds away', () => {
  pens.dockTo('top')
  pens.fold(true)
  expect(pens.dock).toBe('top')
  expect(pens.shut).toBe(true)
})
describe('what the store holds', () => {
  test('is the defaults when there is nothing in it', () => {
    const held = readPens(null)
    expect(held.pens).toHaveLength(3)
    expect(held.dock).toBe('bottom')
  })
  test('is the defaults when what is in it is not JSON', () => {
    expect(readPens('{{{').pens.map((one) => one.tool)).toEqual(['pen', 'pencil', 'highlighter'])
  })
  test('is the defaults when what is in it is not an object', () => {
    expect(readPens('7').pens).toHaveLength(3)
    expect(readPens('null').pens).toHaveLength(3)
  })
  test('comes back as it went in', () => {
    const row = [
      { tool: 'marker', size: 5, opacity: 0.4, colour: '#abcdef' },
      { tool: 'pen', size: 2, opacity: 1, colour: 'ink' },
      { tool: 'brush', size: 8, opacity: 1, colour: '1' },
    ]
    const written = JSON.stringify({
      pens: row,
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
    })
    expect(readPens(written)).toEqual({
      pens: row,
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
    })
  })
  test('starts a device that chose the area eraser before the stroke eraser came first on the stroke eraser', () => {
    expect(readPens(JSON.stringify({ whole: false, rub: 24 })).area).toBe(false)
  })
  test('keeps the area eraser once it is chosen', () => {
    pens.rubbing({ whole: false })
    const kept = localStorage.getItem('orden:pens')
    expect(JSON.parse(kept ?? '{}')).not.toHaveProperty('whole')
    expect(readPens(kept).area).toBe(true)
    expect(pens.whole).toBe(false)
  })
  test('drops a pen it cannot read and fills the slot back in', () => {
    const written = JSON.stringify({
      pens: [{ tool: 'pen' }, { tool: 'nonsense' }, 7, null, { tool: 'brush' }],
    })
    expect(readPens(written).pens.map((one) => one.tool)).toEqual(['pen', 'brush', 'highlighter'])
  })
  test('fills in what a half-written pen did not say', () => {
    const one = readPens(JSON.stringify({ pens: [{ tool: 'marker' }] })).pens[0]
    expect(one?.size).toBe(INK_STYLES.marker.size)
    expect(one?.opacity).toBe(INK_STYLES.marker.opacity)
    expect(one?.colour).toBe('ink')
  })
  test('starts again when every pen in it was broken', () => {
    expect(readPens(JSON.stringify({ pens: [{ tool: 'nope' }] })).pens).toHaveLength(3)
  })
  test('brings an index that is past the end back into the row', () => {
    expect(readPens(JSON.stringify({ pens: [{ tool: 'pen' }], at: 6 })).at).toBe(2)
    expect(readPens(JSON.stringify({ at: -3 })).at).toBe(0)
  })
  test('straightens what is drawn until somebody says otherwise', () => {
    expect(readPens(null).straighten).toBe(true)
    expect(readPens(JSON.stringify({ straighten: false })).straighten).toBe(false)
  })
  test('keeps only strings among the colours it remembered', () => {
    const written = JSON.stringify({ recent: ['#111111', 4, null, '#222222'] })
    expect(readPens(written).recent).toEqual(['#111111', '#222222'])
  })
  test('takes a width and an alpha no pen could have and makes them ones it could', () => {
    const one = readPens(JSON.stringify({ pens: [{ tool: 'pen', size: 9999, opacity: 40 }] })).pens[0]
    expect(one?.size).toBe(MOST_WIDTH)
    expect(one?.opacity).toBe(1)
  })
})
describe('the dials', () => {
  test('hold a width between the finest line and the fattest', () => {
    expect(clampSize(0)).toBe(LEAST_WIDTH)
    expect(clampSize(1000)).toBe(MOST_WIDTH)
    expect(clampSize(4.44)).toBe(4.4)
    expect(clampSize(Number.NaN)).toBe(INK_STYLES.pen.size)
  })
  test('hold an eraser between what is aimable and what is a wipe', () => {
    expect(clampRub(1)).toBe(LEAST_RUB)
    expect(clampRub(1000)).toBe(MOST_RUB)
    expect(clampRub(12.6)).toBe(13)
    expect(clampRub(Number.NaN)).toBe(10)
  })
})
describe('which edge the bar springs to', () => {
  const pane = { width: 1000, height: 700 }
  test('is whichever one it was let go nearest', () => {
    expect(nearestDock({ x: 500, y: 660 }, pane.width, pane.height)).toBe('bottom')
    expect(nearestDock({ x: 500, y: 20 }, pane.width, pane.height)).toBe('top')
    expect(nearestDock({ x: 30, y: 350 }, pane.width, pane.height)).toBe('left')
    expect(nearestDock({ x: 970, y: 350 }, pane.width, pane.height)).toBe('right')
  })
  test('is measured rather than guessed from halves', () => {
    expect(nearestDock({ x: 480, y: 300 }, 1000, 700)).toBe('top')
    expect(nearestDock({ x: 300, y: 480 }, 700, 1000)).toBe('left')
  })
  test.each([
    { size: 'phone', width: 412, height: 844, grip: [23, 815], middle: [206, 815] },
    { size: 'wide pane', width: 1400, height: 700, grip: [485, 680], middle: [700, 680] },
  ])('follows a carry by the handle at the end of the bar to every edge of a $size', (one) => {
    const [gx = 0, gy = 0] = one.grip
    const [mx = 0, my = 0] = one.middle
    const to = (x: number, y: number) =>
      nearestDock(
        { x: carriedMiddle(x, gx, mx, one.width), y: carriedMiddle(y, gy, my, one.height) },
        one.width,
        one.height,
      )
    expect(to(gx, 34)).toBe('top')
    expect(to(12, one.height / 2)).toBe('left')
    expect(to(one.width - 12, one.height / 2)).toBe('right')
    expect(to(gx, gy)).toBe('bottom')
    expect(to(0, one.height / 2)).toBe('left')
    expect(to(gx, 0)).toBe('top')
  })
  test('says which edges stand the bar on its end', () => {
    expect(upright('left')).toBe(true)
    expect(upright('right')).toBe(true)
    expect(upright('top')).toBe(false)
    expect(upright('bottom')).toBe(false)
  })
  test('is remembered, and any of the four reads back', () => {
    for (const dock of DOCKS) {
      pens.dockTo(dock)
      expect(pens.dock).toBe(dock)
      expect(readPens(JSON.stringify({ dock })).dock).toBe(dock)
    }
  })
  test('falls back to the bottom for an edge nobody has heard of', () => {
    expect(readPens(JSON.stringify({ dock: 'sideways' })).dock).toBe('bottom')
  })
})
describe('the pen a canvas or a notebook starts with (#1738)', () => {
  test('writes a fine line, about half a millimetre on A4 paper', () => {
    expect(nibFor('pen').size).toBe(2)
    expect(readPens(null).pens[0]).toMatchObject({ tool: 'pen', size: 2 })
  })
  test('is finer than the pencil and the highlighter it sits beside', () => {
    const [pen, pencil, highlighter] = readPens(null).pens
    expect(pen?.size).toBeLessThan(pencil?.size ?? 0)
    expect(pen?.size).toBeLessThan(highlighter?.size ?? 0)
  })
  test('falls back to that width for a width that is no number', () => {
    expect(clampSize(Number.NaN)).toBe(2)
  })
})
describe('the width a pen writes', () => {
  test.each([0.04, 0.25, 1, 4, 32])('is its own on the page at %sx', (scale) => {
    expect(drawnWidth(3, scale)).toBe(3)
    expect(shownWidth(3, scale)).toBe(3)
  })
  test.each([0.04, 0.25, 1, 2.5, 4])('is its own on the screen at %sx when told so', (scale) => {
    penWidth.set('screen')
    for (const size of [LEAST_WIDTH, 2, 7.5, MOST_WIDTH]) {
      expect(shownWidth(drawnWidth(size, scale), scale)).toBeCloseTo(size, 1)
    }
  })
  test('is never finer than a file keeps', () => {
    penWidth.set('screen')
    expect(drawnWidth(LEAST_WIDTH, 32)).toBe(0.1)
  })
})
