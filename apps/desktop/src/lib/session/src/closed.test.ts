import { describe, expect, test } from 'vitest'
import { ClosedTabs, MOST_CLOSED } from './closed.svelte'
import type { ClosedTab, Draft } from './session'

function draft(name: string): Draft {
  return { kind: 'note', path: `/Notes/${name}`, name, doc: '', dirty: false, cursor: 0, scroll: 0 }
}
function closed(name: string, paneId = 'p1', at = 0): ClosedTab {
  return { draft: draft(name), paneId, at }
}
describe('the stack of closed tabs', () => {
  test('has nothing to offer to begin with', () => {
    const stack = new ClosedTabs()
    expect(stack.any).toBe(false)
    expect(stack.take()).toEqual([])
  })
  test('gives back the last one closed first', () => {
    const stack = new ClosedTabs()
    stack.record(closed('a.md'))
    stack.record(closed('b.md'))
    expect(stack.take()[0]?.draft.name).toBe('b.md')
    expect(stack.take()[0]?.draft.name).toBe('a.md')
    expect(stack.take()).toEqual([])
  })
  test('keeps the pane and the place each was closed from', () => {
    const stack = new ClosedTabs()
    stack.record(closed('a.md', 'left', 2))
    const [back] = stack.take()
    expect(back?.paneId).toBe('left')
    expect(back?.at).toBe(2)
  })
  test('says whether there is anything to reopen', () => {
    const stack = new ClosedTabs()
    stack.record(closed('a.md'))
    expect(stack.any).toBe(true)
    stack.take()
    expect(stack.any).toBe(false)
  })
  test('drops the oldest once it is full', () => {
    const stack = new ClosedTabs()
    for (let index = 0; index < MOST_CLOSED + 5; index++) stack.record(closed(`${index}.md`))
    expect(stack.stack).toHaveLength(MOST_CLOSED)
    expect(stack.stack[0]?.draft.name).toBe('5.md')
    expect(stack.take()[0]?.draft.name).toBe(`${MOST_CLOSED + 4}.md`)
  })
  test('and never one whose words are in no file yet, however many closed after it', () => {
    const typed = { doc: 'typed', dirty: true }
    const owed = { ...closed('owed.md'), draft: { ...draft('owed.md'), ...typed } }
    const blank = { ...closed('draft'), draft: { ...draft('draft'), path: null, doc: 'typed' } }
    const stack = new ClosedTabs()
    const trashed = { ...blank, trashed: 't1' }
    const shared = { ...blank, draft: { ...blank.draft, lent: { id: 'theirs', to: 'ada' } } }
    for (const one of [owed, blank, trashed, shared]) stack.record(one)
    for (let index = 0; index < MOST_CLOSED + 5; index++) stack.record(closed(`${index}.md`))
    expect(stack.stack.slice(0, 3).map((one) => one.draft.name)).toEqual(['owed.md', 'draft', '5.md'])
    stack.wroteAll('/Notes/owed.md', 'k', 'typed')
    stack.record(closed('last.md'))
    expect(stack.stack.slice(0, 2).map((one) => one.draft.name)).toEqual(['draft', '6.md'])
  })
  test('keeps all a session held, for its oldest may be words no file has', () => {
    const stack = new ClosedTabs()
    stack.restore(Array.from({ length: MOST_CLOSED + 3 }, (_unused, index) => closed(`${index}.md`)))
    expect(stack.stack).toHaveLength(MOST_CLOSED + 3)
    expect(stack.stack[0]?.draft.name).toBe('0.md')
    expect(stack.take()[0]?.draft.name).toBe(`${MOST_CLOSED + 2}.md`)
  })
  test('gives back the tabs one gesture closed as one, each to its own place', () => {
    const stack = new ClosedTabs()
    stack.record(closed('before.md'))
    stack.record({ ...closed('a.md', 'p1', 1), batch: 7 })
    stack.record({ ...closed('b.md', 'p1', 1), batch: 7 })
    expect(stack.take().map((one) => [one.draft.name, one.at])).toEqual([
      ['b.md', 1],
      ['a.md', 1],
    ])
    expect(stack.take().map((one) => one.draft.name)).toEqual(['before.md'])
  })
  test('and two gestures in a row as two', () => {
    const stack = new ClosedTabs()
    stack.record({ ...closed('a.md'), batch: 7 })
    stack.record({ ...closed('b.md'), batch: 8 })
    expect(stack.take()).toHaveLength(1)
    expect(stack.take()).toHaveLength(1)
  })
})
describe('a closed tab whose write landed', () => {
  const owed = (path: string, share: string): ClosedTab => ({
    draft: { ...draft('a.md'), path, doc: 'typed', dirty: true, base: 'was', share },
    paneId: 'p1',
    at: 0,
  })
  test('comes back from its file, without what it was typed on', () => {
    const stack = new ClosedTabs()
    stack.record(owed('/Notes/a.md', 'k1'))
    stack.wroteAll('/Notes/a.md', 'k1', 'what the file says\n')
    expect(stack.stack[0]?.draft).toMatchObject({ dirty: false, doc: '' })
    expect(stack.stack[0]?.draft).not.toHaveProperty('base')
  })
  test('another document at the path says nothing of it', () => {
    const stack = new ClosedTabs()
    stack.record(owed('/Notes/a.md', 'k1'))
    stack.wroteAll('/Notes/a.md', 'k2', 'what the file says\n')
    expect(stack.stack[0]?.draft).toMatchObject({ dirty: true, doc: 'typed' })
  })
})
describe('an entry of the run before', () => {
  test('its words being what the file says now, it comes back from the file', () => {
    const stack = new ClosedTabs()
    const draft = {
      kind: 'note' as const,
      path: '/Notes/a.md',
      name: 'a.md',
      doc: 'words\n',
      dirty: true,
      cursor: 0,
      scroll: 0,
      share: 'k-old',
    }
    stack.restore([{ draft, paneId: 'p', at: 0 }])
    stack.wroteAll('/Notes/a.md', 'k-new', 'other words\n')
    expect(stack.stack[0]?.draft.dirty).toBe(true)
    stack.wroteAll('/Notes/a.md', 'k-new', 'words\n')
    expect(stack.stack[0]?.draft.dirty).toBe(false)
  })
})
