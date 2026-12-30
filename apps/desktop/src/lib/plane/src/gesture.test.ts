import { describe, expect, test } from 'vitest'
import {
  drawnFrom,
  drawnOn,
  drawnTo,
  type Effect,
  gestureStart as start,
  gestureStep as step,
  grasp,
  type Hit,
  inkBy,
  type Input,
  type Machine,
  NOTHING,
  type PutTool,
  rubReach,
  tidyShape,
} from './api'
import type { InkPoint } from '@orden/markdown/canvas'

type Context = Parameters<typeof step>[2]
type Down = Extract<Input, { kind: 'down' }>

const at = (x: number, y = 0) => ({ x, y })
type Spot = ReturnType<typeof at>
const HERE = at(0)
const ink = (x: number, y = 0): InkPoint => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: x + y })
const BOX = { x: 0, y: 0, width: 100, height: 100 }
const context = (over: Partial<Context> = {}): Context => ({
  tool: 'select',
  picked: [],
  editing: null,
  scale: 1,
  sheet: null,
  inkBox: null,
  pen: { tool: 'pen', size: 3, color: '#000', opacity: 1 },
  eraser: { whole: false, size: 24, stroke: 6 },
  lassoBox: false,
  aspect: false,
  straighten: true,
  penSeen: false,
  fingerDraws: false,
  ...over,
})
const on = (over: Partial<Hit>): { hit: Hit } => ({ hit: { ...NOTHING, ...over } })
const down = (over: Partial<Down> = {}): Down => ({
  kind: 'down',
  id: 1,
  pointer: 'mouse',
  at: HERE,
  screen: over.at ?? HERE,
  time: 0,
  button: 0,
  shift: false,
  adds: false,
  alt: false,
  stills: false,
  link: false,
  asks: null,
  sample: ink(0),
  hit: NOTHING,
  ...over,
})
const touch = (over: Partial<Down> = {}) => down({ pointer: 'touch', ...over })
const pen = (over: Partial<Down> = {}) => down({ pointer: 'pen', ...over })
type Over<Kind> = Partial<Extract<Input, { kind: Kind }>>
const move = (to: Spot, over: Over<'move'> = {}): Input => ({
  kind: 'move',
  id: 1,
  at: to,
  screen: to,
  samples: [ink(to.x, to.y)],
  ...over,
})
const up = (to: Spot, over: Over<'up'> = {}): Input => ({
  kind: 'up',
  id: 1,
  at: to,
  screen: to,
  hit: NOTHING,
  lift: to,
  ...over,
})
const held: Input = { kind: 'held' }
const cancel = (id = 1): Input => ({ kind: 'cancel', id })
const penned = (over: Over<'penned'> = {}): Input => ({
  kind: 'penned',
  id: 1,
  at: at(3, 4),
  time: 9,
  sample: ink(3, 4),
  asks: null,
  hit: NOTHING,
  ...over,
})
function play(inputs: readonly Input[], where: Context, from: Machine = start()) {
  let machine = from
  const effects: Effect[] = []
  for (const input of inputs) {
    const next = step(machine, input, where)
    machine = next.machine
    effects.push(...next.effects)
  }
  const strokes = effects.flatMap((one) => (one.do === 'stroke' ? [one.stroke] : []))
  const { press } = machine
  return { machine, effects, press, gesture: press?.gesture ?? null, verbs: effects.map((one) => one.do), strokes }
}
const spaced = play([{ kind: 'space', down: true }], context()).machine
const INK = ['draw', 'erase', 'lasso'] as const

test('every gesture, however it began and whatever ends it, leaves the machine as it was before', () => {
  const hits = [{}, { node: 'a' }, { edge: 'e' }, { handle: 'se' }, { port: { id: 'a', side: 'top' } }] as const
  const more = [{ endpoint: { id: 'e', end: 'to' } }, { ink: 'turn' }, { page: { on: 'words', pans: true } }] as const
  const other = touch({ id: 2, at: at(100) })
  const pinched = [other, move(at(9)), up(at(100), { id: 2 })]
  const begun = new Set<string | undefined>()
  for (const tool of ['select', 'hand', 'rect', ...INK] as const) {
    for (const pointer of ['mouse', 'pen', 'touch'] as const) {
      for (const hit of [...hits, ...more]) {
        for (const way of [[], [move(at(30))], [held], [held, move(at(30))], [other], pinched]) {
          for (const last of [up(at(30)), cancel(), { kind: 'doubt', id: 1 } as const]) {
            const where = context({ tool, picked: ['a'] })
            const { machine, gesture } = play([down({ pointer, ...on(hit) }), ...way], where)
            begun.add(gesture?.kind)
            const ends = [last, cancel(), up(at(100), { id: 2 })]
            expect(play(ends, where, machine).machine).toEqual(start())
          }
        }
      }
    }
  }
  const all = [
    'pan',
    'choose',
    'armed',
    'pinch',
    'drag',
    'resize',
    'band',
    'connect',
    'reconnect',
    'pull',
    ...INK,
    'ink',
  ]
  expect([...begun].filter(Boolean).sort()).toEqual(all.sort())
})

