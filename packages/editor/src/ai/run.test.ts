// @vitest-environment jsdom
import { forceParsing } from '@codemirror/language'
import type { EditorView } from '@codemirror/view'
import { todayOf } from '@orden/markdown/days'
import '@orden/markdown/eager'
import { afterEach, beforeAll, describe, expect, test } from 'vitest'
import { noteState } from '../../test/notes'
import { keptViews } from '../../test/views'
import { createEditor } from '../editor'
import { HeldState } from '../held'
import { carryIntoEditors } from '../lazy-part'
import { SharedDoc } from '../shared'
import { ANSWER_CLOSE, ANSWER_OPEN } from './block'
import { aiExtension, aiFenceAt, type AiAsk, askAiFence, askingAt, setAiRunner, stopAskAt } from './run'

const open = keptViews()
beforeAll(() => carryIntoEditors(aiExtension))
afterEach(() => setAiRunner(null))
const settled = () => new Promise((resolve) => setTimeout(resolve, 5))
function answer(words: string, lead = ''): string {
  const lines = `${ANSWER_OPEN}\n*answered by m, ${todayOf()}*\n\n${words}\n${ANSWER_CLOSE}`.split('\n')
  return lines.map((line) => (lead + line).trimEnd()).join('\n')
}
function asked(marked: string) {
  let ask: AiAsk | null = null
  let finish: () => void = () => undefined
  let aborted = false
  setAiRunner(
    (given, signal) =>
      new Promise((resolve) => {
        ask = given
        finish = resolve
        signal.addEventListener('abort', () => {
          aborted = true
          resolve()
        })
      }),
  )
  const note = new SharedDoc(marked.replace('‸', ''))
  const view = createEditor({ parent: document.body, shared: note, selection: { anchor: marked.indexOf('‸') } })
  open.push(view)
  forceParsing(view, view.state.doc.length, 10_000)
  const fence = aiFenceAt(view.state, view.state.selection.main.head)
  const taken = fence !== null && askAiFence(view, fence)
  return {
    view,
    note,
    taken,
    get ask(): AiAsk {
      if (!ask) throw new Error('nothing was asked')
      return ask
    },
    get asking() {
      const { state } = this.view
      return Array.from({ length: state.doc.lines }, (_, at) => state.doc.line(at + 1).from).some((at) =>
        askingAt(state, at),
      )
    },
    get aborted() {
      return aborted
    },
    async done() {
      finish()
      await settled()
    },
  }
}
type Asked = ReturnType<typeof asked>
function elsewhere(run: Asked, text: string) {
  const other = new SharedDoc(text)
  let held: HeldState | null = null
  return {
    other,
    away: () => {
      held = HeldState.left(run.note, run.view)
      run.view.destroy()
      open.push(createEditor({ parent: document.body, shared: other }))
    },
    back: () => {
      run.view = held!.show(document.body)
      open.push(run.view)
    },
    close: () => held!.release(),
  }
}
const text = (view: EditorView) => view.state.doc.toString()
const FENCE = '```ai\nSummarise‸\n```'
const NOTE = `A note about herons.\n\n${FENCE}\n\nAfter it.\n`
const PLAIN = NOTE.replace('‸', '')
const ANSWERED = PLAIN.replace('After', `${answer('Herons stand still.')}\n\nAfter`)

