import { settledTurn, TURN_DEADBAND, turnedBy } from '../../camera/src/api'
import type { InkPoint, InkTool, Shape, Side } from '@orden/markdown/canvas'
import {
  assisted,
  type Box,
  type Drawn,
  drawnFrom,
  drawnOn,
  drawnTo,
  type HandleId,
  type PenAsk,
  type Point,
  rubbedBetween,
  tidyShape,
  within,
} from '../../plane/src/api'

export type Tool = 'select' | 'hand' | 'draw' | 'erase' | 'lasso' | PutTool
export type PutTool = 'text' | 'words' | 'file' | 'picture' | 'link' | 'group' | Shape
const PUT: ReadonlySet<Tool> = new Set<Tool>([
  'text',
  'words',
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
])
export const puts = (tool: Tool): tool is PutTool => PUT.has(tool)
const JOINS: ReadonlySet<Tool> = new Set<Tool>(['line', 'arrow', 'elbow'])
export type PointerKind = 'mouse' | 'pen' | 'touch'
type EdgeEnd = 'from' | 'to'
export interface Hit {
  handle: HandleId | null
  port: { id: string; side: Side } | null
  endpoint: { id: string; end: EdgeEnd } | null
  node: string | null
  under: string | null
  edge: string | null
  stroke: string | null
  ink: HandleId | 'turn' | 'inside' | null
}
export const NOTHING: Hit = {
  handle: null,
  port: null,
  endpoint: null,
  node: null,
  under: null,
  edge: null,
  stroke: null,
  ink: null,
}
export interface Down {
  kind: 'down'
  id: number
  pointer: PointerKind
  at: Point
  screen: Point
  time: number
  button: number
  shift: boolean
  adds: boolean
  alt: boolean
  asks: PenAsk | null
  sample: InkPoint
  hit: Hit
}
interface Move {
  kind: 'move'
  id: number
  at: Point
  screen: Point
  samples: InkPoint[]
  hit: Hit
}
interface Penned {
  kind: 'penned'
  id: number
  at: Point
  sample: InkPoint
  asks: PenAsk | null
  hit: Hit
}
export type Input =
  | Down
  | Move
  | Penned
  | { kind: 'up'; id: number; at: Point; screen: Point; hit: Hit; lift: Point | null }
  | { kind: 'cancel'; id: number }
  | { kind: 'space'; down: boolean }
  | { kind: 'held'; at: Point }
export type Effect =
  | { do: 'pick'; ids: string[]; adding: boolean }
  | { do: 'band'; from: Point; to: Point; was: string[]; adding: boolean }
  | { do: 'clear' }
  | { do: 'edit'; id: string; at: Point }
  | { do: 'leave' }
  | { do: 'move'; ids: string[]; dx: number; dy: number }
  | {
      do: 'resize'
      ids: string[]
      handle: HandleId
      dx: number
      dy: number
      aspect: boolean
    }
  | { do: 'clone' }
  | {
      do: 'connect'
      from: string
      fromSide: Side
      to: string
      toSide: Side | 'auto'
      head?: boolean
    }
  | { do: 'reconnect'; edge: string; end: EdgeEnd; to: string }
  | { do: 'pull'; tool: PutTool; from: Point; to: Point }
  | { do: 'place'; tool: PutTool; at: Point }
  | { do: 'stroke'; stroke: PendingStroke }
  | { do: 'rub'; ats: Point[]; reach: number }
  | { do: 'cut'; ats: Point[]; reach: number }
  | { do: 'unrub' }
  | { do: 'catch'; lasso: Point[]; cards?: boolean }
  | { do: 'unmenu' }
  | { do: 'ink'; dx: number; dy: number; scale: number; turn: number; about: Point }
  | { do: 'pan'; dx: number; dy: number }
  | { do: 'zoom'; at: Point; by: number }
  | { do: 'turn'; at: Point; by: number }
  | { do: 'menu'; at: Point }