describe('the arrow', () => {
  test.each([
    ['a card', {}, [], ['leave', 'pick'], ['a']],
    ['a picked card, which keeps the others', {}, ['a', 'b'], ['leave'], ['a', 'b']],
    ['a card under shift, which adds it', { shift: true }, ['b'], ['leave', 'pick'], ['b', 'a']],
    ['a picked card under shift, which takes it out', { shift: true }, ['a', 'b'], ['leave', 'pick'], ['b']],
  ] as const)('carries %s', (_what, over, picked, verbs, ids) => {
    const pressed = play([down({ ...over, ...on({ node: 'a' }) })], context({ picked: [...picked] }))
    expect(pressed.verbs).toEqual(verbs)
    expect(pressed.gesture).toMatchObject({ kind: 'drag', ids })
  })
  test('drags out a band on the bare plane, beside what is picked under shift', () => {
    const banded = (shift: boolean) =>
      play([down({ shift }), move(at(9, 6)), up(at(9, 6))], context({ picked: ['a'] })).effects.slice(1)
    const band = { do: 'band', from: HERE, to: at(9, 6) }
    expect(banded(false)).toEqual([{ do: 'clear' }, { ...band, was: [], adding: false }])
    expect(banded(true)).toEqual([{ ...band, was: ['a'], adding: true }])
  })
  test('leaves a card being written in its own pointer', () => {
    const pressed = play([down(on({ node: 'a' }))], context({ editing: 'a', picked: ['a'] }))
    expect([pressed.effects, pressed.gesture]).toEqual([[], null])
  })
  test('writes in a picked card on a tap of a finger or a pen, whatever part of the card and ink tool', () => {
    for (const tool of ['select', ...INK] as const) {
      const where = context({ tool, penSeen: true, picked: ['a', 'b'] })
      const tap = (over: Partial<Down>) => play([touch(over), up(HERE)], where).effects
      expect(tap(on({ node: 'a' }))).toEqual([{ do: 'leave' }, { do: 'edit', id: 'a', at: HERE }])
      expect(tap(on({ handle: 'n', under: 'a' }))).toEqual([{ do: 'edit', id: 'a', at: HERE }])
      expect(tap(on({ port: { id: 'a', side: 'top' }, under: 'a' }))).toEqual([{ do: 'edit', id: 'a', at: HERE }])
      expect(tap({ shift: true, ...on({ node: 'a' }) }).at(-1)).toEqual({ do: 'pick', ids: ['a'], adding: true })
    }
    const where = context({ picked: ['a'] })
    expect(play([pen(on({ node: 'a' })), up(HERE)], where).verbs).toEqual(['leave', 'edit'])
    expect(play([down(on({ node: 'a' })), up(HERE)], where).verbs).toEqual(['leave'])
  })
  test('connects from a dot to the card under the pointer, or to nothing', () => {
    const drawn = (over: Partial<Hit>) =>
      play([down(on({ port: { id: 'a', side: 'right' } })), move(at(200)), up(at(200), on(over))], context()).effects
    expect(drawn({ node: 'b' })).toEqual([{ do: 'connect', from: 'a', fromSide: 'right', to: 'b', toSide: 'auto' }])
    expect([...drawn({}), ...drawn({ node: 'a' })]).toEqual([])
  })
  test('takes an end of a connector to the card it is dropped on, and nowhere else', () => {
    const dropped = (over: Partial<Hit>) =>
      play([down(on({ endpoint: { id: 'e', end: 'to' } })), move(at(90)), up(at(90), on(over))], context()).effects
    expect(dropped({ node: 'c' })).toEqual([{ do: 'reconnect', edge: 'e', end: 'to', to: 'c' }])
    expect(dropped({})).toEqual([])
  })
})
test('a press on a card is the editor’s, a write, a carry or a pan, by pointer and face', () => {
  const holding = { picked: ['a'], editing: 'c' }
  for (const face of ['cards', 'pages'] as const) {
    expect(grasp('c', holding, 'touch', face)).toBe('own')
    expect(['touch', 'pen', 'mouse'].map((one) => grasp('a', holding, one as Down['pointer'], face))).toEqual([
      'write',
      'write',
      'carry',
    ])
    expect(['pen', 'mouse'].map((one) => grasp('b', holding, one as Down['pointer'], face))).toEqual(['carry', 'carry'])
  }
  expect([grasp('b', holding, 'touch', 'cards'), grasp('b', holding, 'touch', 'pages')]).toEqual(['carry', 'pan'])
})

