import { settledTurn, TURN_DEADBAND } from '../../camera/src/api'
import type { InkPoint, InkTool, Shape, Side } from '@orden/markdown/canvas'
import type { PenAsk } from './contacts'
import { type Drawn, drawnFrom, drawnOn, drawnTo } from './drawn'
import { type Box, type HandleId, type Point, within } from './geometry'
import { assisted, type InkTransform, leadPoint, rubbedBetween, tidyShape } from './ink'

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
const INK: ReadonlySet<Tool> = new Set<Tool>(['draw', 'erase', 'lasso'])
type PointerKind = 'mouse' | 'pen' | 'touch'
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
  page?: { on: 'words' | 'link' | 'slot' | null; pans: boolean }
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
interface Down {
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
  stills: boolean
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
  guessed: InkPoint[]
}
interface Penned extends Pick<Down, 'id' | 'at' | 'time' | 'sample' | 'asks' | 'hit'> {
  kind: 'penned'
}
interface Up {
  kind: 'up'
  id: number
  at: Point
  screen: Point
  hit: Hit
  lift: Point | null
}
export type Input =
  | Down
  | Move
  | Penned
  | Up
  | { kind: 'doubt'; id: number }
  | { kind: 'cancel'; id: number }
  | { kind: 'space'; down: boolean }
  | { kind: 'held' }
export type Asked =
  | { do: 'connect'; from: string; fromSide: Side; to: string; toSide: Side | 'auto'; head?: boolean }
  | { do: 'reconnect'; edge: string; end: EdgeEnd; to: string }
  | { do: 'pull'; tool: PutTool; from: Point; to: Point }
  | { do: 'place'; tool: PutTool; at: Point }
  | { do: 'zoom'; at: Point; by: number }
  | { do: 'turn'; at: Point; by: number }
  | { do: 'follow'; at: Point }
  | { do: 'page' }
  | { do: 'choose'; at: Point; from?: 'caret' | 'word' }
  | { do: 'chosen'; at: Point | null }
export type Effect =
  | Asked
  | { do: 'pick'; ids: string[]; adding: boolean }
  | { do: 'band'; from: Point; to: Point; was: string[]; adding: boolean }
  | { do: 'clear' }
  | { do: 'edit'; id: string; at: Point }
  | { do: 'leave' }
  | { do: 'write' }
  | { do: 'stroke'; stroke: PendingStroke }
  | { do: 'rub'; ats: Point[]; reach: number; whole: boolean; first?: true }
  | { do: 'catch'; lasso: Point[]; cards?: boolean }
  | { do: 'unmenu' }
  | { do: 'pan'; dx: number; dy: number }
  | { do: 'menu'; at: Point }
export interface PendingStroke {
  tool: InkTool
  size: number
  color: string
  opacity: number
  unit?: number
  points: InkPoint[]
}
interface Pulled {
  ids: string[]
  from: Point
  screen: Point
  dx: number
  dy: number
  writes?: string
}
type Gesture =
  | { kind: 'pan'; pressed: Point | null; bare?: boolean; words?: boolean; tap?: Effect }
  | { kind: 'choose' }
  | { kind: 'armed'; at: Point; screen: Point }
  | {
      kind: 'pinch'
      ids: [number, number]
      screens: [Point, Point]
      apart: number
      began: number
      angle: number
      turning: boolean
    }
  | ({ kind: 'drag'; copies?: boolean } & Pulled)
  | ({ kind: 'resize'; handle: HandleId; aspect: boolean } & Pulled)
  | { kind: 'band'; from: Point; to: Point; was: string[]; adding: boolean }
  | { kind: 'connect'; id: string; side: Side; from: Point; to: Point; writes?: string }
  | { kind: 'reconnect'; edge: string; end: EdgeEnd; to: Point }
  | { kind: 'pull'; tool: PutTool; from: Point; to: Point; fromNode: string | null }
  | ({ kind: 'draw'; ahead: InkPoint[]; sheet: string | null; leaves?: boolean; shaped?: true } & Drawn<PendingStroke>)
  | { kind: 'erase'; whole: boolean; last: Point }
  | { kind: 'lasso'; from: Point; points: Point[]; box: boolean; cards?: boolean; sprung?: boolean; tap?: Effect }
  | { kind: 'ink'; how: 'move' | HandleId | 'turn'; box: Box; from: Point; to: Point }