export interface PendingStroke {
  tool: InkTool
  size: number
  color: string
  opacity: number
  unit?: number
  points: InkPoint[]
}
type Gesture =
  | { kind: 'pan'; id: number; screen: Point; moved: boolean; bare?: boolean }
  | { kind: 'armed'; id: number; at: Point; screen: Point }
  | {
      kind: 'pinch'
      ids: [number, number]
      screens: [Point, Point]
      apart: number
      began: number
      angle: number
      turning: boolean
    }
  | { kind: 'drag'; ids: string[]; screen: Point; dx: number; dy: number; writes?: string }
  | {
      kind: 'resize'
      ids: string[]
      handle: HandleId
      screen: Point
      dx: number
      dy: number
      aspect: boolean
      writes?: string
    }
  | { kind: 'band'; from: Point; to: Point; was: string[]; adding: boolean }
  | { kind: 'connect'; id: string; side: Side; from: Point; to: Point; writes?: string }
  | { kind: 'reconnect'; edge: string; end: EdgeEnd; to: Point }
  | { kind: 'pull'; tool: PutTool; from: Point; to: Point; fromNode: string | null }
  | ({ kind: 'draw'; id: number; leaves?: boolean; shaped?: true } & Drawn<PendingStroke>)
  | { kind: 'erase'; whole: boolean; id: number; last: Point; lastScreen: Point }
  | { kind: 'lasso'; from: Point; points: Point[]; box: boolean; cards?: boolean; sprung?: boolean; clicks?: boolean }
  | { kind: 'ink'; how: 'move' | HandleId | 'turn'; box: Box; from: Point }
interface Driver {
  id: number
  kind: PointerKind
  screen: Point
  since: number
}
export interface Machine {
  gesture: Gesture | null
  driver: Driver | null
  spacing: boolean
  penDown: boolean
  spare: { id: number; screen: Point }[]
  hovered: string | null
  caught: boolean
}
export const start = (): Machine => ({
  gesture: null,
  driver: null,
  spacing: false,
  penDown: false,
  spare: [],
  hovered: null,
  caught: false,
})
export const SLOP = 3
export const FORGIVING = 8
const TWO_FINGERS = 250
export interface Step {
  machine: Machine
  effects: Effect[]
}
export interface Context {
  tool: Tool
  picked: string[]
  editing: string | null
  scale: number
  turn?: number
  inkBox: Box | null
  pen: { tool: InkTool; size: number; color: string; opacity: number; unit?: number }
  eraser: { whole: boolean; size: number; stroke: number }
  lassoBox: boolean
  aspect: boolean
  straighten: boolean
  penSeen: boolean
  fingerDraws: boolean
}
export function rubReach(eraser: Context['eraser'], whole: boolean, touch: boolean): number {
  return whole ? eraser.stroke + (touch ? FORGIVING : 0) : eraser.size
}
function rubbing(context: Context, whole: boolean, touch: boolean) {
  return { whole, reach: rubReach(context.eraser, whole, touch) / context.scale }
}
const rubbed = (rub: { whole: boolean; reach: number }, ats: Point[]): Effect[] =>
  ats.length ? [{ do: rub.whole ? 'rub' : 'cut', ats, reach: rub.reach }] : []
