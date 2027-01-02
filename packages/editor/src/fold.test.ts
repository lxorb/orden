// @vitest-environment jsdom
import type { EditorState, StateCommand } from '@codemirror/state'
import { Direction, type EditorView } from '@codemirror/view'
import '@orden/markdown/eager'
import { edits } from '@orden/rooms/diff'
import { describe, expect, test, vi } from 'vitest'
import { GROWS_AT_MOST, measuredGrowth, spent } from '../../../scripts/growth'
import { type FoldLines, foldLines, noteState, noteView, press, shown, typed } from '../test/notes'
import { parsed } from '../test/parsed'
import { foldHeadings, foldLess, foldMore, toggleFold, unfoldEverything, withFolds } from './fold'
import { moveLineOver } from './list-keys'
import { undoEdit } from './shared'

const CHAPTER = '# One\n\nfirst\n\n## Under one\n\nnested\n\n# Two\n\nsecond\n'
const INDENTED = '# Notes\n\nPlain.\n\n  an indented block\n  a second line\n  a third\n\nAfter.\n'
const at = (note: string, words: string) => note.replace(words, `‸${words}`)
function ran(command: StateCommand, state: EditorState): EditorState | null {
  let next = state
  return command({ state, dispatch: (transaction) => (next = transaction.state) }) ? next : null
}
function pressed(command: StateCommand, from: EditorState): { seen: FoldLines[][]; last: EditorState } {
  const seen: FoldLines[][] = []
  let last = from
  for (let next = ran(command, last); next && seen.length < 9; next = ran(command, last)) {
    last = next
    seen.push(foldLines(last))
  }
  return { seen, last }
}
describe('folding what the caret is in', () => {
  test.each<[string, FoldLines, string]>([
    [at(CHAPTER, 'One'), [1, 7], at(CHAPTER, 'One')],
    [at(CHAPTER, 'sted'), [5, 7], CHAPTER.replace('Under one', 'Under one‸')],
    ['- ‸one\n  - deeper\n  - deeper still\n- two\n', [1, 3], '- ‸one\n  - deeper\n  - deeper still\n- two\n'],
    [at(INDENTED, 'an indented'), [5, 7], at(INDENTED, 'an indented')],
    [at(INDENTED, 'a third'), [5, 7], INDENTED.replace('indented block', 'indented block‸')],
    ['# Notes\n\n\t‸code one\n\tcode two\n\nAfter.\n', [3, 4], '# Notes\n\n\t‸code one\n\tcode two\n\nAfter.\n'],
  ])('%j folds %j, the caret in sight, and opens again', (marked, lines, caret) => {
    const folded = ran(toggleFold, noteState(marked))
    expect(folded && foldLines(folded)).toEqual([lines])
    expect(folded && shown(folded)).toBe(caret)
    const opened = folded && ran(toggleFold, folded)
    expect(opened && foldLines(opened)).toEqual([])
  })
  test('a line with nothing under it has nothing to fold', () => {
    expect(ran(toggleFold, noteState('just a‸ paragraph\n'))).toBe(null)
  })
})
describe('folding a whole note', () => {
  test.each<[string, FoldLines[], string]>([
    [
      `‸${CHAPTER}`,
      [
        [1, 7],
        [9, 11],
      ],
      `‸${CHAPTER}`,
    ],
    [
      at(CHAPTER, 'cond'),
      [
        [1, 7],
        [9, 11],
      ],
      CHAPTER.replace('# Two', '# Two‸'),
    ],
    ['‸# One\n\n- item\n  - deeper\n\n> [!note]\n> something\n', [[1, 7]], ''],
    [`‸${INDENTED}`, [[1, 9]], ''],
  ])('%j folds its top headings alone and opens again', (marked, lines, caret) => {
    const folded = ran(foldHeadings, noteState(marked))
    expect(folded && foldLines(folded)).toEqual(lines)
    if (caret) expect(folded && shown(folded)).toBe(caret)
    const opened = folded && ran(unfoldEverything, folded)
    expect(opened && foldLines(opened)).toEqual([])
  })
  test.each<[string, FoldLines[][]]>([
    [
      `‸${CHAPTER}`,
      [
        [[5, 7]],
        [
          [1, 7],
          [5, 7],
          [9, 11],
        ],
      ],
    ],
    [
      '‸# One\n\n### Deep\n\nwords\n',
      [
        [[3, 5]],
        [
          [1, 5],
          [3, 5],
        ],
      ],
    ],
    [
      '‸# One\n\n- item\n  - child\n\nafter\n',
      [
        [[3, 4]],
        [
          [1, 6],
          [3, 4],
        ],
      ],
    ],
    [
      `‸${INDENTED}`,
      [
        [[5, 7]],
        [
          [1, 9],
          [5, 7],
        ],
      ],
    ],
    ['‸a paragraph\n\nand another\n', []],
  ])('%j folds a level a press, and opens one a press the way back', (marked, levels) => {
    const { seen, last } = pressed(foldMore, noteState(marked))
    expect(seen).toEqual(levels)
    expect(pressed(foldLess, last).seen).toEqual(levels.length ? [...levels.slice(0, -1).reverse(), []] : [])
  })
  test('says no where there is nothing to do', () => {
    expect(ran(foldHeadings, noteState('a\n\nb\n'))).toBe(null)
    for (const command of [unfoldEverything, foldLess]) expect(ran(command, noteState(CHAPTER))).toBe(null)
  })
  test('takes time that grows with the headings, one level more or less', () => {
    const note = (count: number) =>
      Array.from({ length: count }, (_, index) => `${'#'.repeat((index % 3) + 1)} H${index}\n\ntext\n`).join('\n')
    const step = (count: number) => {
      const folded = ran(foldMore, noteState(note(count)))!
      return spent(() => ran(foldLess, ran(foldMore, folded)!))
    }
    expect(measuredGrowth(step, 1_500)).toBeLessThan(GROWS_AT_MOST)
  }, 60_000)
})
describe('folds kept with a note', () => {
  const SHUT = '# One\n\n> [!warning]- Mind the gap\n> Between the two.\n> And below it.\n\nAfter.\n'
  test.each<[string, FoldLines[], FoldLines[]]>([
    [
      CHAPTER,
      [
        [9, 11],
        [5, 7],
        [1, 7],
      ],
      [
        [1, 7],
        [5, 7],
        [9, 11],
      ],
    ],
    [INDENTED, [[5, 7]], [[5, 7]]],
    ['# One\n\nfirst\n', [[40, 41]], []],
    [
      CHAPTER,
      [
        [0, 3],
        [4, 4],
        [6, 2],
      ],
      [],
    ],
    [at(CHAPTER, 'first'), [[1, 7]], []],
    [SHUT, [], [[3, 5]]],
    [
      SHUT,
      [[1, 6]],
      [
        [1, 7],
        [3, 5],
      ],
    ],
    [SHUT.replace(']-', ']+'), [], []],
    [SHUT.replace(']-', ']'), [], []],
    [at(SHUT, 'Between'), [], []],
    ['A sentence with [!note]- in it.\n\nMore.\n', [], []],
  ])('%j kept with %j opens with %j', (marked, kept, wanted) => {
    expect(
      foldLines(
        withFolds(
          noteState(marked),
          kept.map(([head]) => head - 1),
        ),
      ),
    ).toEqual(wanted)
  })
  test('a callout written shut opens folded, however far down the note it is', () => {
    const lead = `${'Some words about the plan for the week. '.repeat(8)}\n\n`.repeat(20)
    expect(foldLines(noteView(`${lead}${SHUT}`).state)).toHaveLength(1)
  })
})
describe('a fold is the place of its first line', () => {
  const NOTE = 'lead\n\n# A\n\none\n\ntwo\n\n# B\n\nlast'
  const TWO = `${NOTE}\n\n# C\n\nend`
  test.each<[string, string, [old: string, now: string], FoldLines[]]>([
    ['a line above', NOTE, ['lead', 'more\n\nlead'], [[5, 9]]],
    ['a line right before it', NOTE, ['# A', 'more\n\n# A'], [[5, 9]]],
    ['a word inside', NOTE, ['one', 'other'], [[3, 7]]],
    ['a line at its end', NOTE, ['two\n', 'two\n\nthree\n'], [[3, 9]]],
    ['another name', NOTE, ['A', 'Another'], [[3, 7]]],
    ['its first line gone', NOTE, ['# A\n\n', ''], []],
    ['its first line no heading any more', NOTE, ['# A', 'A'], []],
    ['nothing left under it', NOTE, ['one\n\ntwo\n\n', ''], []],
    ['the next heading gone', TWO, ['# B\n\n', ''], [[3, 9]]],
    ['the next heading one level down', TWO, ['# B', '## B'], [[3, 11]]],
  ])('%s, from outside', (_name, note, [old, now], folds) => {
    const state = withFolds(noteState(`‸${note}`), [2])
    const changes = edits(note, note.replace(old, now))
    expect(foldLines(parsed(state.update({ changes }).state))).toEqual(folds)
  })
  test('opens when the words the caret is in come under it', () => {
    const state = withFolds(noteState(NOTE.replace('last', 'la‸st')), [2])
    expect(foldLines(state)).toEqual([[3, 7]])
    const from = NOTE.indexOf('# B')
    expect(foldLines(parsed(state.update({ changes: { from, to: from + 5 } }).state))).toEqual([])
  })
})
describe('a folded block', () => {
  const foldedAt = (marked: string): EditorView => {
    const view = noteView(marked)
    toggleFold(view)
    return view
  }
  test.each([
    ['intro\n\n> [!tip] Read‸ me\n> hidden words\n> more words\n\nafter', '.orden-callout-label'],
    ['intro\n\n- call the shop‸ [by:: Ann]\n  - ask about hours\n\nafter', '.orden-comment-chips'],
    ['intro\n\n```js‸\nconst a = 1\nconst b = 2\n```\n\nafter', '.orden-fence-header'],
  ])('%j draws %s once', async (marked, drawn) => {
    const view = foldedAt(marked)
    view.dispatch({ selection: { anchor: view.state.doc.length } })
    await expect.poll(() => view.contentDOM.querySelectorAll(drawn).length).toBe(1)
    expect(view.dom.querySelectorAll('.orden-folded')).toHaveLength(1)
  })
  test.each<[string, string, string, FoldLines[]]>([
    ['# Plan‸\nhidden\n\n# Later', 'ends', '# Planx‸\nhidden\n\n# Later', [[1, 2]]],
    ['# Plan‸\nhidden\n\n# Later', 'pressed', '# Planx‸\nhidden\n\n# Later', [[1, 2]]],
    ['# Plan‸\nhidden\n\n# Later', 'steps on', '# Plan\nhidden\nx‸\n# Later', []],
    ['# Plan‸\nhidden', 'steps on', '# Planx‸\nhidden', [[1, 2]]],
    ['# Plan\nhidden‸\n# Later', 'folds', '# Planx‸\nhidden\n# Later', [[1, 2]]],
  ])('%j writes what is typed in sight when the caret %s at its end', (marked, how, wanted, folds) => {
    const view = foldedAt(marked)
    const [, last] = foldLines(view.state)[0]!
    if (how === 'ends') view.dispatch({ selection: { anchor: 0 } })
    if (how === 'steps on') press(view, 'ArrowRight', { ctrlKey: true })
    else if (how !== 'folds')
      view.dispatch({ selection: { anchor: view.state.doc.line(last).to }, userEvent: 'select' })
    typed(view, 'x')
    expect(shown(view.state)).toBe(wanted)
    expect(foldLines(view.state)).toEqual(folds)
  })
  test.each([
    ['words typed', '«# Plan\nhidden»\n# Later', 'input.type', 'x', 'x‸\nhidden\n# Later'],
    ['words typed', '# «Plan\nhidden\n»# Later', 'input.type', 'x', '# x‸\nhidden\n# Later'],
    ['a paste', '# «Plan\nhidden»', 'input.paste', 'New', '# New‸\nhidden'],
    ['Enter', '# Pl«an\nhidden»\n# Later', 'input', '\n', '# Pl\n‸\nhidden\n# Later'],
    ['Delete', '# «Plan\nhidden»\n# Later', 'delete.selection', '', '‸\nhidden\n# Later'],
    ['Cut', '# «Plan\nhidden»\n# Later', 'delete.cut', '', '‸# Later'],
    ['words typed', '«Lead\n\n# Plan\nhidden»\n# Later', 'input.type', 'x', 'x‸\n# Later'],
  ])('%s over %j leaves what only the fold hides, and shows it', (_what, marked, userEvent, words, wanted) => {
    const view = noteView(marked)
    const { anchor, head } = view.state.selection.main
    view.dispatch({ selection: { anchor: marked.replace('«', '').indexOf('Plan') } })
    toggleFold(view)
    view.dispatch({ selection: { anchor, head } })
    view.dispatch(view.state.replaceSelection(words), { userEvent })
    expect(shown(view.state)).toBe(wanted)
    expect(foldLines(view.state)).toEqual([])
  })
  test.each<[string, Direction, boolean, string]>([
    ['ArrowLeft', Direction.RTL, false, '# Plan\n‸hidden\n\n# Later'],
    ['ArrowLeft', Direction.RTL, true, '# Plan\nhidden\n‸\n# Later'],
    ['ArrowRight', Direction.LTR, false, '# Plan\n‸hidden\n\n# Later'],
    ['ArrowRight', Direction.LTR, true, '# Plan\nhidden\n‸\n# Later'],
  ])('%s goes on from the end of a folded line that reads %i, Ctrl held: %s', (arrow, direction, ctrlKey, wanted) => {
    const view = foldedAt('# Plan‸\nhidden\n\n# Later')
    vi.spyOn(view, 'textDirectionAt').mockReturnValue(direction)
    press(view, arrow, { ctrlKey })
    expect(shown(view.state)).toBe(wanted)
  })
  test('opens when undo puts the caret at its hidden end', () => {
    const view = noteView('# Plan\nhidden‸\n# Later')
    typed(view, ' words')
    toggleFold(view)
    undoEdit(view)
    expect(shown(view.state)).toBe('# Plan\nhidden‸\n# Later')
    expect(foldLines(view.state)).toEqual([])
  })
  test('shuts where its words now are, when the note changes while it is shutting', async () => {
    const view = noteView('intro\n\n# A‸\nwords\n\n# B\nend')
    const moved = { finished: Promise.resolve(), cancel: () => undefined }
    view.contentDOM.style.setProperty('--dur-base', '150ms')
    for (const line of view.contentDOM.children) Object.assign(line, { animate: () => moved })
    toggleFold(view)
    expect(foldLines(view.state)).toEqual([])
    view.dispatch({ changes: { from: 0, insert: 'more\n' } })
    await expect.poll(() => foldLines(view.state)).toEqual([[4, 5]])
  })
  test.each<[string, string, 1 | -1, string, FoldLines[]]>([
    ['- one\n- two‸\n  - child\n- three', 'three', -1, '- one\n- three\n- two\n  - child', [[3, 4]]],
    ['- one\n- two‸\n  - child', 'two', 1, '- one\n- two\n  - child', [[2, 3]]],
    ['# A\nintro\n\n# B‸\nend words', 'B', 1, '# A\nintro\n\n# B\nend words', [[4, 5]]],
  ])('%j keeps what it hides when the line of %j moves by %i', (marked, words, by, wanted, folds) => {
    const view = foldedAt(marked)
    view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf(words) }, userEvent: 'select' })
    moveLineOver(by)(view)
    expect(view.state.doc.toString()).toBe(wanted)
    expect(foldLines(view.state)).toEqual(folds)
  })
  test('two items that both hide lines change places', () => {
    const view = foldedAt('- one‸\n  - a\n- two\n  - b')
    view.dispatch({ selection: { anchor: view.state.doc.toString().indexOf('two') }, userEvent: 'select' })
    toggleFold(view)
    moveLineOver(-1)(view)
    expect(view.state.doc.toString()).toBe('- two\n  - b\n- one\n  - a')
    expect(foldLines(view.state)).toEqual([
      [1, 2],
      [3, 4],
    ])
  })
})
