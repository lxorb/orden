import type { Awareness } from 'y-protocols/awareness'
import type * as Y from 'yjs'
import { type InkPoint, type InkStroke, packed, strokeOf } from '@orden/markdown/canvas'
import { accentColour } from '../../theme/src/api'
import { type Hand, type Point } from '@orden/markdown/plane'
import { isNumber, isRecord } from '../../platform/src/api'
import type { OwnCursor, TheirCursors } from './cursor'
import { type Here, type Seen, whoElse } from './peers'

const HAND = 'hand'
const LINES = 'lines'
interface Line {
  line: unknown
  stroke: InkStroke
}
function lineIn(hand: unknown, held: Line | undefined, id: string): Line | null {
  if (!isRecord(hand)) return null
  const { ink, more } = hand
  if (isRecord(ink)) {
    const stroke = strokeOf({ ...ink, id })
    return stroke && { line: ink.line, stroke }
  }
  if (!isRecord(more) || !held || more.line !== held.line) return null
  const { from } = more
  const { points } = held.stroke
  if (!isNumber(from) || from > points.length) return null
  const came = strokeOf({ ...held.stroke, points: more.points })
  return came && { ...held, stroke: { ...held.stroke, points: [...points.slice(0, from), ...came.points] } }
}
export class Hands {
  private drawn: readonly InkPoint[] | null = null
  private line = 0
  private told = 0
  private lines = new Map<number, Line>()
  private followed = '{}'
  constructor(
    private readonly awareness: Awareness,
    private readonly doc: Y.Doc,
    private readonly cursor: Pick<OwnCursor, 'say' | 'moved'>,
    private readonly theirs: Pick<TheirCursors, 'moving'>,
  ) {}
  moved(at: Point | null, drawing: InkStroke | null) {
    this.cursor.moved(
      HAND,
      () =>
        at && {
          x: Math.round(at.x * 10) / 10,
          y: Math.round(at.y * 10) / 10,
          ...(drawing ? this.said(drawing) : {}),
        },
    )
  }
  seen(scheme: 'dark' | 'light'): { present: number; hands: Hand[]; seen: Seen } {
    const { here, nameOf, seen } = whoElse(this.awareness, this.doc)
    this.follow(here)
    const hands: Hand[] = []
    for (const { id, who, said } of this.theirs.moving(here, HAND)) {
      const hand = said[HAND]
      if (!isRecord(hand) || typeof hand.x !== 'number' || typeof hand.y !== 'number') continue
      hands.push({
        id,
        name: nameOf(who),
        colour: accentColour(who.accent, scheme),
        at: { x: hand.x, y: hand.y },
        stroke: this.lines.get(id)?.stroke ?? null,
      })
    }
    return { present: here.length, hands, seen }
  }
  private said(drawing: InkStroke): Record<string, unknown> {
    const { tool, color, size, opacity, unit, points } = drawing
    if (points !== this.drawn) {
      this.drawn = points
      this.line++
      this.told = 0
    }
    const { line } = this
    const from = this.told - 1
    this.told = points.length
    if (from > 0 && this.heard())
      return { more: { line, from, points: packed({ points: points.slice(from), ...(unit ? { unit } : {}) }) } }
    return {
      ink: { tool, color, size, ...(opacity === undefined ? {} : { opacity }), line, points: packed(drawing) },
    }
  }
  private heard(): boolean {
    const me = this.doc.clientID
    return [...this.awareness.getStates()].every(
      ([id, state]) => id === me || (isRecord(state[LINES]) && state[LINES][me] === this.line),
    )
  }
  private follow(here: readonly Here[]) {
    const lines = new Map<number, Line>()
    for (const { id, said } of here) {
      const line = lineIn(said[HAND], this.lines.get(id), `hand:${id}`)
      if (line) lines.set(id, line)
    }
    this.lines = lines
    const follows = Object.fromEntries([...lines].map(([id, { line }]) => [id, line]))
    const followed = JSON.stringify(follows)
    if (followed === this.followed) return
    this.followed = followed
    this.cursor.say(LINES, () => follows)
  }
}