describe('what a gesture writes', () => {
  const PULLS = [{ node: 'a' }, { handle: 'se' }, { ink: 'inside' }, { ink: 'se' }, { ink: 'turn' }] as const
  const where = (over: Partial<Hit>) =>
    context({ tool: over.ink ? 'lasso' : 'select', picked: ['a'], inkBox: BOX, penSeen: true, fingerDraws: true })
  const press = (over: Partial<Hit>) => touch({ at: at(100, 100), alt: true, ...on(over) })
  const writes = ({ verbs }: ReturnType<typeof play>) => verbs.filter((one) => one !== 'leave')
  test.each(PULLS)('is written once, when %o is let go after a move, and at no other time', (over) => {
    const pulled = play([press(over), move(at(140, 160)), move(at(150, 170))], where(over))
    expect(writes(pulled)).toEqual([])
    const still = play([press(over), move(at(101, 102))], where(over)).machine
    expect(writes(play([up(at(101, 102))], where(over), still))).not.toContain('write')
    expect(writes(play([up(at(150, 170))], where(over), pulled.machine))).toEqual(['write'])
  })
  test.each(PULLS)('is nothing when %o is given up or brought back, and nothing of it is left for the next', (over) => {
    const pulled = play([press(over), move(at(150, 170))], where(over)).machine
    const second = touch({ id: 2, at: at(200) })
    for (const end of [
      [cancel()],
      [second, up(at(150, 170)), up(at(200), { id: 2 })],
      [move(at(100, 100)), up(HERE)],
    ]) {
      const ended = play(end, where(over), pulled)
      expect(ended.gesture).toBeNull()
      expect(writes(ended)).not.toContain('write')
      expect(writes(play([press(over), up(at(100, 100))], where(over), ended.machine))).not.toContain('write')
    }
    expect(writes(play([pen({ id: 3, asks: 'hand' })], where(over), pulled))).toEqual([])
  })
  test('stays under the hand on the plane, also when the view scrolls below it', () => {
    const { gesture } = play(
      [down(on({ node: 'a' })), move(at(40)), move(at(40, 300), { screen: at(41) })],
      context({ scale: 0.5 }),
    )
    expect(gesture).toMatchObject({ dx: 40, dy: 300 })
  })
  test('is what the hand that carries it did, whatever another pointer does', () => {
    const { gesture, machine } = play(
      [touch({ id: 2, ...on({ node: 'a' }) }), move(at(300)), move(at(40, 20), { id: 2 }), move(at(310)), cancel(7)],
      context(),
    )
    expect(gesture).toMatchObject({ kind: 'drag', dx: 40, dy: 20 })
    expect(play([up(at(40, 20), { id: 2 })], context(), machine).verbs).toEqual(['write'])
  })
  test('leaves a copy only under alt', () => {
    const drag = (alt: boolean) => play([down({ alt, ...on({ node: 'a' }) }), move(at(20))], context()).gesture
    expect([drag(true), drag(false)]).toMatchObject([{ copies: true }, { copies: false }])
  })
  test.each(['lasso', 'select'] as const)('moves, sizes and turns caught ink about its middle, by %s', (tool) => {
    const by = (how: Hit['ink'], from: Spot, to: Spot) => {
      const { gesture } = play([down({ at: from, ...on({ ink: how }) }), move(to)], { ...where({ ink: how }), tool })
      return gesture?.kind === 'ink' ? inkBy(gesture) : null
    }
    expect(by('inside', at(50, 50), at(70, 45))).toEqual({ dx: 20, dy: -5 })
    expect(by('se', at(100, 100), at(150, 150))).toEqual({ about: at(50, 50), sx: 2, sy: 2 })
    expect(by('turn', at(50, 0), at(100, 50))).toEqual({ about: at(50, 50), turn: expect.closeTo(Math.PI / 2) })
  })
  test('keeps the shape of a picture pulled by a corner, and of anything under shift; shift lets a picture go', () => {
    const kept = (handle: Hit['handle'], aspect: boolean, shift: boolean) => {
      const { gesture } = play([down({ shift, ...on({ handle }) })], context({ picked: ['a'], aspect }))
      return gesture?.kind === 'resize' && gesture.aspect
    }
    for (const corner of ['nw', 'ne', 'se', 'sw'] as const) expect(kept(corner, true, false)).toBe(true)
    for (const side of ['n', 'e', 's', 'w'] as const) expect(kept(side, true, false)).toBe(false)
    expect([kept('se', false, true), kept('se', true, true), kept('se', false, false)]).toEqual([true, false, false])
  })
})

test.each([
  ['mouse', 3, 4],
  ['pen', 6, 7],
  ['touch', 6, 7],
] as const)('a tap of a %s may wobble by %i px, and %i are a move', (pointer, still, far) => {
  const where = context({ picked: ['a'] })
  for (const hit of [{ node: 'a' }, { ink: 'inside' }] as const) {
    const after = (by: number) => play([down({ pointer, ...on(hit) }), move(at(by)), up(at(by))], where).verbs
    expect([after(still).includes('write'), after(far).includes('write')]).toEqual([false, true])
    const { gesture } = play([down({ pointer, ...on(hit) }), move(at(50)), move(at(1))], where)
    expect(gesture).toMatchObject('to' in gesture! ? { to: at(1) } : { dx: 1 })
  }
  for (const [by, verb] of [
    [still, 'place'],
    [far, 'pull'],
  ] as const) {
    const put = play([down({ pointer }), move(at(by)), up(at(by))], context({ tool: 'rect' }))
    expect(put.verbs).toEqual(['leave', verb])
  }
})
describe('a pan', () => {
  test.each([
    ['Space', down(on({ node: 'a' })), 'select', spaced],
    ['a button set to it', down({ button: 1, asks: 'hand', ...on({ node: 'a' }) }), 'draw', start()],
    ['Space over a button set to the lasso', down({ button: 1, asks: 'lasso' }), 'select', spaced],
    ['the hand tool', touch(), 'hand', start()],
    ['a finger on the bare plane', touch(), 'select', start()],
  ] as const)('comes from %s, and follows the hand on screen', (_what, press, tool, from) => {
    const panned = play([press, move(HERE, { screen: at(30, -10) })], context({ tool }), from)
    expect(panned.gesture?.kind).toBe('pan')
    expect(panned.effects.at(-1)).toEqual({ do: 'pan', dx: 30, dy: -10 })
  })
  test('a finger that only taps the plane drops what was picked', () => {
    for (const tool of ['select', 'draw'] as const) {
      expect(play([touch(), up(HERE)], context({ tool, penSeen: true })).verbs).toEqual(['leave', 'clear'])
    }
  })
  test.each([1, 2, 3, 30])('of 60 px, %i px at a time, is no tap and no long press', (by) => {
    const way = Array.from({ length: 60 / by }, (_one, one) => move(HERE, { screen: at((one + 1) * by) }))
    const { machine, verbs } = play([touch(), ...way], context({ picked: ['a'] }))
    expect(machine.press?.rest).toBeNull()
    expect(play([held, up(HERE)], context(), machine).effects).toEqual([])
    expect(new Set(verbs)).toEqual(new Set(['leave', 'pan']))
  })
})

