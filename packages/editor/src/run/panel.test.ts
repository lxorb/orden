// @vitest-environment jsdom
import { type EditorState, StateEffect, type TransactionSpec } from '@codemirror/state'
import '@orden/markdown/eager'
import { describe, expect, test } from 'vitest'
import { noteState } from '../../test/notes'
import { parsed } from '../../test/parsed'
import { isRunnableLanguage } from './door'
import { addRunLines, closeRun, dropRun, formatElapsed, MAX_RUN_LINES, openRun, runPanels } from './panel'

const FENCED = 'intro\n\n```js\nconsole.log(1)\n```\n\ntail\n'
const panels = (state: EditorState) => state.field(runPanels)
const after = (state: EditorState, spec: TransactionSpec) => parsed(state.update(spec).state)
const said = (run: number, ...lines: string[]) =>
  addRunLines.of({ run, lines: lines.map((text) => ({ level: 'log' as const, text })) })
function started(note = FENCED) {
  const plain = after(noteState(note), { effects: StateEffect.appendConfig.of(runPanels) })
  const from = note.lastIndexOf('\n', note.indexOf('```js')) + 1
  const to = note.indexOf('```\n', from + 6) + 3
  const state = after(plain, { effects: openRun.of({ run: 1, from, to, startedAt: 1000 }) })
  return { state, from, to }
}
test.each([
  [true, ['js', 'javascript', 'mjs', 'cjs', 'JS', ' JavaScript ']],
  [false, ['', 'ts', 'typescript', 'jsx', 'node', 'python', 'mermaid', 'json']],
])('that it can be run is %s of %j', (wanted, languages) => {
  expect(languages.filter((one) => isRunnableLanguage(one) !== wanted)).toEqual([])
})
describe('the panel of a run', () => {
  test('moves with its block, and keeps what it holds', () => {
    const { state, from, to } = started()
    expect(panels(state)).toMatchObject([{ run: 1, from, to, status: 'running', lines: [] }])
    const spoken = after(state, { effects: said(1, 'hi') })
    const moved = after(spoken, { changes: { from: 0, insert: 'new\n' } })
    expect(panels(moved)).toMatchObject([{ from: from + 4, to: to + 4, lines: [{ level: 'log', text: 'hi' }] }])
    const below = after(moved, { changes: { from: moved.doc.length, insert: 'more\n' } })
    expect(panels(below)).toMatchObject([{ from: from + 4, to: to + 4 }])
    expect(panels(after(below, { selection: { anchor: 0 } }))).toBe(panels(below))
    expect(spoken.doc.toString()).toBe(FENCED)
  })
  test.each(['- item\n\n  ```js\n  1\n  ```\n\ntail\n', '- ```js\n  1\n  ```\n', '> ```js\n> 1\n> ```\n\ntail\n'])(
    'stays on %j while words are typed elsewhere',
    (note) => {
      const { state } = started(note)
      expect(panels(after(state, { changes: { from: state.doc.length, insert: 'x' } }))).toHaveLength(1)
    },
  )
  test('stays when its fence is indented or its language retyped, and goes when it is a fence no more', () => {
    const { state, from, to } = started()
    const indented = after(state, { changes: { from, insert: ' ' } })
    expect(panels(indented)).toMatchObject([{ from }])
    expect(panels(after(state, { changes: { from: from + 3, to: from + 5, insert: 'mjs' } }))).toHaveLength(1)
    for (const changes of [
      { from, to },
      { from, to: from + 3 },
      { from: 0, to: state.doc.length, insert: 'another\n' },
    ])
      expect(panels(after(state, { changes }))).toEqual([])
    expect(panels(after(state, { effects: dropRun.of(1) }))).toEqual([])
  })
  test('gives way to the next run of its block, and to none of another', () => {
    const { state, from, to } = started('```js\n1\n```\n\n```js\n2\n```\n')
    const other = openRun.of({ run: 2, from: to + 2, to: to + 13, startedAt: 2 })
    const both = after(state, { effects: [said(1, 'old'), other] })
    expect(panels(both).map((one) => one.run)).toEqual([1, 2])
    const again = after(both, { effects: openRun.of({ run: 3, from, to, startedAt: 3 }) })
    expect(new Map(panels(again).map((one) => [one.run, one.lines]))).toEqual(
      new Map([
        [2, []],
        [3, []],
      ]),
    )
  })
  test('takes the lines of its own run as they come, up to a limit', () => {
    const { state } = started()
    const lines = Array.from({ length: MAX_RUN_LINES }, (_, at) => String(at))
    const some = after(after(state, { effects: said(1, 'one') }), { effects: [said(1, 'two'), said(99, 'stale')] })
    expect(panels(some)).toMatchObject([{ lines: [{ text: 'one' }, { text: 'two' }], truncated: false }])
    expect(panels(some)[0]?.lines).toHaveLength(2)
    const full = after(some, { effects: said(1, ...lines) })
    expect(panels(full)[0]?.lines).toHaveLength(MAX_RUN_LINES)
    expect(panels(full)).toMatchObject([{ truncated: true }])
  })
  test('says how the run ended first', () => {
    const done = after(started().state, { effects: closeRun.of({ run: 1, status: 'done', elapsed: 4 }) })
    const late = after(done, { effects: closeRun.of({ run: 1, status: 'timeout', elapsed: 10_000 }) })
    expect(panels(late)).toMatchObject([{ status: 'done', elapsed: 4 }])
  })
})
test.each([
  [0, '0 ms'],
  [47.6, '48 ms'],
  [999, '999 ms'],
  [1000, '1.0 s'],
  [1440, '1.4 s'],
  [10_000, '10 s'],
])('a run of %j ms took %j', (elapsed, wanted) => expect(formatElapsed(elapsed)).toBe(wanted))
