import { describe, expect, test } from 'vitest'
import { type Canvas, readCanvas } from '@orden/markdown/canvas'
import { CanvasHistory, KEPT } from './history'

const step = (id: string): Canvas => ({
  nodes: [{ id, type: 'text', x: 0, y: 0, width: 1, height: 1, text: '' }],
  edges: [],
  ink: [],
  at: {},
  gone: {},
})
const at = (canvas: Canvas | null) => canvas?.nodes[0]?.id
describe('the canvas undo stack', () => {
  test('walks back and forth over the steps made, and forgets what was undone once something else is done', () => {
    const history = new CanvasHistory()
    let made = [step('0')]
    let now = 0
    let seed = 7
    for (let turn = 0; turn < 400; turn++) {
      expect([history.canUndo, history.canRedo]).toEqual([now > 0, now < made.length - 1])
      const canvas = made[now] ?? step('none')
      seed = (seed * 16807) % 2147483647
      const way = seed % 11
      if (way < 4) {
        history.record(canvas)
        made = [...made.slice(0, now + 1), step(`${turn + 1}`)]
        now += 1
      } else {
        const to = way < 8 ? now - 1 : now + 1
        const walked = way < 8 ? history.undo(canvas) : history.redo(canvas)
        expect(at(walked)).toBe(at(made[to] ?? null))
        if (walked) now = to
      }
    }
  })
  test('keeps a bounded number of steps and drops the oldest', () => {
    const history = new CanvasHistory()
    for (let index = 0; index < KEPT + 10; index++) history.record(step(`${index}`))
    let canvas = step('now')
    let count = 0
    for (;;) {
      const before = history.undo(canvas)
      if (!before) break
      canvas = before
      count++
    }
    expect(count).toBe(KEPT)
    expect(at(canvas)).toBe('10')
  })
  test('carries what arrived into every step, also what only another app reads', () => {
    const file = (ids: string[], look: string) =>
      readCanvas(JSON.stringify({ nodes: ids.map((id) => ({ ...step(id).nodes[0], look })), edges: [] }))
    const history = new CanvasHistory()
    history.record(file(['a', 'gone'], 'old'))
    const [ours, theirs] = [file(['a', 'gone', 'mine'], 'old'), file(['a', 'mine', 'new'], 'square')]
    history.carry(ours, theirs)
    const back = history.undo(theirs)
    expect(back?.nodes.map((node) => node.id)).toEqual(['a', 'new'])
    expect(back?.extras?.fields.get('a')).toEqual({ look: 'square' })
  })
  test('forgets everything when the canvas is replaced under it', () => {
    const history = new CanvasHistory()
    history.record(step('one'))
    history.undo(step('two'))
    history.clear()
    expect(history.canUndo).toBe(false)
    expect(history.canRedo).toBe(false)
  })
})
