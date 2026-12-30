import { describe, expect, test } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import { awarenessUpdate, receive } from '@orden/rooms'
import * as Y from 'yjs'
import type { InkStroke } from '@orden/markdown/canvas'
import { Hands } from './hands'

const AT = { x: 0, y: 0 }
function someone(who?: { name: string; accent: string; person?: string }) {
  const doc = new Y.Doc()
  const awareness = new Awareness(doc)
  const say = (field: string, value: () => unknown) => awareness.setLocalStateField(field, value())
  if (who) say('who', () => who)
  const hands = new Hands(awareness, doc, { say, moved: say }, { moving: (here) => [...here] })
  return { id: doc.clientID, doc, awareness, say, hands, seen: () => hands.seen('dark') }
}
type Someone = ReturnType<typeof someone>
const mac = { name: 'Mac', accent: 'blue' }
function pair() {
  return { one: someone(mac), two: someone() }
}
function tell(from: Someone, to: Someone) {
  receive(awarenessUpdate(from.awareness, [from.id]), to.doc, to.awareness, 'room')
}
const points = (count: number): InkStroke['points'] =>
  Array.from({ length: count }, (_, at) => ({ x: at * 2, y: at, pressure: 0.6, tiltX: 3, tiltY: -2, t: at * 8 }))
const stroke = (count: number): InkStroke => ({
  id: 'live',
  tool: 'highlighter',
  color: '3',
  size: 12,
  points: points(count),
})
describe('whose hand is on the plane', () => {
  test('is nobody when nobody has said anything, and never the device asking', () => {
    const { one } = pair()
    one.hands.moved({ x: 5, y: 6 }, null)
    expect(one.seen()).toEqual({ hands: [], people: [] })
  })
  test('is somebody there before they have moved a pointer, and after it has left', () => {
    const [one, two] = [someone({ ...mac, person: 'Ada' }), someone()]
    tell(one, two)
    expect(two.seen()).toMatchObject({ hands: [], people: [{ name: 'Ada' }] })
    one.hands.moved(null, null)
    tell(one, two)
    expect(two.seen()).toMatchObject({ hands: [], people: [{ name: 'Ada' }] })
  })
  test('carries a name, a pointer and the shade the scheme needs', () => {
    const one = someone({ name: 'Android', accent: 'teal' })
    const two = someone()
    one.hands.moved({ x: 12.34, y: -8.7 }, null)
    tell(one, two)
    const { hands } = two.seen()
    expect(hands).toEqual([{ id: one.id, name: 'Android', at: { x: 12.3, y: -8.7 }, colour: '#33c7ba', stroke: null }])
    expect(two.hands.seen('light').hands[0]?.colour).not.toBe('#33c7ba')
  })
  test('is named by the machine among one person, and by the person among two', () => {
    const one = someone({ name: 'Android', accent: 'teal', person: 'Emil' })
    const two = someone({ name: 'Windows', accent: 'blue', person: 'Emil' })
    one.hands.moved(AT, null)
    tell(one, two)
    expect(two.seen().hands[0]?.name).toBe('Android')
    two.say('who', () => ({ name: 'Windows', accent: 'blue', person: 'Ada' }))
    expect(two.seen().hands[0]?.name).toBe('Emil')
  })
})
describe('the stroke under somebody’s pen', () => {
  const drawn = (by: Someone, seenBy: Someone) => seenBy.seen().hands.find((hand) => hand.id === by.id)?.stroke
  test('is seen whole, as nobody’s object, and goes when the pen lifts', () => {
    const { one, two } = pair()
    one.hands.moved(AT, { ...stroke(300), opacity: 0.3, unit: 1 / 16 })
    tell(one, two)
    const seen = drawn(one, two)
    const { tool, color, size } = stroke(1)
    expect(seen).toMatchObject({ id: `hand:${one.id}`, tool, color, size, opacity: 0.3, unit: 1 / 16 })
    expect(seen?.points.slice(1)).toEqual(points(300).slice(1))
    one.hands.moved({ x: 4, y: 4 }, null)
    tell(one, two)
    expect(two.seen().hands).toMatchObject([{ at: { x: 4, y: 4 }, stroke: null }])
  })
  test('is told as what came since, once everybody there follows it, and whole again to who missed some', () => {
    const { one, two } = pair()
    const late = someone({ name: 'Old', accent: 'teal' })
    const pen = stroke(1)
    const said = () =>
      (one.awareness.getLocalState()?.hand ?? {}) as Record<'ink' | 'more', { points: number[] } | undefined>
    const draws = (count: number, ...to: Someone[]) => {
      pen.points.splice(-1, 1, ...points(count).slice(pen.points.length - 1))
      one.hands.moved(AT, { ...pen })
      for (const other of to) {
        tell(one, other)
        other.seen()
        tell(other, one)
      }
    }
    draws(200, two)
    draws(210, two)
    expect(said().more?.points).toHaveLength(11 * 6)
    expect(drawn(one, two)?.points).toEqual(points(210))
    draws(220)
    draws(230, two)
    expect(drawn(one, two)).toBeNull()
    draws(240, two)
    expect(drawn(one, two)?.points).toEqual(points(240))
    late.say('hand', () => ({ x: 1, y: 1 }))
    tell(late, one)
    draws(250, two)
    expect(said().ink?.points).toHaveLength(250 * 6)
    expect(drawn(one, two)?.points).toEqual(points(250))
  })
  test('that does not read as one is left out, and is held to what a stroke in a file is held to', () => {
    const { one, two } = pair()
    const says = (ink: object) => {
      one.say('hand', () => ({ x: 1, y: 2, ink }))
      tell(one, two)
      return drawn(one, two)
    }
    expect(says({ tool: 'airbrush', color: '1', size: 3, points: [0, 0, 0.5, 0, 0, 0] })).toBeNull()
    const held = says({ tool: 'pen', color: '1', size: -4, opacity: 900, points: [0, 0, 0.5, 0, 0, 0] })
    expect(held?.size).toBeGreaterThan(0)
    expect(held?.opacity).toBeLessThanOrEqual(1)
  })
})