describe('on a notebook page', () => {
  const TOOLS = ['select', 'hand', 'words', ...INK] as const
  const POINTERS = ['mouse', 'pen', 'touch'] as const
  type Page = NonNullable<Hit['page']>
  const page = (over: Partial<Page> = {}, more: Partial<Hit> = {}) =>
    on({ page: { on: null, pans: false, ...over }, ...more })
  const taps = (over: Partial<Down>, where: Partial<Context> = {}) =>
    play([down(over), up(HERE)], context(where)).effects
  test.each(TOOLS)('a press beside the pages, or on one nobody may write on, pans with %s in hand', (tool) => {
    for (const pointer of POINTERS) {
      for (const asks of [null, 'lasso', 'erase'] as const) {
        const { gesture, verbs } = play(
          [down({ pointer, asks, ...page({ pans: true }) }), move(at(20))],
          context({ tool }),
        )
        expect([gesture?.kind, verbs]).toEqual(['pan', ['pan']])
      }
    }
  })
  test('bare paper pans under the arrow and lets go of what is picked on a tap only', () => {
    for (const pointer of POINTERS) {
      const where = { picked: ['a'] }
      const panned = play([down({ pointer, ...page() }), move(at(20)), up(at(20))], context(where))
      expect(panned.verbs).toEqual(['leave', 'pan'])
      expect(taps({ pointer, ...page() }, where)).toEqual([{ do: 'leave' }, { do: 'clear' }])
    }
  })
  test('a tap follows a link and makes the page of the slot, unless it stopped the view', () => {
    for (const pointer of POINTERS) {
      expect(taps({ pointer, ...page({ on: 'link' }) }).at(-1)).toEqual({ do: 'follow' })
      expect(taps({ pointer, ...page({ on: 'slot', pans: true }) })).toEqual([{ do: 'page' }])
      for (const target of ['link', 'slot'] as const) {
        expect(taps({ pointer, stills: true, ...page({ on: target, pans: true }) })).toEqual([{ do: 'clear' }])
        const moved = play(
          [down({ pointer, ...page({ on: target, pans: true }) }), move(at(20)), up(at(20))],
          context(),
        )
        expect(moved.verbs).toEqual(['pan'])
      }
    }
    expect(taps({ button: 1, asks: 'lasso', ...page({ on: 'link' }) })).toEqual([{ do: 'follow' }])
  })
  test('a press that asks for the link of a card follows it, and pans once it moves', () => {
    for (const where of [on({ node: 'a' }), page({}, { node: 'a' })]) {
      for (const asks of [null, 'lasso', 'hand'] as const) {
        const press = down({ link: true, adds: true, asks, ...where })
        expect(play([press, up(HERE)], context({ picked: ['a'] })).verbs.at(-1)).toBe('follow')
        expect(play([press, move(at(20)), up(at(20))], context()).verbs.at(-1)).toBe('pan')
      }
    }
  })
  test('a finger pans over a card it has not picked, and picks it on a tap', () => {
    const card = page({}, { node: 'a' })
    const press = touch(card)
    expect(play([press, move(at(20))], context()).gesture).toMatchObject({ kind: 'pan' })
    expect(play([press, up(HERE)], context()).effects).toEqual([{ do: 'pick', ids: ['a'], adding: false }])
    expect(play([press], context({ picked: ['a'] })).gesture).toMatchObject({ kind: 'drag', writes: 'a' })
    expect(play([down(card)], context()).gesture).toMatchObject({ kind: 'drag', ids: ['a'] })
  })
  test('printed words are chosen by a mouse and a pen at once and by a finger that holds, up to where each lets go', () => {
    const words = page({ on: 'words', pans: true })
    const last = { do: 'choose', at: at(9) }
    const chosen = [last, last, { do: 'chosen', at: at(9) }]
    expect(play([down(words), move(at(9)), up(at(9))], context()).effects).toEqual([last, last])
    expect(play([down(words), cancel()], context()).effects).toEqual([])
    expect(play([down({ ...words, button: 1 })], context()).press).toBeNull()
    expect(play([pen(words), move(at(9)), up(at(9))], context()).effects).toEqual([
      { do: 'choose', at: HERE, from: 'caret' },
      ...chosen,
    ])
    expect(play([touch(words), held, move(at(9)), up(at(9))], context()).effects).toEqual([
      { do: 'choose', at: HERE, from: 'word' },
      ...chosen,
    ])
    expect(play([touch(words), move(at(20)), held], context()).verbs).toEqual(['pan'])
    for (const begun of [[touch(words)], [touch(words), held], [pen(words)]]) {
      const ended = play([...begun, cancel()], context())
      expect([ended.effects.at(-1), ended.gesture]).toEqual([{ do: 'chosen', at: null }, null])
    }
  })
  test('a page turned under the pen keeps the line as far as it went', () => {
    const { machine } = play([pen(page()), move(at(20))], context({ tool: 'draw', sheet: '1' }))
    for (const after of [[move(at(90)), up(at(99))], [up(at(99))]]) {
      const line = play(after, context({ tool: 'draw', sheet: '2' }), machine)
      expect([line.verbs, line.gesture]).toEqual([['stroke'], null])
      expect(20 - Math.max(...line.strokes[0]!.points.map((one) => one.x))).toBeLessThan(1)
    }
  })
  test('a press outside the card being written ends the writing, and one inside is the editor’s', () => {
    for (const pointer of POINTERS) {
      for (const tool of TOOLS) {
        for (const target of [null, 'words', 'slot'] as const) {
          const press = down({ pointer, ...page({ on: target, pans: target === 'slot' }) })
          expect(play([press], context({ tool, editing: 'a' })).verbs, `${pointer} ${tool}`).toContain('leave')
        }
      }
      const inside = play([down({ pointer, ...page({}, { node: 'a' }) })], context({ editing: 'a' }))
      expect([inside.effects, inside.press]).toEqual([[], null])
    }
  })
})

