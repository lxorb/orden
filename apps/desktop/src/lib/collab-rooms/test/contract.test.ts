import { describe, expect, test } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import * as Y from 'yjs'
import { replace, replacements } from '../src/bind'
import { Hands } from '../src/hands'
import { peersIn, relative } from '../src/peers'

const NOTE = 'note'
function pair(words: string) {
  const one = new Y.Doc()
  const two = new Y.Doc()
  one.getText(NOTE).insert(0, words)
  Y.applyUpdate(two, Y.encodeStateAsUpdate(one))
  return {
    one: { doc: one, text: one.getText(NOTE), awareness: new Awareness(one) },
    two: { doc: two, text: two.getText(NOTE), awareness: new Awareness(two) },
  }
}
describe('edits between a shared text and a note', () => {
  test('a yjs delta becomes replacements in the positions the note held before any, neighbours folded into one', () => {
    expect(replacements([{ retain: 2 }, { insert: 'ab' }, { delete: 1 }, { insert: 'c' }])).toEqual([
      { from: 2, to: 3, insert: 'abc' },
    ])
    expect(replacements([{ delete: 1 }, { retain: 3 }, { delete: 1 }, { insert: 'x' }])).toEqual([
      { from: 0, to: 1, insert: '' },
      { from: 4, to: 5, insert: 'x' },
    ])
    expect(replacements([{ insert: { embed: true } }])).toEqual([])
  })
})
describe('a hand on a canvas', () => {
  test('is a rounded point, with the stroke it is drawing when it draws', () => {
    const { doc, awareness } = pair('').one
    const say = (field: string, value: () => unknown) => awareness.setLocalStateField(field, value())
    const hands = new Hands(awareness, doc, { say, moved: say }, { moving: (here) => [...here] })
    hands.moved({ x: 1.26, y: 2.04 }, null)
    expect(awareness.getLocalState()).toEqual({ hand: { x: 1.3, y: 2 } })
    const point = { x: 0, y: 0, pressure: 0.5, tiltX: 0, tiltY: 0, t: 0 }
    hands.moved({ x: 0, y: 0 }, { id: 'ink', tool: 'pen', color: '#000', size: 2, points: [point] })
    expect(awareness.getLocalState()).toMatchObject({
      hand: { ink: { tool: 'pen', color: '#000', size: 2, points: [0, 0, 0.5, 0, 0, 0] } },
    })
  })
})
