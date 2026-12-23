import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { drawInPieces } from './answer-pieces'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())
function run() {
  let ran = 0
  while (vi.getTimerCount()) {
    vi.runOnlyPendingTimers()
    vi.runOnlyPendingTimers()
    ran++
  }
  return ran
}
const long = Array.from(
  { length: 400 },
  (_, at) => `<h2>Part ${String(at)}</h2><p>${'Herons stand still. '.repeat(10)}${String(at)}</p>`,
).join('')
test('a long answer shows its end first, then the rest above it, piece by piece, as it was', () => {
  expect(long.length).toBeGreaterThan(50_000)
  const node = document.createElement('div')
  drawInPieces(node, long)
  expect(node.textContent).toContain('Part 399')
  expect(node.textContent).not.toContain('Part 0 ')
  expect(node.textContent.length).toBeLessThan(12_000)
  expect(run()).toBeGreaterThan(3)
  expect(node.innerHTML).toBe(long)
})
test('a long answer let go, or drawn again, draws no more of the old one', () => {
  const node = document.createElement('div')
  const stop = drawInPieces(node, long)
  const shown = node.innerHTML
  stop()
  run()
  expect(node.innerHTML).toBe(shown)
  drawInPieces(node, '<p>Egrets.</p>')
  expect(node.innerHTML).toBe('<p>Egrets.</p>')
})
test('long answers drawn at once above the screen keep the reader where they were, and measure their list once a step', () => {
  const box = document.createElement('div')
  box.style.overflowY = 'auto'
  const first = document.createElement('div')
  const second = document.createElement('div')
  box.append(first, second)
  document.body.append(box)
  let height = 1_000
  let top = 400
  let seen = -500
  let reads = 0
  Object.defineProperty(box, 'scrollHeight', {
    get: () => {
      reads++
      return height
    },
  })
  Object.defineProperty(box, 'scrollTop', { get: () => top, set: (to: number) => (top = to) })
  for (const node of [first, second]) {
    const prepend = node.prepend.bind(node)
    node.prepend = (...nodes) => {
      prepend(...nodes)
      height += 300
    }
    node.getBoundingClientRect = () => ({ top: seen, height: 0 }) as DOMRect
  }
  box.getBoundingClientRect = () => ({ top: 0 }) as DOMRect
  drawInPieces(document.createElement('div'), long)
  const stepsOfOne = run()
  drawInPieces(first, long)
  drawInPieces(second, long)
  const ran = run()
  expect(ran).toBe(stepsOfOne)
  expect(reads).toBe(2 * ran)
  expect(first.innerHTML).toBe(long)
  expect(second.innerHTML).toBe(long)
  expect(height - top).toBe(600)
  seen = 100
  top = 0
  drawInPieces(first, long)
  run()
  expect(top).toBe(0)
  box.remove()
})
