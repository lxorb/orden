// @vitest-environment jsdom
import { describe, expect, test } from 'vitest'
import '@orden/markdown/eager'
import { offsetOf } from './caret'
import { tableCell as cell } from '../../test/cells'
import { shownInSource } from './draw'

const PROOF = '0 \\le \\|a\\|^2 + 2t\\langle a, b\\rangle'
describe('maths in a drawn table cell', () => {
  test('is drawn as the reading view draws it, inline and display', () => {
    const drawn = cell(`so $t$ and $$${PROOF}$$ end`)
    const inline = drawn.querySelector('.math-inline')
    const display = drawn.querySelector('.math-block')
    expect(inline?.querySelector('.katex')).not.toBeNull()
    expect(display?.querySelector('.katex-display')).not.toBeNull()
    expect(drawn.textContent).not.toContain('$')
    expect(inline?.previousSibling?.previousSibling?.textContent).toBe('so ')
    expect(drawn.lastChild?.textContent).toBe(' end')
  })
  test('draws a cell that is a formula alone, in both shapes', () => {
    expect(cell(`$$${PROOF}$$`).querySelector('.math-block .katex-display')).not.toBeNull()
    expect(cell('$t^2$').querySelector('.math-inline .katex')).not.toBeNull()
    expect(cell(`$$${PROOF}$$`).textContent).not.toContain('$')
    const alone = cell('$$x$$')
    const at = (shown: number) => shownInSource(alone, '$$x$$', shown)
    expect(at(0)).toBe(0)
    expect(at(alone.textContent.length)).toBe(5)
  })
  test('reads an escaped pipe in a formula as a pipe, as tables do in the reading view', () => {
    const drawn = cell('$\\|a\\|$')
    expect(drawn.textContent).toBe('∣a∣')
    expect(drawn.textContent).not.toBe(cell('$\\Vert a\\Vert$').textContent)
  })
  test('a press maps back to the source around a formula, and to its start on it', () => {
    const source = `so $tu$ and $$x$$ end`
    const drawn = cell(source)
    const at = (shown: number) => shownInSource(drawn, source, shown)
    expect(at(1)).toBe(1)
    const inline = drawn.querySelector<HTMLElement>('.math-inline')
    const display = drawn.querySelector<HTMLElement>('.math-block')
    if (!inline || !display) throw new Error('not drawn')
    const inlineStart = offsetOf(drawn, inline, 0)
    const inlineLength = inline.textContent.length
    expect(at(inlineStart + 1)).toBe(source.indexOf('$tu$'))
    expect(at(inlineStart + inlineLength + 2)).toBe(source.indexOf(' and') + 2)
    const displayEnd = offsetOf(drawn, display, 0) + display.textContent.length
    expect(at(displayEnd + 2)).toBe(source.indexOf(' end') + 2)
    expect(at(drawn.textContent.length)).toBe(source.length)
  })
})