describe('an answer', () => {
  test.each([
    [NOTE, ['Herons ', 'stand still.\n\n\n'], ANSWERED],
    [NOTE, [], PLAIN.replace('After', `${answer('')}\n\nAfter`)],
    [
      `- ${FENCE.replaceAll('\n', '\n  ')}\n`,
      ['one'],
      `- ${FENCE.replaceAll('\n', '\n  ')}\n\n${answer('one', '  ')}\n`,
    ],
    [
      '1. a\n\n   ```ai\n   Ask‸\n   ```\n2. b\n',
      ['one\n\ntwo'],
      `1. a\n\n   \`\`\`ai\n   Ask\n   \`\`\`\n\n${answer('one\n\ntwo', '   ')}\n2. b\n`,
    ],
    ['> ```ai\n> Ask‸\n> ```\n', ['one'], `> \`\`\`ai\n> Ask\n> \`\`\`\n>\n${answer('one', '> ')}\n`],
    [`${FENCE}\n\n${answer('Old.')}\n\nAfter it.`, ['New.'], `${FENCE}\n\n${answer('New.')}\n\nAfter it.`],
    [
      `${FENCE}\n\n${ANSWER_OPEN}\n*said*\n\nno end\n\nMine.\n\n${PLAIN}\n${answer('Second.')}\n`,
      ['New.'],
      `${FENCE}\n\n${answer('New.')}\n\n${ANSWER_OPEN}\n*said*\n\nno end\n\nMine.\n\n${PLAIN}\n${answer('Second.')}\n`,
    ],
  ])('in %j of %j is written under its fence, in place of the one it wrote before', async (marked, words, wanted) => {
    const run = asked(marked)
    expect([text(run.view), run.asking]).toEqual([marked.replace('‸', ''), true])
    run.ask.started('m')
    for (const one of words) run.ask.wrote(one)
    expect([run.asking, run.aborted]).toEqual([true, false])
    await run.done()
    expect([text(run.view), run.asking]).toEqual([wanted.replace('‸', ''), false])
  })
  test('is asked with the note only when the question names it, and with the document it stands in', () => {
    expect(asked(NOTE).ask).toMatchObject({ prompt: 'Summarise', note: null })
    const run = asked(NOTE.replace('‸', ' @note‸'))
    expect(run.ask).toMatchObject({ prompt: 'Summarise @note', note: text(run.view) })
    expect(run.ask.shows).toBe(run.note)
  })
  test('is not asked for by an empty fence, one of another language, in a locked note or without a model', () => {
    for (const marked of ['```ai\n‸\n```\n', '```js\nask‸()\n```\n']) expect(asked(marked).taken).toBe(false)
    const locked = noteState(NOTE, { readOnly: true })
    const refused = { state: locked, dispatch: () => expect.fail('wrote in a locked note') }
    expect(askAiFence(refused, aiFenceAt(locked, locked.selection.main.head)!)).toBe(false)
    const { view } = asked(NOTE)
    setAiRunner(null)
    expect(askAiFence(view, aiFenceAt(view.state, view.state.selection.main.head)!)).toBe(false)
  })
  test('that is stopped keeps the words that came', async () => {
    const run = asked(NOTE)
    run.ask.started('m')
    run.ask.wrote('Herons stand still.')
    stopAskAt(run.view, PLAIN.indexOf('```ai'))
    await settled()
    expect([run.aborted, run.asking, text(run.view)]).toEqual([true, false, ANSWERED])
  })
  test('is stopped when its fence is one no more', () => {
    const run = asked(NOTE)
    const from = PLAIN.indexOf('```ai')
    run.view.dispatch({ changes: { from, to: from + 3 } })
    expect([run.aborted, run.asking]).toEqual([true, false])
  })
  test('lands in its place when the note above it grows', async () => {
    const run = asked(NOTE)
    run.ask.started('m')
    run.view.dispatch({ changes: { from: 0, insert: 'Above.\n' } })
    run.ask.wrote('Herons stand still.')
    await run.done()
    expect(text(run.view)).toBe(`Above.\n${ANSWERED}`)
  })
})
describe('an answer to a note the pane has left', () => {
  const OTHER = 'Another note.\n\n```ai\nSummarise\n```\n\nAfter it.\n'
  type Step = (run: Asked, pane: ReturnType<typeof elsewhere>) => unknown
  const started: Step = (run) => run.ask.started('m')
  const wrote =
    (words: string): Step =>
    (run) =>
      run.ask.wrote(words)
  const away: Step = (_, pane) => pane.away()
  const back: Step = (_, pane) => pane.back()
  const finished: Step = (run) => run.done()
  const typed: Step = ({ view }) => view.dispatch({ changes: { from: 0, insert: 'Above.\n' }, userEvent: 'input' })
  const edited: Step = ({ note }) => note.edit([{ from: 0, to: 0, insert: 'Above.\n' }])
  test.each<[string, Step[], string]>([
    ['comes back to', [started, wrote('Herons '), away, wrote('stand '), wrote('still.'), back, finished], ANSWERED],
    ['started after', [away, started, wrote('Herons stand still.'), finished, back], ANSWERED],
    ['finished after', [started, wrote('Herons stand still.\n\n'), away, finished, back], ANSWERED],
    [
      'written into meanwhile',
      [started, away, edited, wrote('Herons stand still.'), finished, back],
      `Above.\n${ANSWERED}`,
    ],
    [
      'typed in just before',
      [started, wrote('Herons '), typed, away, wrote('stand still.'), finished, back],
      `Above.\n${ANSWERED}`,
    ],
  ])('is written there: one it %s', async (_what, steps, wanted) => {
    const run = asked(NOTE)
    const pane = elsewhere(run, OTHER)
    for (const step of steps) await step(run, pane)
    await settled()
    expect([text(run.view), run.note.text.toString()]).toEqual([wanted, wanted])
    expect(pane.other.text.toString()).toBe(OTHER)
    expect([run.asking, run.aborted]).toEqual([false, false])
  })
  test('ends once that note is closed, and never goes into another note its tab shows', async () => {
    const closed = asked(NOTE)
    const pane = elsewhere(closed, OTHER)
    pane.away()
    pane.close()
    closed.ask.wrote('more')
    expect(closed.aborted).toBe(true)
    const reused = asked(NOTE)
    new SharedDoc(OTHER).join(reused.view)
    reused.ask.started('m')
    reused.ask.wrote('Herons stand still.')
    await reused.done()
    expect([text(reused.view), reused.note.text.toString()]).toEqual([OTHER, PLAIN])
  })
})