describe('two fingers', () => {
  const second = (over: Partial<Down> = {}) => touch({ id: 2, at: at(100), time: 40, ...over })
  test('take over whatever the first one did until then, from where it has got to', () => {
    for (const press of [touch(), touch(on({ node: 'a' }))]) {
      for (const tool of ['select', 'rect', ...INK] as const) {
        const { gesture, verbs } = play([press, move(at(2)), second()], context({ tool }))
        expect(gesture, tool).toMatchObject({ kind: 'pinch', ids: [1, 2], apart: 98 })
        for (const written of ['write', 'stroke']) expect(verbs).not.toContain(written)
      }
    }
  })
  test('are a palm once a line or an eraser is under way', () => {
    for (const tool of ['draw', 'erase'] as const) {
      const { gesture, machine } = play([touch(), move(at(9)), second({ time: 900 })], context({ tool }))
      expect(gesture?.kind).toBe(tool)
      expect(play([up(at(9), { id: 2 }), up(at(9))], context({ tool }), machine).machine).toEqual(start())
    }
  })
  test('zoom about their middle, pan together, and go on panning as one', () => {
    const where = context()
    const both = play([touch(), second()], where).machine
    expect(play([move(at(200), { id: 2 })], where, both).effects.at(-1)).toEqual({ do: 'zoom', at: at(100), by: 2 })
    const { effects } = play([move(at(20)), move(at(120), { id: 2 })], where, both)
    expect(effects.reduce((all, one) => all * (one.do === 'zoom' ? one.by : 1), 1)).toBeCloseTo(1)
    expect(effects.reduce((all, one) => all + (one.do === 'pan' ? one.dx : 0), 0)).toBe(20)
    const one = play([up(at(100), { id: 2 }), held, up(HERE)], where, both)
    expect(one.effects).toEqual([])
    expect(play([up(at(100), { id: 2 })], where, both).press).toMatchObject({ id: 1, gesture: { kind: 'pan' } })
  })
  test('turn the view with them past the deadband, and not when a pinch is held a little crooked', () => {
    const turned = (degrees: number) => {
      const way = [1, 2, 3, 4, 5, 6].map((one) => {
        const angle = ((degrees * one) / 6) * (Math.PI / 180)
        return move(at(100 * Math.cos(angle), 100 * Math.sin(angle)), { id: 2 })
      })
      const { effects } = play([touch(), second(), ...way], context())
      return (effects.reduce((all, one) => all + (one.do === 'turn' ? one.by : 0), 0) * 180) / Math.PI
    }
    expect(turned(40)).toBeCloseTo(40)
    expect(turned(4)).toBe(0)
  })
})

