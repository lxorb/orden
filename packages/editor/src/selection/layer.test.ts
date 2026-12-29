// @vitest-environment jsdom
import { EditorState, type Extension } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterEach, beforeEach, expect, test } from 'vitest'
import { keptViews } from '../../test/views'
import { modeExtensions, setModes } from '../modes'
import { loadVim } from '../vim'
import { ordenSelection, setCaretClock } from './layer'

const open = keptViews()
let clocks: { turn: () => void; ms: number }[] = []
beforeEach(() => {
  clocks = []
  setCaretClock((turn, ms) => {
    const mine = { turn, ms }
    clocks.push(mine)
    return () => {
      clocks = clocks.filter((one) => one !== mine)
    }
  })
})
afterEach(() => setCaretClock(null))
function written(more: Extension = []) {
  const extensions = [more, ordenSelection()]
  const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: 'one two', extensions }) })
  open.push(view)
  const seen = () => view.scrollDOM.querySelector<HTMLElement>('.cm-cursorLayer')?.style.visibility !== 'hidden'
  const moved = (anchor: number) => view.dispatch({ selection: { anchor } })
  return { view, seen, moved }
}
test('the caret blinks by one clock, 600 ms seen and 600 ms not, and no animation runs', () => {
  const { view, seen, moved } = written()
  view.focus()
  moved(1)
  expect(clocks.map((one) => one.ms)).toEqual([600])
  const turns = [0, 1, 2, 3].map(() => {
    clocks[0]?.turn()
    return seen()
  })
  expect(turns).toEqual([false, true, false, true])
  expect(view.scrollDOM.querySelector<HTMLElement>('.cm-cursorLayer')?.style.animationDuration).toBe('0ms')
})
test('typing and a moved caret show it at once and count anew', () => {
  const { view, seen, moved } = written()
  view.focus()
  moved(1)
  const [first] = clocks
  first?.turn()
  expect(seen()).toBe(false)
  view.dispatch({ changes: { from: 1, insert: 'x' }, selection: { anchor: 2 } })
  expect(seen()).toBe(true)
  expect(clocks).toHaveLength(1)
  expect(clocks[0]).not.toBe(first)
})
test('the block caret of Vim blinks by the same clock', async () => {
  await loadVim()
  const { view } = written(modeExtensions())
  setModes(view, { vim: true })
  view.focus()
  view.dispatch({ selection: { anchor: 1 } })
  const block = view.scrollDOM.querySelector<HTMLElement>('.cm-vimCursorLayer')
  expect(block?.style.visibility).toBe('')
  clocks[0]?.turn()
  expect(block?.style.visibility).toBe('hidden')
})
test('no clock runs without focus or once the editor is gone', () => {
  const { view, seen, moved } = written()
  moved(1)
  expect(clocks).toEqual([])
  view.focus()
  moved(2)
  clocks[0]?.turn()
  view.contentDOM.blur()
  moved(3)
  expect([seen(), clocks.length]).toEqual([true, 0])
  view.focus()
  moved(4)
  expect(clocks).toHaveLength(1)
  view.destroy()
  open.length = 0
  expect(clocks).toEqual([])
})
