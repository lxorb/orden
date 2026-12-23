import { history } from '@codemirror/commands'
import { EditorState, StateEffect, type TransactionSpec } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { HeldState, type StateView } from './held'
import { documentOf, SharedDoc, sharing } from './shared'

const scrolledTo = StateEffect.define<number>({ map: (at, changes) => changes.mapPos(at) })
const stateFor = (doc: string, anchor = 0): EditorState =>
  EditorState.create({ doc, selection: { anchor }, extensions: [history(), sharing()] })
class Surface implements StateView {
  state: EditorState
  readonly done: string[] = []
  at = 0
  readonly scrollDOM = { scrollTop: 0 }
  constructor(
    doc = '',
    readonly composing = false,
  ) {
    this.state = stateFor(doc)
  }
  setState(next: EditorState) {
    this.state = next
    this.done.push('state')
  }
  dispatch(spec: TransactionSpec) {
    this.state = this.state.update(spec).state
    this.done.push('dispatch')
    for (const effect of [spec.effects ?? []].flat()) if (effect.is(scrolledTo)) this.at = effect.value
  }
  scrollSnapshot() {
    return scrolledTo.of(this.at)
  }
}
const waiting = (note: SharedDoc, caret = 0, place?: number) =>
  HeldState.waiting(note, stateFor(note.text.toString(), caret), place === undefined ? undefined : scrolledTo.of(place))
const words = ({ state }: { state: EditorState }) => state.doc.toString()
describe('a note waiting its turn', () => {
  test('takes every change made while it waits, and carries its caret and its place along', () => {
    const note = new SharedDoc('one\ntwo\nthree')
    const held = waiting(note, 4, 8)
    note.edit([{ from: 0, to: 0, insert: 'zero\n' }])
    expect(words(held)).toBe('zero\none\ntwo\nthree')
    expect(held.state.selection.main.head).toBe(9)
    const shown = new Surface()
    held.give(shown)
    expect(shown.at).toBe(13)
  })
  test('passes what is written into it on to the note', () => {
    const note = new SharedDoc('hello')
    const held = waiting(note)
    const other = new Surface('hello')
    note.join(other)
    held.dispatch({ changes: { from: 5, insert: '!' } })
    expect([note.text.toString(), words(other)]).toEqual(['hello!', 'hello!'])
  })
  test('lets the document go when its tab closes', () => {
    const note = new SharedDoc('Hello')
    const held = waiting(note)
    expect(note.panes).toBe(1)
    held.release()
    expect(note.panes).toBe(0)
  })
})
describe('showing a note in a view', () => {
  test('puts the state in and the place on, and nothing in between', () => {
    const view = new Surface('something else')
    view.scrollDOM.scrollTop = 1200
    waiting(new SharedDoc('one\ntwo\nthree'), 4, 8).give(view)
    expect(view.done).toEqual(['state', 'dispatch'])
    expect([words(view), view.state.selection.main.head]).toEqual(['one\ntwo\nthree', 4])
    expect([view.at, view.scrollDOM.scrollTop]).toEqual([8, 1200])
  })
  test('a note nobody has read shows at its top, with no transaction at all', () => {
    const view = new Surface()
    view.scrollDOM.scrollTop = 1200
    waiting(new SharedDoc('Hello')).give(view)
    expect(view.done).toEqual(['state'])
    expect(view.scrollDOM.scrollTop).toBe(0)
  })
  test('takes it back with wherever the reader had got to', () => {
    const held = waiting(new SharedDoc('one\ntwo\nthree'))
    const view = new Surface()
    held.give(view)
    view.at = 8
    held.take(view)
    const other = new Surface()
    held.give(other)
    expect(other.at).toBe(8)
  })
})
describe('a view moving from one note to another', () => {
  test('is on the note it moved to and on nothing else, taken back first or not', () => {
    for (const back of [true, false]) {
      const here = new SharedDoc('one')
      const there = new SharedDoc('two')
      const view = new Surface()
      const first = waiting(here)
      first.give(view)
      expect([documentOf(view), here.panes]).toEqual([here, 1])
      if (back) {
        first.take(view)
        expect([documentOf(first), documentOf(view)]).toEqual([here, null])
      }
      waiting(there).give(view)
      expect([documentOf(view), here.panes]).toEqual([there, back ? 1 : 0])
      here.replace('one, changed')
      there.replace('two, changed')
      expect(words(view)).toBe('two, changed')
      if (back) expect(words(first)).toBe('one, changed')
    }
  })
})
test('a note put away while somebody composes in it takes the words the room held back (#2176)', () => {
  const note = new SharedDoc('hello')
  const pane = new Surface('hello', true)
  note.join(pane)
  note.arrived([{ from: 5, to: 5, insert: ' world' }])
  const held = HeldState.shownIn(note, pane)
  held.take(pane)
  expect([note.text.toString(), words(held)]).toEqual(['hello world', 'hello world'])
})