describe('a pen and a finger', () => {
  test('beside a pen a finger moves the plane and the cards; the pen, the mouse and a finger told to draw use the ink tool', () => {
    for (const tool of INK) {
      const tablet = context({ tool, penSeen: true })
      expect(play([touch()], tablet).gesture?.kind).toBe('pan')
      expect(play([touch(on({ node: 'a' }))], tablet).gesture).toMatchObject({ kind: 'drag', ids: ['a'] })
      for (const press of [pen(), down()]) expect(play([press], tablet).gesture?.kind).toBe(tool)
      expect(play([touch()], { ...tablet, fingerDraws: true }).gesture?.kind).toBe(tool)
      expect(play([touch()], { ...tablet, penSeen: false }).gesture?.kind).toBe(tool)
    }
    expect(play([pen()], context()).gesture?.kind).toBe('band')
    expect(play([touch()], context({ tool: 'rect', penSeen: true })).gesture?.kind).toBe('pull')
  })
  test('a palm does nothing while the pen is down, and gives way to a pen that comes later', () => {
    const where = context({ tool: 'draw', penSeen: true })
    const writing = play([pen(), move(at(9, 9)), touch({ id: 2 }), up(HERE, { id: 2 }), cancel(2)], where)
    expect(writing.verbs).toEqual(['leave'])
    expect(play([up(at(9, 9))], where, writing.machine).verbs).toEqual(['stroke'])
    const taken = play([touch({ id: 2 }), pen(), move(at(90), { id: 2 })], where)
    expect(taken.gesture?.kind).toBe('draw')
    expect(taken.effects.some((one) => one.do === 'pan')).toBe(false)
  })
  test('a contact that turns out to be a pen starts over with its tool, unless it has already done something', () => {
    const where = context({ tool: 'draw', penSeen: true })
    const late = play([touch(), penned()], where)
    expect(late.press?.kind).toBe('pen')
    expect(late.gesture).toMatchObject({ kind: 'draw', samples: [ink(3, 4)] })
    for (const tool of INK) expect(play([touch(), penned()], { ...where, tool }).gesture?.kind).toBe(tool)
    expect(play([touch(), move(at(80)), penned()], where).gesture?.kind).toBe('pan')
    expect(play([touch(), penned({ id: 7 })], where).gesture?.kind).toBe('pan')
    expect(play([pen(), move(at(4)), penned()], where).gesture).toMatchObject({ samples: [ink(0), ink(4)] })
  })
  test.each([
    ['erase', 'erase'],
    ['lasso', 'lasso'],
    ['hand', 'pan'],
  ] as const)('a button set to %s, early or late, wins over the tool and any line begun', (asks, kind) => {
    const where = context({ tool: 'draw' })
    expect(play([pen({ button: 2, asks })], where).gesture?.kind).toBe(kind)
    for (const line of [[], [move(at(9))], [move(at(9)), held]]) {
      const { gesture, verbs } = play([pen(), ...line, penned({ asks })], where)
      expect(gesture?.kind).toBe(kind)
      expect(verbs).not.toContain('stroke')
    }
  })
  test('a pen the system takes away goes on where it comes back, and ends once it does not', () => {
    const where = context({ tool: 'draw' })
    const doubt = (id = 1): Input => ({ kind: 'doubt', id })
    const lost = play([pen(), move(at(9)), doubt()], where)
    expect([lost.verbs, lost.press?.doubted]).toEqual([['leave'], true])
    const back = play([move(at(12))], where, lost.machine)
    expect([back.gesture?.kind, back.press?.doubted]).toEqual(['draw', undefined])
    for (const end of [cancel(), pen({ id: 2 })]) expect(play([end], where, lost.machine).verbs[0]).toBe('stroke')
    expect(play([touch(), move(at(9)), doubt()], where).gesture).toBeNull()
    expect(play([touch({ id: 2 }), doubt(3)], where).gesture?.kind).toBe('draw')
  })
})

describe('a line', () => {
  const where = context({ tool: 'draw' })
  test('has the pen of the bar and goes on towards where it lifted, and a tap is one point', () => {
    const marker = { tool: 'highlighter', size: 18, color: '#ffcc00', opacity: 0.2 } as const
    const drawn = (lift: Spot | null) =>
      play([pen(), move(at(2), { samples: [ink(1), ink(2)] }), up(at(6), { lift })], {
        ...where,
        scale: 4,
        pen: marker,
      }).strokes
    expect(drawn(at(6))).toMatchObject([marker])
    const end = (lift: Spot | null) => drawn(lift)[0]?.points.at(-1)?.x ?? 0
    expect(end(null)).toBeLessThanOrEqual(2)
    expect(end(at(6))).toBeGreaterThan(end(null))
    expect(end(at(6))).toBeLessThanOrEqual(6)
    expect(play([pen(), up(HERE)], where).strokes).toMatchObject([{ points: [ink(0)] }])
  })
  test('of the pen that is broken off is kept as far as it was seen, one of a finger or a mere dot is not', () => {
    const line = move(at(40))
    for (const broken of [cancel(), pen({ id: 2 })]) {
      expect(play([pen(), line, broken], where).strokes[0]?.points.at(-1)?.x).toBeGreaterThan(39)
    }
    for (const lost of [
      [touch(), line, cancel()],
      [pen(), cancel()],
      [touch(), line, pen({ id: 2 })],
    ]) {
      expect(play(lost, where).strokes).toEqual([])
    }
  })
  const corners = [at(0), at(100), at(100, 80), at(0, 80), at(0)]
  const box = corners.slice(1).flatMap((to, side) => {
    const from = corners[side] ?? HERE
    return [1, 2, 3, 4, 5, 6, 7, 8].map((one) =>
      ink(from.x + ((to.x - from.x) * one) / 8, from.y + ((to.y - from.y) * one) / 8),
    )
  })
  const onward = [at(40, 30), at(80, 60), at(160, 120)]
  const line = { id: 'live', ...where.pen, points: [ink(0)] }
  const boxed = tidyShape({ ...line, points: [ink(0), ...box] }, 'rectangle').points
  const free = (path: InkPoint[]) =>
    drawnTo(drawnOn(drawnFrom(line), [...path, ...onward.map((one) => ink(one.x, one.y))]), null).points
  const heldLine = (path: InkPoint[], over: Partial<Context> = {}, press = pen(), between: Input[] = []) =>
    play(
      [
        press,
        move(HERE, { samples: path }),
        held,
        ...between,
        ...onward.map((one) => move(one)),
        held,
        up(at(160, 120)),
      ],
      { ...where, ...over },
    ).strokes[0]?.points
  test('held in the shape of a box lands as that box, wherever the hand goes and whatever else comes down', () => {
    expect(heldLine(box)).toEqual(boxed)
    const palm = [touch({ id: 2, time: 900 }), up(HERE, { id: 2 })]
    expect(heldLine(box, {}, touch(), palm)).toEqual(boxed)
  })
  test('held in no shape, or by a pen not told to straighten, goes on', () => {
    const scribble = Array.from({ length: 20 }, (_one, one) => ink(one * 5, Math.round(Math.sin(one) * 30)))
    expect(heldLine(scribble)).toEqual(free(scribble))
    expect(heldLine(box, { straighten: false })).toEqual(free(box))
  })
})