function rubbingOut(held: Machine, input: Down, context: Context): Step {
  const rub = rubbing(context, context.eraser.whole !== input.shift, input.pointer === 'touch')
  return {
    machine: {
      ...held,
      gesture: {
        kind: 'erase',
        whole: rub.whole,
        id: input.id,
        last: input.at,
        lastScreen: input.screen,
      },
    },
    effects: rubbed(rub, [input.at]),
  }
}
function facing(from: Point, to: Point): Side {
  const across = to.x - from.x
  const down = to.y - from.y
  if (Math.abs(across) >= Math.abs(down)) return across >= 0 ? 'right' : 'left'
  return down >= 0 ? 'bottom' : 'top'
}
export function tapped(points: readonly Point[], scale: number): boolean {
  const first = points[0]
  return !first || points.every((one) => Math.hypot(one.x - first.x, one.y - first.y) * scale <= SLOP)
}
const ring = (from: Point, to: Point): Point[] => [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }]
export function takesOver(kind: string, since: number, now: number): boolean {
  if (kind === 'pinch') return false
  if (kind !== 'draw' && kind !== 'erase') return true
  return now - since <= TWO_FINGERS
}
function begun(gesture: Gesture): boolean {
  switch (gesture.kind) {
    case 'pan':
      return gesture.moved
    case 'armed':
      return false
    case 'drag':
    case 'resize':
      return gesture.dx !== 0 || gesture.dy !== 0
    case 'band':
    case 'pull':
      return gesture.from.x !== gesture.to.x || gesture.from.y !== gesture.to.y
    case 'draw':
      return gesture.stroke.points.length > 1
    case 'lasso':
      return gesture.points.length > 1
    case 'connect':
    case 'reconnect':
      return true
    case 'erase':
    case 'pinch':
    case 'ink':
      return true
  }
}
function onPenned(machine: Machine, input: Penned, context: Context): Step {
  const driver = machine.driver
  if (driver?.id !== input.id) return { machine, effects: [] }
  const pen: Driver = { ...driver, kind: 'pen' }
  const now: Machine = { ...machine, penDown: true, driver: pen }
  const drawing = machine.gesture?.kind === 'draw'
  if (!(input.asks && drawing) && machine.gesture && begun(machine.gesture)) {
    return { machine: now, effects: [] }
  }
  const tool = context.tool
  const down: Down = {
    kind: 'down',
    id: input.id,
    pointer: 'pen',
    at: input.at,
    screen: pen.screen,
    time: pen.since,
    button: 0,
    shift: false,
    adds: false,
    alt: false,
    asks: input.asks,
    sample: input.sample,
    hit: input.hit,
  }
  if (input.asks) return landing(now, down, context)
  if (tool === 'erase') return rubbingOut({ ...now, gesture: null }, down, context)
  if (tool === 'draw') {
    return {
      machine: {
        ...now,
        gesture: { kind: 'draw', id: input.id, ...drawnFrom({ ...context.pen, points: [input.sample] }) },
      },
      effects: [{ do: 'leave' }],
    }
  }
  return { machine: now, effects: [] }
}
const INK: ReadonlySet<Tool> = new Set<Tool>(['draw', 'erase', 'lasso'])
function toolFor(input: Down, context: Context): Tool {
  if (input.asks) return input.asks
  if (inks(input.pointer, context)) return context.tool
  return INK.has(context.tool) ? 'select' : context.tool
}
export const inks = (pointer: PointerKind, glass: { penSeen: boolean; fingerDraws: boolean }): boolean =>
  pointer !== 'touch' || !glass.penSeen || glass.fingerDraws
