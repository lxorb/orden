import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { EditorView } from '@orden/editor'
import CanvasNode from '../../src/lib/canvas/src/CanvasNode.svelte'

Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
Element.prototype.scrollIntoView = () => undefined
const WORDS = '**Migrationen** and the plan for them'
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  close = undefined
  target.remove()
  vi.restoreAllMocks()
})
function opened(
  caret: { x: number; y: number } | null = null,
  more: { text?: string; vault?: boolean } = {},
): EditorView {
  const component = mount(CanvasNode, {
    target,
    props: {
      node: { id: 'a', type: 'text', x: 0, y: 0, width: 240, height: 80, text: more.text ?? WORDS },
      canvasPath: more.vault === undefined ? '/space/Board.canvas' : null,
      vault: more.vault ?? false,
      trusted: false,
      root: '/space',
      picked: true,
      editing: true,
      caret,
      offset: { x: 0, y: 0 },
    },
  })
  close = () => void unmount(component, { outro: false })
  flushSync()
  const box = target.querySelector<HTMLElement>('.editor')
  const view = box ? EditorView.findFromDOM(box) : null
  if (!view) throw new Error('the card put no editor up')
  return view
}
test('a card opened to write in puts the caret after its last word, so a bold start keeps its marks hidden', () => {
  const view = opened()
  expect(view.state.selection.main.head).toBe(WORDS.length)
  expect(view.contentDOM.textContent).not.toContain('**')
  expect(view.contentDOM.textContent).toContain('Migrationen')
})
test('a card opened by a double click puts the caret where it was clicked', () => {
  const asked: { x: number; y: number }[] = []
  vi.spyOn(EditorView.prototype, 'posAtCoords').mockImplementation((at: { x: number; y: number }) => {
    asked.push(at)
    return 20
  })
  const view = opened({ x: 140, y: 30 })
  expect(asked).toEqual([{ x: 140, y: 30 }])
  expect(view.state.selection.main.head).toBe(20)
})
test.each([
  [true, true],
  [false, false],
])('a card of a canvas shared on its own reads its due date as its own space does (vault: %s)', async (vault, flag) => {
  const view = opened(null, { text: '- [ ] Ship it 📅 2099-10-06\n\nafter', vault })
  await vi.waitFor(() => expect(view.contentDOM.querySelector('.orden-task-chip')).not.toBeNull())
  expect(view.contentDOM.querySelector('.orden-task-chip')?.textContent.includes('⚑')).toBe(flag)
})