describe('the eraser', () => {
  const where = context({ tool: 'erase', eraser: { whole: false, size: 10, stroke: 6 } })
  const rub = (ats: Spot[], reach: number, whole = false) => ({ do: 'rub', ats, reach, whole })
  test('rubs along the way of the hand to where it lifts, and writes once', () => {
    const { effects } = play([down(), move(at(25)), up(at(30))], where)
    expect(effects).toEqual([
      { ...rub([HERE], 10), first: true },
      rub([at(5), at(10), at(15), at(20), at(25)], 10),
      rub([at(30)], 10),
      { do: 'write' },
    ])
  })
  test('walks no way the plane moved by itself, and the whole way at any zoom', () => {
    expect(play([down(), move(at(900), { screen: at(1) })], where).effects.at(-1)).toEqual(rub([at(900)], 10))
    const zoomed = play([down(), move(at(10), { screen: at(20) })], { ...where, scale: 2 }).effects.at(-1)
    expect(zoomed?.do === 'rub' && zoomed.ats).toHaveLength(4)
  })
  test.each([
    ['cuts what is under it', false, false, down(), false, 5],
    ['takes whole strokes when the bar says so', true, false, down(), true, 3],
    ['is forgiving to a finger', true, false, touch(), true, 7],
    ['turns round under shift', false, true, down({ shift: true }), true, 3],
    ['turns round under shift the other way', true, true, down({ shift: true }), false, 5],
    ['is set the same way for the button of the pen', true, false, pen({ button: 2, asks: 'erase' }), true, 3],
  ] as const)('%s, all through the drag', (_what, bar, _shift, press, whole, reach) => {
    const eraser = { whole: bar, size: 10, stroke: 6 }
    const { effects } = play([press, move(at(2))], { ...where, scale: 2, eraser })
    expect(effects).toMatchObject([
      { whole, reach },
      { whole, reach },
    ])
    expect(rubReach(eraser, whole, press.pointer === 'touch') / 2).toBe(reach)
  })
  test('keeps what a pen rubbed out when it is broken off, and gives back what a finger did', () => {
    const tablet = { ...where, penSeen: true, fingerDraws: true }
    expect(play([pen(), cancel()], tablet).verbs).toEqual(['rub', 'write'])
    const again = { ...rub([HERE], 10), first: true }
    expect(play([pen(), pen({ id: 2 })], tablet).effects).toEqual([again, { do: 'write' }, again])
    expect(play([touch(), cancel()], tablet).verbs).toEqual(['rub'])
    expect(play([touch(), pen({ id: 2 })], tablet).effects).toEqual([again, again])
  })
})

describe('the tools that put something down', () => {
  const PUT: PutTool[] = ['text', 'file', 'link', 'group', 'rect', 'ellipse', 'line', 'arrow', 'elbow']
  test('land where they were pressed, or as large as they were pulled', () => {
    for (const tool of PUT) {
      const press = down({ at: at(30, 40) })
      expect(play([press, up(HERE)], context({ tool })).effects.at(-1)).toEqual({ do: 'place', tool, at: at(30, 40) })
      const pulled = play([press, move(at(200, 90))], context({ tool }))
      expect(pulled.gesture).toMatchObject({ kind: 'pull', tool, from: at(30, 40), to: at(200, 90) })
      expect(play([up(at(200, 90))], context({ tool }), pulled.machine).effects).toEqual([
        { do: 'pull', tool, from: at(30, 40), to: at(200, 90) },
      ])
    }
  })
  test('a line pulled from one card to another connects them; a box, or a line to nowhere, does not', () => {
    const pulled = (tool: PutTool, over: Partial<Hit>) =>
      play([down(on({ node: 'a' })), move(at(300, 200)), up(at(300, 200), on(over))], context({ tool })).effects.at(-1)
    const joins = { do: 'connect', from: 'a', fromSide: 'right', to: 'b', toSide: 'auto' }
    expect(pulled('line', { node: 'b' })).toEqual({ ...joins, head: false })
    expect(pulled('elbow', { node: 'b' })).toEqual({ ...joins, head: false })
    expect(pulled('arrow', { node: 'b' })).toEqual({ ...joins, head: true })
    expect(pulled('arrow', {})?.do).toBe('pull')
    expect(pulled('rect', { node: 'b' })?.do).toBe('pull')
  })
})

