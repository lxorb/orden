import { describe, expect, test, vi } from 'vitest'

const { NoteDoc, Tab } = await import('./documents.svelte')
const { OpenDocuments } = await import('./open')
type Doc = import('./documents.svelte').NoteDoc
type DocumentStart = import('./documents.svelte').DocumentStart
const noteStart = (path: string | null, text = '', dirty = false): DocumentStart => ({
  kind: 'note',
  path,
  name: path?.split('/').pop() ?? 'Untitled',
  text,
  dirty,
})
function open() {
  const tabs: (typeof Tab)['prototype'][] = []
  const made: string[] = []
  const documents = new OpenDocuments(
    () => tabs,
    (start: DocumentStart) => {
      made.push(start.path ?? start.name)
      return new NoteDoc(start, () => undefined)
    },
  )
  let releasing: () => void = () => undefined
  const reading = new Promise<void>((resolve) => {
    releasing = resolve
  })
  const opener = (_path: string, text = '# a') => {
    return async (path: string): Promise<() => Doc> => {
      await reading
      return () => {
        const note = documents.make(noteStart(path, text))
        tabs.push(new Tab(note, 'p1'))
        return note
      }
    }
  }
  return { documents, tabs, made, opener, release: () => releasing() }
}
test('a canvas held by work and renamed into a notebook is open once, as the notebook', () => {
  const { documents, tabs } = open()
  const was = documents.make({ ...noteStart('/s/a.canvas', '{}'), kind: 'canvas' })
  tabs.push(new Tab(was, 'p1'))
  documents.hold(was)
  documents.follow({ op: 'moved', from: '/s/a.canvas', to: '/s/a.pages', kind: 'file', root: '/s' }, () => undefined)
  expect(documents.all.map((note) => note.kind)).toEqual(['pages'])
})
describe('a file being opened', () => {
  test('is one open however many ask for it at once', async () => {
    const { documents, made, opener, release } = open()
    const both = Promise.all([
      documents.opening('/s/a.md', opener('/s/a.md')),
      documents.opening('/s/a.md', opener('/s/a.md')),
    ])
    release()
    const [first, second] = await both
    expect(made).toEqual(['/s/a.md'])
    expect(first).toBe(second)
  })
  test('and is not read at all once it is open', async () => {
    const { documents, made, opener, release } = open()
    release()
    const first = await documents.opening('/s/a.md', opener('/s/a.md'))
    const again = await documents.opening('/s/a.md', opener('/s/a.md', '# something else'))
    expect(made).toEqual(['/s/a.md'])
    expect(again).toBe(first)
  })
  test('comes up under the name it was given while it was read, whatever is opened under the old one', async () => {
    const { documents, tabs, opener, release } = open()
    const coming = documents.opening('/s/a.md', opener('/s/a.md'))
    documents.follow({ op: 'moved', from: '/s/a.md', to: '/s/b.md', kind: 'file', root: '/s' }, () => undefined)
    expect(documents.opening('/s/b.md', opener('/s/b.md'))).toBe(coming)
    const other = documents.opening('/s/a.md', () =>
      Promise.resolve(() => {
        const note = documents.make(noteStart('/s/a.md', 'another file'))
        tabs.push(new Tab(note, 'p1'))
        return note
      }),
    )
    expect((await other)?.text).toBe('another file')
    release()
    const note = await coming
    expect([note?.path, note?.name, note?.text, documents.at('/s/b.md')]).toEqual(['/s/b.md', 'b.md', '# a', note])
    expect(documents.at('/s/a.md')).toBe(await other)
  })
  test('is not opened once it is removed while it was read', async () => {
    const { documents, made, opener, release } = open()
    const coming = documents.opening('/s/F/a.md', opener('/s/F/a.md'))
    documents.follow({ op: 'removed', path: '/s/F', kind: 'folder', root: '/s' }, () => undefined)
    release()
    expect([await coming, made]).toEqual([null, []])
  })
  test('while two files are two opens', async () => {
    const { documents, made, opener, release } = open()
    release()
    await documents.opening('/s/a.md', opener('/s/a.md'))
    await documents.opening('/s/b.md', opener('/s/b.md'))
    expect(made).toEqual(['/s/a.md', '/s/b.md'])
  })
  test('and a file that cannot be read leaves nothing behind to wait for', async () => {
    const { documents, made } = open()
    expect(await documents.opening('/s/gone.md', () => Promise.resolve(() => null))).toBeNull()
    expect(await documents.opening('/s/gone.md', () => Promise.resolve(() => null))).toBeNull()
    expect(made).toEqual([])
  })
})
describe('the document a file is open as', () => {
  test('is whichever pane is showing it', async () => {
    const { documents, tabs, opener, release } = open()
    release()
    const note = await documents.opening('/s/a.md', opener('/s/a.md'))
    if (note) tabs.push(new Tab(note, 'p2'))
    expect(documents.at('/s/a.md')).toBe(note)
    expect(documents.all).toEqual([note])
  })
  test('moves with a path that changes rather than leaving a second entry', async () => {
    const { documents, opener, release } = open()
    release()
    const note = await documents.opening('/s/a.md', opener('/s/a.md'))
    if (!note) throw new Error('the open did not happen')
    note.path = '/s/b.md'
    expect(documents.at('/s/a.md')).toBeNull()
    expect(documents.at('/s/b.md')).toBe(note)
  })
  test('and is nothing once no pane is showing it', async () => {
    const { documents, tabs, opener, release } = open()
    release()
    await documents.opening('/s/a.md', opener('/s/a.md'))
    tabs.length = 0
    expect(documents.at('/s/a.md')).toBeNull()
    expect(documents.all).toEqual([])
  })
  test('stays while a card shows it, and unshown while a write of it is owed', async () => {
    const owed: Doc[] = []
    const documents = new OpenDocuments(
      () => [],
      (start) => new NoteDoc(start, () => undefined),
      () => owed,
    )
    const read = vi.fn(() => Promise.resolve(() => documents.make(noteStart('/s/a.md'))))
    const [one, other] = await Promise.all([documents.glance('/s/a.md', read), documents.glance('/s/a.md', read)])
    if (!one || !other) throw new Error('no card')
    const { note } = one
    expect([read.mock.calls.length, other.note]).toEqual([1, note])
    one.letGo()
    expect([documents.at('/s/a.md'), documents.withKey(note.key), documents.shown]).toEqual([note, note, [note]])
    owed.push(note)
    other.letGo()
    expect([documents.at('/s/a.md'), documents.shown, documents.all]).toEqual([note, [], [note]])
    owed.length = 0
    expect(documents.at('/s/a.md')).toBeNull()
  })
  test('has no path left once its folder is removed while only a write of it is owed', () => {
    const note = new NoteDoc(noteStart('/s/F/a.md'), () => undefined)
    const documents = new OpenDocuments(
      () => [],
      () => note,
      () => [note],
    )
    documents.follow({ op: 'removed', path: '/s/F', kind: 'folder', root: '/s' }, () => undefined)
    expect(note.path).toBeNull()
  })
})
describe('making a document', () => {
  test('hands back the one the file is already open as', async () => {
    const { documents, made, opener, release } = open()
    release()
    const note = await documents.opening('/s/a.md', opener('/s/a.md'))
    const again = documents.make(noteStart('/s/a.md', '# and other words', true))
    expect(again).toBe(note)
    expect(made).toEqual(['/s/a.md'])
  })
  test('but a document with no file of its own is its own document', () => {
    const { documents, tabs, made } = open()
    const start = noteStart(null)
    const first = documents.make(start)
    tabs.push(new Tab(first, 'p1'))
    const second = documents.make(start)
    expect(second).not.toBe(first)
    expect(made).toHaveLength(2)
  })
})
describe('an arrangement being read', () => {
  const put = (documents: ReturnType<typeof open>['documents'], path: string, dirty = false) =>
    documents.put(new Tab(documents.make(noteStart(path, '# a', dirty)), 'p1'))
  test('holds its tabs as open ones until its panes are in the window', async () => {
    const { documents, made } = open()
    await documents.arranging(async () => {
      const tab = put(documents, '/s/a.md')
      tab.trail = ['/s/a.md']
      await documents.arranging(() => Promise.resolve())
      expect(documents.make(noteStart('/s/a.md'))).toBe(tab.note)
      documents.follow({ op: 'moved', from: '/s/a.md', to: '/s/b.md', kind: 'file', root: '/s' }, () => undefined)
      expect([tab.path, tab.name, tab.trail, documents.at('/s/b.md')]).toEqual([
        '/s/b.md',
        'b.md',
        ['/s/b.md'],
        tab.note,
      ])
    })
    expect(made).toEqual(['/s/a.md'])
    expect(documents.at('/s/b.md')).toBeNull()
  })
  test('lets a tab go whose file is removed, and keeps its unsaved words as a draft', async () => {
    const { documents } = open()
    await documents.arranging(() => {
      const [read, typed] = [put(documents, '/s/F/a.md'), put(documents, '/s/F/b.md', true)]
      documents.follow({ op: 'removed', path: '/s/F', kind: 'folder', root: '/s' }, () => undefined)
      expect([documents.still(read), documents.still(typed), typed.path, typed.doc]).toEqual([null, typed, null, '# a'])
      return Promise.resolve()
    })
  })
})
