import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { EditorState } from '@orden/editor'
import { changeOf } from '@orden/scan/search/replace'
import { withLook } from '../../../../test/look'
vi.stubGlobal('localStorage', memoryStorage())
const readOnly = new SpaceRoles()

const sent: { command: string; path: string; content: string }[] = []
const told: string[] = []
const disk = new Map<string, string>()
let holding: { command: string; until: Promise<void> } | null = null
const endings = { kept: false }
const keptEndings = (was: string | undefined, content: string) =>
  /^[^\n]*\r\n/.test(was ?? '') ? content.replace(/\r?\n/g, '\r\n') : content
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  platform: () => 'linux',
  isDesktop: false,
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
  invoke: withLook(async (command: string, args?: Record<string, unknown>) => {
    const path = typeof args?.path === 'string' ? args.path : ''
    const content = typeof args?.content === 'string' ? args.content : ''
    sent.push({ command, path, content })
    if (holding?.command === command) await holding.until
    if (command === 'read_note') {
      const held = disk.get(path)
      if (held === undefined) throw new Error('no such note')
      return held
    }
    if (command === 'file_there') return disk.has(path)
    if (command === 'write_note') disk.set(path, endings.kept ? keptEndings(disk.get(path), content) : content)
    return ''
  }),
}))
vi.mock('../../link-index/src/api', () => ({
  links: {
    wearing: () => Promise.resolve((path: string) => (disk.get(path) ?? '#').includes('#')),
    noteSaved: (path: string) => void told.push(`saved ${path}`),
  },
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => void told.push('nudged'), wrote: () => undefined } }))
const { replaceInNotes, retagNotes, toggleTaskAt, writeNoteText } = await import('./note-text')
const { FileActions } = await import('../../file-undo/src/api')
const { undoLastFileAction } = await import('./undoing')
type PutsBack = import('./undoing').PutsBack
const { NoteDoc } = await import('../../documents/src/api')
const { meetAcross } = await import('../../documents/src/api')
const { writesAsTold } = await import('../../../../test/writes-as-told')
const { protection } = await import('../../protect/src/protection.svelte')
type HoldsNotes = Parameters<typeof replaceInNotes>[0]
type Doc = import('../../documents/src/api').NoteDoc
const { Saving } = await import('./saving.svelte')
const idle = {
  isShown: () => false,
  keep: () => undefined,
  scheduleSession: () => undefined,
  persist: () => undefined,
  wroteAll: () => undefined,
  loadTree: () => Promise.resolve(),
  nameTaken: () => () => false,
  born: () => undefined,
  touched: () => undefined,
  fileCame: () => Promise.resolve(),
  keepPaper: () => Promise.resolve(),
}
const SPACE = '/space'
function space(notes: Record<string, string>, openAt?: string) {
  disk.clear()
  for (const [path, text] of Object.entries(notes)) disk.set(path, text)
  const edits: string[] = []
  const open = openAt ? [openNote(openAt, notes[openAt] ?? '')] : []
  for (const note of open) {
    const edited = note.edited.bind(note)
    note.edited = (changes, after, written) => {
      edits.push(after)
      edited(changes, after, written)
    }
  }
  const ws = {
    activeSpace: { id: 's', name: 'Space', root: SPACE },
    notes: Object.keys(notes).map((path) => ({ path })),
    documents: open,
    documentAt: (path: string) => open.find((one) => one.path === path) ?? null,
    undone: new FileActions(),
    loadTree: () => Promise.resolve(),
    takesWritesAt: () => Promise.resolve(true),
    saveNow: (note: Doc, path: string, first?: () => Promise<unknown>) => saving.now(note, path, first),
  }
  const saving = new Saving({ tabs: [], documents: open, active: null, previewTabId: null, ...idle })
  return { ws: ws as unknown as HoldsNotes, edits, saving }
}
const A = `${SPACE}/a.md`
const B = `${SPACE}/b.md`
const change = (path: string, before = 'before', was = before, now = 'after') => {
  const from = before.indexOf(was)
  return changeOf(path, before, [{ from, to: from + was.length, insert: now }])
}
const written = () => sent.filter((one) => one.command === 'write_note').map((one) => one.path)
beforeEach(() => {
  meetAcross(writesAsTold)
  sent.length = 0
  told.length = 0
  holding = null
  readOnly.clear()
})
describe('a replacement across the space', () => {
  test('keeps what was there, writes what is, says so once, and is one step to undo', async () => {
    const { ws } = space({ [A]: 'before' })
    await replaceInNotes(ws, [change(A)])
    expect(sent).toEqual([
      { command: 'read_note', path: A, content: '' },
      { command: 'snapshot_note', path: A, content: 'before' },
      { command: 'write_note', path: A, content: 'after' },
    ])
    expect(told).toEqual([`saved ${A}`, 'nudged'])
    const edits = [{ from: 0, to: 5, insert: 'before' }]
    expect(ws.undone.stack).toEqual([
      { kind: 'replace', notes: [{ path: A, content: 'before', after: 'after', edits }] },
    ])
  })
  test('one note that will not be written stops no other, is named, and Undo knows the ones that were', async () => {
    const { ws } = space({ [A]: 'before', [B]: 'before' })
    const full = () => {
      throw new Error('the disk is full')
    }
    const both = [change(A), change(B)]
    vi.spyOn(disk, 'set').mockImplementationOnce(full)
    await expect(replaceInNotes(ws, both)).rejects.toThrow('a could not be written.')
    expect([...disk.values()]).toEqual(['before', 'after'])
    expect(ws.undone.stack).toMatchObject([{ notes: [{ path: B }] }])
    told.length = 0
    disk.set(B, 'before')
    vi.spyOn(disk, 'set').mockImplementationOnce(full).mockImplementationOnce(full)
    await expect(replaceInNotes(ws, both)).rejects.toThrow('a, b could not be written.')
    expect(told).toEqual([])
  })
  test('writes no file that is not a note, unless the caller says it may', async () => {
    const link = `${SPACE}/Docs.url`
    const { ws } = space({ [link]: 'before' })
    await replaceInNotes(ws, [change(link)])
    expect([written(), ws.undone.stack]).toEqual([[], []])
    await replaceInNotes(ws, [change(link)], { anyFile: true })
    expect(written()).toEqual([link])
  })
  test('leaves a note of a space shared to be read, and one that is locked, unless it goes through locks', async () => {
    const [theirs, shut] = ['/theirs/a.md', `${SPACE}/Diary.md`]
    const { ws } = space({ [theirs]: 'before', [shut]: 'before', [A]: 'before' })
    readOnly.add('/theirs')
    protection.set(SPACE, shut, 'password')
    try {
      expect(await replaceInNotes(ws, [change(theirs), change(shut), change(A)])).toBe(1)
      expect([...disk.values()]).toEqual(['before', 'before', 'after'])
      expect(await replaceInNotes(ws, [change(theirs), change(shut)], { throughLocks: true })).toBe(1)
      expect([...disk.values()]).toEqual(['before', 'after', 'after'])
    } finally {
      protection.set(SPACE, shut, null)
    }
  })
})
describe('a task ticked from a row', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 7, 10, 0))
    return () => vi.useRealTimers()
  })
  const fenced = '# Syntax\n```md\n- [ ] example\n```\n~~~\n- [ ] also\n~~~\n'
  test.each<[string, string, number, string | null, string?]>([
    ['reads the line again', '# to do\n\n- [ ] wash up\n', 2, '# to do\n\n- [x] wash up\n'],
    ['clears one that is ticked', '- [x] done\n', 0, '- [ ] done\n'],
    [
      'brings a recurring one back above',
      '- [ ] a 🔁 every week 📅 2026-10-05\n',
      0,
      '- [ ] a 🔁 every week 📅 2026-10-12\n- [x] a 🔁 every week 📅 2026-10-05\n',
    ],
    ['leaves a line that holds no box now', '# to do\n\njust words\n', 2, null],
    ['leaves a line the note does not have', '- [ ] one\n', 40, null],
    ['leaves a box in a code fence', fenced, 2, null],
    ['leaves a box in the fence after it', fenced, 5, null],
    [
      'finds its task when a tick above moved the lines',
      '- [ ] new\n- [ ] A\n- [ ] B\n',
      1,
      '- [ ] new\n- [ ] A\n- [x] B\n',
      'B',
    ],
    [
      'finds it by the words a search shows, its marks stored apart',
      '- [ ] U\u0308b\n',
      0,
      '- [x] U\u0308b\n',
      '\u00dcb',
    ],
    ['leaves the line it was on when its task went', '- [ ] new\n', 0, null, 'gone'],
  ])('%s', async (_what, words, line, after, task) => {
    const { taskHash } = await import('@orden/bases')
    const { ws } = space({ [A]: words })
    expect(await toggleTaskAt(ws, A, line, task && taskHash(task))).toBe(after !== null)
    expect(disk.get(A)).toBe(after ?? words)
  })
  test('two boxes pressed at once are both ticked', async () => {
    const { taskHash } = await import('@orden/bases')
    const { ws } = space({ [A]: '- [ ] A 🔁 every day 📅 2026-11-04\n- [ ] B\n' })
    await Promise.all([toggleTaskAt(ws, A, 0, taskHash('A')), toggleTaskAt(ws, A, 1, taskHash('B'))])
    expect(disk.get(A)).toBe('- [ ] A 🔁 every day 📅 2026-11-05\n- [x] A 🔁 every day 📅 2026-11-04\n- [x] B\n')
  })
})
describe('a tag renamed everywhere', () => {
  test('rewrites every note that wears it, and only those, as one thing to undo', async () => {
    const [plain, below, gone] = [B, `${SPACE}/c.md`, `${SPACE}/gone.md`]
    const { ws } = space({ [A]: 'Plan #work\n', [plain]: 'Nothing tagged\n', [below]: 'Also #work/q3\n', [gone]: '' })
    disk.delete(gone)
    for (const name of ['2024', 'a.b', 'a,b', 'a!']) expect(await retagNotes(ws, 'work', name)).toBe(0)
    expect(written()).toEqual([])
    expect(await retagNotes(ws, 'work', 'job')).toBe(2)
    expect([...disk.values()]).toEqual(['Plan #job\n', 'Nothing tagged\n', 'Also #job/q3\n'])
    expect(written()).toEqual([A, below])
    expect(sent.some((one) => one.path === plain)).toBe(false)
    expect(ws.undone.stack.map((one) => one.kind)).toEqual(['replace'])
  })
  test('reads an open note as it stands on screen, not as it was saved', async () => {
    const { ws, edits } = space({ [A]: 'Typed #work\n' }, A)
    disk.set(A, 'Saved\n')
    expect(await retagNotes(ws, 'work', null)).toBe(1)
    expect(edits).toEqual(['Typed\n'])
  })
})
test('a note written whole goes in as the one span it changed by, a version kept first, and not at all where nothing changed', async () => {
  const { ws, edits } = space({ [A]: 'the plan for monday' }, A)
  await writeNoteText(ws, A, 'the plan for monday', 'the plan for monday')
  expect(sent).toEqual([])
  await writeNoteText(ws, A, 'the plan for monday', 'the plan for tuesday')
  expect(edits).toEqual(['the plan for tuesday'])
  expect(sent).toEqual([
    { command: 'snapshot_note', path: A, content: 'the plan for monday' },
    { command: 'write_note', path: A, content: 'the plan for tuesday' },
  ])
  expect(ws.undone.stack).toMatchObject([{ notes: [{ edits: [{ from: 13, to: 17, insert: 'mon' }] }] }])
})
function openNote(path: string, words: string) {
  return new NoteDoc(
    { kind: 'note', path, name: path.split('/').at(-1) ?? path, text: words, dirty: false },
    () => undefined,
  )
}
function typedIn(path: string, words: string) {
  const { ws } = space({ [path]: words })
  const note = openNote(path, words)
  const view = {
    state: EditorState.create({ doc: note.live.text }),
    dispatch(spec: Parameters<EditorState['update']>[0]) {
      view.state = view.state.update(spec).state
    },
  }
  note.live.join(view)
  const held = ws as unknown as { documents: unknown[]; documentAt: (at: string) => unknown }
  held.documents = [note]
  held.documentAt = (at: string) => (at === path ? note : null)
  const type = (at: number, insert: string) => {
    const made = view.state.update({ changes: { from: at, insert } })
    view.state = made.state
    note.live.local(made.changes, made.state.selection, view)
  }
  const live = () => note.live.text.toString()
  return { ws, note, type, live }
}
function hold(command: string): () => void {
  const held = { release: () => undefined as unknown }
  const until = new Promise<void>((resolve) => (held.release = resolve))
  holding = { command, until }
  return () => void held.release()
}
describe('a replacement while the reader types', () => {
  const NOTE = `${SPACE}/plan.md`
  test('keeps a keystroke typed while the version was being kept', async () => {
    const { ws, note, type, live } = typedIn(NOTE, 'the plan for monday')
    const release = hold('snapshot_note')
    const writing = writeNoteText(ws, NOTE, 'the plan for monday', 'the plan for tuesday')
    type(0, 'Re: ')
    release()
    await writing
    expect(live()).toBe('Re: the plan for tuesday')
    expect(note.text).toBe('Re: the plan for tuesday')
    expect(disk.get(NOTE) === live() || note.dirty).toBe(true)
  })
  test('keeps a keystroke typed between the read and the write', async () => {
    const { ws, note, type, live } = typedIn(NOTE, 'the plan for monday')
    type(0, 'Re: ')
    await writeNoteText(ws, NOTE, 'the plan for monday', 'the plan for tuesday')
    expect(live()).toBe('Re: the plan for tuesday')
    expect(note.text).toBe('Re: the plan for tuesday')
    expect(disk.get(NOTE) === live() || note.dirty).toBe(true)
    expect(ws.undone.stack).toEqual([
      {
        kind: 'replace',
        notes: [
          {
            path: NOTE,
            content: 'Re: the plan for monday',
            after: 'Re: the plan for tuesday',
            edits: [{ from: 17, to: 21, insert: 'mon' }],
          },
        ],
      },
    ])
  })
  test('keeps a keystroke typed in one note while another is being written', async () => {
    const { ws, type, live } = typedIn(NOTE, '- [ ] call #work')
    disk.set(`${SPACE}/other.md`, 'also #work')
    const notes = ws as unknown as { notes: { path: string }[] }
    notes.notes = [{ path: `${SPACE}/other.md` }, { path: NOTE }]
    const release = hold('snapshot_note')
    const renaming = retagNotes(ws, 'work', 'job')
    await new Promise((resolve) => setTimeout(resolve, 0))
    type(6, 'now ')
    release()
    await renaming
    expect(disk.get(`${SPACE}/other.md`)).toBe('also #job')
    expect(live()).toBe('- [ ] now call #job')
  })
})
describe('an open file with Windows line endings', () => {
  beforeEach(() => {
    endings.kept = true
    return () => {
      endings.kept = false
    }
  })
  const URL_FILE = `${SPACE}/Site.url`
  const SHORTCUT =
    '[InternetShortcut]\r\nURL=https://example.com/\r\nTitle=Site\r\nOrden-Added=2026-09-13T08:00:00.000Z\r\n'
  const CHOSEN = `${SHORTCUT}Orden-Chosen-Icon=rocket\r\n`
  test('takes an edit where it was worked out, on the disk and in the editor', async () => {
    const { ws, note, live } = typedIn(URL_FILE, SHORTCUT)
    await replaceInNotes(
      ws,
      [
        {
          path: URL_FILE,
          before: SHORTCUT,
          after: CHOSEN,
          edits: [{ from: SHORTCUT.length, to: SHORTCUT.length, insert: 'Orden-Chosen-Icon=rocket\r\n' }],
          back: [{ from: SHORTCUT.length, to: CHOSEN.length, insert: '' }],
        },
      ],
      { anyFile: true },
    )
    expect(disk.get(URL_FILE)).toBe(CHOSEN)
    expect(live()).toBe(CHOSEN.replace(/\r\n/g, '\n'))
    expect(note.text).toBe(CHOSEN.replace(/\r\n/g, '\n'))
    await undoLastFileAction(ws as unknown as PutsBack)
    expect(disk.get(URL_FILE)).toBe(SHORTCUT)
    expect(live()).toBe(SHORTCUT.replace(/\r\n/g, '\n'))
  })
  test('and an edit handed straight to the document is in the file’s count too', () => {
    const note = openNote(URL_FILE, SHORTCUT)
    const at = SHORTCUT.indexOf('Title=')
    note.edited([{ from: at, to: at + 6, insert: 'Name=' }], SHORTCUT.replace('Title=', 'Name='))
    expect(note.live.text.toString()).toBe(SHORTCUT.replace('Title=', 'Name=').replace(/\r\n/g, '\n'))
  })
})
describe('a replacement taken back while the reader types', () => {
  const NOTE = `${SPACE}/plan.md`
  test('keeps what was typed after it, in an open note', async () => {
    const { ws, note, type, live } = typedIn(NOTE, 'the plan for monday')
    await writeNoteText(ws, NOTE, 'the plan for monday', 'the plan for tuesday')
    type(0, 'Re: ')
    await undoLastFileAction(ws as unknown as PutsBack)
    expect(live()).toBe('Re: the plan for monday')
    expect(note.text).toBe('Re: the plan for monday')
    expect(disk.get(NOTE) === live() || note.dirty).toBe(true)
  })
})
describe('a closed note written to after the change was worked out', () => {
  const lf = change(A, 'one\nthe plan #two words#\nthree\n', '#two words#', '#two-words')
  test('is left alone where what was written overlaps the change', async () => {
    const { ws } = space({ [A]: 'one\nthe plan #two words and more#\nthree\n' })
    await replaceInNotes(ws, [lf])
    expect([written(), ws.undone.stack]).toEqual([[], []])
  })
  test.each([
    ['one\r\nthe plan #two words#\r\nthree\r\n', undefined],
    ['Re: one\r\nthe plan #two words#\r\nthree\r\n', undefined],
    ['one\r\nthe plan #two words#\nthree\r\n', 'Re: one\r\nthe plan #two-words\r\nthree\r\n'],
    ['one\nthe plan #two words#\r\nthree\n', 'Re: one\nthe plan #two-words\r\nthree\n'],
  ])('takes the change and its undo around that, and keeps every line ending of %j', async (words, since) => {
    const { ws } = space({ [A]: words })
    expect(await replaceInNotes(ws, [lf])).toBe(1)
    const after = words.replace('#two words#', '#two-words')
    expect(disk.get(A)).toBe(after)
    if (since) disk.set(A, since)
    await undoLastFileAction(ws as unknown as PutsBack)
    expect(disk.get(A)).toBe((since ?? after).replace('#two-words', '#two words#'))
  })
  test('writes a line it adds the way the file writes them', async () => {
    const { ws } = space({ [A]: 'one\r\ntwo\r\n' })
    await replaceInNotes(ws, [change(A, 'one\ntwo\n', 'one\n', 'one\nnew\nmore\n')])
    expect(disk.get(A)).toBe('one\r\nnew\r\nmore\r\ntwo\r\n')
  })
  test('is not made again when it has gone', async () => {
    const { ws } = space({})
    await replaceInNotes(ws, [change(A)])
    expect(disk.has(A)).toBe(false)
  })
})