describe('the lasso', () => {
  const loop = (press: Down) => [press, move(at(50)), move(at(50, 50)), up(at(0, 50))]
  test('catches what its loop, or its box, goes round', () => {
    const caught = (lassoBox: boolean) => play(loop(down()), context({ tool: 'lasso', lassoBox })).effects
    expect(caught(false)).toEqual([{ do: 'catch', lasso: [HERE, at(50), at(50, 50)] }])
    expect(caught(true)).toEqual([{ do: 'catch', lasso: [HERE, at(50), at(50, 50), at(0, 50)] }])
  })
  test('of a finger held on the bare plane puts the menu away and takes cards too, once it moves', () => {
    const press = [touch({ at: at(7, 8) }), held]
    for (const tool of ['select', 'draw'] as const) {
      const where = context({ tool, penSeen: true })
      expect(play([...press, move(at(8, 8)), up(at(8, 8))], where).effects.slice(1)).toEqual([
        { do: 'menu', at: at(7, 8) },
      ])
      const drawn = play([...press, move(at(40, 8)), move(at(40, 40)), up(at(8, 40))], where)
      expect(drawn.verbs).toEqual(['leave', 'menu', 'unmenu', 'catch'])
      expect(drawn.effects.at(-1)).toEqual({ do: 'catch', lasso: [at(7, 8), at(40, 8), at(40, 40)], cards: true })
    }
    for (const thing of [{ node: 'a' }, { ink: 'inside' }] as const) {
      const over = play([touch({ at: at(7, 8), ...on(thing) }), held, move(at(80, 80))], context())
      expect([over.effects.at(-1), over.gesture]).toEqual([{ do: 'menu', at: at(7, 8) }, null])
    }
    expect(play([pen(), held], context(), spaced).effects).toEqual([])
  })
  const sprung = {
    'the pen': pen({ button: 2, asks: 'lasso' }),
    'the middle button': down({ button: 1, asks: 'lasso' }),
  }
  describe.each(Object.entries(sprung))('of %s', (_what, press) => {
    const picked = context({ tool: 'draw', picked: ['s1', 'card'], inkBox: { x: 10, y: 10, width: 30, height: 30 } })
    const caught = () => play(loop(press), context({ tool: 'draw' })).machine
    const next = (x: number, over: Partial<Down> = {}) =>
      down({ pointer: press.pointer, at: at(x, x), screen: at(x, x), sample: ink(x, x), ...over })
    test('goes round cards and ink whatever tool is in hand', () => {
      for (const tool of ['select', 'hand', 'text', ...INK] as const) {
        const { machine, effects } = play(loop(press), context({ tool, editing: 'card' }))
        expect(effects).toEqual([{ do: 'leave' }, { do: 'catch', lasso: expect.anything(), cards: true }])
        expect(machine.caught).toBe(true)
      }
    })
    test('then moves, sizes and turns what it caught, again and again', () => {
      const once = play([next(20), move(at(60, 30))], picked, caught())
      expect(once.gesture).toMatchObject({ kind: 'drag', ids: ['s1', 'card'], dx: 40, dy: 10 })
      const moved = play([up(at(60, 30))], picked, once.machine)
      expect(moved.verbs).toEqual(['write'])
      expect(play([next(20)], picked, moved.machine).gesture?.kind).toBe('drag')
      for (const how of ['se', 'turn'] as const) {
        expect(play([next(20, on({ ink: how }))], picked, caught()).gesture).toMatchObject({ kind: 'ink', how })
      }
    })
    test('is lifted by a pen first reported as a finger', () => {
      const late = [touch({ at: at(20, 20) }), penned({ at: at(20, 20) })]
      expect(play(late, { ...picked, penSeen: true }, caught()).gesture?.kind).toBe('drag')
    })
    test('is let go by a press outside: a tap leaves nothing, a stroke is written', () => {
      const tap = play([next(200), move(at(201, 200)), up(at(201, 200))], picked, caught())
      expect([tap.verbs, tap.machine.caught]).toEqual([['clear', 'leave'], false])
      const line = [next(200), move(at(240, 200)), up(at(240, 200))]
      expect(play(line, picked, caught()).verbs).toEqual(['clear', 'leave', 'stroke'])
    })
    test('gives way to a palm, the eraser and whatever is picked another way', () => {
      expect(play([touch({ at: at(20) })], { ...picked, penSeen: true }, caught()).gesture?.kind).toBe('pan')
      expect(play([next(20, { asks: 'erase' })], picked, caught()).gesture?.kind).toBe('erase')
      const other = play([down(on({ node: 'a' })), up(HERE)], context(), caught()).machine
      for (const from of [start(), other]) expect(play([next(20)], picked, from).gesture?.kind).toBe('draw')
    })
  })
  test('goes on when the button of the pen is let go before the tip', () => {
    const [press, first, ...rest] = loop(sprung['the pen'])
    const { verbs } = play([press!, first!, penned(), ...rest], context({ tool: 'draw' }))
    expect(verbs).toEqual(['leave', 'catch'])
  })
  test('of the middle button that does not move is a click, which leaves a card being written in alone', () => {
    const { machine, verbs } = play([sprung['the middle button'], up(at(2, 1))], context({ editing: 'card' }))
    expect([verbs, machine.caught]).toEqual([['clear'], false])
  })
})
