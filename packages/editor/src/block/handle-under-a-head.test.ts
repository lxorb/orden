// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { BlockType, Decoration, EditorView, WidgetType } from '@codemirror/view'
import { afterEach, beforeAll, expect, test } from 'vitest'
import { textBlockAt } from '../scroll'

beforeAll(() => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList
  Range.prototype.getBoundingClientRect = () => new DOMRect()
})
class Head extends WidgetType {
  override get estimatedHeight() {
    return 120
  }
  toDOM() {
    return document.createElement('div')
  }
}
const open: EditorView[] = []
afterEach(() => {
  for (const view of open.splice(0)) view.destroy()
})
const drawnAs = Decoration.replace({ widget: new Head(), block: true }).range(0, 'first line'.length)
test.each([
  ['written', BlockType.Text, []],
  ['drawn as a block', BlockType.WidgetRange, [drawnAs]],
])('a first line %s under a head is measured from its own top, not from that of the head', (_, type, drawn) => {
  const parent = document.createElement('div')
  document.body.append(parent)
  const head = Decoration.widget({ widget: new Head(), block: true, side: -0.5 }).range(0)
  const decorations = EditorView.decorations.of(Decoration.set([head, ...drawn], true))
  const view = new EditorView({
    state: EditorState.create({ doc: 'first line\n\nsecond line', extensions: [decorations] }),
    parent,
  })
  open.push(view)
  const whole = view.lineBlockAt(0)
  const own = textBlockAt(view, 0)
  expect(Array.isArray(whole.type)).toBe(true)
  expect(own.type).toBe(type)
  expect([own.from, own.to]).toEqual([0, 'first line'.length])
  expect(own.top).toBeGreaterThan(whole.top)
  expect(own.bottom).toBe(whole.bottom)
  expect(textBlockAt(view, view.state.doc.length)).toEqual(view.lineBlockAt(view.state.doc.length))
})
