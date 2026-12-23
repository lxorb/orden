import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { serveSyncStore } from '../../../../test/sync-store'

vi.stubGlobal('localStorage', memoryStorage())
const { BOOKMARK_KINDS } = await import('@orden/contracts')
serveSyncStore()
const { Bookmarks, bookmarkList, isBookmark, located, mergeBookmarks, MOST_BOOKMARKS, sameBookmark } =
  await import('./bookmarks.svelte')
type Bookmark = import('@orden/contracts').Bookmark
const note = (path: string): Bookmark => ({ kind: 'note', path, text: '' })
const folder = (path: string): Bookmark => ({ kind: 'folder', path, text: '' })
const heading = (path: string, text: string): Bookmark => ({ kind: 'heading', path, text })
const search = (text: string): Bookmark => ({ kind: 'search', path: '', text })
function store(root: string | null = '/Notes') {
  return new Bookmarks(() => root)
}
beforeEach(() => {
  localStorage.clear()
})
describe('a bookmark picked up to drag', () => {
  test('is found where the list has it now, after the list changed under it', () => {
    const marks = store()
    marks.put('/Notes', [note('a.md'), note('b.md'), note('c.md')])
    const picked = marks.list[1]!
    marks.put('/Notes', [note('new.md'), note('a.md'), note('b.md'), note('c.md')])
    expect(marks.indexOf(picked)).toBe(2)
    marks.put('/Notes', [note('a.md'), note('c.md')])
    expect(marks.indexOf(picked)).toBeNull()
    expect(marks.indexOf(null)).toBeNull()
  })
  test('and is not found in another space, whose list has other bookmarks at those places', () => {
    let root = '/Notes'
    const marks = new Bookmarks(() => root)
    marks.put('/Notes', [note('a.md'), note('b.md')])
    marks.put('/Home', [note('x.md'), note('y.md')])
    const picked = marks.list[1]!
    root = '/Home'
    expect(marks.indexOf(picked)).toBeNull()
  })
})
describe('what counts as a bookmark', () => {
  test('is one of the four kinds, with a path and a text', () => {
    for (const kind of BOOKMARK_KINDS) {
      expect(isBookmark({ kind, path: 'a.md', text: '' }), kind).toBe(true)
    }
    expect(isBookmark({ kind: 'tag', path: 'a.md', text: '' })).toBe(false)
    expect(isBookmark({ kind: 'note', path: 'a.md' })).toBe(false)
    expect(isBookmark({ kind: 'note', text: '' })).toBe(false)
    expect(isBookmark(null)).toBe(false)
    expect(isBookmark(['note'])).toBe(false)
  })
  test('is read out of a stored list one entry at a time', () => {
    const read = bookmarkList([{ ...note('a.md'), colour: 'red' }, { kind: 'tag', path: '', text: 'x' }, 7, null])
    expect(read).toEqual([note('a.md')])
    expect(bookmarkList({ 0: note('a.md') })).toEqual([])
  })
  test('has no groups: one kept from before gives way to what it held, in the order they showed (lxorb/orden-issues#1977)', () => {
    const group = (path: string, parent?: string) => ({
      kind: 'group',
      path,
      text: path,
      ...(parent ? { parent } : {}),
    })
    const under = (mark: Bookmark, parent: string) => ({ ...mark, parent })
    const read = bookmarkList([
      note('a.md'),
      group('g1'),
      search('tea'),
      under(note('c.md'), 'g1'),
      group('g2', 'g1'),
      under(folder('Work'), 'g2'),
      under(note('lost.md'), 'gone'),
    ])
    expect(read).toEqual([note('a.md'), note('c.md'), folder('Work'), search('tea'), note('lost.md')])
    expect(bookmarkList([group('g1', 'g2'), group('g2', 'g1'), under(note('x.md'), 'g1')])).toEqual([note('x.md')])
  })
  test('and an account list from an older app with groups is taken without them, nothing lost', () => {
    const marks = store()
    const held = [{ kind: 'group', path: 'g1', text: 'Work' }, { ...note('b.md'), parent: 'g1' }, note('a.md')]
    void marks.adopt('/Notes', held as unknown as Bookmark[], 'account')
    expect(marks.list).toEqual([note('b.md'), note('a.md')])
    expect(BOOKMARK_KINDS).not.toContain('group')
  })
  test('is capped, however long the stored list is', () => {
    const many = Array.from({ length: MOST_BOOKMARKS + 20 }, (_, at) => note(`${at}.md`))
    expect(bookmarkList(many)).toHaveLength(MOST_BOOKMARKS)
  })
  test('is the same one when it points at the same thing', () => {
    expect(sameBookmark(note('a.md'), note('a.md'))).toBe(true)
    expect(sameBookmark(note('a.md'), folder('a.md'))).toBe(false)
    expect(sameBookmark(heading('a.md', 'Why'), heading('a.md', 'How'))).toBe(false)
    expect(sameBookmark(search('tea'), search('tea'))).toBe(true)
  })
})
describe('merging what a machine had into what the account holds', () => {
  test("keeps the account's order and adds what only the machine had", () => {
    const theirs = [note('a.md'), search('tea')]
    const mine = [search('tea'), folder('Work')]
    expect(mergeBookmarks(theirs, mine)).toEqual([note('a.md'), search('tea'), folder('Work')])
  })
  test('is capped like every other list', () => {
    const theirs = Array.from({ length: MOST_BOOKMARKS }, (_, at) => note(`t${at}.md`))
    const mine = [note('mine.md')]
    const merged = mergeBookmarks(theirs, mine)
    expect(merged).toHaveLength(MOST_BOOKMARKS)
    expect(merged).not.toContainEqual(note('mine.md'))
  })
})
describe('bookmarking', () => {
  test('takes a selection in with one press, and out again once all of it is in', () => {
    const marks = store()
    marks.toggle(note('a.md'))
    marks.toggleAll([note('a.md'), folder('B')])
    expect(marks.list).toEqual([note('a.md'), folder('B')])
    marks.toggle(note('a.md'))
    expect([marks.has(note('a.md')), marks.has(folder('B'))]).toEqual([false, true])
    marks.toggleAll([folder('B')])
    expect(marks.list).toEqual([])
  })
  test('does nothing without a space to keep it in', () => {
    const marks = store(null)
    marks.toggle(note('a.md'))
    expect(marks.list).toEqual([])
  })
  test('keeps one list per space', () => {
    let root = '/Notes'
    const marks = new Bookmarks(() => root)
    marks.toggle(note('a.md'))
    root = '/Other'
    expect(marks.list).toEqual([])
    marks.toggle(search('tea'))
    expect(marks.of('/Notes')).toEqual([note('a.md')])
    expect(marks.of('/Other')).toEqual([search('tea')])
  })
  test('stops at the cap rather than growing without end', () => {
    const marks = store()
    for (let at = 0; at < MOST_BOOKMARKS + 5; at++) marks.toggle(note(`${at}.md`))
    expect(marks.list).toHaveLength(MOST_BOOKMARKS)
  })
})
describe('what a row stands for', () => {
  test('is a note or a folder, named the way the space names it', () => {
    const marks = store()
    expect(marks.forEntry({ path: '/Notes/Work/Plan.md', is_dir: false })).toEqual(note('Work/Plan.md'))
    expect(marks.forEntry({ path: '/Notes/Work', is_dir: true })).toEqual(folder('Work'))
  })
  test('is nothing for a row outside the open space', () => {
    expect(store().forEntry({ path: '/Other/a.md', is_dir: false })).toBeNull()
    expect(store(null).forEntry({ path: '/Notes/a.md', is_dir: false })).toBeNull()
  })
  test('is a heading of the note it was read from', () => {
    expect(store().forHeading('a.md', ' Why it works ')).toEqual(heading('a.md', 'Why it works'))
    expect(store().forHeading(null, 'Why')).toBeNull()
    expect(store().forHeading('a.md', '   ')).toBeNull()
  })
  test('is the words in the search box, once there are any', () => {
    expect(store().forSearch('  tea  ')).toEqual(search('tea'))
    expect(store().forSearch('   ')).toBeNull()
  })
})
describe('dragging a row somewhere else', () => {
  function three() {
    const marks = store()
    marks.toggle(note('a.md'))
    marks.toggle(note('b.md'))
    marks.toggle(note('c.md'))
    return marks
  }
  test('puts it where it was dropped, up or down', () => {
    const marks = three()
    marks.move(2, 0)
    expect(marks.list).toEqual([note('c.md'), note('a.md'), note('b.md')])
    marks.move(0, 1)
    expect(marks.list).toEqual([note('a.md'), note('c.md'), note('b.md')])
  })
  test('leaves the order alone when the drop landed on nothing', () => {
    const marks = three()
    marks.move(0, 9)
    marks.move(-1, 0)
    marks.move(1, 1)
    expect(marks.list).toEqual([note('a.md'), note('b.md'), note('c.md')])
  })
})
describe('changing the list around a graph view', () => {
  const graph: Bookmark = {
    kind: 'graph',
    path: '',
    text: 'Work only',
    view: '{"filter":"tag:work"}',
  }
  const viewOf = (marks: InstanceType<typeof Bookmarks>) => marks.list.find((one) => one.kind === 'graph')?.view
  test('keeps the view when it is moved, or another bookmark is removed', () => {
    const marks = store()
    marks.toggle(graph)
    marks.toggle(note('a.md'))
    marks.move(0, 1)
    marks.remove(note('a.md'))
    expect(viewOf(marks)).toBe(graph.view)
  })
  test('keeps a field this build does not know about', () => {
    const marks = store()
    const newer = { ...note('a.md'), later: 'kept' } as Bookmark
    marks.put('/Notes', [newer, note('b.md')])
    marks.move(0, 1)
    marks.remove(note('b.md'))
    expect(marks.list[0]).toEqual(newer)
  })
})
describe('a bookmark found by the id of what it points at (#1068)', () => {
  const ROOT = '/spaces/Work'
  beforeEach(() => void serveSyncStore(ids))
  afterEach(() => void serveSyncStore())
  const ids = {
    entryIdAt: (_root: string, path: string) =>
      (({ 'Notes/Plan.md': 'p', Notes: 'n' }) as Record<string, string>)[path] ?? null,
    entryPathOf: (_root: string, id: string) =>
      (({ p: 'Notes/Plan.md', n: 'Notes' }) as Record<string, string>)[id] ?? null,
  }
  test('one whose path names nothing goes where its id is, a block keeping its part', () => {
    expect(
      located(
        ROOT,
        [
          { ...note('Old.md'), id: 'p' },
          { kind: 'block', path: 'Old.md#^a1', text: 'a', id: 'p' },
          { ...heading('Old.md', 'Goals'), id: 'p' },
        ],
        ids,
      ).map((one) => one.path),
    ).toEqual(['Notes/Plan.md', 'Notes/Plan.md#^a1', 'Notes/Plan.md'])
  })
  test('one whose path another note has taken follows its own note', () => {
    expect(located(ROOT, [{ ...note('Notes'), id: 'p' }], ids)).toEqual([{ ...note('Notes/Plan.md'), id: 'p' }])
  })
  test('one with no id is given the id of what its path names', () => {
    expect(located(ROOT, [note('Notes/Plan.md'), folder('Notes')], ids)).toEqual([
      { ...note('Notes/Plan.md'), id: 'p' },
      { ...folder('Notes'), id: 'n' },
    ])
  })
  test('and the path is read where sync knows neither, or for what points at no file', () => {
    const list = [note('Gone.md'), { ...note('Lost.md'), id: 'x' }, search('plan')]
    expect(located(ROOT, list, ids)).toEqual(list)
  })
  test('the id survives a read, and is left off where it cannot be one', () => {
    expect(
      bookmarkList([
        { kind: 'note', path: 'a.md', text: '', id: 'p' },
        { kind: 'note', path: 'b.md', text: '', id: 7 },
        { kind: 'search', path: '', text: 'x', id: 'p' },
      ]),
    ).toEqual([{ kind: 'note', path: 'a.md', text: '', id: 'p' }, note('b.md'), search('x')])
  })
  test("the account's list is read with its moved bookmarks where they are now", () => {
    const store = new Bookmarks(() => ROOT)
    void store.adopt(ROOT, [], 'acct')
    void store.adopt(ROOT, [{ ...note('Old.md'), id: 'p' }, note('Notes/Plan.md')], 'acct')
    expect(store.of(ROOT)).toEqual([{ ...note('Notes/Plan.md'), id: 'p' }])
  })
  test('a list written here is not moved, only given ids', () => {
    const store = new Bookmarks(() => ROOT)
    store.put(ROOT, [{ ...note('New.md'), id: 'p' }, note('Other.md')])
    expect(store.of(ROOT)).toEqual([{ ...note('New.md'), id: 'p' }, note('Other.md')])
    store.put(ROOT, [folder('Notes')])
    expect(store.of(ROOT)).toEqual([{ ...folder('Notes'), id: 'n' }])
  })
  test('a bookmark made here carries the id sync has for it', () => {
    const store = new Bookmarks(() => ROOT)
    store.toggle(note('Notes/Plan.md'))
    expect(store.of(ROOT)).toEqual([{ ...note('Notes/Plan.md'), id: 'p' }])
  })
})
describe('a bookmark whose note is deleted', () => {
  const ROOT = '/Notes'
  test('goes with it, and comes back to the same place wherever the note comes back', () => {
    const marks = store()
    marks.put(ROOT, [note('a.md'), note('Other.md'), heading('Other.md', 'Goals'), note('z.md')])
    marks.gone('/Notes/Other.md', ROOT, 't1')
    expect(marks.of(ROOT)).toEqual([note('a.md'), note('z.md')])
    marks.cameBack('/Notes/Other 2.md', ROOT, 't1')
    expect(marks.of(ROOT)).toEqual([note('a.md'), note('Other 2.md'), heading('Other 2.md', 'Goals'), note('z.md')])
    marks.cameBack('/Notes/Third.md', ROOT, 't1')
    expect(marks.of(ROOT)).toHaveLength(4)
  })
  test('goes and comes back with its folder', () => {
    const marks = store()
    marks.put(ROOT, [folder('Work'), note('Work/x.md'), note('Workshop.md')])
    marks.gone('/Notes/Work', ROOT, 't2')
    expect(marks.of(ROOT)).toEqual([note('Workshop.md')])
    store().cameBack('/Notes/Job', ROOT, 't2')
    expect(store().of(ROOT)).toEqual([folder('Job'), note('Job/x.md'), note('Workshop.md')])
  })
  test('stays where another program wrote the file anew', () => {
    const marks = store()
    marks.put(ROOT, [note('a.md')])
    marks.gone('/Notes/a.md', ROOT)
    expect(marks.of(ROOT)).toEqual([note('a.md')])
  })
})
describe("the account's list meeting one it has not heard yet", () => {
  test('keeps what was kept here in its place, and what is moved here while another device adds one', () => {
    const [mail, news] = [note('Mail.url'), note('News.url')]
    const kept = store()
    void kept.adopt('/Notes', [], 'acct')
    kept.toggleAll([mail, news])
    void kept.adopt('/Notes', [], 'acct')
    expect(kept.list).toEqual([mail, news])
    void kept.adopt('/Notes', [mail, news], 'acct')
    kept.move(1, 0)
    void kept.adopt('/Notes', [mail, news, search('tea')], 'acct')
    expect(kept.list).toEqual([news, mail, search('tea')])
  })
})
