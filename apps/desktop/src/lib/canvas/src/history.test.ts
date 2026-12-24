import { describe, expect, test } from 'vitest'
import { type Canvas, readCanvas } from '@orden/markdown/canvas'
import { carried, KEPT, NO_WAYS, recorded, walked } from './history'

const step = (id: string): Canvas => ({
  nodes: [{ id, type: 'text', x: 0, y: 0, width: 1, height: 1, text: '' }],
  edges: [],
  ink: [],
  at: {},
  gone: {},
})
const at = (canvas: Canvas | undefined) => canvas?.nodes[0]?.id
describe('the canvas undo stack', () => {
  test('walks back and forth over the steps made, and forgets what was undone once something else is done', () => {
    let ways = NO_WAYS
    let made = [step('0')]
    let now = 0
    let seed = 7
    for (let turn = 0; turn < 400; turn++) {
      expect([ways.undo.length > 0, ways.redo.length]).toEqual([now > 0, made.length - 1 - now])
      const canvas = made[now] ?? step('none')
      seed = (seed * 16807) % 2147483647
      const roll = seed % 11
      if (roll < 4) {
        ways = recorded(ways, canvas)
        made = [...made.slice(0, now + 1), step(`${turn + 1}`)]
        now += 1
      } else {
        const way = roll < 8 ? 'undo' : 'redo'
        const to = way === 'undo' ? now - 1 : now + 1
        const [next] = ways[way]
        expect(at(next)).toBe(at(made[to]))
        if (!next) continue
        ways = walked(ways, way, canvas)
        now = to
      }
    }
  })
  test('keeps a bounded number of steps and drops the oldest', () => {
    let ways = NO_WAYS
    for (let index = 0; index < KEPT + 10; index++) ways = recorded(ways, step(`${index}`))
    expect(ways.undo).toHaveLength(KEPT)
    expect(at(ways.undo.at(-1))).toBe('10')
  })
  test('carries what arrived into every step, also what only another app reads', () => {
    const file = (ids: string[], look: string) =>
      readCanvas(JSON.stringify({ nodes: ids.map((id) => ({ ...step(id).nodes[0], look })), edges: [] }))
    const ways = recorded(NO_WAYS, file(['a', 'gone'], 'old'))
    const [ours, theirs] = [file(['a', 'gone', 'mine'], 'old'), file(['a', 'mine', 'new'], 'square')]
    const [back] = carried(ways, ours, theirs).undo
    expect(back?.nodes.map((node) => node.id)).toEqual(['a', 'new'])
    expect(back?.extras?.fields.get('a')).toEqual({ look: 'square' })
  })
})
