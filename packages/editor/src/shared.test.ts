import { history, undoDepth } from '@codemirror/commands'
import {
  type ChangeSpec,
  EditorSelection,
  EditorState,
  StateEffect,
  Text,
  Transaction,
  type TransactionSpec,
} from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import type { EditorView } from '@codemirror/view'
import { type DocView, documentOf, fromInput, letGo, redoEdit, SharedDoc, sharedOf, sharing, undoEdit } from './shared'
import { later } from './writing'

class Pane implements DocView {
  private held: EditorState
  constructor(note: SharedDoc, cursor = 0) {
    this.held = EditorState.create({
      doc: note.text,
      selection: EditorSelection.cursor(cursor),
      extensions: [history(), sharing(), EditorState.allowMultipleSelections.of(true)],
    })
    note.join(this)
  }
  get state(): EditorState {
    return this.held
  }
  dispatch(spec: TransactionSpec) {
    this.held = this.held.update(spec).state
  }
  get text(): string {
    return this.held.doc.toString()
  }
  get caret(): number {
    return this.held.selection.main.head
  }
  edit(changes: ChangeSpec, cursor: number, userEvent = 'input.type') {
    const made = this.held.update({
      changes,
      selection: EditorSelection.cursor(cursor),
      userEvent,
    })
    this.held = made.state
    documentOf(this)?.local(made.changes, made.state.selection, this, made.annotation(Transaction.userEvent))
  }
  select(anchor: number, head: number) {
    const made = this.held.update({
      selection: EditorSelection.range(anchor, head),
      userEvent: 'select',
    })
    this.held = made.state
    documentOf(this)?.selected(made.state.selection, made.annotation(Transaction.userEvent))
  }
  type(at: number, insert: string) {
    this.edit({ from: at, insert }, at + insert.length)
  }
}
describe('a document in two panes', () => {
  test('carries a change from one pane into the other', () => {
    const note = new SharedDoc('Hello')
    const left = new Pane(note)
    const right = new Pane(note)
    left.type(5, ' there')
    expect(note.text.toString()).toBe('Hello there')
    expect(right.text).toBe('Hello there')
    expect(left.text).toBe('Hello there')
  })
  test('leaves the other pane’s caret where it was', () => {
    const note = new SharedDoc('one two')
    const left = new Pane(note)
    const right = new Pane(note, 7)
    left.type(0, 'zero ')
    expect(right.caret).toBe(12)
    expect(left.caret).toBe(5)
  })
  test('says the note changed once per change', () => {
    const note = new SharedDoc('')
    const left = new Pane(note)
    const right = new Pane(note)
    const heard: string[] = []
    note.onChange = (doc) => heard.push(doc.toString())
    left.type(0, 'a')
    right.type(1, 'b')
    expect(heard).toEqual(['a', 'ab'])
  })
  test('records nothing in either pane’s own history', () => {
    const note = new SharedDoc('')
    const left = new Pane(note)
    const right = new Pane(note)
    left.type(0, 'typed')
    expect(undoDepth(left.state)).toBe(0)
    expect(undoDepth(right.state)).toBe(0)
  })
  test('undoes the last edit whichever pane asks', () => {
    const note = new SharedDoc('one two')
    const left = new Pane(note)
    const right = new Pane(note)
    left.type(0, 'L')
    right.type(8, 'R')
    expect(note.text.toString()).toBe('Lone twoR')
    expect(note.undo(left)).toBe(true)
    expect(left.text).toBe('Lone two')
    expect(right.text).toBe('Lone two')
    expect(note.undo(right)).toBe(true)
    expect(note.text.toString()).toBe('one two')
  })
  test('an undone edit at many carets puts every caret back', () => {
    const note = new SharedDoc('one\ntwo\nthree')
    const pane = new Pane(note)
    const carets = EditorSelection.create(
      [3, 7, 13].map((at) => EditorSelection.cursor(at)),
      2,
    )
    const made = pane.state.update({ selection: carets }).state.update({
      changes: [3, 7, 13].map((at) => ({ from: at, insert: '!' })),
      selection: EditorSelection.create(
        [4, 9, 16].map((at) => EditorSelection.cursor(at)),
        2,
      ),
      userEvent: 'input.type',
    })
    pane.dispatch({ selection: carets })
    note.selected(carets, 'select')
    pane.dispatch({
      changes: made.changes,
      selection: made.state.selection,
      userEvent: 'input.type',
    })
    note.local(made.changes, made.state.selection, pane, 'input.type')
    expect(note.text.toString()).toBe('one!\ntwo!\nthree!')
    expect(note.undo(pane)).toBe(true)
    expect(pane.text).toBe('one\ntwo\nthree')
    expect(pane.state.selection.ranges.map((range) => range.head)).toEqual([3, 7, 13])
  })
  test('puts an undone edit back', () => {
    const note = new SharedDoc('')
    const left = new Pane(note)
    const right = new Pane(note)
    left.type(0, 'words')
    note.undo(right)
    expect(note.redo(right)).toBe(true)
    expect(left.text).toBe('words')
    expect(right.text).toBe('words')
  })
  test('answers no when there is nothing left to undo', () => {
    const note = new SharedDoc('as it was')
    const only = new Pane(note)
    expect(note.undo(only)).toBe(false)
    expect(note.redo(only)).toBe(false)
    expect(only.text).toBe('as it was')
  })
  test('takes the caret to the undone edit in the pane that asked', () => {
    const note = new SharedDoc('start')
    const left = new Pane(note)
    const right = new Pane(note)
    left.type(0, 'A')
    left.type(6, 'B')
    expect(right.caret).toBe(0)
    note.undo(right)
    expect(right.caret).toBe(1)
    expect(left.caret).toBe(6)
    expect(right.text).toBe('Astart')
  })
  test('stops carrying changes to a pane that has left', () => {
    const note = new SharedDoc('')
    const left = new Pane(note)
    const right = new Pane(note)
    note.leave(right)
    left.type(0, 'after')
    expect(note.panes).toBe(1)
    expect(right.text).toBe('')
    expect(left.text).toBe('after')
  })
  test('brings a joining pane to the text the document holds', () => {
    const note = new SharedDoc('first')
    const left = new Pane(note)
    left.type(5, ' words')
    const late = new Pane(note)
    expect(late.text).toBe('first words')
    expect(note.panes).toBe(2)
  })
  test('tells every pane which document it is looking at', () => {
    const note = new SharedDoc('')
    const only = new Pane(note)
    expect(sharedOf(only.state)).toBe(note)
  })
  test('puts text from outside into every pane', () => {
    const note = new SharedDoc('old')
    const left = new Pane(note)
    const right = new Pane(note)
    note.replace('restored')
    expect(left.text).toBe('restored')
    expect(right.text).toBe('restored')
    expect(note.text.toString()).toBe('restored')
  })
  test('takes an edit from outside as an edit, so no caret is swept away', () => {
    const note = new SharedDoc('alpha here\nalpha there\n')
    const only = new Pane(note, 22)
    note.edit([
      { from: 0, to: 5, insert: 'beta' },
      { from: 11, to: 16, insert: 'beta' },
    ])
    expect(only.text).toBe('beta here\nbeta there\n')
    expect(only.caret).toBe(20)
    expect(note.text.toString()).toBe('beta here\nbeta there\n')
  })
  test('an edit from outside reaches every pane', () => {
    const note = new SharedDoc('alpha')
    const left = new Pane(note)
    const right = new Pane(note)
    note.edit([{ from: 0, to: 5, insert: 'beta' }])
    expect(left.text).toBe('beta')
    expect(right.text).toBe('beta')
  })
  test('carries a deletion as a deletion', () => {
    const note = new SharedDoc('keep this word')
    const left = new Pane(note)
    const right = new Pane(note, 14)
    left.edit({ from: 4, to: 9 }, 4)
    expect(right.text).toBe('keep word')
    expect(right.caret).toBe(9)
    expect(note.text.toString()).toBe('keep word')
  })
})
describe('a document with one pane', () => {
  test('is still the one place the words live', () => {
    const note = new SharedDoc('alone')
    const only = new Pane(note)
    only.type(5, '!')
    expect(note.text.toString()).toBe('alone!')
    expect(note.panes).toBe(1)
  })
})
describe('a view looks at one note at a time', () => {
  test('joining a second document takes it off the first', () => {
    const here = new SharedDoc('the note')
    const there = new SharedDoc('the website')
    const view = new Pane(here)
    there.join(view)
    expect(documentOf(view)).toBe(there)
    expect(here.panes).toBe(0)
    expect(there.panes).toBe(1)
  })
  test('the note it came from no longer reaches it', () => {
    const here = new SharedDoc('the note')
    const there = new SharedDoc('[InternetShortcut]\nURL=https://a.example\n')
    const view = new Pane(here)
    there.join(view)
    there.replace('[InternetShortcut]\nURL=https://b.example\n')
    here.replace('the note, changed')
    expect(view.text).toBe('[InternetShortcut]\nURL=https://b.example\n')
  })
  test('a keystroke goes to the document the view is on', () => {
    const here = new SharedDoc('the note')
    const there = new SharedDoc('the website')
    const view = new Pane(here)
    there.join(view)
    view.type(view.text.length, '!')
    expect(there.text.toString()).toBe('the website!')
    expect(here.text.toString()).toBe('the note')
  })
  test('a view that has left keeps its own words and its own undo until it joins again', () => {
    const note = new SharedDoc('the note')
    const view = new Pane(note)
    note.leave(view)
    note.replace('the note, changed')
    view.type(0, 'mine: ')
    expect(view.text).toBe('mine: the note')
    expect(undoDepth(view.state)).toBe(1)
    note.join(view)
    expect(view.text).toBe('the note, changed')
  })
  test('letting a view go takes it off whatever it was on', () => {
    const note = new SharedDoc('the note')
    const view = new Pane(note)
    letGo(view)
    expect(documentOf(view)).toBeNull()
    expect(note.panes).toBe(0)
  })
  test('joining the document it is already on costs nothing and says nothing', () => {
    const note = new SharedDoc('the note')
    const view = new Pane(note)
    const before = view.state
    note.join(view)
    expect(view.state).toBe(before)
    expect(note.panes).toBe(1)
  })
})
describe('a document changing hands', () => {
  test('moves from the one that was following to the one taking over', () => {
    const note = new SharedDoc('the note')
    const was = new Pane(note)
    const now = new Pane(note)
    note.leave(now)
    note.handOver(was, now, () => undefined)
    expect(documentOf(was)).toBeNull()
    expect(documentOf(now)).toBe(note)
    expect(note.panes).toBe(1)
  })
  test('takes the one taking over off whatever it was on', () => {
    const here = new SharedDoc('the note')
    const there = new SharedDoc('the website')
    const was = new Pane(here)
    const now = new Pane(there)
    here.handOver(was, now, () => undefined)
    expect(documentOf(now)).toBe(here)
    expect(there.panes).toBe(0)
  })
  test('brings the words over where the one leaving was not following', () => {
    const note = new SharedDoc('the note')
    const was = new Pane(note)
    note.leave(was)
    const now = new Pane(note)
    note.leave(now)
    note.replace('the note, changed')
    note.handOver(was, now, () => undefined)
    expect(now.text).toBe('the note, changed')
  })
})
describe('an undo that arrives as input rather than as a key', () => {
  test('undoes and redoes the document’s own history', () => {
    const note = new SharedDoc('Hello')
    const pane = new Pane(note)
    pane.type(5, ' there')
    const view = pane as unknown as EditorView
    expect(fromInput('historyUndo')?.(view)).toBe(true)
    expect(pane.text).toBe('Hello')
    expect(fromInput('historyRedo')?.(view)).toBe(true)
    expect(pane.text).toBe('Hello there')
  })
  test('changes nothing in a note that is read-only', () => {
    const note = new SharedDoc('Hello')
    const pane = new Pane(note)
    pane.type(5, ' there')
    pane.dispatch({ effects: StateEffect.appendConfig.of(EditorState.readOnly.of(true)) })
    const view = pane as unknown as EditorView
    expect(undoEdit(view)).toBe(false)
    expect(fromInput('historyUndo')?.(view)).toBe(false)
    expect(pane.text).toBe('Hello there')
    expect(note.text.toString()).toBe('Hello there')
    expect(redoEdit(view)).toBe(false)
  })
  test.each([['insertText'], ['deleteContentBackward']])('%j', (input) => expect(fromInput(input)).toBeNull())
})
describe('edits carried onto the words as they are now', () => {
  test('land where they meant after the reader typed before them', () => {
    const note = new SharedDoc('the plan for monday')
    const pane = new Pane(note)
    pane.type(0, 'Re: ')
    const edits = note.carried([{ from: 13, to: 16, insert: 'tues' }], 'the plan for monday')
    expect(edits).toEqual([{ from: 17, to: 20, insert: 'tues' }])
  })
  test('and through every change since, whoever made it', () => {
    const note = new SharedDoc('one two three')
    const pane = new Pane(note)
    pane.type(0, 'zero ')
    note.arrived([{ from: 8, to: 8, insert: ' and a half' }])
    note.edit([{ from: 0, to: 4, insert: 'nil' }])
    const edits = note.carried([{ from: 8, to: 13, insert: 'THREE' }], 'one two three')
    expect(edits).toEqual([{ from: 23, to: 28, insert: 'THREE' }])
    expect(note.text.toString()).toBe('nil one and a half two three')
  })
  test('keep a keystroke made at the very place they change, before them', () => {
    const note = new SharedDoc('ab')
    const pane = new Pane(note)
    pane.type(1, 'X')
    const edits = note.carried([{ from: 1, to: 1, insert: 'Y' }], 'ab') ?? []
    note.edit(edits)
    expect(note.text.toString()).toBe('aXYb')
  })
  test('come back unchanged where nothing moved', () => {
    const note = new SharedDoc('same')
    expect(note.carried([{ from: 0, to: 4, insert: 'new' }], 'same')).toEqual([{ from: 0, to: 4, insert: 'new' }])
  })
  test('are refused for words the document never held, unless it may guess', () => {
    const note = new SharedDoc('the plan for monday!')
    expect(note.carried([{ from: 0, to: 3, insert: 'a' }], 'the plan for monday')).toBeNull()
    expect(note.carried([{ from: 0, to: 3, insert: 'a' }], 'the plan for monday', true)).toEqual([
      { from: 0, to: 3, insert: 'a' },
    ])
  })
  test('and forgotten when the document takes another note on', () => {
    const note = new SharedDoc('first note')
    note.edit([{ from: 0, to: 0, insert: '# ' }])
    note.takeOn('second note')
    expect(note.since('first note')).toBeNull()
    expect(note.since('second note')?.empty).toBe(true)
  })
  test('remembered for hundreds of keystrokes, and no further', () => {
    const note = new SharedDoc('')
    const pane = new Pane(note)
    for (let at = 0; at < 1000; at++) pane.type(at, 'x')
    expect(note.since('x'.repeat(700))?.length).toBe(700)
    expect(note.since('')).toBeNull()
  })
})
describe('an edit from outside, as a step of its own', () => {
  test('is one Ctrl+Z, apart from the typing either side of it', () => {
    const note = new SharedDoc('one')
    const pane = new Pane(note)
    pane.type(3, ' two')
    note.edit([{ from: 0, to: 0, insert: 'AGENT ' }], { userEvent: 'agent' })
    pane.type(13, ' three')
    const view = pane as unknown as EditorView
    fromInput('historyUndo')?.(view)
    expect(pane.text).toBe('AGENT one two')
    fromInput('historyUndo')?.(view)
    expect(pane.text).toBe('one two')
    fromInput('historyUndo')?.(view)
    expect(pane.text).toBe('one')
  })
  test('is heard with its marks, and so is the Ctrl+Z that takes it back', () => {
    const note = new SharedDoc('one')
    const pane = new Pane(note)
    const heard: string[] = []
    note.listen(({ by, marks }) => {
      heard.push(`${by}${marks.map((mark) => ` ${mark.id}:${String(mark.undone)}`).join('')}`)
    })
    note.edit([{ from: 3, to: 3, insert: '!' }], {
      userEvent: 'agent',
      marks: [{ id: 'a1', undone: false }],
    })
    const view = pane as unknown as EditorView
    fromInput('historyUndo')?.(view)
    fromInput('historyRedo')?.(view)
    expect(heard).toEqual(['outside a1:false', 'reader a1:true', 'reader a1:false'])
  })
  test('and stops being heard when asked', () => {
    const note = new SharedDoc('one')
    const heard: string[] = []
    const stop = note.listen(({ by }) => void heard.push(by))
    note.edit([{ from: 0, to: 0, insert: '>' }])
    stop()
    note.edit([{ from: 0, to: 0, insert: '>' }])
    expect(heard).toEqual(['outside'])
  })
})
describe('where the reader typed lately', () => {
  test('is where their keystrokes are now, carried through what came after', () => {
    const note = new SharedDoc('one two')
    const pane = new Pane(note)
    pane.type(7, '!')
    note.edit([{ from: 0, to: 0, insert: '>> ' }])
    expect(note.touchedWithin(2000)).toEqual([{ from: 10, to: 11 }])
    expect(note.readerAt).not.toBeNull()
  })
  test('and nothing once it is longer ago than asked', () => {
    const note = new SharedDoc('one')
    const pane = new Pane(note)
    pane.type(3, '!')
    expect(note.touchedWithin(2000, Date.now() + 5000)).toEqual([])
  })
  test('counts nothing somebody else wrote', () => {
    const note = new SharedDoc('one')
    note.edit([{ from: 0, to: 0, insert: '>' }])
    note.arrived([{ from: 0, to: 0, insert: '<' }])
    expect(note.touchedWithin(2000)).toEqual([])
    expect(note.readerAt).toBeNull()
  })
})
class Composing extends Pane {
  composing = false
}
describe('words from the room while somebody composes (#544)', () => {
  function roomOf(note: SharedDoc, words: string) {
    let held = Text.of(words.split('\n'))
    note.onLocal = (changes) => {
      held = changes.apply(held)
    }
    return {
      get words() {
        return held.toString()
      },
      elsewhere(at: number, insert: string) {
        held = held.replace(at, at, Text.of([insert]))
        note.arrived([{ from: at, to: at, insert }])
      },
    }
  }
  test('wait until the composition is over, and then nobody holds a half-composed word', () => {
    const note = new SharedDoc('hello world')
    const pane = new Composing(note, 11)
    const room = roomOf(note, 'hello world')
    pane.composing = true
    pane.type(11, 'にほ')
    room.elsewhere(11, 'ZZ')
    expect(pane.text).toBe('hello worldにほ')
    pane.edit({ from: 11, to: 13, insert: '日本' }, 13)
    pane.composing = false
    note.settle()
    expect(room.words).toBe('hello worldZZ日本')
    expect(note.text.toString()).toBe(room.words)
    expect(pane.text).toBe(room.words)
  })
  test('arrive at once where nobody is composing', () => {
    const note = new SharedDoc('hello world')
    const pane = new Composing(note, 0)
    const room = roomOf(note, 'hello world')
    room.elsewhere(5, ',')
    expect(pane.text).toBe('hello, world')
    expect(note.text.toString()).toBe(room.words)
  })
  test('are let go of when the note takes on another note while they wait', () => {
    const note = new SharedDoc('hello world')
    const pane = new Composing(note, 11)
    pane.composing = true
    pane.type(11, 'に')
    note.arrived([{ from: 0, to: 0, insert: 'a long word from the room ' }])
    note.takeOn('hi')
    pane.composing = false
    expect(() => {
      note.settle()
    }).not.toThrow()
    expect(note.text.toString()).toBe('hi')
    expect(pane.text).toBe('hi')
  })
  test('wait inside the word too, and land where the room has them', () => {
    const note = new SharedDoc('hello world')
    const pane = new Composing(note, 8)
    const room = roomOf(note, 'hello world')
    pane.composing = true
    pane.type(8, 'に')
    room.elsewhere(7, 'Q')
    pane.edit({ from: 8, to: 9, insert: '日' }, 9)
    pane.composing = false
    note.settle()
    expect(room.words).toBe('hello wQo日rld')
    expect(pane.text).toBe(room.words)
  })
})
describe('what the room held back and what came from outside (#2176)', () => {
  test('a note taken on afresh forgets what the room held back for a composition', () => {
    const note = new SharedDoc('hello world')
    const pane = new Composing(note, 0)
    pane.composing = true
    note.arrived([{ from: 0, to: 0, insert: 'room ' }])
    note.takeOn('a much longer note than the one before')
    pane.composing = false
    expect(() => note.settle()).not.toThrow()
    expect(note.text.toString()).toBe('a much longer note than the one before')
    expect(pane.text).toBe('a much longer note than the one before')
  })
  test('a change from outside beside the caret is its own undo step', () => {
    const note = new SharedDoc('abc')
    const pane = new Pane(note, 3)
    pane.edit({ from: 3, insert: 'x' }, 4)
    note.edit([{ from: 4, to: 4, insert: 'Y' }])
    note.undo(pane)
    expect(note.text.toString()).toBe('abcx')
  })
  test('and so are words replaced from outside', () => {
    const note = new SharedDoc('abc')
    const pane = new Pane(note, 3)
    pane.edit({ from: 3, insert: 'x' }, 4)
    note.replace('abcxY')
    note.undo(pane)
    expect(note.text.toString()).toBe('abcx')
  })
})
describe('half of one character', () => {
  const grin = '\u{1f600}'
  test('never gets into a pane or the document, and the caret lands after what was typed', () => {
    const note = new SharedDoc(`a${grin}b`)
    const pane = new Pane(note)
    const other = new Pane(note)
    pane.edit({ from: 2, insert: 'x' }, 3)
    expect(pane.text).toBe(`a${grin}xb`)
    expect(pane.caret).toBe(4)
    expect(other.text).toBe(`a${grin}xb`)
    expect(note.text.toString()).toBe(`a${grin}xb`)
  })
  test('goes with the half that was deleted, and undo puts the character back', () => {
    const note = new SharedDoc(`a${grin}b`)
    note.edit([{ from: 2, to: 3, insert: '' }])
    expect(note.text.toString()).toBe('ab')
    note.undo(new Pane(note))
    expect(note.text.toString()).toBe(`a${grin}b`)
  })
  test('is left alone where the change leaves a whole character', () => {
    const note = new SharedDoc(`a${grin}b`)
    note.edit([{ from: 2, to: 3, insert: '\u{1f601}'.slice(1) }])
    expect(note.text.toString()).toBe('a\u{1f601}b')
  })
  test('reads the room’s words, held ones and all, while somebody composes', () => {
    const note = new SharedDoc('ab')
    const pane = new Composing(note)
    pane.composing = true
    note.arrived([{ from: 0, to: 0, insert: 'room ' }])
    expect(note.text.toString()).toBe('ab')
    expect(note.roomWords.toString()).toBe('room ab')
    pane.composing = false
    note.settle()
    expect(note.roomWords.toString()).toBe('room ab')
  })
  test('never goes in as what was written, at either end or in the middle', () => {
    const note = new SharedDoc('ab')
    note.edit([{ from: 0, to: 0, insert: '\uD83D' }])
    expect(note.text.toString()).toBe('ab')
    note.edit([{ from: 2, to: 2, insert: '\uDE00' }])
    expect(note.text.toString()).toBe('ab')
    note.edit([{ from: 1, to: 1, insert: 'x\uDE00y\uD83Dz' }])
    expect(note.text.toString()).toBe('axyzb')
    note.edit([{ from: 0, to: 0, insert: grin }])
    expect(note.text.toString()).toBe(`${grin}axyzb`)
  })
  test('is left where it was by a change that did not part it from anything', () => {
    const trailing = new SharedDoc('a\uDE00b')
    trailing.edit([{ from: 1, to: 1, insert: 'x' }])
    expect(trailing.text.toString()).toBe('ax\uDE00b')
    const leading = new SharedDoc('a\uD83Db')
    leading.edit([{ from: 2, to: 2, insert: 'x' }])
    expect(leading.text.toString()).toBe('a\uD83Dxb')
  })
  test('comes into a pane joining the document just as the document holds it', () => {
    const note = new SharedDoc('a\uD83Db')
    const late = new Pane(new SharedDoc('other'))
    note.join(late)
    expect(late.text).toBe('a\uD83Db')
  })
  test('does not stand in the way of what arrives from a room', () => {
    const note = new SharedDoc('ab')
    note.arrived([{ from: 1, to: 1, insert: grin }])
    expect(note.text.toString()).toBe(`a${grin}b`)
  })
})
describe('the steps undo takes back in a document', () => {
  test('keep a paste apart from the typing right before it', () => {
    const note = new SharedDoc('one')
    const pane = new Pane(note, 3)
    pane.type(3, '!')
    pane.edit({ from: 4, insert: ' pasted words' }, 17, 'input.paste')
    expect(note.undo(pane)).toBe(true)
    expect(note.text.toString()).toBe('one!')
    expect(note.undo(pane)).toBe(true)
    expect(note.text.toString()).toBe('one')
  })
  test('keep words deleted after selecting them apart from the typing before', () => {
    const note = new SharedDoc('one')
    const pane = new Pane(note, 3)
    pane.type(3, ' two')
    pane.select(0, 7)
    pane.edit({ from: 0, to: 7 }, 0, 'delete.selection')
    expect(note.undo(pane)).toBe(true)
    expect(note.text.toString()).toBe('one two')
    expect(note.undo(pane)).toBe(true)
    expect(note.text.toString()).toBe('one')
  })
  test('still take back a run of typing at once', () => {
    const note = new SharedDoc('')
    const pane = new Pane(note)
    for (const [at, letter] of ['w', 'o', 'r', 'd', 's'].entries()) pane.type(at, letter)
    expect(note.undo(pane)).toBe(true)
    expect(note.text.toString()).toBe('')
  })
})
describe('a write asked for before the note in the tab was replaced', () => {
  test('is not written into the note that took its place', () => {
    const note = new SharedDoc('![A cat](cat.png)')
    const pane = new Pane(note)
    const land = later(pane)
    note.takeOn('![A cat](cat.png) in another note')
    expect(() => land(() => ({ changes: { from: 2, to: 7, insert: 'A dog' } }))).toThrow()
    expect(note.text.toString()).toBe('![A cat](cat.png) in another note')
    expect(pane.text).toBe('![A cat](cat.png) in another note')
  })
  test('does not take a later write with it, where both waited for a composition', () => {
    const note = new SharedDoc('one')
    const pane = new Composing(note, 0)
    pane.composing = true
    later(pane)(() => ({ changes: { from: 0, insert: 'stale' } }))
    note.takeOn('two')
    later(pane)(() => ({ changes: { from: 0, insert: 'one, ' } }))
    pane.composing = false
    expect(() => note.settle()).toThrow()
    expect(pane.text).toBe('one, two')
  })
})