const REPICKS: ReadonlySet<Effect['do']> = new Set<Effect['do']>(['clear', 'pick', 'band'])
export function step(machine: Machine, input: Input, context: Context): Step {
  const next = taken(machine, input, context)
  if (!next.machine.caught || !next.effects.some((one) => REPICKS.has(one.do))) return next
  return { ...next, machine: { ...next.machine, caught: false } }
}
function taken(machine: Machine, input: Input, context: Context): Step {
  switch (input.kind) {
    case 'space':
      return { machine: { ...machine, spacing: input.down }, effects: [] }
    case 'down':
      return onDown(machine, input, context)
    case 'move': {
      const next = onMove(machine, input, context)
      const driver = next.machine.driver
      if (driver?.id !== input.id) return next
      return {
        machine: { ...next.machine, driver: { ...driver, screen: input.screen } },
        effects: next.effects,
      }
    }
    case 'penned':
      return onPenned(machine, input, context)
    case 'up':
      return onUp(machine, input, context)
    case 'cancel':
      return onCancel(machine, input.id, context)
    case 'held':
      return onHeld(machine, input.at, context)
  }
}
export function drives(machine: Machine, id: number): boolean {
  const one = machine.gesture
  return machine.driver === null || machine.driver.id === id || (one?.kind === 'pinch' && one.ids.includes(id))
}
function inked(one: Extract<Gesture, { kind: 'draw' }>, lift: Point | null, context: Context): Effect[] {
  const stroke = drawnTo(one, lift)
  return one.leaves && tapped(stroke.points, context.scale) ? [] : [{ do: 'stroke', stroke }]
}
function brokenOff({ gesture, driver }: Machine, context: Context): Effect[] {
  const touch = driver?.kind === 'touch'
  if (gesture?.kind === 'erase' && touch) return [{ do: 'unrub' }]
  return gesture?.kind === 'draw' && !touch ? inked({ ...gesture, leaves: true }, null, context) : []
}
function onCancel(machine: Machine, id: number, context: Context): Step {
  if (!drives(machine, id)) {
    return {
      machine: { ...machine, spare: machine.spare.filter((held) => held.id !== id) },
      effects: [],
    }
  }
  return {
    machine: { ...machine, gesture: null, spare: [], penDown: false, driver: null },
    effects: brokenOff(machine, context),
  }
}
function onDown(machine: Machine, input: Down, context: Context): Step {
  const next = landing(machine, input, context)
  return input.pointer === 'pen' ? { ...next, effects: [...brokenOff(machine, context), ...next.effects] } : next
}
function landing(machine: Machine, input: Down, context: Context): Step {
  if (input.pointer === 'touch' && machine.penDown) return { machine, effects: [] }
  const now: Machine = input.pointer === 'pen' ? { ...machine, gesture: null, spare: [], driver: null } : machine
  const penDown = now.penDown || input.pointer === 'pen'
  const tool = toolFor(input, context)
  if (input.pointer === 'touch' && now.gesture && now.driver) {
    const first = now.driver
    if (first.kind === 'touch' && takesOver(now.gesture.kind, first.since, input.time)) {
      return {
        machine: {
          ...now,
          penDown,
          driver: { id: input.id, kind: 'touch', screen: input.screen, since: input.time },
          gesture: {
            kind: 'pinch',
            ids: [first.id, input.id],
            screens: [first.screen, input.screen],
            apart: Math.hypot(input.screen.x - first.screen.x, input.screen.y - first.screen.y),
            began: angleOf(first.screen, input.screen),
            angle: angleOf(first.screen, input.screen),
            turning: false,
          },
        },
        effects: now.gesture.kind === 'erase' ? [{ do: 'unrub' }] : [],
      }
    }
    return {
      machine: {
        ...now,
        penDown,
        spare: [...now.spare, { id: input.id, screen: input.screen }],
      },
      effects: [],
    }
  }
  if (now.gesture) return { machine: { ...now, penDown }, effects: [] }
  const held: Machine = {
    ...now,
    penDown,
    driver: { id: input.id, kind: input.pointer, screen: input.screen, since: input.time },
  }
  if (input.asks === 'erase') return rubbingOut(held, input, context)
  if (input.button === 2 && input.pointer !== 'pen') {
    return {
      machine: { ...held, driver: now.driver },
      effects: [{ do: 'menu', at: input.at }],
    }
  }
  const panning = now.spacing || input.asks === 'hand'
  if (!panning && held.caught && context.inkBox && input.pointer !== 'touch') {
    const carried = carrying(held, input, context, context.inkBox)
    if (carried) return carried
    const next = holding({ ...held, caught: false }, input, context, tool)
    const one = next.machine.gesture
    return {
      machine: one?.kind === 'draw' ? { ...next.machine, gesture: { ...one, leaves: true } } : next.machine,
      effects: [{ do: 'clear' }, ...next.effects],
    }
  }
  return holding(held, input, context, panning ? 'hand' : tool)
}
function carrying(held: Machine, input: Down, context: Context, box: Box): Step | null {
  if (input.hit.ink) return inkHeld(held, input, context)
  if (input.hit.handle) return select(held, input, context)
  const slack = FORGIVING / context.scale
  const around = { x: box.x - slack, y: box.y - slack, width: box.width + 2 * slack, height: box.height + 2 * slack }
  if (!within(around, input.at)) return null
  const gesture: Gesture = { kind: 'drag', ids: [...context.picked], screen: input.screen, dx: 0, dy: 0 }
  return { machine: { ...held, gesture }, effects: [] }
}
function inkHeld(held: Machine, input: Down, context: Context): Step {
  const how = input.hit.ink === 'inside' || !input.hit.ink ? 'move' : input.hit.ink
  const box = context.inkBox ?? { x: 0, y: 0, width: 0, height: 0 }
  return { machine: { ...held, gesture: { kind: 'ink', how, box, from: input.at } }, effects: [] }
}
function holding(held: Machine, input: Down, context: Context, tool: Tool): Step {
  if (tool === 'hand') {
    return {
      machine: {
        ...held,
        gesture: { kind: 'pan', id: input.id, screen: input.screen, moved: false },
      },
      effects: [],
    }
  }
  if (puts(tool)) {
    return {
      machine: {
        ...held,
        gesture: { kind: 'pull', tool, from: input.at, to: input.at, fromNode: input.hit.node },
      },
      effects: [{ do: 'leave' }],
    }
  }
  switch (tool) {
    case 'draw':
      return {
        machine: {
          ...held,
          gesture: {
            kind: 'draw',
            id: input.id,
            ...drawnFrom({ ...context.pen, points: [input.sample] }),
          },
        },
        effects: [{ do: 'leave' }],
      }
    case 'erase':
      return rubbingOut(held, input, context)
    case 'lasso':
      if (input.hit.ink) return inkHeld(held, input, context)
      return {
        machine: {
          ...held,
          gesture: {
            kind: 'lasso',
            from: input.at,
            points: context.lassoBox ? ring(input.at, input.at) : [input.at],
            box: context.lassoBox,
            ...(input.asks ? { cards: true, sprung: true, clicks: input.button === 1 } : {}),
          },
        },
        effects: input.asks && input.button !== 1 ? [{ do: 'leave' }] : [],
      }
    case 'select':
      break
  }
  return select(held, input, context)
}
export type Face = 'cards' | 'pages'
export type Grasp = 'own' | 'carry' | 'write' | 'pan'
export function grasp(
  card: string,
  held: { picked: readonly string[]; editing: string | null },
  pointer: PointerKind,
  face: Face,
): Grasp {
  if (card === held.editing) return 'own'
  if (held.picked.includes(card)) return pointer === 'mouse' ? 'carry' : 'write'
  return face === 'pages' && pointer === 'touch' ? 'pan' : 'carry'
}
function writing(card: string | null, input: Down, context: Context): { writes?: string } {
  if (!card || input.adds || input.shift) return {}
  return grasp(card, context, input.pointer, 'cards') === 'write' ? { writes: card } : {}
}
function select(machine: Machine, input: Down, context: Context): Step {
  const { hit } = input
  if (hit.handle && context.picked.length) {
    return {
      machine: {
        ...machine,
        gesture: {
          kind: 'resize',
          ids: [...context.picked],
          handle: hit.handle,
          screen: input.screen,
          dx: 0,
          dy: 0,
          aspect: context.aspect ? hit.handle.length === 2 && !input.shift : input.shift,
          ...writing(hit.under, input, context),
        },
      },
      effects: [],
    }
  }
  if (hit.endpoint) {
    return {
      machine: {
        ...machine,
        gesture: {
          kind: 'reconnect',
          edge: hit.endpoint.id,
          end: hit.endpoint.end,
          to: input.at,
        },
      },
      effects: [],
    }
  }
  if (hit.port) {
    return {
      machine: {
        ...machine,
        gesture: {
          kind: 'connect',
          id: hit.port.id,
          side: hit.port.side,
          from: input.at,
          to: input.at,
          ...writing(hit.under, input, context),
        },
      },
      effects: [],
    }
  }
  if (hit.edge) {
    return {
      machine,
      effects: [{ do: 'pick', ids: [hit.edge], adding: input.adds || input.shift }, { do: 'leave' }],
    }
  }
  if (!hit.node) {
    if (input.pointer === 'touch') {
      return {
        machine: {
          ...machine,
          gesture: { kind: 'pan', id: input.id, screen: input.screen, moved: false, bare: true },
        },
        effects: [{ do: 'leave' }],
      }
    }
    const adding = input.adds || input.shift
    return {
      machine: {
        ...machine,
        gesture: {
          kind: 'band',
          from: input.at,
          to: input.at,
          was: adding ? [...context.picked] : [],
          adding,
        },
      },
      effects: adding ? [{ do: 'leave' }] : [{ do: 'leave' }, { do: 'clear' }],
    }
  }
  if (grasp(hit.node, context, input.pointer, 'cards') === 'own') {
    return { machine: { ...machine, driver: null }, effects: [] }
  }
  const adding = input.adds || input.shift
  const writes = writing(hit.node, input, context)
  const effects: Effect[] = [{ do: 'leave' }]
  if (adding || !context.picked.includes(hit.node)) {
    effects.push({ do: 'pick', ids: [hit.node], adding })
  }
  const ids = adding
    ? context.picked.includes(hit.node)
      ? context.picked.filter((one) => one !== hit.node)
      : [...context.picked, hit.node]
    : context.picked.includes(hit.node)
      ? [...context.picked]
      : [hit.node]
  if (!ids.length) return { machine: { ...machine, driver: null }, effects }
  if (input.alt) effects.push({ do: 'clone' })
  return {
    machine: {
      ...machine,
      gesture: { kind: 'drag', ids, screen: input.screen, dx: 0, dy: 0, ...writes },
    },
    effects,
  }
}
function onMove(machine: Machine, input: Move, context: Context): Step {
  const one = machine.gesture
  if (!one) {
    const hovered = input.hit.port?.id ?? input.hit.node
    return {
      machine: hovered === machine.hovered ? machine : { ...machine, hovered },
      effects: [],
    }
  }
  if (machine.driver && input.id !== machine.driver.id && one.kind !== 'pinch') {
    return { machine, effects: [] }
  }
  switch (one.kind) {
    case 'pan': {
      if (input.id !== one.id) return { machine, effects: [] }
      const dx = input.screen.x - one.screen.x
      const dy = input.screen.y - one.screen.y
      return {
        machine: {
          ...machine,
          gesture: { ...one, screen: input.screen, moved: one.moved || Math.hypot(dx, dy) > SLOP },
        },
        effects: [{ do: 'pan', dx, dy }],
      }
    }
    case 'pinch': {
      const which = one.ids.indexOf(input.id)
      if (which < 0) return { machine, effects: [] }
      const screens: [Point, Point] = which === 0 ? [input.screen, one.screens[1]] : [one.screens[0], input.screen]
      const apart = Math.hypot(screens[1].x - screens[0].x, screens[1].y - screens[0].y)
      const middle = {
        x: (screens[0].x + screens[1].x) / 2,
        y: (screens[0].y + screens[1].y) / 2,
      }
      const was = {
        x: (one.screens[0].x + one.screens[1].x) / 2,
        y: (one.screens[0].y + one.screens[1].y) / 2,
      }
      const effects: Effect[] = [{ do: 'pan', dx: middle.x - was.x, dy: middle.y - was.y }]
      if (one.apart > 0 && Math.abs(apart - one.apart) > 0.5) {
        effects.push({ do: 'zoom', at: middle, by: apart / one.apart })
      }
      const angle = angleOf(screens[0], screens[1])
      const turning = one.turning || Math.abs(settledTurn(angle - one.began)) >= TURN_DEADBAND
      if (turning) {
        const by = settledTurn(angle - (one.turning ? one.angle : one.began))
        if (by) effects.push({ do: 'turn', at: middle, by })
      }
      return {
        machine: { ...machine, gesture: { ...one, screens, apart, angle, turning } },
        effects,
      }
    }
    case 'drag':
    case 'resize':
      return {
        machine: {
          ...machine,
          gesture: {
            ...one,
            ...planeDelta(input.screen.x - one.screen.x, input.screen.y - one.screen.y, context),
          },
        },
        effects: [],
      }
    case 'band': {
      const band = { ...one, to: input.at }
      return {
        machine: { ...machine, gesture: band },
        effects: [{ do: 'band', from: band.from, to: band.to, was: band.was, adding: band.adding }],
      }
    }
    case 'connect':
    case 'reconnect':
    case 'pull':
      return { machine: { ...machine, gesture: { ...one, to: input.at } }, effects: [] }
    case 'draw': {
      if (input.id !== one.id || one.shaped || !input.samples.length) return { machine, effects: [] }
      return { machine: { ...machine, gesture: { ...one, ...drawnOn(one, input.samples) } }, effects: [] }
    }
    case 'erase': {
      if (input.id !== one.id) return { machine, effects: [] }
      const touch = machine.driver?.kind === 'touch'
      const rub = rubbing(context, one.whole, touch)
      return {
        machine: {
          ...machine,
          gesture: { ...one, last: input.at, lastScreen: input.screen },
        },
        effects: rubbed(rub, rubbedBetween({ at: one.last, screen: one.lastScreen }, input, context.scale, rub.reach)),
      }
    }
    case 'lasso':
      return {
        machine: {
          ...machine,
          gesture: {
            ...one,
            points: one.box ? ring(one.from, input.at) : [...one.points, input.at],
          },
        },
        effects: [],
      }
    case 'armed': {
      if (input.id !== one.id) return { machine, effects: [] }
      if (Math.hypot(input.screen.x - one.screen.x, input.screen.y - one.screen.y) <= SLOP) {
        return { machine, effects: [] }
      }
      return {
        machine: {
          ...machine,
          gesture: {
            kind: 'lasso',
            from: one.at,
            points: [one.at, input.at],
            box: false,
            cards: true,
          },
        },
        effects: [{ do: 'unmenu' }],
      }
    }
    case 'ink':
      return { machine, effects: [inkEffect(one, input.at)] }
  }
}
function inkEffect(one: Extract<Gesture, { kind: 'ink' }>, at: Point): Effect {
  const box = one.box
  const middle = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  if (one.how === 'move') {
    return {
      do: 'ink',
      dx: at.x - one.from.x,
      dy: at.y - one.from.y,
      scale: 1,
      turn: 0,
      about: middle,
    }
  }
  if (one.how === 'turn') {
    const was = Math.atan2(one.from.y - middle.y, one.from.x - middle.x)
    const now = Math.atan2(at.y - middle.y, at.x - middle.x)
    return { do: 'ink', dx: 0, dy: 0, scale: 1, turn: now - was, about: middle }
  }
  const reach = Math.max(box.width, box.height, 1) / 2
  const was = Math.hypot(one.from.x - middle.x, one.from.y - middle.y)
  const now = Math.hypot(at.x - middle.x, at.y - middle.y)
  const scale = was > reach * 0.1 ? Math.max(0.05, now / was) : 1
  return { do: 'ink', dx: 0, dy: 0, scale, turn: 0, about: middle }
}
function onUp(machine: Machine, input: Extract<Input, { kind: 'up' }>, context: Context): Step {
  const one = machine.gesture
  const spare = machine.spare.filter((held) => held.id !== input.id)
  if (!one) return { machine: { ...machine, spare, penDown: false, driver: null }, effects: [] }
  if (one.kind === 'pinch' && one.ids.includes(input.id)) {
    const left = one.ids[0] === input.id ? 1 : 0
    return {
      machine: {
        ...machine,
        spare,
        driver: {
          id: one.ids[left],
          kind: 'touch',
          screen: one.screens[left],
          since: machine.driver?.since ?? 0,
        },
        gesture: { kind: 'pan', id: one.ids[left], screen: one.screens[left], moved: true },
      },
      effects: [],
    }
  }
  if (machine.driver !== null && machine.driver.id !== input.id) {
    return { machine: { ...machine, spare }, effects: [] }
  }
  const rest: Machine = { ...machine, gesture: null, spare, penDown: false, driver: null }
  switch (one.kind) {
    case 'pan':
      return { machine: rest, effects: one.moved ? [] : [{ do: 'clear' }] }
    case 'pinch':
      return { machine: rest, effects: [] }
    case 'drag': {
      if (Math.hypot(one.dx, one.dy) * context.scale <= SLOP) {
        return { machine: rest, effects: one.writes ? [{ do: 'edit', id: one.writes, at: input.at }] : [] }
      }
      return { machine: rest, effects: [{ do: 'move', ids: one.ids, dx: one.dx, dy: one.dy }] }
    }
    case 'resize': {
      if (Math.hypot(one.dx, one.dy) * context.scale <= SLOP) {
        return { machine: rest, effects: one.writes ? [{ do: 'edit', id: one.writes, at: input.at }] : [] }
      }
      return {
        machine: rest,
        effects: [
          {
            do: 'resize',
            ids: one.ids,
            handle: one.handle,
            dx: one.dx,
            dy: one.dy,
            aspect: one.aspect,
          },
        ],
      }
    }
    case 'band':
      return { machine: rest, effects: [] }
    case 'connect': {
      if (one.writes && Math.hypot(input.at.x - one.from.x, input.at.y - one.from.y) * context.scale <= SLOP) {
        return { machine: rest, effects: [{ do: 'edit', id: one.writes, at: input.at }] }
      }
      const target = input.hit.node
      if (!target || target === one.id) return { machine: rest, effects: [] }
      return {
        machine: rest,
        effects: [{ do: 'connect', from: one.id, fromSide: one.side, to: target, toSide: 'auto' }],
      }
    }
    case 'reconnect': {
      const target = input.hit.node
      if (!target) return { machine: rest, effects: [] }
      return {
        machine: rest,
        effects: [{ do: 'reconnect', edge: one.edge, end: one.end, to: target }],
      }
    }
    case 'pull': {
      const span = Math.hypot(one.to.x - one.from.x, one.to.y - one.from.y)
      if (span * context.scale <= SLOP) {
        return { machine: rest, effects: [{ do: 'place', tool: one.tool, at: one.from }] }
      }
      const target = input.hit.node
      if (JOINS.has(one.tool) && one.fromNode && target && target !== one.fromNode) {
        return {
          machine: rest,
          effects: [
            {
              do: 'connect',
              from: one.fromNode,
              fromSide: facing(one.from, one.to),
              to: target,
              toSide: 'auto',
              head: one.tool === 'arrow',
            },
          ],
        }
      }
      return {
        machine: rest,
        effects: [{ do: 'pull', tool: one.tool, from: one.from, to: one.to }],
      }
    }
    case 'draw':
      return { machine: rest, effects: inked(one, input.lift, context) }
    case 'erase': {
      if (input.id !== one.id) return { machine: rest, effects: [] }
      const touch = machine.driver?.kind === 'touch'
      const rub = rubbing(context, one.whole, touch)
      const moved = input.at.x !== one.last.x || input.at.y !== one.last.y
      return {
        machine: rest,
        effects: moved
          ? rubbed(rub, rubbedBetween({ at: one.last, screen: one.lastScreen }, input, context.scale, rub.reach))
          : [],
      }
    }
    case 'lasso':
      if (one.clicks && tapped(one.points, context.scale)) return { machine: rest, effects: [{ do: 'clear' }] }
      return {
        machine: { ...rest, caught: one.sprung ?? false },
        effects: [
          ...(one.clicks ? [{ do: 'leave' } as const] : []),
          { do: 'catch', lasso: one.points, ...(one.cards ? { cards: true } : {}) },
        ],
      }
    case 'armed':
      return { machine: rest, effects: [] }
    case 'ink':
      return { machine: rest, effects: [] }
  }
}
function onHeld(machine: Machine, at: Point, context: Context): Step {
  const one = machine.gesture
  if (!one) return { machine, effects: [] }
  if (one.kind === 'draw') return { machine: context.straighten ? shaped(machine, one) : machine, effects: [] }
  if (one.kind === 'pan' && one.bare && !one.moved && machine.driver?.kind === 'touch') {
    return {
      machine: { ...machine, gesture: { kind: 'armed', id: one.id, at, screen: one.screen } },
      effects: [{ do: 'menu', at }],
    }
  }
  if ((one.kind === 'pan' || one.kind === 'drag') && machine.driver?.kind !== 'pen') {
    return { machine: { ...machine, gesture: null }, effects: [{ do: 'menu', at }] }
  }
  return { machine, effects: [] }
}
function shaped(machine: Machine, one: Extract<Gesture, { kind: 'draw' }>): Machine {
  const hand = { id: 'live', ...one.stroke, points: [...one.samples] }
  const shape = assisted(hand)
  if (!shape) return machine
  return {
    ...machine,
    gesture: { ...one, shaped: true, stroke: { ...one.stroke, points: tidyShape(hand, shape).points }, samples: [] },
  }
}
const angleOf = (one: Point, other: Point): number => Math.atan2(other.y - one.y, other.x - one.x)
function planeDelta(dx: number, dy: number, context: Context): { dx: number; dy: number } {
  const by = turnedBy(dx, dy, -(context.turn ?? 0))
  return { dx: by.x / context.scale, dy: by.y / context.scale }
}
