import { afterEach, describe, expect, test, vi } from 'vitest'
import { caretAfterPaint } from '../../src/lib/app-support'
import { elapse, settle } from './settle'

const FRAME = 16
let editor: HTMLTextAreaElement
let strip: HTMLButtonElement
afterEach(() => {
  vi.useRealTimers()
  document.body.replaceChildren()
})
function world() {
  editor = document.createElement('textarea')
  strip = document.createElement('button')
  document.body.append(strip, editor)
  strip.focus()
  let taken = 0
  const stop = caretAfterPaint(() => {
    taken++
    if (document.activeElement !== editor) editor.focus()
  })
  return { taken: () => taken, stop }
}
describe('the caret after a tab switch', () => {
  test('is not given in the frame the switch draws, but right after it is painted', async () => {
    vi.useFakeTimers()
    const { taken, stop } = world()
    const look = () => [taken(), document.activeElement]
    let inFrame: unknown[] = []
    requestAnimationFrame(() => (inFrame = look()))
    await elapse(2 * FRAME - 1)
    expect(inFrame).toEqual([0, strip])
    expect(look()).toEqual([1, editor])
    stop()
  })
  test('is given at once to a key pressed before then, so the key lands in the new tab', async () => {
    const { taken, stop } = world()
    let landed: Element | null = null
    strip.addEventListener('keydown', () => (landed = document.activeElement))
    strip.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }))
    expect(landed).toBe(editor)
    expect(taken()).toBe(1)
    await settle()
    expect(taken()).toBe(1)
    stop()
  })
  test('is given to text typed by a method that starts with composition, too', () => {
    const { taken, stop } = world()
    strip.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }))
    expect(document.activeElement).toBe(editor)
    expect(taken()).toBe(1)
    stop()
  })
  test('waits for nothing once the tab it was for is gone', async () => {
    const { taken, stop } = world()
    stop()
    strip.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }))
    await settle()
    expect(taken()).toBe(0)
    expect(document.activeElement).toBe(strip)
  })
})
describe('a key pressed before the caret came, in a tab with no editor', () => {
  test('goes the early way, and the caret after the paint is called off', async () => {
    const terminal = document.createElement('textarea')
    document.body.append(terminal)
    let painted = 0
    const stop = caretAfterPaint(
      () => painted++,
      () => terminal.focus(),
    )
    let landed: Element | null = null
    document.body.addEventListener('keydown', () => (landed = document.activeElement))
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'q', bubbles: true }))
    expect(landed).toBe(terminal)
    await settle()
    expect(painted).toBe(0)
    stop()
  })
})
