import { describe, expect, test } from 'vitest'
import {
  type Context,
  type Down,
  type Effect,
  grasp,
  type Hit,
  type Input,
  type Machine,
  NOTHING,
  rubReach,
  start,
  step,
  type Tool,
} from './pointer'
import type { InkPoint, InkStroke } from '@orden/markdown/canvas'
import { drawnFrom, drawnOn, drawnTo, nearStroke, tidyShape } from '../../plane/src/api'
import { RUB, STROKE_RUB } from './pens.svelte'

const HERE = { x: 0, y: 0 }
const context = (over: Partial<Context> = {}): Context => ({
  tool: 'select',
  picked: [],
  editing: null,
  scale: 1,
  inkBox: null,
  pen: { tool: 'pen', size: 3, color: '#000', opacity: 1 },
  eraser: { whole: false, size: RUB, stroke: STROKE_RUB },
  lassoBox: false,
  aspect: false,
  straighten: true,
  penSeen: false,
  fingerDraws: false,
  ...over,
})
const down = (over: Partial<Down> = {}): Down => ({
  kind: 'down',
  id: 1,
  pointer: 'mouse',
  at: HERE,
  screen: HERE,
  time: 0,
  button: 0,
  shift: false,
  adds: false,
  alt: false,
  asks: null,
  sample: { x: 0, y: 0, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 },
  hit: NOTHING,
  ...over,
})
type Over<Kind> = Partial<Extract<Input, { kind: Kind }>>
const move = (at: typeof HERE, over: Over<'move'> = {}): Input => ({
  kind: 'move',
  id: 1,
  at,
  screen: at,
  samples: [],
  hit: NOTHING,
  ...over,
})
const up = (at: typeof HERE, over: Over<'up'> = {}): Input => ({
  kind: 'up',
  id: 1,
  at,
  screen: at,
  hit: NOTHING,
  lift: at,
  ...over,
})
const hit = (over: Partial<Hit>): Hit => ({ ...NOTHING, ...over })
function play(inputs: Input[], where: Context, from: Machine = start()) {
  let machine = from
  const effects: Effect[] = []
  for (const input of inputs) {
    const next = step(machine, input, where)
    machine = next.machine
    effects.push(...next.effects)
  }
  return { machine, effects }
}
const verbs = (effects: Effect[]) => effects.map((one) => one.do)
describe('picking with the arrow', () => {
  test('a press on a card picks it and starts carrying it', () => {
    const { machine, effects } = play([down({ hit: hit({ node: 'a' }) })], context())
    expect(verbs(effects)).toEqual(['leave', 'pick'])
    expect(machine.gesture).toMatchObject({ kind: 'drag', ids: ['a'] })
  })
  test('a press on something already picked keeps the whole selection', () => {
    const where = context({ picked: ['a', 'b', 'c'] })
    const { machine, effects } = play([down({ hit: hit({ node: 'b' }) })], where)
    expect(verbs(effects)).toEqual(['leave'])
    expect(machine.gesture).toMatchObject({ kind: 'drag', ids: ['a', 'b', 'c'] })
  })
  test('shift adds to what is picked and takes an already-picked one out', () => {
    const added = play([down({ hit: hit({ node: 'c' }), shift: true })], context({ picked: ['a'] }))
    expect(added.machine.gesture).toMatchObject({ ids: ['a', 'c'] })
    const removed = play([down({ hit: hit({ node: 'a' }), shift: true })], context({ picked: ['a', 'b'] }))
    expect(removed.machine.gesture).toMatchObject({ ids: ['b'] })
  })
  test('a press on nothing clears what was picked and bands', () => {
    const { machine, effects } = play([down()], context({ picked: ['a'] }))
    expect(verbs(effects)).toEqual(['leave', 'clear'])
    expect(machine.gesture?.kind).toBe('band')
  })
  test('a band says what it covers as it is dragged', () => {
    const { effects } = play([down(), move({ x: 90, y: 60 }), up({ x: 90, y: 60 })], context({ picked: ['a'] }))
    const bands = effects.filter((one) => one.do === 'band')
    expect(bands).toEqual([{ do: 'band', from: HERE, to: { x: 90, y: 60 }, was: [], adding: false }])
  })
  test('a band held with shift keeps what was already picked', () => {
    const { effects } = play([down({ shift: true }), move({ x: 9, y: 6 })], context({ picked: ['a'] }))
    expect(effects.filter((one) => one.do === 'band')).toEqual([
      { do: 'band', from: HERE, to: { x: 9, y: 6 }, was: ['a'], adding: true },
    ])
  })
  test('a card being written in keeps its own pointer', () => {
    const { machine, effects } = play([down({ hit: hit({ node: 'a' }) })], context({ editing: 'a', picked: ['a'] }))
    expect(effects).toEqual([])
    expect(machine.gesture).toBeNull()
  })
})
describe('a card picked before the press', () => {
  const where = context({ picked: ['a'] })
  const press = (pointer: Down['pointer'], to = HERE, over: Partial<Down> = {}) =>
    play([down({ pointer, hit: hit({ node: 'a' }), ...over }), move(to), up(to)], where)
  test('is written in once a finger or a pen taps it', () => {
    for (const pointer of ['touch', 'pen'] as const) {
      expect(verbs(press(pointer).effects), pointer).toEqual(['leave', 'edit'])
    }
  })
  test('is only carried when the tap moved', () => {
    expect(verbs(press('touch', { x: 40, y: 0 }).effects)).toEqual(['leave', 'move'])
  })
  test('is left to the double click under a mouse, and to the picking under shift', () => {
    expect(verbs(press('mouse').effects)).toEqual(['leave'])
    expect(verbs(press('touch', HERE, { shift: true }).effects)).toEqual(['leave', 'pick'])
  })
  test('one of several is written in on a tap, but a tap under shift only takes it out of the picked', () => {
    const several = context({ picked: ['a', 'b'] })
    const tap = (over: Partial<Down>) =>
      play([down({ pointer: 'touch', hit: hit({ node: 'a' }), ...over }), up(HERE)], several)
    expect(tap({}).effects).toContainEqual({ do: 'edit', id: 'a', at: HERE })
    expect(verbs(tap({ shift: true }).effects)).toEqual(['leave', 'pick'])
  })
  test('is written in on a finger tap whichever ink tool is in hand, as a finger beside a pen is the arrow', () => {
    for (const tool of ['draw', 'erase', 'lasso'] as const) {
      const where = context({ tool, penSeen: true, picked: ['a'] })
      const { effects } = play([down({ pointer: 'touch', hit: hit({ node: 'a' }) }), up(HERE)], where)
      expect(verbs(effects), tool).toEqual(['leave', 'edit'])
    }
  })
  test('is written in on a tap that lands on its handle or its dot from inside it, and resized or connected once it moves', () => {
    for (const over of [{ handle: 'n' as const }, { port: { id: 'a', side: 'top' as const } }]) {
      const on = hit({ ...over, under: 'a' })
      const still = play([down({ pointer: 'touch', hit: on }), up(HERE)], where)
      expect(still.effects).toEqual([{ do: 'edit', id: 'a', at: HERE }])
      const away = { x: 0, y: -40 }
      const moved = play(
        [down({ pointer: 'touch', hit: on }), move(away), up(away, { hit: hit({ node: 'b' }) })],
        where,
      )
      expect(verbs(moved.effects)).toEqual([over.handle ? 'resize' : 'connect'])
    }
  })
})
describe('what a press on a card does', () => {
  const held = { picked: ['a'], editing: null }
  test('carries a card that is not picked under a finger on cards, and pans under it on pages until a tap picks it', () => {
    expect(grasp('b', held, 'touch', 'cards')).toBe('carry')
    expect(grasp('b', held, 'touch', 'pages')).toBe('pan')
  })
  test('carries a card that is not picked under a pen or a mouse on either face', () => {
    for (const face of ['cards', 'pages'] as const) {
      expect(grasp('b', held, 'pen', face), face).toBe('carry')
      expect(grasp('b', held, 'mouse', face), face).toBe('carry')
    }
  })
  test('writes in a picked card on a tap that is not a mouse click, on either face', () => {
    for (const face of ['cards', 'pages'] as const) {
      expect(grasp('a', held, 'touch', face), face).toBe('write')
      expect(grasp('a', held, 'pen', face), face).toBe('write')
      expect(grasp('a', held, 'mouse', face), face).toBe('carry')
    }
  })
  test('leaves the card being written in to its editor', () => {
    expect(grasp('a', { picked: ['a'], editing: 'a' }, 'touch', 'pages')).toBe('own')
  })
})
describe('dragging', () => {
  const where = context()
  test('says how far it went, once, when the pointer comes up', () => {
    const { effects } = play(
      [down({ hit: hit({ node: 'a' }) }), move({ x: 40, y: 20 }), move({ x: 80, y: 20 }), up({ x: 80, y: 20 })],
      where,
    )
    const moves = effects.filter((one) => one.do === 'move')
    expect(moves).toEqual([{ do: 'move', ids: ['a'], dx: 80, dy: 20 }])
  })
  test('a pointer that is not carrying the card does not move it', () => {
    const { effects } = play(
      [
        down({ id: 2, pointer: 'touch', hit: hit({ node: 'a' }) }),
        move({ x: 300, y: 300 }),
        move({ x: 40, y: 20 }, { id: 2 }),
        move({ x: 310, y: 310 }),
        up({ x: 40, y: 20 }, { id: 2 }),
      ],
      where,
    )
    expect(effects.filter((one) => one.do === 'move')).toEqual([{ do: 'move', ids: ['a'], dx: 40, dy: 20 }])
  })
  test('a drag that was really a click records nothing', () => {
    const { effects } = play([down({ hit: hit({ node: 'a' }) }), move({ x: 1, y: 1 }), up({ x: 1, y: 1 })], where)
    expect(verbs(effects)).toEqual(['leave', 'pick'])
  })
  test('is measured in plane units, so a zoomed-out drag moves further', () => {
    const { effects } = play(
      [
        down({ hit: hit({ node: 'a' }) }),
        move(HERE, { screen: { x: 100, y: 0 } }),
        up(HERE, { screen: { x: 100, y: 0 } }),
      ],
      context({ scale: 0.5 }),
    )
    expect(effects.at(-1)).toEqual({ do: 'move', ids: ['a'], dx: 200, dy: 0 })
  })
})
describe('panning', () => {
  test('space turns any press into a pan, even over a card', () => {
    const held = step(start(), { kind: 'space', down: true }, context()).machine
    const { machine } = play([down({ hit: hit({ node: 'a' }) })], context(), held)
    expect(machine.gesture?.kind).toBe('pan')
  })
  test('the middle button pans from anywhere', () => {
    const { machine } = play([down({ button: 1, asks: 'hand', hit: hit({ node: 'a' }) })], context())
    expect(machine.gesture?.kind).toBe('pan')
  })
  test('one finger on the plane pans rather than bands', () => {
    const { machine } = play([down({ pointer: 'touch' })], context())
    expect(machine.gesture?.kind).toBe('pan')
  })
  test('a finger tapped on the plane and lifted clears what was picked', () => {
    const { effects } = play([down({ pointer: 'touch' }), up(HERE)], context({ picked: ['a'] }))
    expect(verbs(effects)).toEqual(['leave', 'clear'])
  })
  test('a finger that panned and lifted leaves what was picked alone', () => {
    const { effects } = play(
      [down({ pointer: 'touch' }), move(HERE, { screen: { x: 60, y: 0 } }), up(HERE, { screen: { x: 60, y: 0 } })],
      context({ picked: ['a'] }),
    )
    expect(verbs(effects)).toEqual(['leave', 'pan'])
  })
  test('a pan says how far the plane moved, on screen', () => {
    const { effects } = play([down({ button: 1, asks: 'hand' }), move(HERE, { screen: { x: 30, y: -10 } })], context())
    expect(effects).toEqual([{ do: 'pan', dx: 30, dy: -10 }])
  })
})
describe('two fingers', () => {
  const pinch: Input[] = [
    down({ id: 1, pointer: 'touch', screen: { x: 0, y: 0 } }),
    down({ id: 2, pointer: 'touch', screen: { x: 100, y: 0 } }),
    move(HERE, { id: 2, screen: { x: 200, y: 0 } }),
  ]
  test('a second finger turns a pan into a pinch', () => {
    const { machine } = play(pinch.slice(0, 2), context())
    expect(machine.gesture).toMatchObject({ kind: 'pinch', apart: 100 })
  })
  test('spreading them zooms in about the middle of the two', () => {
    const { effects } = play(pinch, context())
    const zoom = effects.find((one) => one.do === 'zoom')
    expect(zoom).toEqual({ do: 'zoom', at: { x: 100, y: 0 }, by: 2 })
  })
  test('moving them together comes out as a pan and no zoom at all', () => {
    const { machine, effects } = play(
      [...pinch.slice(0, 2), move(HERE, { screen: { x: 20, y: 0 } }), move(HERE, { id: 2, screen: { x: 120, y: 0 } })],
      context(),
    )
    expect(machine.gesture).toMatchObject({ apart: 100 })
    const zooms = effects.filter((one) => one.do === 'zoom')
    expect(zooms.reduce((all, one) => all * one.by, 1)).toBeCloseTo(1)
    const pans = effects.filter((one) => one.do === 'pan')
    expect(pans.reduce((all, one) => all + one.dx, 0)).toBe(20)
  })
  test('lifting one goes back to panning with the other', () => {
    const { machine } = play([...pinch, up(HERE, { id: 2, screen: { x: 200, y: 0 } })], context())
    expect(machine.gesture).toMatchObject({ kind: 'pan', id: 1 })
  })
})
describe('two fingers turning the view (#351)', () => {
  function swung(degrees: number, steps = 6): Input[] {
    const moves: Input[] = []
    for (let step = 1; step <= steps; step++) {
      const angle = ((degrees * step) / steps) * (Math.PI / 180)
      moves.push(move(HERE, { id: 2, screen: { x: 100 * Math.cos(angle), y: 100 * Math.sin(angle) } }))
    }
    return [
      down({ id: 1, pointer: 'touch', screen: { x: 0, y: 0 } }),
      down({ id: 2, pointer: 'touch', screen: { x: 100, y: 0 } }),
      ...moves,
    ]
  }
  const turnedBy = (effects: Effect[]) => effects.reduce((all, one) => all + (one.do === 'turn' ? one.by : 0), 0)
  test('turn it with them, past the deadband', () => {
    const { effects } = play(swung(40), context())
    expect(turnedBy(effects)).toBeGreaterThan((30 * Math.PI) / 180)
    expect(turnedBy(effects)).toBeLessThanOrEqual((40 * Math.PI) / 180 + 1e-9)
  })
  test('and a pinch held a little crooked turns nothing', () => {
    const { effects } = play(swung(4), context())
    expect(verbs(effects)).not.toContain('turn')
  })
  test('a drag across a turned view moves what it carries the way the hand went', () => {
    const { effects } = play(
      [
        down({ hit: hit({ node: 'a' }) }),
        move(HERE, { screen: { x: 40, y: 0 } }),
        up(HERE, { screen: { x: 40, y: 0 } }),
      ],
      context({ turn: Math.PI / 2 }),
    )
    const moved = effects.find((one) => one.do === 'move')
    expect(moved).toMatchObject({ do: 'move' })
    if (moved?.do !== 'move') return
    expect(moved.dx).toBeCloseTo(0)
    expect(moved.dy).toBeCloseTo(-40)
  })
})
describe('a pointer the system takes back', () => {
  const where = context()
  test('ends the gesture it was driving', () => {
    const { machine } = play(
      [down({ id: 2, pointer: 'touch', hit: hit({ node: 'a' }) }), { kind: 'cancel', id: 2 }],
      where,
    )
    expect(machine.gesture).toBeNull()
  })
  test('leaves the gesture another pointer is driving, as iPadOS takes back a palm', () => {
    const { machine, effects } = play(
      [
        down({ id: 2, pointer: 'touch', hit: hit({ node: 'a' }) }),
        { kind: 'cancel', id: 7 },
        move({ x: 50, y: 0 }, { id: 2 }),
        up({ x: 50, y: 0 }, { id: 2 }),
      ],
      where,
    )
    expect(machine.gesture).toBeNull()
    expect(effects.filter((one) => one.do === 'move')).toEqual([{ do: 'move', ids: ['a'], dx: 50, dy: 0 }])
  })
})
describe('palm rejection', () => {
  test('a finger is ignored while a pen is on the glass', () => {
    const pen = play([down({ id: 1, pointer: 'pen' })], context({ tool: 'draw' }))
    const palm = step(pen.machine, down({ id: 2, pointer: 'touch' }), context({ tool: 'draw' }))
    expect(palm.machine.gesture).toBe(pen.machine.gesture)
    expect(palm.effects).toEqual([])
  })
  test('a palm lifting does not end the stroke the pen is still drawing', () => {
    const where = context({ tool: 'draw' })
    const drawing = play(
      [
        down({ id: 1, pointer: 'pen' }),
        move({ x: 9, y: 9 }, { screen: HERE, samples: [{ x: 9, y: 9, pressure: 0.7, tiltX: 0, tiltY: 0, t: 8 }] }),
      ],
      where,
    )
    const palm = step(drawing.machine, up(HERE, { id: 7 }), where)
    expect(palm.effects).toEqual([])
    expect(palm.machine.gesture?.kind).toBe('draw')
    const pen = step(palm.machine, up({ x: 9, y: 9 }, { screen: HERE }), where)
    expect(verbs(pen.effects)).toEqual(['stroke'])
  })
  test('a pen arriving takes the glass from a palm that got there first', () => {
    const where = context({ tool: 'draw', penSeen: true })
    const palm = play([down({ id: 1, pointer: 'touch' })], where)
    expect(palm.machine.gesture?.kind).toBe('pan')
    const pen = step(palm.machine, down({ id: 2, pointer: 'pen' }), where)
    expect(pen.machine.gesture?.kind).toBe('draw')
    expect(pen.machine.driver?.id).toBe(2)
    const dragged = step(pen.machine, move(HERE, { screen: { x: 90, y: 0 } }), where)
    expect(dragged.effects).toEqual([])
  })
  test('the glass answers a finger again once the pen is off it', () => {
    const pen = play([down({ id: 1, pointer: 'pen' }), up(HERE)], context({ tool: 'draw' }))
    const finger = step(pen.machine, down({ id: 2, pointer: 'touch' }), context())
    expect(finger.machine.gesture?.kind).toBe('pan')
  })
})
describe('a finger on a device that has a pen', () => {
  const INK = ['draw', 'erase', 'lasso'] as const
  const tablet = (over: Partial<Context> = {}) => context({ penSeen: true, ...over })
  test('pans the plane rather than drawing on it, whichever ink tool is in hand', () => {
    for (const tool of INK) {
      const { machine, effects } = play([down({ pointer: 'touch' })], tablet({ tool }))
      expect(machine.gesture?.kind, tool).toBe('pan')
      expect(verbs(effects), tool).toEqual(['leave'])
    }
  })
  test('picks a card and carries it, whichever ink tool is in hand', () => {
    for (const tool of INK) {
      const { machine, effects } = play([down({ pointer: 'touch', hit: hit({ node: 'a' }) })], tablet({ tool }))
      expect(machine.gesture, tool).toMatchObject({ kind: 'drag', ids: ['a'] })
      expect(verbs(effects), tool).toEqual(['leave', 'pick'])
    }
  })
  test('tapped on the plane and lifted clears what was picked', () => {
    const { effects } = play([down({ pointer: 'touch' }), up(HERE)], tablet({ tool: 'draw', picked: ['a'] }))
    expect(verbs(effects)).toEqual(['leave', 'clear'])
  })
  test('two of them pinch, with an ink tool in hand as with the arrow', () => {
    const { machine } = play(
      [
        down({ id: 1, pointer: 'touch', screen: { x: 0, y: 0 } }),
        down({ id: 2, pointer: 'touch', screen: { x: 100, y: 0 } }),
      ],
      tablet({ tool: 'draw' }),
    )
    expect(machine.gesture).toMatchObject({ kind: 'pinch', apart: 100 })
  })
  test('held on the plane asks for the menu, with an ink tool in hand', () => {
    const { effects } = play(
      [down({ pointer: 'touch' }), { kind: 'held', at: { x: 7, y: 8 } }],
      tablet({ tool: 'draw' }),
    )
    expect(effects.at(-1)).toEqual({ do: 'menu', at: { x: 7, y: 8 } })
  })
  test('still places a card and drags out a shape', () => {
    const placed = play([down({ pointer: 'touch' })], tablet({ tool: 'text' }))
    expect(placed.machine.gesture).toMatchObject({ kind: 'pull', tool: 'text' })
    const shape = play([down({ pointer: 'touch' })], tablet({ tool: 'rect' }))
    expect(shape.machine.gesture).toMatchObject({ kind: 'pull', tool: 'rect' })
  })
  test('still pans with the hand tool', () => {
    const { machine } = play([down({ pointer: 'touch' })], tablet({ tool: 'hand' }))
    expect(machine.gesture?.kind).toBe('pan')
  })
  test('leaves the pen drawing, rubbing out and lassoing as before', () => {
    const drawn = play([down({ pointer: 'pen' })], tablet({ tool: 'draw' }))
    expect(drawn.machine.gesture?.kind).toBe('draw')
    const rubbed = play([down({ pointer: 'pen' })], tablet({ tool: 'erase' }))
    expect(rubbed.machine.gesture?.kind).toBe('erase')
    const caught = play([down({ pointer: 'pen' })], tablet({ tool: 'lasso' }))
    expect(caught.machine.gesture?.kind).toBe('lasso')
  })
  test('leaves the pen behaving as a mouse with the arrow', () => {
    const { machine } = play([down({ pointer: 'pen' })], tablet())
    expect(machine.gesture?.kind).toBe('band')
  })
  test('leaves the mouse alone', () => {
    for (const tool of INK) {
      const { machine } = play([down({ pointer: 'mouse' })], tablet({ tool }))
      expect(machine.gesture?.kind, tool).toBe(tool === 'erase' ? 'erase' : tool)
    }
  })
  test('draws again when the reader has asked for it', () => {
    const { machine } = play([down({ pointer: 'touch' })], tablet({ tool: 'draw', fingerDraws: true }))
    expect(machine.gesture?.kind).toBe('draw')
  })
})
describe('a finger on a device that has never seen a pen', () => {
  test('draws, rubs out and lassoes as before', () => {
    const drawn = play([down({ pointer: 'touch' })], context({ tool: 'draw' }))
    expect(drawn.machine.gesture?.kind).toBe('draw')
    const rubbed = play([down({ pointer: 'touch' })], context({ tool: 'erase' }))
    expect(rubbed.machine.gesture?.kind).toBe('erase')
    const caught = play([down({ pointer: 'touch' })], context({ tool: 'lasso' }))
    expect(caught.machine.gesture?.kind).toBe('lasso')
  })
  test('still pans with the arrow, as it always did', () => {
    const { machine } = play([down({ pointer: 'touch' })], context())
    expect(machine.gesture?.kind).toBe('pan')
  })
})
describe('drawing', () => {
  const where = context({ tool: 'draw' })
  test('collects every sample the pen reported, not just the ones delivered', () => {
    const samples = [
      { x: 1, y: 1, pressure: 0.4, tiltX: 0, tiltY: 0, t: 4 },
      { x: 2, y: 2, pressure: 0.5, tiltX: 0, tiltY: 0, t: 8 },
    ]
    const { machine } = play([down({ pointer: 'pen' }), move({ x: 2, y: 2 }, { screen: HERE, samples })], where)
    expect(machine.gesture).toMatchObject({ kind: 'draw' })
    expect(machine.gesture?.kind === 'draw' && machine.gesture.stroke.points).toHaveLength(3)
  })
  test('hands the stroke over once, when the pen comes up', () => {
    const { effects } = play(
      [
        down({ pointer: 'pen' }),
        move({ x: 5, y: 5 }, { screen: HERE, samples: [{ x: 5, y: 5, pressure: 0.6, tiltX: 3, tiltY: -2, t: 8 }] }),
        up({ x: 5, y: 5 }, { screen: HERE }),
      ],
      where,
    )
    const stroke = effects.filter((one) => one.do === 'stroke')
    expect(stroke).toHaveLength(1)
    expect(stroke[0]?.do === 'stroke' && stroke[0].stroke.tool).toBe('pen')
  })
  test('a pen down and up in one place is a stroke of one point', () => {
    const { effects } = play([down({ pointer: 'pen' }), up(HERE)], where)
    const strokes = effects.filter((one) => one.do === 'stroke')
    expect(strokes).toHaveLength(1)
    expect(strokes[0]?.do === 'stroke' && strokes[0].stroke.points).toHaveLength(1)
  })
  test('the pen button rubs out whatever the tool is', () => {
    const { machine, effects } = play([down({ pointer: 'pen', asks: 'erase' })], context({ tool: 'draw' }))
    expect(machine.gesture?.kind).toBe('erase')
    expect(verbs(effects)).toEqual(['cut'])
  })
})
describe('rubbing out', () => {
  test('cuts a hole under the eraser at every point of the drag', () => {
    const { effects } = play(
      [down(), move({ x: 5, y: 0 }, { screen: HERE }), move({ x: 9, y: 0 }, { screen: HERE })],
      context({ tool: 'erase' }),
    )
    expect(verbs(effects)).toEqual(['cut', 'cut', 'cut'])
  })
  test('rubs out as far as the eraser is lifted, where it lifts past the last move', () => {
    const { effects } = play(
      [down(), move({ x: 5, y: 0 }, { screen: HERE }), up({ x: 9, y: 0 }, { screen: HERE })],
      context({ tool: 'erase' }),
    )
    expect(effects.at(-1)).toMatchObject({ do: 'cut', ats: [{ x: 9, y: 0 }] })
  })
  test('with shift it takes whole strokes instead, as far as the stroke eraser reaches', () => {
    const { effects } = play([down({ shift: true })], context({ tool: 'erase', scale: 2 }))
    expect(effects).toEqual([{ do: 'rub', ats: [HERE], reach: STROKE_RUB / 2 }])
  })
  test('takes whole strokes when the bar says so, with no key held', () => {
    const { effects } = play(
      [down({ hit: hit({ stroke: 's1' }) })],
      context({ tool: 'erase', eraser: { whole: true, size: RUB, stroke: 6 } }),
    )
    expect(effects).toEqual([{ do: 'rub', ats: [HERE], reach: 6 }])
  })
  test('with shift the stroke eraser cuts only what is under it instead, all through the drag', () => {
    const { effects } = play(
      [down({ shift: true }), move({ x: 5, y: 0 }, { screen: HERE })],
      context({ tool: 'erase', eraser: { whole: true, size: 30, stroke: 6 }, scale: 1 }),
    )
    expect(effects).toEqual([
      { do: 'cut', ats: [HERE], reach: 30 },
      { do: 'cut', ats: [{ x: 5, y: 0 }], reach: 30 },
    ])
  })
  test('the stroke eraser takes whole strokes all through the drag', () => {
    const { effects } = play(
      [down(), move({ x: 5, y: 0 }, { screen: HERE })],
      context({ tool: 'erase', eraser: { whole: true, size: 30, stroke: 6 }, scale: 1 }),
    )
    expect(verbs(effects)).toEqual(['rub', 'rub'])
  })
  test('reaches as far as the bar says, in plane units at this zoom', () => {
    const { effects } = play(
      [down()],
      context({ tool: 'erase', eraser: { whole: false, size: 48, stroke: STROKE_RUB }, scale: 2 }),
    )
    expect(effects).toEqual([{ do: 'cut', ats: [HERE], reach: 24 }])
  })
  test('goes on reaching that far through the whole drag', () => {
    const { effects } = play(
      [down(), move({ x: 5, y: 0 }, { screen: HERE })],
      context({ tool: 'erase', eraser: { whole: false, size: 30, stroke: STROKE_RUB }, scale: 1 }),
    )
    expect(effects).toEqual([
      { do: 'cut', ats: [HERE], reach: 30 },
      { do: 'cut', ats: [{ x: 5, y: 0 }], reach: 30 },
    ])
  })
  test('answers along the way it went between two events, not only at each, in one go', () => {
    const { effects } = play(
      [down(), move({ x: 25, y: 0 })],
      context({ tool: 'erase', eraser: { whole: false, size: 10, stroke: STROKE_RUB }, scale: 1 }),
    )
    expect(effects).toEqual([
      { do: 'cut', ats: [HERE], reach: 10 },
      {
        do: 'cut',
        ats: [5, 10, 15, 20, 25].map((x) => ({ x, y: 0 })),
        reach: 10,
      },
    ])
  })
  test('walks no way the plane moved by itself under a still hand', () => {
    const { effects } = play(
      [down(), move({ x: 900, y: 0 }, { screen: { x: 1, y: 0 } })],
      context({ tool: 'erase', eraser: { whole: false, size: 10, stroke: STROKE_RUB }, scale: 1 }),
    )
    expect(effects).toEqual([
      { do: 'cut', ats: [HERE], reach: 10 },
      { do: 'cut', ats: [{ x: 900, y: 0 }], reach: 10 },
    ])
  })
  test('walks the way a hand went at any zoom', () => {
    const { effects } = play(
      [down(), move({ x: 10, y: 0 }, { screen: { x: 20, y: 0 } })],
      context({ tool: 'erase', eraser: { whole: false, size: 10, stroke: STROKE_RUB }, scale: 2 }),
    )
    expect(effects.flatMap((one) => (one.do === 'cut' ? one.ats : []))).toHaveLength(5)
  })
  test('takes a whole line 8 px off under a finger, and not under a pen', () => {
    const line: InkStroke = {
      id: 's1',
      tool: 'pen',
      color: 'ink',
      size: 2,
      points: [0, 40].map((x) => ({ x, y: 8, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 })),
    }
    const reaches = (pointer: 'touch' | 'pen') =>
      play([down({ pointer })], context({ tool: 'erase', eraser: { ...context().eraser, whole: true } })).effects.some(
        (one) => one.do === 'rub' && one.ats.some((at) => nearStroke(line, at, one.reach)),
      )
    expect(reaches('touch')).toBe(true)
    expect(reaches('pen')).toBe(false)
  })
  test('the pen button rubs the way the bar is set', () => {
    const { effects } = play(
      [down({ pointer: 'pen', asks: 'erase', hit: hit({ stroke: 's1' }) })],
      context({ tool: 'draw', eraser: { whole: true, size: RUB, stroke: 6 } }),
    )
    expect(effects).toEqual([{ do: 'rub', ats: [HERE], reach: 6 }])
  })
})
test('the pen the bar is holding goes into the stroke whole, alpha and all', () => {
  const pen = { tool: 'highlighter', size: 18, color: '#ffcc00', opacity: 0.2 } as const
  const { machine } = play([down()], context({ tool: 'draw', pen }))
  expect(machine.gesture?.kind === 'draw' && machine.gesture.stroke).toMatchObject(pen)
})
describe('the lasso', () => {
  test('collects the loop and asks what it caught', () => {
    const { effects } = play(
      [
        down(),
        move({ x: 10, y: 0 }, { screen: HERE }),
        move({ x: 10, y: 10 }, { screen: HERE }),
        up({ x: 10, y: 10 }, { screen: HERE }),
      ],
      context({ tool: 'lasso' }),
    )
    const caught = effects.find((one) => one.do === 'catch')
    expect(caught?.do === 'catch' && caught.lasso).toHaveLength(3)
  })
  test('a press inside what it caught moves the lot', () => {
    const where = context({
      tool: 'lasso',
      picked: ['s1'],
      inkBox: { x: 0, y: 0, width: 100, height: 100 },
    })
    const { effects } = play(
      [down({ at: { x: 50, y: 50 }, hit: hit({ ink: 'inside' }) }), move({ x: 70, y: 50 }, { screen: HERE })],
      where,
    )
    expect(effects).toEqual([{ do: 'ink', dx: 20, dy: 0, scale: 1, turn: 0, about: { x: 50, y: 50 } }])
  })
})
describe('the tools that put something down', () => {
  const PUT: Tool[] = [
    'text',
    'file',
    'picture',
    'link',
    'group',
    'rect',
    'ellipse',
    'rhombus',
    'triangle',
    'line',
    'arrow',
    'elbow',
  ]
  test('all of them are pulled out, so all of them can be drawn while they are', () => {
    for (const tool of PUT) {
      const { machine } = play([down({ at: { x: 30, y: 40 } })], context({ tool }))
      expect(machine.gesture, tool).toMatchObject({
        kind: 'pull',
        tool,
        from: { x: 30, y: 40 },
        to: { x: 30, y: 40 },
      })
    }
  })
  test('one nobody dragged lands at its own size where the press was', () => {
    for (const tool of PUT) {
      const { effects } = play([down({ at: { x: 30, y: 40 } }), up(HERE)], context({ tool }))
      expect(effects.at(-1), tool).toEqual({ do: 'place', tool, at: { x: 30, y: 40 } })
    }
  })
  test('one that was dragged lands at the size it was dragged to, once, on the way up', () => {
    const { effects } = play(
      [down({ at: { x: 0, y: 0 } }), move({ x: 60, y: 40 }, { screen: HERE }), up({ x: 60, y: 40 }, { screen: HERE })],
      context({ tool: 'rect' }),
    )
    expect(effects.at(-1)).toEqual({
      do: 'pull',
      tool: 'rect',
      from: { x: 0, y: 0 },
      to: { x: 60, y: 40 },
    })
  })
  test('a card is drawn at the size it is being dragged to, while it is being dragged', () => {
    const { machine } = play(
      [down({ at: { x: 0, y: 0 } }), move({ x: 200, y: 90 }, { screen: HERE })],
      context({ tool: 'text' }),
    )
    expect(machine.gesture).toMatchObject({ kind: 'pull', to: { x: 200, y: 90 } })
  })
  test('a line dragged from one card to another becomes a connector', () => {
    for (const [tool, head] of [
      ['line', false],
      ['arrow', true],
      ['elbow', false],
    ] as const) {
      const { effects } = play(
        [
          down({ at: { x: 0, y: 0 }, hit: hit({ node: 'a' }) }),
          move({ x: 300, y: 200 }, { screen: HERE, hit: hit({ node: 'b' }) }),
          up({ x: 300, y: 200 }, { screen: HERE, hit: hit({ node: 'b' }) }),
        ],
        context({ tool }),
      )
      expect(effects.at(-1), tool).toEqual({
        do: 'connect',
        from: 'a',
        fromSide: 'right',
        to: 'b',
        toSide: 'auto',
        head,
      })
    }
  })
  test('a line dragged from a card to nowhere is a line', () => {
    const { effects } = play(
      [
        down({ at: { x: 0, y: 0 }, hit: hit({ node: 'a' }) }),
        move({ x: 300, y: 20 }, { screen: HERE }),
        up({ x: 300, y: 20 }, { screen: HERE }),
      ],
      context({ tool: 'arrow' }),
    )
    expect(effects.at(-1)).toMatchObject({ do: 'pull', tool: 'arrow' })
  })
  test('a box dragged out on the plane is a box, not a connector', () => {
    const { effects } = play(
      [
        down({ at: { x: 0, y: 0 }, hit: hit({ node: 'a' }) }),
        move({ x: 300, y: 200 }, { screen: HERE, hit: hit({ node: 'b' }) }),
        up({ x: 300, y: 200 }, { screen: HERE, hit: hit({ node: 'b' }) }),
      ],
      context({ tool: 'rect' }),
    )
    expect(effects.at(-1)).toMatchObject({ do: 'pull', tool: 'rect' })
  })
})
describe('moving an end of a connector', () => {
  test('takes it to whatever card it was dropped on', () => {
    const { effects } = play(
      [
        down({ hit: hit({ endpoint: { id: 'e', end: 'to' } }) }),
        move({ x: 90, y: 90 }, { screen: HERE }),
        up({ x: 90, y: 90 }, { screen: HERE, hit: hit({ node: 'c' }) }),
      ],
      context({ picked: ['e'] }),
    )
    expect(effects.at(-1)).toEqual({ do: 'reconnect', edge: 'e', end: 'to', to: 'c' })
  })
  test('leaves it where it was when it was dropped on nothing', () => {
    const { effects } = play(
      [down({ hit: hit({ endpoint: { id: 'e', end: 'from' } }) }), up(HERE)],
      context({ picked: ['e'] }),
    )
    expect(effects).toEqual([])
  })
})
describe('alt on a drag', () => {
  test('leaves a copy where the drag began and carries the originals off', () => {
    const verbsOf = (alt: boolean) => {
      const press = down({ alt, hit: hit({ node: 'a' }) })
      return verbs(
        play([press, ...[20, 40].map((x) => move({ x, y: 0 })), up({ x: 40, y: 0 })], context({ picked: ['a'] }))
          .effects,
      )
    }
    expect(verbsOf(true)).toEqual(['leave', 'clone', 'move'])
    expect(verbsOf(false)).toEqual(['leave', 'move'])
  })
})
test('a press that does not move shows and writes nothing, whatever it holds', () => {
  const box = { x: 0, y: 0, width: 100, height: 100 }
  const at = { x: 100, y: 100 }
  const near = { x: 101, y: 102 }
  for (const on of [{ node: 'a' }, { handle: 'se' }, { ink: 'inside' }, { ink: 'se' }, { ink: 'turn' }] as const) {
    const where = context({ tool: 'ink' in on ? 'lasso' : 'select', picked: ['a'], inkBox: box })
    const press = down({ at, screen: at, alt: true, hit: hit(on) })
    const { machine, effects } = play([press, move(near)], where)
    const said = effects.filter((one) => one.do !== 'leave')
    expect(said).toEqual('ink' in on ? [{ do: 'ink', dx: 0, dy: 0, scale: 1, turn: 0, about: { x: 50, y: 50 } }] : [])
    if (!('ink' in on)) expect(machine.gesture).toMatchObject({ dx: 0, dy: 0 })
    expect(verbs(play([up(near)], where, machine).effects)).toEqual([])
  }
})
describe('holding the shape of what is resized', () => {
  const box = { x: 0, y: 0, width: 100, height: 50 }
  test('is what Shift asks for', () => {
    const { machine } = play(
      [down({ shift: true, hit: hit({ handle: 'se' }) })],
      context({ picked: ['a'], inkBox: box }),
    )
    expect(machine.gesture).toMatchObject({ kind: 'resize', aspect: true })
  })
  test('is what a picture gets from a corner without being asked', () => {
    for (const handle of ['nw', 'ne', 'se', 'sw'] as const) {
      const { machine } = play([down({ hit: hit({ handle }) })], context({ picked: ['a'], aspect: true }))
      expect(machine.gesture).toMatchObject({ kind: 'resize', aspect: true })
    }
  })
  test('a picture pulled by a side stretches one way only', () => {
    for (const handle of ['n', 'e', 's', 'w'] as const) {
      const { machine } = play([down({ hit: hit({ handle }) })], context({ picked: ['a'], aspect: true }))
      expect(machine.gesture).toMatchObject({ kind: 'resize', aspect: false })
    }
  })
  test('Shift lets the corner of a picture pull it out of shape', () => {
    const { machine } = play(
      [down({ shift: true, hit: hit({ handle: 'se' }) })],
      context({ picked: ['a'], aspect: true }),
    )
    expect(machine.gesture).toMatchObject({ kind: 'resize', aspect: false })
  })
  test('is not what anything else gets', () => {
    const { machine } = play([down({ hit: hit({ handle: 'se' }) })], context({ picked: ['a'] }))
    expect(machine.gesture).toMatchObject({ kind: 'resize', aspect: false })
  })
})
describe('connecting', () => {
  test('is drawn from a dot and lands on whatever is under the pointer', () => {
    const { effects } = play(
      [
        down({ hit: hit({ port: { id: 'a', side: 'right' } }) }),
        move({ x: 200, y: 0 }, { screen: HERE }),
        up({ x: 200, y: 0 }, { screen: HERE, hit: hit({ node: 'b' }) }),
      ],
      context(),
    )
    expect(effects).toEqual([{ do: 'connect', from: 'a', fromSide: 'right', to: 'b', toSide: 'auto' }])
  })
  test('dropped on nothing is nothing', () => {
    const { effects } = play(
      [down({ hit: hit({ port: { id: 'a', side: 'right' } }) }), up({ x: 200, y: 0 }, { screen: HERE })],
      context(),
    )
    expect(effects).toEqual([])
  })
  test('keeps the card under the pointer while it rests on one of its dots', () => {
    const near = { port: { id: 'a', side: 'top' as const } }
    const { machine } = play([move(HERE, { hit: hit({ node: 'a' }) }), move(HERE, { hit: hit(near) })], context())
    expect(machine.hovered).toBe('a')
    expect(play([move(HERE, { hit: hit(near) })], context()).machine.hovered).toBe('a')
  })
})
describe('what a gesture leaves behind', () => {
  test('a cancelled pointer leaves nothing half done', () => {
    const { machine } = play([down({ pointer: 'pen' }), { kind: 'cancel', id: 1 }], context({ tool: 'draw' }))
    expect(machine.gesture).toBeNull()
  })
  test('a stroke of the pen that is broken off is kept as far as it was seen, a finger’s is not', () => {
    const far = { ...HERE, x: 40, y: 30, pressure: 0.5, tiltX: 0, tiltY: 0, t: 16 }
    const kept = (inputs: Input[]) =>
      play(inputs, context({ tool: 'draw' })).effects.flatMap((one) =>
        one.do === 'stroke' ? [one.stroke.points.at(-1)] : [],
      )
    const drawing = (pointer: Down['pointer']) => [down({ pointer }), move(far, { samples: [far] })]
    expect(kept([...drawing('pen'), { kind: 'cancel', id: 1 }])).toEqual([far])
    expect(kept([...drawing('pen'), down({ id: 2, pointer: 'pen' })])).toEqual([far])
    expect(kept([...drawing('touch'), { kind: 'cancel', id: 1 }])).toEqual([])
    expect(kept([down({ pointer: 'pen' }), { kind: 'cancel', id: 1 }])).toEqual([])
  })
  test('a stroke ends where the pen lifted, not where it was last seen moving', () => {
    const far = { ...HERE, x: 40, y: 30, pressure: 0.5, tiltX: 0, tiltY: 0, t: 16 }
    const ended = (lift: typeof HERE | null) =>
      play(
        [down({ pointer: 'pen' }), move(far, { samples: [far] }), up({ x: 60, y: 50 }, { lift })],
        context({ tool: 'draw' }),
      ).effects.flatMap((one) => (one.do === 'stroke' ? [one.stroke.points.at(-1)] : []))
    expect(ended({ x: 60, y: 50 })).toEqual([{ ...far, x: 60, y: 50 }])
    expect(ended(null)).toEqual([far])
  })
  test('the right button asks for the menu and starts nothing', () => {
    const { machine, effects } = play([down({ button: 2, at: { x: 4, y: 5 } })], context())
    expect(effects).toEqual([{ do: 'menu', at: { x: 4, y: 5 } }])
    expect(machine.gesture).toBeNull()
  })
  test('a finger held on the plane asks for the menu', () => {
    const { effects } = play([down({ pointer: 'touch' }), { kind: 'held', at: { x: 7, y: 8 } }], context())
    expect(effects.at(-1)).toEqual({ do: 'menu', at: { x: 7, y: 8 } })
  })
})
describe('a second finger', () => {
  const nib = { x: 0, y: 0, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }
  const second = (over: Partial<Down> = {}): Down =>
    down({ id: 2, pointer: 'touch', screen: { x: 100, y: 0 }, time: 40, ...over })
  test('takes over a card the first one was carrying', () => {
    const { machine } = play(
      [down({ id: 1, pointer: 'touch', hit: hit({ node: 'a' }) }), second()],
      context({ penSeen: true }),
    )
    expect(machine.gesture).toMatchObject({ kind: 'pinch', ids: [1, 2], apart: 100 })
  })
  test('takes over a shape being dragged out', () => {
    const { machine } = play([down({ id: 1, pointer: 'touch' }), second()], context({ tool: 'rect' }))
    expect(machine.gesture?.kind).toBe('pinch')
  })
  test('gives up a stroke a moment old and takes the plane', () => {
    const { machine, effects } = play(
      [down({ id: 1, pointer: 'touch', sample: nib }), second()],
      context({ tool: 'draw' }),
    )
    expect(machine.gesture?.kind).toBe('pinch')
    expect(verbs(effects)).toEqual(['leave'])
  })
  test('leaves a stroke that is already under way alone', () => {
    const { machine } = play(
      [down({ id: 1, pointer: 'touch', sample: nib }), move({ x: 9, y: 9 }, { samples: [nib] }), second({ time: 900 })],
      context({ tool: 'draw' }),
    )
    expect(machine.gesture?.kind).toBe('draw')
    expect(machine.spare).toHaveLength(1)
  })
  test('pinches from where the first finger has got to, not from where it landed', () => {
    const { machine } = play(
      [
        down({ id: 1, pointer: 'touch', screen: { x: 0, y: 0 } }),
        move(HERE, { screen: { x: 40, y: 0 } }),
        second({ screen: { x: 140, y: 0 } }),
      ],
      context(),
    )
    expect(machine.gesture).toMatchObject({ kind: 'pinch', apart: 100 })
  })
  test('takes back what the eraser rubbed out a moment before it, and takes the plane', () => {
    const { machine, effects } = play(
      [down({ id: 1, pointer: 'touch', hit: hit({ stroke: 's1' }) }), second()],
      context({ tool: 'erase' }),
    )
    expect(machine.gesture?.kind).toBe('pinch')
    expect(verbs(effects).slice(-1)).toEqual(['unrub'])
  })
  test('takes back what a finger rubbed out when the pen comes down and takes over', () => {
    const { machine, effects } = play(
      [down({ id: 1, pointer: 'touch', hit: hit({ stroke: 's1' }) }), down({ id: 2, pointer: 'pen', time: 900 })],
      context({ tool: 'erase', penSeen: true, fingerDraws: true }),
    )
    expect(machine.driver?.kind).toBe('pen')
    expect(verbs(effects)).toContain('unrub')
    expect(verbs(effects).indexOf('unrub')).toBeLessThan(verbs(effects).lastIndexOf('cut'))
  })
  test('takes back what a finger rubbed out when the system cancels the touch', () => {
    const { machine, effects } = play(
      [down({ id: 1, pointer: 'touch', hit: hit({ stroke: 's1' }) }), { kind: 'cancel', id: 1 }],
      context({ tool: 'erase' }),
    )
    expect(machine.gesture).toBeNull()
    expect(verbs(effects).slice(-1)).toEqual(['unrub'])
  })
  test('keeps what the pen rubbed out when its touch is cancelled', () => {
    const { effects } = play(
      [down({ id: 1, pointer: 'pen', hit: hit({ stroke: 's1' }) }), { kind: 'cancel', id: 1 }],
      context({ tool: 'erase' }),
    )
    expect(verbs(effects)).not.toContain('unrub')
  })
  test('keeps what the pen rubbed out when the pen comes down again', () => {
    const { effects } = play(
      [down({ id: 1, pointer: 'pen', hit: hit({ stroke: 's1' }) }), down({ id: 2, pointer: 'pen', time: 900 })],
      context({ tool: 'erase' }),
    )
    expect(verbs(effects)).not.toContain('unrub')
  })
  test('is a palm rather than a pinch once the eraser has begun rubbing out', () => {
    const { machine } = play([down({ id: 1, pointer: 'touch' }), second({ time: 900 })], context({ tool: 'erase' }))
    expect(machine.gesture?.kind).toBe('erase')
  })
})
describe('the pen with its button held', () => {
  test('rubs out where Chromium reports the right button', () => {
    const { machine, effects } = play(
      [down({ pointer: 'pen', button: 2, asks: 'erase', hit: hit({ stroke: 's1' }) })],
      context({ tool: 'draw' }),
    )
    expect(machine.gesture?.kind).toBe('erase')
    expect(verbs(effects)).toEqual(['cut'])
  })
  test('takes a whole stroke where the bar says whole strokes', () => {
    const { effects } = play(
      [down({ pointer: 'pen', button: 2, asks: 'erase', hit: hit({ stroke: 's1' }) })],
      context({ tool: 'draw', eraser: { whole: true, size: RUB, stroke: 6 } }),
    )
    expect(effects).toEqual([{ do: 'rub', ats: [HERE], reach: 6 }])
  })
  test('asks for no menu, which belongs to the mouse', () => {
    const { effects } = play([down({ pointer: 'pen', button: 2, asks: 'erase' })], context())
    expect(verbs(effects)).not.toContain('menu')
  })
  test('leaves the right button on a mouse opening the menu', () => {
    const { effects } = play([down({ pointer: 'mouse', button: 2 })], context())
    expect(verbs(effects)).toEqual(['menu'])
  })
})
describe('a contact that turns out to be a pen', () => {
  const nib = { x: 3, y: 4, pressure: 0.7, tiltX: 1, tiltY: -1, t: 0 }
  const penned = {
    kind: 'penned',
    id: 1,
    at: { x: 3, y: 4 },
    sample: nib,
    asks: null,
    hit: NOTHING,
  } as const
  test('draws from where the nib landed rather than panning', () => {
    const { machine } = play([down({ pointer: 'touch' }), penned], context({ tool: 'draw', penSeen: true }))
    expect(machine.gesture).toMatchObject({ kind: 'draw' })
    expect(machine.gesture?.kind === 'draw' && machine.gesture.stroke.points).toEqual([nib])
    expect(machine.driver?.kind).toBe('pen')
  })
  test('rubs out when the button was late', () => {
    const { machine, effects } = play(
      [down({ pointer: 'pen', sample: nib }), { ...penned, asks: 'erase' }],
      context({ tool: 'draw' }),
    )
    expect(machine.gesture?.kind).toBe('erase')
    expect(verbs(effects)).toEqual(['leave', 'cut'])
  })
  test('leaves a stroke that is already drawing where it is', () => {
    const { machine } = play(
      [
        down({ pointer: 'pen', sample: nib }),
        move({ x: 4, y: 4 }, { screen: HERE, samples: [{ ...nib, x: 4 }] }),
        penned,
      ],
      context({ tool: 'draw' }),
    )
    expect(machine.gesture?.kind === 'draw' && machine.gesture.stroke.points).toHaveLength(2)
  })
  test('turns a stroke that is already drawing into a rub when the button comes down', () => {
    const { machine, effects } = play(
      [
        down({ pointer: 'pen', sample: nib }),
        move({ x: 9, y: 9 }, { screen: HERE, samples: [nib] }),
        { ...penned, asks: 'erase' },
      ],
      context({ tool: 'draw' }),
    )
    expect(machine.gesture?.kind).toBe('erase')
    expect(verbs(effects)).toEqual(['leave', 'cut'])
  })
  test('takes the whole stroke it lands on when the eraser is set that way', () => {
    const { effects } = play(
      [
        down({ pointer: 'pen', sample: nib }),
        move({ x: 9, y: 9 }, { screen: HERE, samples: [nib] }),
        { ...penned, asks: 'erase', hit: hit({ stroke: 's1' }) },
      ],
      context({ tool: 'draw', eraser: { whole: true, size: RUB, stroke: 6 } }),
    )
    expect(effects.at(-1)).toEqual({ do: 'rub', ats: [penned.at], reach: 6 })
  })
  test('leaves a plane that has been panned where the hand put it', () => {
    const { machine } = play(
      [down({ pointer: 'touch' }), move(HERE, { screen: { x: 80, y: 0 } }), penned],
      context({ tool: 'draw', penSeen: true }),
    )
    expect(machine.gesture?.kind).toBe('pan')
  })
  test('says nothing about a pointer that is not the one driving the gesture', () => {
    const { machine } = play(
      [down({ pointer: 'touch' }), { ...penned, id: 7 }],
      context({ tool: 'draw', penSeen: true }),
    )
    expect(machine.gesture?.kind).toBe('pan')
  })
})
describe('the lasso pulled out as a box', () => {
  const where = context({ tool: 'lasso', lassoBox: true })
  test('is the four corners of the box, so what draws it and what reads it agree', () => {
    const { machine } = play([down({ at: { x: 0, y: 0 } }), move({ x: 10, y: 6 }, { screen: HERE })], where)
    expect(machine.gesture?.kind === 'lasso' && machine.gesture.points).toEqual([
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 6 },
      { x: 0, y: 6 },
    ])
  })
  test('catches what the box went round when it is let go', () => {
    const { effects } = play(
      [down({ at: { x: 0, y: 0 } }), move({ x: 10, y: 6 }, { screen: HERE }), up({ x: 10, y: 6 }, { screen: HERE })],
      where,
    )
    expect(effects.at(-1)).toMatchObject({ do: 'catch' })
  })
})
describe('straightening what was drawn', () => {
  const ink = (x: number, y: number) => ({ x, y, pressure: 0.5, tiltX: 0, tiltY: 0, t: x + y })
  const corners = [ink(0, 0), ink(100, 0), ink(100, 80), ink(0, 80), ink(0, 0)]
  const box = corners.slice(1).flatMap((to, side) => {
    const from = corners[side]!
    return Array.from({ length: 8 }, (_one, at) =>
      ink(from.x + ((to.x - from.x) * (at + 1)) / 8, from.y + ((to.y - from.y) * (at + 1)) / 8),
    )
  })
  const onward = [ink(40, 30), ink(80, 60), ink(160, 120)]
  const begun = { id: 'live', ...context().pen, points: [ink(0, 0)] }
  const line = (path: InkPoint[]) => drawnOn(drawnFrom(begun), path)
  const boxed = tidyShape({ ...begun, points: [ink(0, 0), ...box] }, 'rectangle').points
  function drawn(straighten: boolean, path: InkPoint[] = box) {
    const { effects } = play(
      [
        down({ pointer: 'pen', sample: ink(0, 0) }),
        move(HERE, { samples: path }),
        { kind: 'held', at: HERE },
        ...onward.map((one) => move(one, { samples: [one] })),
        { kind: 'held', at: HERE },
        up(onward.at(-1)!),
      ],
      context({ tool: 'draw', straighten }),
    )
    const strokes = effects.flatMap((one) => (one.do === 'stroke' ? [one.stroke] : []))
    expect(strokes).toHaveLength(1)
    return strokes[0]!.points
  }
  test('lands a held box as the box alone, wherever the pen goes before it lifts', () => {
    const landed = drawn(true)
    expect(landed).toEqual(boxed)
    const across = landed.map((one) => one.x)
    const down = landed.map((one) => one.y)
    expect([Math.min(...across), Math.max(...across), Math.min(...down), Math.max(...down)]).toEqual([0, 100, 0, 80])
  })
  test('is left alone when the pen has not been told to', () => {
    expect(drawn(false)).toEqual(drawnTo(line([...box, ...onward]), null).points)
  })
  test.each([
    ['erase', 'erase'],
    ['lasso', 'lasso'],
  ] as const)('gives way to the pen button set to %s, as a stroke still being drawn does', (asks, kind) => {
    const penned = { kind: 'penned', id: 1, at: HERE, sample: ink(0, 0), asks, hit: NOTHING } as const
    const where = context({ tool: 'draw' })
    for (const before of [[], [{ kind: 'held', at: HERE } as const]]) {
      const { machine } = play(
        [down({ pointer: 'pen', sample: ink(0, 0) }), move(HERE, { samples: box }), ...before, penned],
        where,
      )
      expect(machine.gesture?.kind).toBe(kind)
    }
  })
  test('lands as the box when a second finger comes down on the glass a while after', () => {
    const { machine, effects } = play(
      [
        down({ pointer: 'touch', sample: ink(0, 0) }),
        move(HERE, { samples: box }),
        { kind: 'held', at: HERE },
        down({ id: 2, pointer: 'touch', time: 900 }),
        up(HERE, { id: 2 }),
        ...onward.map((one) => move(one, { samples: [one] })),
        up(HERE),
      ],
      context({ tool: 'draw' }),
    )
    expect(effects.flatMap((one) => (one.do === 'stroke' ? [one.stroke.points] : []))).toEqual([boxed])
    expect(machine.gesture).toBeNull()
  })
  test('leaves a held scribble that is no shape to go on drawing', () => {
    const scribble = Array.from({ length: 20 }, (_one, at) => ink(at * 5, Math.round(Math.sin(at) * 30)))
    expect(drawn(true, scribble)).toEqual(drawnTo(line([...scribble, ...onward]), null).points)
  })
  test('is not the menu, whatever a pen is holding', () => {
    const spacing = step(start(), { kind: 'space', down: true }, context()).machine
    const { effects } = play([down({ pointer: 'pen' }), { kind: 'held', at: HERE }], context(), spacing)
    expect(verbs(effects)).not.toContain('menu')
  })
})
describe('a finger held on the bare plane, then moved', () => {
  const at = (x: number, y: number) => ({ x, y })
  test('puts the menu away and draws a lasso from where it was held', () => {
    const { machine, effects } = play(
      [
        down({ pointer: 'touch', at: at(10, 10), screen: at(10, 10) }),
        { kind: 'held', at: at(10, 10) },
        move(at(40, 10)),
        move(at(40, 40)),
        move(at(10, 40)),
      ],
      context(),
    )
    expect(verbs(effects)).toEqual(['leave', 'menu', 'unmenu'])
    expect(machine.gesture).toMatchObject({
      kind: 'lasso',
      cards: true,
      points: [at(10, 10), at(40, 10), at(40, 40), at(10, 40)],
    })
  })
  test('and let go, catches what the loop goes round, cards as well', () => {
    const { effects } = play(
      [
        down({ pointer: 'touch', at: at(10, 10), screen: at(10, 10) }),
        { kind: 'held', at: at(10, 10) },
        move(at(40, 10)),
        move(at(40, 40)),
        up(at(10, 40)),
      ],
      context(),
    )
    expect(effects.at(-1)).toMatchObject({ do: 'catch', cards: true })
  })
  test('let go where it was held, leaves the menu up and draws nothing', () => {
    const { machine, effects } = play(
      [
        down({ pointer: 'touch', at: at(10, 10), screen: at(10, 10) }),
        { kind: 'held', at: at(10, 10) },
        move(at(11, 10)),
        up(at(11, 10)),
      ],
      context(),
    )
    expect(verbs(effects)).toEqual(['leave', 'menu'])
    expect(machine.gesture).toBeNull()
  })
  test('a finger that moved at once moves the plane, as it always has', () => {
    const { effects } = play(
      [down({ pointer: 'touch', at: at(10, 10), screen: at(10, 10) }), move(at(60, 10))],
      context(),
    )
    expect(verbs(effects)).toContain('pan')
  })
  test('a finger held on a card still only asks for the menu', () => {
    const { machine, effects } = play(
      [down({ pointer: 'touch', hit: hit({ node: 'a' }) }), { kind: 'held', at: at(7, 8) }, move(at(80, 80))],
      context(),
    )
    expect(effects).toContainEqual({ do: 'menu', at: at(7, 8) })
    expect(verbs(effects)).not.toContain('unmenu')
    expect(machine.gesture?.kind).not.toBe('lasso')
  })
})
describe('how far an eraser reaches, on a canvas and on a notebook alike (#1737)', () => {
  const eraser = { whole: false, size: 24, stroke: 3 }
  test('is the area width for the area eraser, finger or pen', () => {
    expect(rubReach(eraser, false, false)).toBe(24)
    expect(rubReach(eraser, false, true)).toBe(24)
  })
  test('is the stroke width for the stroke eraser, more forgiving under a finger', () => {
    expect(rubReach(eraser, true, false)).toBe(3)
    expect(rubReach(eraser, true, true)).toBeGreaterThan(3)
  })
  test('is what the machine rubs with, in plane units', () => {
    const { effects } = play([down({ pointer: 'touch', shift: true })], context({ tool: 'erase', eraser, scale: 2 }))
    expect(effects).toEqual([{ do: 'rub', ats: [HERE], reach: rubReach(eraser, true, true) / 2 }])
  })
})
describe('a pen writes at the width it is set to, whatever the zoom (#1739)', () => {
  test.each([0.25, 1, 4])('at %sx', (scale) => {
    const tip = { x: 0, y: 0, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }
    const { effects } = play(
      [
        down({ pointer: 'pen', sample: tip }),
        move({ x: 9, y: 0 }, { samples: [{ ...tip, x: 9, t: 5 }] }),
        up({ x: 9, y: 0 }),
      ],
      context({ tool: 'draw', scale, pen: { tool: 'pen', size: 2, color: '#000', opacity: 1 } }),
    )
    expect(effects.find((one) => one.do === 'stroke')).toMatchObject({ stroke: { size: 2 } })
  })
})
describe("a pen's button set to the lasso (lxorb/orden-feedback#17)", () => {
  const at = (x: number, y: number) => ({ x, y })
  const pen = (x: number, y: number, over: Partial<Down> = {}) =>
    down({ pointer: 'pen', at: at(x, y), screen: at(x, y), sample: { ...down().sample, x, y }, ...over })
  const drawn = (x: number, y: number) => move(at(x, y), { samples: [{ ...down().sample, x, y }] })
  const loop = [pen(0, 0, { button: 2, asks: 'lasso' }), move(at(50, 0)), move(at(50, 50)), up(at(0, 50))]
  const drawing = (over: Partial<Context> = {}) => context({ tool: 'draw', ...over })
  const box = { x: 10, y: 10, width: 30, height: 30 }
  const picked = drawing({ picked: ['s1', 'card'], inkBox: box })
  const lassoed = () => play(loop, drawing()).machine
  test('goes round cards and ink whatever tool is in hand', () => {
    for (const tool of ['draw', 'select', 'erase', 'hand', 'text'] as const) {
      expect(play(loop, context({ tool })).effects.at(-1)).toMatchObject({ do: 'catch', cards: true })
    }
  })
  test('keeps going round when the button is let go before the tip', () => {
    const { effects } = play([...loop.slice(0, 2), { ...penned, asks: null }, ...loop.slice(2)], drawing())
    expect(verbs(effects)).toEqual(['leave', 'catch'])
  })
  test('then moves what it caught with the tip alone', () => {
    const { effects } = play([pen(20, 20), drawn(60, 30), up(at(60, 30))], picked, lassoed())
    expect(effects).toEqual([{ do: 'move', ids: ['s1', 'card'], dx: 40, dy: 10 }])
  })
  test('moves, sizes and turns caught ink as the lasso tool does', () => {
    for (const ink of ['inside', 'se', 'turn'] as const) {
      const { machine } = play([pen(20, 20, { hit: hit({ ink }) })], picked, lassoed())
      expect(machine.gesture).toMatchObject({ kind: 'ink', how: ink === 'inside' ? 'move' : ink })
    }
  })
  test('moves it again and again', () => {
    const once = play([pen(20, 20), drawn(60, 30), up(at(60, 30))], picked, lassoed())
    expect(play([pen(20, 20)], picked, once.machine).machine.gesture?.kind).toBe('drag')
  })
  test('lets go with a tap outside, which leaves no dot', () => {
    const { machine, effects } = play([pen(200, 200), drawn(201, 200), up(at(201, 200))], picked, lassoed())
    expect(verbs(effects)).toEqual(['clear', 'leave'])
    expect(machine.caught).toBe(false)
  })
  test('lets go and writes with a stroke outside', () => {
    const { effects } = play([pen(200, 200), drawn(240, 200), up(at(240, 200))], picked, lassoed())
    expect(verbs(effects)).toEqual(['clear', 'leave', 'stroke'])
  })
  test('leaves a palm and the eraser alone', () => {
    const palm = play([down({ pointer: 'touch', at: at(20, 20) })], { ...picked, penSeen: true }, lassoed())
    expect(palm.machine.gesture?.kind).toBe('pan')
    expect(play([pen(20, 20, { asks: 'erase' })], picked, lassoed()).machine.gesture?.kind).toBe('erase')
  })
  test('leaves what the arrow or the lasso tool picked to be written over', () => {
    expect(play([pen(20, 20)], picked).machine.gesture?.kind).toBe('draw')
    const repicked = play([down({ hit: hit({ node: 'a' }) }), up(HERE)], context(), lassoed())
    expect(play([pen(20, 20)], picked, repicked.machine).machine.gesture?.kind).toBe('draw')
  })
  const penned = { kind: 'penned', id: 1, at: at(30, 0), sample: down().sample, hit: NOTHING } as const
  test.each([
    ['lasso', 'lasso'],
    ['hand', 'pan'],
  ] as const)('pressed in the middle of a stroke turns it into the %s', (asks, kind) => {
    const { machine } = play([pen(0, 0), drawn(10, 0), drawn(20, 0), { ...penned, asks }], drawing())
    expect(machine.gesture?.kind).toBe(kind)
  })
  test('set to pan moves the plane', () => {
    const { effects } = play([pen(0, 0, { button: 2, asks: 'hand' }), move(at(30, 5))], drawing())
    expect(effects).toEqual([{ do: 'pan', dx: 30, dy: 5 }])
  })
})
describe('the middle mouse button set to the lasso (lxorb/orden-feedback#16)', () => {
  const at = (x: number, y: number) => ({ x, y })
  const press = down({ button: 1, asks: 'lasso' })
  const loop = [press, move(at(50, 0)), move(at(50, 50)), up(at(0, 50))]
  test.each(['draw', 'select', 'erase', 'hand', 'text'] as const)(
    'goes round cards and ink with %s in hand',
    (tool) => {
      for (const lassoBox of [false, true]) {
        const { machine, effects } = play(loop, context({ tool, lassoBox, editing: 'card' }))
        expect(verbs(effects)).toEqual(['leave', 'catch'])
        expect(effects.at(-1)).toMatchObject({ cards: true })
        expect(machine.caught).toBe(true)
      }
    },
  )
  test('then moves what it caught with the left button, a pen still in hand', () => {
    const picked = context({ tool: 'draw', picked: ['s1'], inkBox: { x: 10, y: 10, width: 30, height: 30 } })
    const inside = down({ at: at(20, 20), screen: at(20, 20) })
    const { effects } = play([inside, move(at(60, 30)), up(at(60, 30))], picked, play(loop, picked).machine)
    expect(effects).toEqual([{ do: 'move', ids: ['s1'], dx: 40, dy: 10 }])
  })
  test('is let go by a click, which leaves a card being written in alone', () => {
    const { machine, effects } = play([press, move(at(2, 1)), up(at(2, 1))], context({ editing: 'card' }))
    expect(verbs(effects)).toEqual(['clear'])
    expect(machine.caught).toBe(false)
  })
  test('pans while Space is held', () => {
    const spaced = play([{ kind: 'space', down: true }], context()).machine
    expect(play([press], context(), spaced).machine.gesture?.kind).toBe('pan')
  })
})