type Of<Kind extends Gesture['kind']> = Extract<Gesture, { kind: Kind }>
interface Press {
  id: number
  kind: PointerKind
  screen: Point
  since: number
  rest: { at: Point; screen: Point } | null
  doubted?: true
  gesture: Gesture | null
}
export interface Machine {
  press: Press | null
  spacing: boolean
  caught: boolean
}
type Pressed = Machine & { press: Press }
export const gestureStart = (): Machine => ({ press: null, spacing: false, caught: false })
export const SLOP = 3
const A_TWITCH = 6
export const FORGIVING = 8
const TWO_FINGERS = 250
interface Step {
  machine: Machine
  effects: Effect[]
}
interface Context {
  tool: Tool
  picked: string[]
  editing: string | null
  scale: number
  sheet: string | null
  inkBox: Box | null
  pen: { tool: InkTool; size: number; color: string; opacity: number; unit?: number }
  eraser: { whole: boolean; size: number; stroke: number }
  lassoBox: boolean
  aspect: boolean
  straighten: boolean
  penSeen: boolean
  fingerDraws: boolean
}
const stay = (machine: Machine): Step => ({ machine, effects: [] })
const go = ({ press, ...rest }: Pressed, gesture: Gesture | null, ...effects: Effect[]): Step => ({
  machine: { ...rest, press: { ...press, gesture } },
  effects,
})
const end = (machine: Machine, ...effects: Effect[]): Step => ({ machine: { ...machine, press: null }, effects })
const pressing = (machine: Machine): machine is Pressed => machine.press !== null
const between = (one: Point, other: Point): number => Math.hypot(one.x - other.x, one.y - other.y)
const middle = (one: Point, other: Point): Point => ({ x: (one.x + other.x) / 2, y: (one.y + other.y) / 2 })
const angleOf = (one: Point, other: Point): number => Math.atan2(other.y - one.y, other.x - one.x)
const ring = (from: Point, to: Point): Point[] => [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }]
export function tapped(points: readonly Point[], scale: number, slop = SLOP): boolean {
  const [first] = points
  return !first || points.every((one) => between(one, first) * scale <= slop)
}
export function rubReach(eraser: Context['eraser'], whole: boolean, touch: boolean): number {
  return whole ? eraser.stroke + (touch ? FORGIVING : 0) : eraser.size
}
function takesOver(kind: string, since: number, now: number): boolean {
  if (kind === 'pinch') return false
  return (kind !== 'draw' && kind !== 'erase') || now - since <= TWO_FINGERS
}
const inks = (pointer: PointerKind, glass: { penSeen: boolean; fingerDraws: boolean }): boolean =>
  pointer !== 'touch' || !glass.penSeen || glass.fingerDraws
