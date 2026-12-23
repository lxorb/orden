// @vitest-environment jsdom
import { foldable, foldedRanges, foldEffect } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteView, shown } from '../../test/notes'
import { definitionOf, definitionWords, followFootnote, footnoteAt } from './footnotes'

const NOTE = 'First[^a] and again[^a], then[^2].\n\n[^a]: What a says.\n[^2]: **Bold** words.\n'
function press(view: EditorView, at: number) {
  const number = view.dom.querySelectorAll('.orden-footnote-number')[at]
  number?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true, button: 0 }))
}
describe('a footnote', () => {
  test.each([false, true])(
    'is followed by a press on its number and back to the mark it left, read-only %s',
    (readOnly) => {
      const view = noteView(`${NOTE}‸`, { readOnly })
      expect([...view.dom.querySelectorAll('.orden-footnote-number')].map((one) => one.textContent)).toEqual([
        ...['a', 'a', '2'],
        ...['a', '2'],
      ])
      press(view, 1)
      expect(shown(view.state)).toBe(NOTE.replace('What', '‸What'))
      const definition = footnoteAt(view.state, NOTE.indexOf('[^a]:') + 2)
      expect(definition && followFootnote(view, definition)).toBe(true)
      expect(shown(view.state)).toBe(NOTE.replace('again[^a]', 'again[^a]‸'))
    },
  )
  test('goes back to its first mark when the reader did not come from one', () => {
    const view = noteView(`${NOTE}‸`)
    press(view, 4)
    expect(shown(view.state)).toBe(NOTE.replace('[^2]', '[^2]‸'))
  })
  test('leaves a press alone where the caret already shows the mark as written', () => {
    const view = noteView(NOTE.replace('[^2]', '[‸^2]'))
    press(view, 2)
    expect(shown(view.state)).not.toContain('‸**Bold**')
  })
  test('goes nowhere when the note never defined it', () => {
    const { state, ...view } = { state: noteView('Words[^gone].\n').state, dispatch: () => undefined }
    const mark = footnoteAt(state, 7)
    expect(mark && followFootnote({ ...view, state } as unknown as EditorView, mark)).toBe(false)
  })
  test.each([
    [NOTE, 'a', 'What a says.'],
    ['See [^Note].\n\n[^note]: The words.\n', 'Note', 'The words.'],
    ['This claim needs a source.[^1]\n[^1]: Smith, 2020.\n\nend\n', '1', 'Smith, 2020.'],
    [NOTE, 'missing', null],
  ])('in %j says of %s: %j', (note, label, words) => {
    const { state } = noteView(note)
    const definition = definitionOf(state, label)
    expect(definition && definitionWords(state, definition)).toBe(words)
  })
  test('opens the fold its mark sits in on the way back', () => {
    const doc = '## Intro\n\nSome claim.[^1]\n\n## Notes\n\n[^1]: The source.'
    const view = noteView(`${doc}‸`)
    const section = foldable(view.state, 0, '## Intro'.length)
    if (section) view.dispatch({ effects: foldEffect.of(section) })
    expect(foldedRanges(view.state).size).toBe(1)
    const definition = footnoteAt(view.state, doc.lastIndexOf('[^1]') + 2)
    expect(definition && followFootnote(view, definition)).toBe(true)
    expect(shown(view.state)).toBe(doc.replace('[^1]', '[^1]‸'))
    expect(foldedRanges(view.state).size).toBe(0)
  })
})
