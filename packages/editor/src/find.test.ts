// @vitest-environment jsdom
import { EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { beforeAll, describe, expect, test } from 'vitest'
import { noteState, noteView, shown, typed } from '../test/notes'
import { keptViews } from '../test/views'
import { createEditor } from './editor'
import {
  type FindAsk,
  findExtensions,
  findFirst,
  findNext,
  findReady,
  type FindSpec,
  findTally,
  gotoLine,
  loadFind,
  NO_FIND,
  NO_TALLY,
  openFind,
  replaceEverywhere,
  replaceHere,
  selectEveryMatch,
  selectNextOccurrence,
  selectSelectionMatches,
  setFind,
  termAt,
} from './find'
import { foldHeadings, foldLines } from './fold'
import { ordenBindings, standardBindings } from './keymap'
import { SharedDoc } from './shared'

const open = keptViews()
const NOTE = 'the wind came up, and the Wind dropped. a windmill turned. wind.'
async function looking(marked: string, spec: Partial<FindSpec>, readOnly = false): Promise<EditorView> {
  const view = noteView(marked, { readOnly })
  await setFind(view, { ...NO_FIND, ...spec })
  return view
}
const key = (id: string) => [...ordenBindings, ...standardBindings].find((one) => one.id === id)
const picked = ({ state }: EditorView) => state.selection.ranges.map(({ from, to }) => state.sliceDoc(from, to))
describe('before the engine is here', () => {
  test('its keys ask for the bar, or spend the press', () => {
    const asked: FindAsk[] = []
    const view = new EditorView({
      doc: 'see a.b(c) and axbc',
      selection: { anchor: 4, head: 10 },
      extensions: findExtensions((ask) => asked.push(ask)),
    })
    expect(findTally(view.state)).toEqual(NO_TALLY)
    for (const id of ['edit.find', 'edit.find-next', 'edit.goto-line']) expect(key(id)?.run(view), id).toBe(true)
    expect(asked).toEqual(Array(2).fill({ replace: false, seed: 'a.b(c)', pattern: 'a\\.b\\(c\\)' }))
    view.destroy()
  })
})
describe('with the engine here', () => {
  beforeAll(loadFind)
  test.each<[string, Partial<FindSpec>, number, number]>([
    [NOTE, { query: '' }, 0, -1],
    [NOTE, { query: 'wind' }, 4, -1],
    [NOTE.replace('windmill', '«wind»mill'), { query: 'wind' }, 4, 2],
    [NOTE, { query: 'wind', caseSensitive: true }, 3, -1],
    [NOTE, { query: 'wind', wholeWord: true }, 3, -1],
    [NOTE, { query: 'w[a-z]+d', regexp: true }, 4, -1],
    [NOTE, { query: 'w(ind', regexp: true }, 0, -1],
    ["I «don’t» know, don't ask", { query: "don't" }, 2, 0],
    ["I «don’t» know, don't ask", { query: 'don’t', caseSensitive: true }, 1, 0],
    ['a '.repeat(500), { query: 'a' }, 300, -1],
  ])('in %j, %j is found %i times, the one picked being %i', async (marked, spec, count, current) => {
    const { state } = await looking(marked, spec)
    expect(findTally(state)).toEqual({ count, current, capped: count === 300 })
  })
  test('typing picks the first match from where the find began, and gives the caret back without one', async () => {
    const view = noteView('wind, ‸ a wing, a wind and a windmill')
    const at: number[] = []
    for (const query of ['w', 'win', 'wind', 'windm', 'wind', 'win', 'windy', '']) {
      await setFind(view, { ...NO_FIND, query })
      findFirst(view)
      at.push(view.state.selection.main.from)
    }
    expect(at).toEqual([9, 9, 17, 28, 17, 9, 6, 6])
    view.dispatch({ changes: { from: 0, insert: 'a ' } })
    findFirst(view)
    expect(view.state.selection.main.head).toBe(8)
  })
  test.each([
    ['say «"\\n"» then a\nnew line', '"\\n"', '"\\n"'],
    ['«C:\\\\Users» or C:\\Users', 'C:\\\\Users', 'C:\\\\Users'],
    ['$\\nabla$ of «\\theta»', '\\theta', '\\theta'],
    ['«a.b(c)» and axbc', 'a.b(c)', 'a.b(c)'],
    ['«one\ntwo», one two', 'one\ntwo', ''],
    ['the« wind »came', 'wind', 'wind'],
  ])('the bar opens on the words picked in %j as they are and finds just them', async (marked, words, typed) => {
    expect(termAt(noteState(marked))).toBe(typed)
    for (const regexp of typed ? [false, true] : [true]) {
      const view = await looking(marked, { query: termAt(noteState(marked), regexp), regexp })
      expect(selectEveryMatch(view)).toBe(true)
      expect(picked(view)).toEqual([words])
    }
  })
  test('the bar opens empty on a caret, or on half the note', () => {
    for (const marked of ['the ‸wind', `«${'x'.repeat(200)}»`]) expect(termAt(noteState(marked))).toBe('')
  })
  test.each<[string, Partial<FindSpec>, string]>([
    ['one\ntwo', { query: 'one\\ntwo', regexp: true, replace: 'x' }, 'x'],
    ['$\\nabla$', { query: '\\nabla', replace: '\\theta' }, '$\\theta$'],
    ['the wind', { query: 'wind', replace: 'C:\\new\\table' }, 'the C:\\new\\table'],
    ['the wind', { query: 'wind', replace: 'a\\\\b' }, 'the a\\\\b'],
    ['the wind', { query: 'w(i)nd', regexp: true, replace: '$1\\n' }, 'the i\n'],
    ['10px and 20 wide', { query: '(\\d+)(px)?', regexp: true, replace: '[$1$2]' }, '[10px] and [20] wide'],
    ['Anna Smith', { query: '(Mr\\. )?(\\w+) Smith', regexp: true, replace: '$1$2 Jones' }, 'Anna Jones'],
  ])('in %j, %j writes %j, all at once or one by one', async (marked, spec, wanted) => {
    const all = await looking(`‸${marked}`, spec)
    expect(replaceEverywhere(all)).toBe(true)
    expect(all.state.doc.toString()).toBe(wanted)
    const one = await looking(`‸${marked}`, spec)
    for (let left = findTally(one.state).count; left >= 0; left--) {
      replaceHere(one)
      await findReady(one)
    }
    expect(one.state.doc.toString()).toBe(wanted)
  })
  test('Replace all that waited writes nothing into the note that took the place of its own', async () => {
    const note = new SharedDoc('aab aab')
    const view = createEditor({ parent: document.body, shared: note })
    open.push(view)
    await setFind(view, { ...NO_FIND, query: 'a+b', replace: 'x', regexp: true })
    view.dispatch({ changes: { from: 0, insert: 'k' } })
    expect(replaceEverywhere(view)).toBe(true)
    expect(note.text.toString()).toBe('kaab aab')
    const other = new SharedDoc('another aab')
    other.join(view)
    await findReady(view)
    await new Promise((settle) => setTimeout(settle, 0))
    expect(other.text.toString()).toBe('another aab')
  })
  test('nothing asked for is nothing to select', async () => {
    expect(selectEveryMatch(await looking(NOTE, { query: '' }))).toBe(false)
  })
  test.each([
    ['‸Fruit list\n\n| name | price |\n| --- | --- |\n| apple | 3 |\n\nend', 'apple', 'table'],
    ['‸Our setup\n\n![architecture sketch](sketch.png)\n\nend', 'architecture', 'img:not(.cm-widgetBuffer)'],
  ])('in %j read-only, the next %j is shown as written', async (marked, query, drawn) => {
    const view = await looking(marked, { query }, true)
    expect(view.contentDOM.querySelector(drawn)).not.toBeNull()
    expect(findNext(view)).toBe(true)
    expect(picked(view)).toEqual([query])
    expect(view.contentDOM.querySelector(drawn)).toBeNull()
  })
  const FOLDED = '# Intro\n\n«target» first\n\n# Plan\n\nsome words then target\n\n# Next\n\nend'
  test.each([
    ['the next match', findNext, 1],
    ['the next occurrence', selectNextOccurrence, 2],
    ['every occurrence', selectSelectionMatches, 2],
    ['every match', selectEveryMatch, 2],
  ])('%s opens the fold it lands in', async (_name, command, count) => {
    const view = await looking(FOLDED, { query: 'target' })
    const { selection } = view.state
    foldHeadings(view)
    view.dispatch({ selection })
    expect(foldLines(view.state)).toContainEqual([5, 7])
    expect(command(view)).toBe(true)
    expect(picked(view)).toEqual(Array(count).fill('target'))
    expect(foldLines(view.state)).not.toContainEqual([5, 7])
  })
  test.each([
    ['‸# Plan\n\n- first\n- second\n', '# Plan\n\n- first\n- x‸second\n'],
    ['‸# Plan\n\n- [ ] first\n- [ ] second\n', '# Plan\n\n- [ ] first\n- [ ] x‸second\n'],
  ])('going to line 4 of %j types into its words', async (marked, wanted) => {
    const view = noteView(marked)
    gotoLine(view)
    const field = view.dom.querySelector<HTMLInputElement>('.cm-goto-line input[type=text]')!
    field.value = '4'
    field.form!.requestSubmit()
    await expect.poll(() => view.state.selection.main.head).toBeGreaterThan(0)
    typed(view, 'x')
    expect(shown(view.state)).toBe(wanted)
  })
  test('opening the bar again is no edit', async () => {
    const view = await looking(NOTE, { query: 'wind' })
    expect([openFind(view), openFind(view), view.state.doc.toString()]).toEqual([true, true, NOTE])
  })
})