type Face = 'cards' | 'pages'
type Grasp = 'own' | 'carry' | 'write' | 'pan'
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
function drives({ press }: Machine, id: number): boolean {
  return press === null || press.id === id || (press.gesture?.kind === 'pinch' && press.gesture.ids.includes(id))
}
const REPICKS: ReadonlySet<Effect['do']> = new Set<Effect['do']>(['clear', 'pick', 'band'])
export function gestureStep(machine: Machine, input: Input, context: Context): Step {
  const next = taken(machine, input, context)
  if (!next.machine.caught || !next.effects.some((one) => REPICKS.has(one.do))) return next
  return { ...next, machine: { ...next.machine, caught: false } }
}
function taken(machine: Machine, input: Input, context: Context): Step {
  switch (input.kind) {
    case 'space':
      return stay({ ...machine, spacing: input.down })
    case 'down':
      return onDown(machine, input, context)
    case 'move': {
      const next = onMove(machine, input, context)
      if (next.machine.press?.id !== input.id) return next
      const { id, kind, since, gesture, rest: was } = next.machine.press
      const press = { id, kind, since, gesture, screen: input.screen, rest: resting(was, input, gesture) }
      return { ...next, machine: { ...next.machine, press } }
    }
    case 'penned':
      return onPenned(machine, input, context)
    case 'up':
      return onUp(machine, input, context)
    case 'doubt': {
      const { press } = machine
      if (!press?.gesture || press.kind !== 'pen' || press.id !== input.id) return onCancel(machine, input.id, context)
      return stay({ ...machine, press: { ...press, doubted: true } })
    }
    case 'cancel':
      return onCancel(machine, input.id, context)
    case 'held':
      return onHeld(machine, context)
  }
}
function resting(rest: Press['rest'], { at, screen }: Move, gesture: Gesture | null): Press['rest'] {
  if (rest && between(rest.screen, screen) <= A_TWITCH) return rest
  return gesture?.kind === 'draw' ? { at, screen } : null
}
function rubbing(one: Of<'erase'>, press: Press, to: { at: Point; screen: Point }, context: Context): Effect[] {
  const { whole, last } = one
  const reach = rubReach(context.eraser, whole, press.kind === 'touch') / context.scale
  const ats = rubbedBetween({ at: last, screen: press.screen }, to, context.scale, reach)
  return ats.length ? [{ do: 'rub', ats, reach, whole }] : []
}
function inked(one: Of<'draw'>, lift: Point | null, context: Context): Effect[] {
  const stroke = drawnTo(one, one.sheet === context.sheet ? lift : null)
  return one.leaves && tapped(stroke.points, context.scale) ? [] : [{ do: 'stroke', stroke }]
}
function brokenOff({ press }: Machine, context: Context): Effect[] {
  const one = press?.kind === 'touch' ? null : press?.gesture
  if (one?.kind === 'erase') return [{ do: 'write' }]
  return one?.kind === 'draw' ? inked({ ...one, leaves: true }, null, context) : []
}
function onCancel(machine: Machine, id: number, context: Context): Step {
  if (!drives(machine, id)) return stay(machine)
  const one = machine.press?.gesture
  const chose = one?.kind === 'choose' || (one?.kind === 'pan' && one.words)
  return end(machine, ...(chose ? [{ do: 'chosen', at: null } as const] : brokenOff(machine, context)))
}
function begun(one: Gesture): boolean {
  switch (one.kind) {
    case 'pan':
      return one.pressed === null
    case 'armed':
      return false
    case 'drag':
    case 'resize':
      return one.dx !== 0 || one.dy !== 0
    case 'band':
    case 'pull':
      return between(one.from, one.to) > 0
    case 'draw':
      return one.stroke.points.length > 1
    case 'lasso':
      return one.points.length > 1
    case 'choose':
    case 'connect':
    case 'reconnect':
    case 'erase':
    case 'pinch':
    case 'ink':
      return true
  }
}
function onPenned(machine: Machine, input: Penned, context: Context): Step {
  const { press } = machine
  if (press?.id !== input.id) return stay(machine)
  const { gesture, screen } = press
  const now: Machine = { ...machine, press: { ...press, kind: 'pen', rest: { at: input.at, screen } } }
  const redrawn = input.asks !== null && gesture?.kind === 'draw'
  if ((!redrawn && gesture && begun(gesture)) || !(input.asks || INK.has(context.tool))) return stay(now)
  const pen = { pointer: 'pen', screen, button: 0 } as const
  const bare = { shift: false, adds: false, alt: false, stills: false }
  return landing(now, { ...input, ...pen, ...bare, kind: 'down' }, context)
}
function onDown(machine: Machine, input: Down, context: Context): Step {
  const next = landing(machine, input, context)
  return input.pointer === 'pen' ? { ...next, effects: [...brokenOff(machine, context), ...next.effects] } : next
}
function landing(before: Machine, input: Down, context: Context): Step {
  const { id, pointer: kind, at, screen, time: since } = input
  const machine: Machine = kind === 'pen' ? { ...before, press: null } : before
  const { press: first } = machine
  if (first?.gesture) {
    if (kind !== 'touch' || first.kind !== 'touch' || !takesOver(first.gesture.kind, first.since, since)) {
      return stay(machine)
    }
    const angle = angleOf(first.screen, screen)
    const gesture: Gesture = {
      kind: 'pinch',
      ids: [first.id, id],
      screens: [first.screen, screen],
      apart: between(first.screen, screen),
      began: angle,
      angle,
      turning: false,
    }
    return stay({ ...machine, press: { id, kind, screen, since, rest: null, gesture } })
  }
  const press = { id, kind, screen, since, rest: { at, screen }, gesture: null }
  const next = pressed({ ...machine, press }, input, context)
  const outside = input.hit.page && context.editing !== null && context.editing !== input.hit.node
  return outside ? { ...next, effects: [{ do: 'leave' }, ...next.effects] } : next
}
function pressed(held: Pressed, input: Down, context: Context): Step {
  const { pointer: kind, at, asks, hit } = input
  if (hit.page?.on === 'words' && !asks && kind !== 'touch') {
    if (kind === 'mouse') return end(held)
    return go(held, { kind: 'choose' }, { do: 'choose', at, from: 'caret' })
  }
  if (asks === 'erase') return holding(held, input, context, 'erase')
  if (held.spacing || asks === 'hand') return holding(held, input, context, 'hand')
  const inHand = INK.has(context.tool) && !inks(kind, context) ? 'select' : context.tool
  const tool = asks ?? inHand
  if (!held.caught || !context.inkBox || kind === 'touch') return holding(held, input, context, tool)
  const carried = carrying(held, input, context, context.inkBox)
  if (carried) return carried
  const { machine, effects } = holding({ ...held, caught: false }, input, context, tool)
  const cleared: Effect[] = [{ do: 'clear' }, ...effects]
  const one = machine.press?.gesture
  if (!pressing(machine) || one?.kind !== 'draw') return { machine, effects: cleared }
  return go(machine, { ...one, leaves: true }, ...cleared)
}
function carrying(held: Pressed, input: Down, context: Context, box: Box): Step | null {
  if (input.hit.ink) return inkHeld(held, input, context)
  if (input.hit.handle) return select(held, input, context)
  const slack = FORGIVING / context.scale
  const around = { x: box.x - slack, y: box.y - slack, width: box.width + 2 * slack, height: box.height + 2 * slack }
  if (!within(around, input.at)) return null
  return go(held, { kind: 'drag', ids: [...context.picked], from: input.at, screen: input.screen, dx: 0, dy: 0 })
}
function inkHeld(held: Pressed, { hit, at }: Down, context: Context): Step {
  const how = hit.ink === 'inside' || !hit.ink ? 'move' : hit.ink
  const box = context.inkBox ?? { x: 0, y: 0, width: 0, height: 0 }
  return go(held, { kind: 'ink', how, box, from: at, to: at })
}
function tapOf({ hit, at, stills }: Down): Effect {
  if (stills || !hit.page) return { do: 'clear' }
  if (hit.page.on === 'link') return { do: 'follow', at }
  return { do: hit.page.on === 'slot' ? 'page' : 'clear' }
}
const panOver = (input: Down): Of<'pan'> => ({
  ...{ kind: 'pan', pressed: input.screen, words: input.hit.page?.on === 'words', tap: tapOf(input) },
})
function holding(held: Pressed, input: Down, context: Context, tool: Tool): Step {
  const { at, asks, hit } = input
  if (tool === 'hand' || hit.page?.pans) return go(held, panOver(input))
  if (puts(tool)) return go(held, { kind: 'pull', tool, from: at, to: at, fromNode: hit.node }, { do: 'leave' })
  switch (tool) {
    case 'draw': {
      const drawn = drawnFrom({ ...context.pen, points: [input.sample] })
      return go(held, { kind: 'draw', ahead: [], sheet: context.sheet, ...drawn }, { do: 'leave' })
    }
    case 'erase': {
      const whole = context.eraser.whole !== input.shift
      const reach = rubReach(context.eraser, whole, input.pointer === 'touch') / context.scale
      return go(held, { kind: 'erase', whole, last: at }, { do: 'rub', ats: [at], reach, whole, first: true })
    }
    case 'lasso': {
      if (hit.ink) return inkHeld(held, input, context)
      const box = context.lassoBox
      const clicks = input.button === 1
      const sprung = asks ? { cards: true, sprung: true, ...(clicks ? { tap: tapOf(input) } : {}) } : {}
      const leaves: Effect[] = asks && !clicks ? [{ do: 'leave' }] : []
      return go(held, { kind: 'lasso', from: at, points: box ? ring(at, at) : [at], box, ...sprung }, ...leaves)
    }
    case 'select':
      return select(held, input, context)
  }
}
function select(machine: Pressed, input: Down, context: Context): Step {
  const { hit, at, screen, pointer } = input
  const { picked } = context
  const adding = input.adds || input.shift
  const writing = (card: string | null) =>
    card && !adding && grasp(card, context, pointer, 'cards') === 'write' ? { writes: card } : {}
  const still = { from: at, screen, dx: 0, dy: 0 }
  if (hit.handle && picked.length) {
    const aspect = context.aspect ? hit.handle.length === 2 && !input.shift : input.shift
    const { handle, under } = hit
    return go(machine, { kind: 'resize', ids: [...picked], handle, aspect, ...still, ...writing(under) })
  }
  if (hit.ink) return inkHeld(machine, input, context)
  if (hit.endpoint) return go(machine, { kind: 'reconnect', edge: hit.endpoint.id, end: hit.endpoint.end, to: at })
  if (hit.port) return go(machine, { kind: 'connect', ...hit.port, from: at, to: at, ...writing(hit.under) })
  if (hit.edge) return go(machine, null, { do: 'pick', ids: [hit.edge], adding }, { do: 'leave' })
  const { node } = hit
  if (!node) {
    if (pointer === 'touch' || hit.page) return go(machine, { ...panOver(input), bare: true }, { do: 'leave' })
    const clears: Effect[] = adding ? [] : [{ do: 'clear' }]
    const was = adding ? [...picked] : []
    return go(machine, { kind: 'band', from: at, to: at, was, adding }, { do: 'leave' }, ...clears)
  }
  const held = grasp(node, context, pointer, hit.page ? 'pages' : 'cards')
  if (held === 'own') return end(machine)
  if (held === 'pan') {
    return go(machine, { ...panOver(input), bare: true, tap: { do: 'pick', ids: [node], adding: false } })
  }
  const has = picked.includes(node)
  const effects: Effect[] = [{ do: 'leave' }]
  if (adding || !has) effects.push({ do: 'pick', ids: [node], adding })
  const others = picked.filter((one) => one !== node)
  const ids = adding ? (has ? others : [...others, node]) : has ? [...picked] : [node]
  if (!ids.length) return end(machine, ...effects)
  return go(machine, { kind: 'drag', ids, ...still, ...writing(node), copies: input.alt }, ...effects)
}
const slopOf = ({ kind }: Press): number => (kind === 'mouse' ? SLOP : A_TWITCH)
const carriedTo = (from: Point, at: Point, moves: boolean): Point => (moves && between(from, at) > 0 ? at : from)
function onMove(machine: Machine, input: Move, context: Context): Step {
  if (!pressing(machine)) return stay(machine)
  const { press } = machine
  const { gesture: one } = press
  if (one?.kind === 'pinch') return onPinch(machine, one, input)
  if (!one || press.id !== input.id) return stay(machine)
  const { at, screen } = input
  const slop = slopOf(press)
  switch (one.kind) {
    case 'pan': {
      const pressed = one.pressed && between(one.pressed, screen) <= slop ? one.pressed : null
      const by = { dx: screen.x - press.screen.x, dy: screen.y - press.screen.y }
      return go(machine, { ...one, pressed }, { do: 'pan', ...by })
    }
    case 'choose':
      return go(machine, one, { do: 'choose', at })
    case 'drag':
    case 'resize': {
      const to = carriedTo(one.from, at, one.dx !== 0 || one.dy !== 0 || between(one.screen, screen) > slop)
      return go(machine, { ...one, dx: to.x - one.from.x, dy: to.y - one.from.y })
    }
    case 'band': {
      const { from, was, adding } = one
      return go(machine, { ...one, to: at }, { do: 'band', from, to: at, was, adding })
    }
    case 'connect':
    case 'reconnect':
    case 'pull':
      return go(machine, { ...one, to: at })
    case 'draw': {
      if (one.sheet !== context.sheet) return end(machine, ...inked(one, null, context))
      if (one.shaped || !input.samples.length) return stay(machine)
      const drawn = drawnOn(one, input.samples)
      const ahead = leadPoint(drawn.samples.at(-2), drawn.samples.at(-1), input.guessed)
      return go(machine, { ...one, ...drawn, ahead })
    }
    case 'erase':
      return go(machine, { ...one, last: at }, ...rubbing(one, press, input, context))
    case 'lasso':
      return go(machine, { ...one, points: one.box ? ring(one.from, at) : [...one.points, at] })
    case 'armed':
      if (between(screen, one.screen) <= slop) return stay(machine)
      return go(
        machine,
        { kind: 'lasso', from: one.at, points: [one.at, at], box: false, cards: true },
        { do: 'unmenu' },
      )
    case 'ink': {
      const moves = one.to !== one.from || between(one.from, at) * context.scale > slop
      return go(machine, { ...one, to: carriedTo(one.from, at, moves) })
    }
  }
}
function onPinch(machine: Pressed, one: Of<'pinch'>, input: Move): Step {
  const which = one.ids.indexOf(input.id)
  if (which < 0) return stay(machine)
  const screens: [Point, Point] = which === 0 ? [input.screen, one.screens[1]] : [one.screens[0], input.screen]
  const apart = between(...screens)
  const at = middle(...screens)
  const was = middle(...one.screens)
  const effects: Effect[] = [{ do: 'pan', dx: at.x - was.x, dy: at.y - was.y }]
  if (one.apart > 0 && Math.abs(apart - one.apart) > 0.5) effects.push({ do: 'zoom', at, by: apart / one.apart })
  const angle = angleOf(...screens)
  const turning = one.turning || Math.abs(settledTurn(angle - one.began)) >= TURN_DEADBAND
  const by = turning ? settledTurn(angle - (one.turning ? one.angle : one.began)) : 0
  if (by) effects.push({ do: 'turn', at, by })
  return go(machine, { ...one, screens, apart, angle, turning }, ...effects)
}
export function inkBy({ how, box, from, to }: Of<'ink'>): Partial<InkTransform> {
  if (how === 'move') return { dx: to.x - from.x, dy: to.y - from.y }
  const about = { x: box.x + box.width / 2, y: box.y + box.height / 2 }
  if (how === 'turn') return { about, turn: angleOf(about, to) - angleOf(about, from) }
  const was = between(from, about)
  const scale = was > Math.max(box.width, box.height, 1) * 0.05 ? Math.max(0.05, between(to, about) / was) : 1
  return { about, sx: scale, sy: scale }
}
function onUp(machine: Machine, input: Up, context: Context): Step {
  const { press } = machine
  const one = press?.gesture
  if (!one) return end(machine)
  if (one.kind === 'pinch' && one.ids.includes(input.id)) {
    const left = one.ids[0] === input.id ? 1 : 0
    const gesture: Gesture = { kind: 'pan', pressed: null }
    const { since } = press
    return stay({
      ...machine,
      press: { id: one.ids[left], kind: 'touch', screen: one.screens[left], since, rest: null, gesture },
    })
  }
  if (press.id !== input.id) return stay(machine)
  const effects = released(one, press, input, context)
  const caught = one.kind === 'lasso' && effects.some((each) => each.do === 'catch') ? !!one.sprung : machine.caught
  return end({ ...machine, caught }, ...effects)
}
function released(one: Gesture, press: Press, { at, screen, hit, lift }: Up, context: Context): Effect[] {
  switch (one.kind) {
    case 'pan':
      return one.pressed && one.tap ? [one.tap] : []
    case 'choose':
      return [{ do: 'chosen', at }]
    case 'pinch':
    case 'band':
    case 'armed':
      return []
    case 'drag':
    case 'resize':
      if (one.dx || one.dy) return [{ do: 'write' }]
      return one.writes ? [{ do: 'edit', id: one.writes, at }] : []
    case 'connect':
      if (one.writes && tapped([one.from, at], context.scale, slopOf(press)))
        return [{ do: 'edit', id: one.writes, at }]
      if (!hit.node || hit.node === one.id) return []
      return [{ do: 'connect', from: one.id, fromSide: one.side, to: hit.node, toSide: 'auto' }]
    case 'reconnect':
      return hit.node ? [{ do: 'reconnect', edge: one.edge, end: one.end, to: hit.node }] : []
    case 'pull': {
      const { tool, from, to, fromNode } = one
      if (tapped([from, to], context.scale, slopOf(press))) return [{ do: 'place', tool, at: from }]
      if (!JOINS.has(tool) || !fromNode || !hit.node || hit.node === fromNode) return [{ do: 'pull', tool, from, to }]
      const fromSide = facing(from, to)
      return [{ do: 'connect', from: fromNode, fromSide, to: hit.node, toSide: 'auto', head: tool === 'arrow' }]
    }
    case 'draw':
      return inked(one, lift, context)
    case 'erase': {
      const moved = at.x !== one.last.x || at.y !== one.last.y
      return [...(moved ? rubbing(one, press, { at, screen }, context) : []), { do: 'write' }]
    }
    case 'lasso': {
      if (one.tap && tapped(one.points, context.scale)) return [one.tap]
      const leaves: Effect[] = one.tap ? [{ do: 'leave' }] : []
      return [...leaves, { do: 'catch', lasso: one.points, ...(one.cards ? { cards: true } : {}) }]
    }
    case 'ink':
      return one.to === one.from ? [] : [{ do: 'write' }]
  }
}
function facing(from: Point, to: Point): Side {
  const across = to.x - from.x
  const down = to.y - from.y
  if (Math.abs(across) >= Math.abs(down)) return across >= 0 ? 'right' : 'left'
  return down >= 0 ? 'bottom' : 'top'
}
const HOLDS: ReadonlySet<Gesture['kind']> = new Set<Gesture['kind']>(['pan', 'drag', 'ink'])
function onHeld(machine: Machine, context: Context): Step {
  if (!pressing(machine)) return stay(machine)
  const { gesture: one, kind, rest, screen } = machine.press
  if (one?.kind === 'draw') return context.straighten ? go(machine, shaped(one)) : stay(machine)
  if (!rest || kind !== 'touch' || !one || !HOLDS.has(one.kind)) return stay(machine)
  const { at } = rest
  if (one.kind === 'pan' && one.words && one.pressed) {
    return go(machine, { kind: 'choose' }, { do: 'choose', at, from: 'word' })
  }
  const lassoes = one.kind === 'pan' && one.bare && one.pressed
  return go(machine, lassoes ? { kind: 'armed', at, screen } : null, { do: 'menu', at })
}
function shaped(one: Of<'draw'>): Gesture {
  const hand = { id: 'live', ...one.stroke, points: [...one.samples] }
  const shape = assisted(hand)
  if (!shape) return one
  const stroke = { ...one.stroke, points: tidyShape(hand, shape).points }
  return { ...one, shaped: true, stroke, samples: [], ahead: [] }
}
