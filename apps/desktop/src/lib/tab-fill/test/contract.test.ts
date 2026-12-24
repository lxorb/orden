import { describe, expect, test } from 'vitest'
import { atEdge, escapeLeaves, mayFill, mayHide } from '../src/rules'

describe('filling the window', () => {
  test('is for a pane that shows something, on a desktop', () => {
    expect(mayFill('tab', false)).toBe(true)
    expect(mayFill(null, false)).toBe(false)
    expect(mayFill('tab', true)).toBe(false)
  })
  test('lets the bar go only when nothing holds it, and Escape ends it from outside a field or pane', () => {
    expect(mayHide({ pointer: false, keyboard: false, layers: 0 })).toBe(true)
    expect(mayHide({ pointer: true, keyboard: false, layers: 0 })).toBe(false)
    expect(escapeLeaves(null)).toBe(true)
    expect(atEdge(0)).toBe(true)
    expect(atEdge(200)).toBe(false)
  })
})
