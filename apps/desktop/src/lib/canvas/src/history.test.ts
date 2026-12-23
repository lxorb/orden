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
  test('has nothing to take back to begin with', () => {
    const history = new CanvasHistory()
    expect(history.canUndo).toBe(false)
    expect(history.canRedo).toBe(false)
    expect(history.undo(step('a'))).toBeNull()
    expect(history.redo(step('a'))).toBeNull()
  })
  test('goes back through the steps in the order they were made', () => {
    const history = new CanvasHistory()
    history.record(step('one'))
    history.record(step('two'))
    expect(at(history.undo(step('three')))).toBe('two')
    expect(at(history.undo(step('two')))).toBe('one')
    expect(history.canUndo).toBe(false)
  })
  test('and forward again through what it took back', () => {
    const history = new CanvasHistory()
    history.record(step('one'))
    const back = history.undo(step('two'))
    expect(at(back)).toBe('one')
    expect(history.canRedo).toBe(true)
    expect(at(history.redo(step('one')))).toBe('two')
    expect(history.canRedo).toBe(false)
  })
  test('forgets what was undone as soon as something else is done', () => {
    const history = new CanvasHistory()
    history.record(step('one'))
    history.undo(step('two'))
    expect(history.canRedo).toBe(true)
    history.record(step('one'))
    expect(history.canRedo).toBe(false)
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
