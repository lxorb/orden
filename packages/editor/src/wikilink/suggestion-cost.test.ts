import { CompletionContext } from '@codemirror/autocomplete'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorSelection, EditorState } from '@codemirror/state'
import { describe, expect, test } from 'vitest'
import { calls } from '../../../../scripts/growth'
import { parsed } from '../../test/parsed'
import { ordenMarkdownExtensions } from '../markdown/extensions'
import { wikilinkCompletions } from './complete'
import { type NoteIndex, noteIndex, type NoteRef } from './notes'

const topics = ['Meeting', 'Project', 'Plan', 'Journal', 'Idea', 'Reading', 'Travel', 'Health']
const notes: NoteRef[] = Array.from({ length: 3000 }, (_, at) => {
  const name = `${topics[at % topics.length] ?? 'Note'} ${String(at)}`
  return {
    path: `${topics[(at * 3) % topics.length] ?? 'Notes'}/${name}.md`,
    name,
    headings: ['Agenda', 'Decisions', 'Next steps'],
    blocks: [`step${String(at)}`],
    aliases: [],
  }
})
async function cost(typed: string): Promise<{ each: number; shown: number }> {
  const index: NoteIndex = { notes, files: [], path: null, read: () => Promise.resolve(null) }
  const state = parsed(
    EditorState.create({
      doc: typed,
      selection: EditorSelection.cursor(typed.length),
      extensions: [markdown({ base: markdownLanguage, extensions: ordenMarkdownExtensions }), noteIndex.of(index)],
    }),
  )
  let shown = 0
  const made = await calls(async () => {
    const found = await wikilinkCompletions(new CompletionContext(state, typed.length, false))
    shown = found?.options.length ?? 0
  })
  return { each: made / notes.length, shown }
}
describe('suggestions per keystroke in a space of 3,000 notes', () => {
  test('typing [[a looks at each note a few times, not at the space for each', async () => {
    const { each, shown } = await cost('[[a')
    expect(shown).toBe(40)
    expect(each).toBeLessThan(150)
  }, 60000)
  test('typing [[##e looks at each note a few times, not at the space for each', async () => {
    const { each, shown } = await cost('[[##e')
    expect(shown).toBe(40)
    expect(each).toBeLessThan(500)
  }, 60000)
  test('typing [[^^s looks at each note a few times, not at the space for each', async () => {
    const { each, shown } = await cost('[[^^s')
    expect(shown).toBe(40)
    expect(each).toBeLessThan(150)
  }, 60000)
})
