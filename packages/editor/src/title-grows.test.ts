// @vitest-environment jsdom
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { afterAll, beforeAll, expect, test, vi } from 'vitest'
import { keptViews } from '../test/views'
import { noteTitle } from './note-title'

const LINE = 28
const TITLE = 169
let tall = 0
const told: { back: ResizeObserverCallback; seen: Set<Element> }[] = []
class Sizes {
  private readonly own: { back: ResizeObserverCallback; seen: Set<Element> }
  constructor(back: ResizeObserverCallback) {
    this.own = { back, seen: new Set() }
    told.push(this.own)
  }
  observe(target: Element) {
    this.own.seen.add(target)
  }
  unobserve(target: Element) {
    this.own.seen.delete(target)
  }
  disconnect() {
    this.own.seen.clear()
  }
}
const resized = () => {
  for (const { back, seen } of told) {
    const entries = [...seen].map((target) => ({ target, contentRect: target.getBoundingClientRect() }))
    back(entries as unknown as ResizeObserverEntry[], {} as ResizeObserver)
  }
}
beforeAll(() => {
  vi.stubGlobal('ResizeObserver', Sizes)
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    if (this.classList.contains('orden-note-head')) return new DOMRect(0, 0, 600, tall)
    if (this.classList.contains('cm-line')) return new DOMRect(0, 0, 600, LINE)
    return new DOMRect(0, 0, 600, 800)
  })
})
afterAll(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})
const open = keptViews()
const frame = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
test('a title that fills in after it is drawn is measured again, though the words never outgrow the editor', async () => {
  const parent = document.createElement('div')
  document.body.append(parent)
  const view = new EditorView({
    state: EditorState.create({
      doc: 'A link to [[Everything]].\n',
      extensions: [noteTitle(() => () => undefined)],
    }),
    parent,
  })
  open.push(view)
  await frame()
  await frame()
  tall = TITLE
  resized()
  await frame()
  await frame()
  expect(view.lineBlockAt(0).height).toBe(TITLE + LINE)
  expect(view.lineBlockAtHeight(TITLE + LINE / 2).from).toBe(0)
  expect(view.lineBlockAtHeight(TITLE + LINE + LINE / 2).from).toBe(view.state.doc.length)
})
