import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import type { CompletionContext } from '@codemirror/autocomplete'
import { EditorSelection, EditorState } from '@codemirror/state'
import { beforeEach, describe, expect, test } from 'vitest'
import { ordenMarkdownExtensions } from './markdown/extensions'
import { setBlocks, type SlashBlock } from './slash'
import { isSlash, slashCompletions, slashShape } from './completions'
import { parsed } from '../test/parsed'

const run = () => undefined
const offer = (rows: SlashBlock[]) => setBlocks(() => Promise.resolve(() => rows))
async function completionsFor(marked: string) {
  const at = marked.indexOf('‸')
  const state = parsed(
    EditorState.create({
      doc: marked.replace('‸', ''),
      selection: EditorSelection.cursor(at),
      extensions: [markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions })],
    }),
  )
  return slashCompletions({ state, pos: at, explicit: false, view: {} } as unknown as CompletionContext)
}
const labels = async (marked: string) => (await completionsFor(marked))?.options.map((one) => one.label)
beforeEach(() => offer(['Table', 'Task list', 'Callout'].map((label) => ({ label, run }))))
describe('a slash on a line', () => {
  test('typed before the app has its blocks opens the list once they are there', async () => {
    let came: (rows: () => SlashBlock[]) => void = () => undefined
    setBlocks(() => new Promise((resolve) => (came = resolve)))
    const found = labels('/‸')
    came(() => [{ label: 'Table', run }])
    expect(await found).toEqual(['Table'])
  })
  test.each(['/‸', 'Words /‸'])('opens the list at %j', async (marked) => {
    expect(await labels(marked)).toEqual(['Table', 'Task list', 'Callout'])
  })
  test('starts the list past the slash, so the rows filter on their own words', async () => {
    expect((await completionsFor('/tab‸'))?.from).toBe(1)
  })
  test.each(['and/or‸', 'https://orden.dev‸', '24/7‸', '```\nconst path = a\n/‸\n```', 'write `a /‸` here'])(
    'is not a menu in a word or in code: %j',
    async (marked) => {
      expect(await completionsFor(marked)).toBeNull()
    },
  )
})
describe('choosing a block', () => {
  test('takes the slash and what was typed after it away, then does the thing', async () => {
    const done: string[] = []
    offer([{ label: 'Table', run: () => done.push('ran') }])
    const option = (await completionsFor('Words\n/tab‸'))?.options[0]
    const changes: { from: number; to: number }[] = []
    const view = {
      dispatch: (spec: { changes: { from: number; to: number } }) => changes.push(spec.changes),
    }
    const apply = option?.apply
    if (typeof apply !== 'function') throw new Error('a row has to do something')
    apply(view as never, option as never, 'Words\n/'.length, 'Words\n/tab'.length)
    expect(changes).toEqual([{ from: 'Words\n'.length, to: 'Words\n/tab'.length }])
    expect(done).toEqual(['ran'])
  })
})
describe('how the rows look', () => {
  const SHAPE = [['path', { d: 'M4 12h8' }]] as const
  test('rows come in their groups, in the order the groups first appear', async () => {
    offer([
      { label: 'Paragraph', run, group: 'Basic blocks' },
      { label: 'Picture', run, group: 'Media' },
      { label: 'Quote', run, group: 'Basic blocks' },
    ])
    expect((await completionsFor('/‸'))?.options.map((one) => one.section)).toEqual([
      { name: 'Basic blocks', rank: 0 },
      { name: 'Media', rank: 1 },
      { name: 'Basic blocks', rank: 0 },
    ])
  })
  test('the Markdown shortcut is the quiet text on the right, and the icon goes with the row', async () => {
    offer([{ label: 'Heading 1', run, markdown: '#', icon: SHAPE }])
    const option = (await completionsFor('/‸'))?.options[0]
    if (!option) throw new Error('no row')
    expect(option.detail).toBe('#')
    expect(isSlash(option)).toBe(true)
    expect(slashShape(option)).toBe(SHAPE)
  })
  test('a row that cannot run in this note is left out', async () => {
    offer([
      { label: 'Photo', run, ready: () => false },
      { label: 'Picture', run, ready: () => true },
    ])
    expect(await labels('/‸')).toEqual(['Picture'])
  })
})
