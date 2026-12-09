import { describe, expect, test } from 'vitest'
import { answerIn, bareName, helperOf, objectOf, verbOf } from './verbs'

describe('a tool row', () => {
  test('says Orden’s tools with a verb, whichever road called them', () => {
    expect(verbOf('read_note')).toBe('Read')
    expect(verbOf('mcp__orden__edit_note')).toBe('Edited')
    expect(verbOf('browser_click')).toBe('Clicked')
    expect(bareName('mcp__orden__create_note')).toBe('create_note')
  })
  test('gives another server’s tool no Orden verb, even under an Orden tool’s name (#2227)', () => {
    expect(verbOf('mcp__orden__read_note')).toBe('Read')
    expect(bareName('mcp__notes__read_note')).toBe('mcp__notes__read_note')
    expect(verbOf('mcp__notes__read_note')).toBeNull()
    expect(verbOf('mcp__orden_extra__read_note')).toBeNull()
    expect(helperOf({ verb: 'mcp__other__run_agent', result: { text: '{"agent":"h-5"}' } })).toBeNull()
  })
  test('leaves a tool it does not know to its own name', () => {
    expect(verbOf('something_new')).toBeNull()
  })
  test('names a note without its folder or extension, a page by its host, a search by its words', () => {
    expect(objectOf({ path: 'Reading/Birds/Herons.md' })).toBe('Herons')
    expect(objectOf({ url: 'https://example.org/a/b' })).toBe('example.org')
    expect(objectOf({ query: 'kestrel' })).toBe('“kestrel”')
    expect(objectOf(null)).toBe('')
  })
  test('names a file without Orden’s own ending, and keeps a real file’s ending (#2310)', () => {
    const named = ['Plan.canvas', 'Deck.pages', 'Site.url', 'Mac.webloc', 'Shell.term', 'Talk.chat', 'Books.base']
    const shown = named.map((one) => objectOf({ path: `Work/${one}` }))
    expect(shown).toEqual(['Plan', 'Deck', 'Site', 'Mac', 'Shell', 'Talk', 'Books'])
    expect(objectOf({ path: 'Work/Notes.markdown' })).toBe('Notes')
    expect(objectOf({ file: 'Papers/Report.pdf' })).toBe('Report.pdf')
    expect(objectOf({ to: 'Pictures/Heron.png' })).toBe('Heron.png')
  })
})
test('an answered question reads as the question and its answer (lxorb/orden-issues#2026)', () => {
  const args = { kind: 'choice', message: 'Which colour?' }
  expect(verbOf('mcp__orden__ask_reader')).toBe('Asked')
  expect(objectOf(args)).toBe('Which colour?')
  expect(answerIn(args, '{"id":"ask_1","answer":"Blue"}')).toBe('Which colour?\nBlue')
  expect(answerIn(args, '{"id":"ask_1","dismissed":true}')).toBe('Which colour?\nDismissed')
  expect(answerIn(args, 'stopped')).toBe('Which colour?\nstopped')
  expect(answerIn({ questions: [] }, 'Colour: Blue')).toBe('Colour: Blue')
})
describe('a helper’s row (#1062)', () => {
  test('names the helper’s thread it opens, from the API loop or a session’s answer', () => {
    const ok = (text: string, agent?: string) => ({
      text,
      images: [],
      error: false,
      ...(agent ? { agent } : {}),
    })
    expect(helperOf({ verb: 'run_agent', result: ok('Two herons.', 'h-1') })).toBe('h-1')
    expect(helperOf({ verb: 'mcp__orden__run_agent', result: ok('{"agent": "h-2", "state": "done"}') })).toBe('h-2')
    expect(helperOf({ verb: 'agent_result', result: ok('{"agent":"h-3"}') })).toBe('h-3')
    expect(helperOf({ verb: 'read_note', result: ok('{"agent":"h-4"}') })).toBeNull()
    expect(helperOf({ verb: 'run_agent' })).toBeNull()
  })
})
