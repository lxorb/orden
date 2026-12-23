// @vitest-environment jsdom
import { cursorLineBoundaryBackward, deleteLineBoundaryBackward } from '@codemirror/commands'
import type { EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteState, noteView, press, shown } from '../../test/notes'
import { setModes } from '../modes'

const PARK = '\n\nx‸'
function clicked(marked: string, from = marked.replace('‸', '') + PARK): string {
  const anchor = marked.indexOf('‸')
  const view = noteView(from)
  view.dispatch({ selection: { anchor }, userEvent: 'select.pointer' })
  return shown(view.state)
}
function home(view: EditorView): string {
  cursorLineBoundaryBackward(view)
  return shown(view.state)
}
describe('Home stops where the words start, after the hidden mark', () => {
  test.each([
    ['intro\n\n- first item‸\n- second\n\nend', 'intro\n\n- ‸first item\n- second\n\nend'],
    ['intro\n- first\n- ‸second item\n\nend', 'intro\n- first\n- ‸second item\n\nend'],
    ['intro\n\n- [ ] buy milk‸\n\nend', 'intro\n\n- [ ] ‸buy milk\n\nend'],
    ['intro\n\n1. [ ] buy milk‸\n2. [ ] eggs\n\nend', 'intro\n\n1. [ ] ‸buy milk\n2. [ ] eggs\n\nend'],
  ])('%j', (marked, wanted) => {
    expect(home(noteView(marked))).toBe(wanted)
  })
  test.each([
    ['intro\n\n## Plan for today‸\n\nend', 'intro\n\n## ‸Plan for today\n\nend'],
    ['intro\n## ‸Plan\n\nend', 'intro\n## ‸Plan\n\nend'],
    ['intro\n\n> quoted words‸\n\nend', 'intro\n\n> ‸quoted words\n\nend'],
  ])('%j with quiet marks', (marked, wanted) => {
    const view = noteView(marked)
    setModes(view, { quietMarks: true })
    expect(home(view)).toBe(wanted)
  })
})
describe('deleting to the start of the line keeps the hidden mark', () => {
  test.each([
    ['- milk\n- eggs and bread‸\n- tea\n\nend', '- milk\n- ‸\n- tea\n\nend'],
    ['intro\n\n- [ ] buy milk‸\n\nend', 'intro\n\n- [ ] ‸\n\nend'],
  ])('%j', (marked, wanted) => {
    const view = noteView(marked)
    deleteLineBoundaryBackward(view)
    expect(shown(view.state)).toBe(wanted)
  })
})
test('ArrowLeft from the words of an item goes to the line above, not before the hidden bullet', () => {
  const view = noteView('intro\n- first item\n- ‸second item')
  press(view, 'ArrowLeft')
  expect(shown(view.state)).toBe('intro\n- first item‸\n- second item')
})
describe('a click beside marks that are hidden lands outside them', () => {
  test.each([
    ['a `code‸` b', 'a `code`‸ b'],
    ['a `‸code` b', 'a ‸`code` b'],
    ['a `co‸de` b', 'a `co‸de` b'],
    ['a `code`‸ b', 'a `code`‸ b'],
    ['a ‸`code` b', 'a ‸`code` b'],
    ['**bold‸** x', '**bold**‸ x'],
    ['**‸bold** x', '‸**bold** x'],
    ['**bold `code‸`** x', '**bold `code`**‸ x'],
    ['**bold `‸code`** x', '**bold ‸`code`** x'],
    ['**a‸**`b`', '**a**‸`b`'],
    ['**a**`‸b`', '**a**‸`b`'],
    ['_i‸_ x', '_i_‸ x'],
    ['~~s‸~~ x', '~~s~~‸ x'],
    ['==h‸== x', '==h==‸ x'],
    ['see [docs‸](https://x.dev) now', 'see [docs](https://x.dev)‸ now'],
    ['see [‸docs](https://x.dev) now', 'see ‸[docs](https://x.dev) now'],
    ['see [docs‸](https://x.dev "t") now', 'see [docs](https://x.dev "t")‸ now'],
    ['see [[Note‸]] now', 'see [[Note]]‸ now'],
    ['see [[‸Note]] now', 'see ‸[[Note]] now'],
    ['see [[Note|the plan‸]] now', 'see [[Note|the plan]]‸ now'],
    ['text[^1‸] more', 'text[^1]‸ more'],
    ['intro\n\n- first item\n‸- second item\n\nend', 'intro\n\n- first item\n- ‸second item\n\nend'],
    ['‸![](pic.png)', '‸![](pic.png)'],
    ['![](pic.png)‸', '![](pic.png)‸'],
    ['as said [‸sic] and in [1] too', 'as said [‸sic] and in [1] too'],
    ['as said [sic] and in [1‸] too', 'as said [sic] and in [1‸] too'],
    ['wow ![‸not a picture] ok', 'wow ![‸not a picture] ok'],
    ['mass ‸$E$ here', 'mass ‸$E$ here'],
    ['mass $E$‸ here', 'mass $E$‸ here'],
    ['Term\n:‸ a meaning', 'Term\n:‸ a meaning'],
    ['# ‸Title', '# ‸Title'],
    ['> ‸quoted', '> ‸quoted'],
  ])('%j', (marked, wanted) => {
    expect(clicked(marked)).toBe(wanted + PARK.replace('‸', ''))
  })
  test('but stays where the caret already shows the marks', () => {
    expect(clicked('a `code‸` b', 'a `c‸ode` b')).toBe('a `code‸` b')
    expect(clicked('a `‸code` b', 'a `c‸ode` b')).toBe('a `‸code` b')
  })
  test('and neither a key nor a dragged selection is moved', () => {
    const state = noteState(`a \`code\` b${PARK}`)
    expect(state.update({ selection: { anchor: 7 } }).state.selection.main.head).toBe(7)
    const dragged = state.update({ selection: { anchor: 3, head: 7 }, userEvent: 'select.pointer' }).state
    expect(dragged.selection.main).toMatchObject({ from: 3, to: 7 })
  })
})
test('a caret put into the hidden box of a task leans on its words, so it is drawn on the first letter', () => {
  const doc = 'today:\n- [x] numcs\n- a bullet\n\nend'
  const view = noteView(`${doc}‸`)
  view.dispatch({ selection: { anchor: doc.indexOf('[x]') }, userEvent: 'select' })
  expect(view.state.selection.main).toMatchObject({ head: doc.indexOf('numcs'), assoc: 1 })
  view.dispatch({ selection: { anchor: doc.indexOf('a bullet') }, userEvent: 'select' })
  expect(view.state.selection.main.assoc).toBe(0)
})
