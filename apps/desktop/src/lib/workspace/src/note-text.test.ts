import { SpaceRoles } from '../../../../test/roles'
import { memoryStorage } from '../../../../test/disk'
import type { Was } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EditorState } from '@orden/editor'
import { changeOf } from '@orden/scan/search/replace'
import { tokenOf, withLook } from '../../../../test/look'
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
const { noteText, replaceInNotes, retagNotes, toggleTaskAt, writeNoteText } = await import('./note-text')
const { FileActions } = await import('../../file-undo/src/api')
const { undoLastFileAction } = await import('./undoing')
type PutsBack = import('./undoing').PutsBack
const { NoteDoc } = await import('../../documents/src/api')
const { meetAcross } = await import('../../documents/src/api')
const { writesAsTold } = await import('../../../../test/writes-as-told')
const { protection } = await import('../../protect/src/protection.svelte')
const { unlocks } = await import('../../protect/src/unlocked.svelte')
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
    persist: () => undefined,
    takesWritesAt: () => Promise.resolve(true),
    saveNow: (note: Doc, path: string, first?: () => Promise<unknown>) => saving.now(note, path, first),
  }
  const saving = new Saving({ tabs: [], documents: open, active: null, previewTabId: null, ...idle })
  return { ws: ws as unknown as HoldsNotes, edits, saving }
}
beforeEach(() => {
  meetAcross(writesAsTold)
  sent.length = 0
  told.length = 0
  holding = null
  readOnly.clear()
})
describe('a replacement across the space', () => {
  test('keeps what was there, writes what is, and says so once', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'before' })
    await replaceInNotes(ws, [
      {
        path: `${SPACE}/a.md`,
        before: 'before',
        after: 'after',
        edits: [{ from: 0, to: 6, insert: 'after' }],
        back: [{ from: 0, to: 5, insert: 'before' }],
      },
    ])
    expect(sent).toEqual([
      { command: 'read_note', path: `${SPACE}/a.md`, content: '' },
      { command: 'snapshot_note', path: `${SPACE}/a.md`, content: 'before' },
      { command: 'write_note', path: `${SPACE}/a.md`, content: 'after' },
    ])
    expect(told).toEqual([`saved ${SPACE}/a.md`, 'nudged'])
    expect(ws.undone.stack).toEqual([
      {
        kind: 'replace',
        notes: [
          {
            path: `${SPACE}/a.md`,
            content: 'before',
            after: 'after',
            edits: [{ from: 0, to: 5, insert: 'before' }],
          },
        ],
      },
    ])
  })
  test('hands an open note the words that changed rather than the whole note', async () => {
    const { ws, edits } = space({ [`${SPACE}/a.md`]: 'before' }, `${SPACE}/a.md`)
    await replaceInNotes(ws, [
      {
        path: `${SPACE}/a.md`,
        before: 'before',
        after: 'after',
        edits: [{ from: 0, to: 6, insert: 'after' }],
        back: [{ from: 0, to: 5, insert: 'before' }],
      },
    ])
    expect(edits).toEqual(['after'])
  })
  test('and however many notes it touched, it is one thing to undo', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'x', [`${SPACE}/b.md`]: 'x' })
    await replaceInNotes(
      ws,
      ['a', 'b'].map((name) => ({
        path: `${SPACE}/${name}.md`,
        before: 'x',
        after: 'y',
        edits: [{ from: 0, to: 1, insert: 'y' }],
        back: [{ from: 0, to: 1, insert: 'x' }],
      })),
    )
    expect(ws.undone.stack).toHaveLength(1)
  })
  test('one note that will not be written stops no other, is named, and Undo knows the ones that were', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'x', [`${SPACE}/b.md`]: 'x' })
    vi.spyOn(disk, 'set').mockImplementationOnce(() => {
      throw new Error('the disk is full')
    })
    const all = ['a', 'b'].map((name) => changeOf(`${SPACE}/${name}.md`, 'x', [{ from: 0, to: 1, insert: 'y' }]))
    await expect(replaceInNotes(ws, all)).rejects.toThrow('a could not be written.')
    expect([...disk.values()]).toEqual(['x', 'y'])
    expect(ws.undone.stack).toMatchObject([{ notes: [{ path: `${SPACE}/b.md` }] }])
    told.length = 0
    disk.set(`${SPACE}/b.md`, 'x')
    const full = () => {
      throw new Error('the disk is full')
    }
    vi.spyOn(disk, 'set').mockImplementationOnce(full).mockImplementationOnce(full)
    await expect(replaceInNotes(ws, all)).rejects.toThrow('a, b could not be written.')
    expect(told).toEqual([])
  })
  test('writes no file that is not a note, unless the caller says it may', async () => {
    const shortcut = '[InternetShortcut]\r\nOrden-Icon=star\r\n'
    const { ws } = space({ [`${SPACE}/Docs.url`]: shortcut })
    const change = {
      path: `${SPACE}/Docs.url`,
      before: shortcut,
      after: shortcut.replace('star', 'moon'),
      edits: [{ from: 31, to: 35, insert: 'moon' }],
      back: [{ from: 31, to: 35, insert: 'star' }],
    }
    await replaceInNotes(ws, [change])
    expect(sent.filter((one) => one.command === 'write_note')).toEqual([])
    expect(ws.undone.stack).toEqual([])
    await replaceInNotes(ws, [change], { anyFile: true })
    expect(sent.filter((one) => one.command === 'write_note')).toHaveLength(1)
  })
  test('and nothing at all where there is nothing to change', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'x' })
    await replaceInNotes(ws, [])
    expect(sent).toEqual([])
    expect(ws.undone.stack).toEqual([])
  })
})
describe('a space shared to be read', () => {
  const change = (path: string) => ({
    path,
    before: 'before',
    after: 'after',
    edits: [{ from: 0, to: 6, insert: 'after' }],
    back: [{ from: 0, to: 5, insert: 'before' }],
  })
  test('takes no replacement, and none is counted as done', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'before' })
    readOnly.add(SPACE)
    expect(await replaceInNotes(ws, [change(`${SPACE}/a.md`)])).toBe(0)
    expect(sent).toEqual([])
    expect(disk.get(`${SPACE}/a.md`)).toBe('before')
    expect(ws.undone.stack).toHaveLength(0)
  })
  test('while the notes of a space that may be written in still take theirs', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'before', '/theirs/b.md': 'before' })
    disk.set('/theirs/b.md', 'before')
    readOnly.add('/theirs')
    expect(await replaceInNotes(ws, [change('/theirs/b.md'), change(`${SPACE}/a.md`)])).toBe(1)
    expect(disk.get(`${SPACE}/a.md`)).toBe('after')
    expect(disk.get('/theirs/b.md')).toBe('before')
    expect(sent.some((one) => one.path === '/theirs/b.md')).toBe(false)
  })
  test('a row keeps its own task when a tick above it has moved the lines', async () => {
    const { taskHash } = await import('@orden/bases')
    const { ws } = space({ [`${SPACE}/todo.md`]: '- [ ] new\n- [ ] Alpha\n- [ ] Bravo\n' })
    expect(await toggleTaskAt(ws, `${SPACE}/todo.md`, 1, taskHash('Bravo'))).toBe(true)
    const said = (await noteText(ws, `${SPACE}/todo.md`)) ?? ''
    expect(said).toMatch(/^- \[ \] new\n- \[ \] Alpha\n- \[x\] Bravo/)
    expect(await toggleTaskAt(ws, `${SPACE}/todo.md`, 0, taskHash('gone'))).toBe(false)
  })
  test('a task whose marks are stored apart is ticked by the words a search shows', async () => {
    const { taskHash } = await import('@orden/bases')
    const { ws } = space({ [`${SPACE}/todo.md`]: '- [ ] U\u0308bung\n' })
    expect(await toggleTaskAt(ws, `${SPACE}/todo.md`, 0, taskHash('\u00dcbung'))).toBe(true)
  })
  test('a box inside a code fence is an example, never ticked', async () => {
    const path = `${SPACE}/syntax.md`
    const body = '# Syntax\n```md\n- [ ] example\n```\n~~~\n- [ ] also\n~~~\n'
    const { ws } = space({ [path]: body })
    expect(await toggleTaskAt(ws, path, 2)).toBe(false)
    expect(await toggleTaskAt(ws, path, 5)).toBe(false)
    expect(await noteText(ws, path)).toBe(body)
  })
  test('two boxes pressed at once are both ticked', async () => {
    const { taskHash } = await import('@orden/bases')
    const path = `${SPACE}/todo.md`
    const { ws } = space({ [path]: '- [ ] Alpha 🔁 every day 📅 2026-11-04\n- [ ] Bravo\n' })
    await Promise.all([toggleTaskAt(ws, path, 0, taskHash('Alpha')), toggleTaskAt(ws, path, 1, taskHash('Bravo'))])
    const said = (await noteText(ws, path)) ?? ''
    expect(said).toMatch(/- \[x\] Bravo/)
    expect(said).toMatch(/- \[x\] Alpha/)
    expect(said.split('\n').filter((one) => one.startsWith('- [ ] Alpha'))).toHaveLength(1)
  })
  test('a tick that never answers holds the next ones up for a while, not for good', async () => {
    const { taskHash } = await import('@orden/bases')
    const path = `${SPACE}/todo.md`
    const { ws } = space({ [path]: '- [ ] Alpha\n- [ ] Bravo\n- [ ] Before\n' })
    expect(await toggleTaskAt(ws, path, 2, taskHash('Before'))).toBe(true)
    vi.useFakeTimers()
    try {
      holding = { command: 'read_note', until: new Promise(() => undefined) }
      void toggleTaskAt(ws, path, 0, taskHash('Alpha'))
      await vi.advanceTimersByTimeAsync(1000)
      holding = null
      let done = false
      const next = toggleTaskAt(ws, path, 1, taskHash('Bravo')).then((one) => ((done = true), one))
      await vi.advanceTimersByTimeAsync(1000)
      expect(done).toBe(false)
      await vi.advanceTimersByTimeAsync(60_000)
      expect(done).toBe(true)
      expect(await next).toBe(true)
    } finally {
      vi.useRealTimers()
    }
    expect(disk.get(path)).toContain('- [x] Bravo')
  })
  test('ticks no task', async () => {
    const { ws } = space({ [`${SPACE}/todo.md`]: '- [ ] wash up\n' })
    readOnly.add(SPACE)
    expect(await toggleTaskAt(ws, `${SPACE}/todo.md`, 0)).toBe(false)
    expect(disk.get(`${SPACE}/todo.md`)).toBe('- [ ] wash up\n')
    expect(sent.filter((one) => one.command !== 'read_note')).toEqual([])
  })
  test('renames no tag, and counts no note as renamed', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'Plan #work\n' })
    readOnly.add(SPACE)
    expect(await retagNotes(ws, 'work', 'job')).toBe(0)
    expect(disk.get(`${SPACE}/a.md`)).toBe('Plan #work\n')
  })
  test('nor is a note written from a hover card', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'before' })
    readOnly.add(SPACE)
    await writeNoteText(ws, `${SPACE}/a.md`, 'before', 'after')
    expect(disk.get(`${SPACE}/a.md`)).toBe('before')
  })
})
describe("a note's words as they stand", () => {
  test('are what is on screen when it is open, unwritten and all', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'on disk' }, `${SPACE}/a.md`)
    disk.set(`${SPACE}/a.md`, 'on disk')
    expect(await noteText(ws, `${SPACE}/a.md`)).toBe('on disk')
    expect(sent).toEqual([])
  })
  test('are read off the disk otherwise', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'on disk' })
    expect(await noteText(ws, `${SPACE}/a.md`)).toBe('on disk')
    expect(sent.map((one) => one.command)).toEqual(['read_note'])
  })
  test('and nothing at all for a note that is not there', async () => {
    const { ws } = space({})
    expect(await noteText(ws, `${SPACE}/gone.md`)).toBeNull()
  })
})
describe('a task ticked from a row', () => {
  const NOTE = `${SPACE}/todo.md`
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(2026, 9, 7, 10, 0))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  test('reads the line again rather than trusting the row', async () => {
    const { ws } = space({ [NOTE]: '# to do\n\n- [ ] wash up\n- [x] done\n' })
    expect(await toggleTaskAt(ws, NOTE, 2)).toBe(true)
    expect(disk.get(NOTE)).toBe('# to do\n\n- [x] wash up\n- [x] done\n')
  })
  test('and a recurring one comes back above, in the same write', async () => {
    const { ws } = space({ [NOTE]: '- [ ] gym 🔁 every week 📅 2026-10-05\n' })
    expect(await toggleTaskAt(ws, NOTE, 0)).toBe(true)
    expect(disk.get(NOTE)).toBe('- [ ] gym 🔁 every week 📅 2026-10-12\n- [x] gym 🔁 every week 📅 2026-10-05\n')
  })
  test('and clears one that is ticked', async () => {
    const { ws } = space({ [NOTE]: '- [x] done\n' })
    expect(await toggleTaskAt(ws, NOTE, 0)).toBe(true)
    expect(disk.get(NOTE)).toBe('- [ ] done\n')
  })
  test('and says no where the line the row named holds no box now', async () => {
    const { ws } = space({ [NOTE]: '# to do\n\njust words\n' })
    expect(await toggleTaskAt(ws, NOTE, 2)).toBe(false)
    expect(sent.every((one) => one.command === 'read_note')).toBe(true)
  })
  test('and says no for a line the note does not have', async () => {
    const { ws } = space({ [NOTE]: '- [ ] one\n' })
    expect(await toggleTaskAt(ws, NOTE, 40)).toBe(false)
  })
})
describe('a tag renamed everywhere', () => {
  test('rewrites every note that wears it, and only those, as one thing to undo', async () => {
    const { ws } = space({
      [`${SPACE}/a.md`]: 'Plan #work\n',
      [`${SPACE}/b.md`]: 'Nothing tagged\n',
      [`${SPACE}/c.md`]: 'Also #work/q3\n',
      [`${SPACE}/gone.md`]: '',
    })
    disk.delete(`${SPACE}/gone.md`)
    for (const name of ['2024', 'a.b', 'a,b', 'a!']) expect(await retagNotes(ws, 'work', name)).toBe(0)
    expect(disk.get(`${SPACE}/a.md`)).toBe('Plan #work\n')
    expect(await retagNotes(ws, 'work', 'job')).toBe(2)
    expect(disk.get(`${SPACE}/a.md`)).toBe('Plan #job\n')
    expect(disk.get(`${SPACE}/b.md`)).toBe('Nothing tagged\n')
    expect(disk.get(`${SPACE}/c.md`)).toBe('Also #job/q3\n')
    expect(sent.filter((one) => one.command === 'write_note').map((one) => one.path)).toEqual([
      `${SPACE}/a.md`,
      `${SPACE}/c.md`,
    ])
    expect(sent.some((one) => one.path === `${SPACE}/b.md`)).toBe(false)
    expect(ws.undone.stack).toHaveLength(1)
    expect(ws.undone.last?.kind).toBe('replace')
  })
  test('reads an open note as it stands on screen, not as it was saved', async () => {
    const { ws, edits } = space({ [`${SPACE}/a.md`]: 'Typed #work\n' }, `${SPACE}/a.md`)
    disk.set(`${SPACE}/a.md`, 'Saved\n')
    expect(await retagNotes(ws, 'work', null)).toBe(1)
    expect(edits).toEqual(['Typed\n'])
  })
})
describe('a note written from a hover card', () => {
  test('goes in as the one span it changed by, not as the note again', async () => {
    const { ws, edits } = space({ [`${SPACE}/a.md`]: 'the plan for monday' }, `${SPACE}/a.md`)
    await writeNoteText(ws, `${SPACE}/a.md`, 'the plan for monday', 'the plan for tuesday')
    expect(sent).toEqual([
      { command: 'snapshot_note', path: `${SPACE}/a.md`, content: 'the plan for monday' },
      { command: 'write_note', path: `${SPACE}/a.md`, content: 'the plan for tuesday' },
    ])
    expect(edits).toEqual(['the plan for tuesday'])
    expect(ws.undone.stack).toEqual([
      {
        kind: 'replace',
        notes: [
          {
            path: `${SPACE}/a.md`,
            content: 'the plan for monday',
            after: 'the plan for tuesday',
            edits: [{ from: 13, to: 17, insert: 'mon' }],
          },
        ],
      },
    ])
  })
  test('and is one thing to undo, which puts the words back', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'one\ntwo\n' })
    await writeNoteText(ws, `${SPACE}/a.md`, 'one\ntwo\n', 'one\ntwo\nthree\n')
    const undo = ws.undone.stack[0]
    expect(undo?.kind).toBe('replace')
    expect(told).toEqual([`saved ${SPACE}/a.md`, 'nudged'])
  })
  test('writes nothing at all where nothing was typed', async () => {
    const { ws } = space({ [`${SPACE}/a.md`]: 'unchanged' })
    await writeNoteText(ws, `${SPACE}/a.md`, 'unchanged', 'unchanged')
    expect(sent).toEqual([])
    expect(ws.undone.stack).toEqual([])
  })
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
    const before = await noteText(ws, NOTE)
    if (before === null) throw new Error('the note is open')
    const release = hold('snapshot_note')
    const writing = writeNoteText(ws, NOTE, before, 'the plan for tuesday')
    type(0, 'Re: ')
    release()
    await writing
    expect(live()).toBe('Re: the plan for tuesday')
    expect(note.text).toBe('Re: the plan for tuesday')
    expect(disk.get(NOTE) === live() || note.dirty).toBe(true)
  })
  test('keeps a keystroke typed between the read and the write', async () => {
    const { ws, note, type, live } = typedIn(NOTE, 'the plan for monday')
    const before = await noteText(ws, NOTE)
    if (before === null) throw new Error('the note is open')
    type(0, 'Re: ')
    await writeNoteText(ws, NOTE, before, 'the plan for tuesday')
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
  test('and in a note that was closed again after the typing was written', async () => {
    const { ws } = space({ [NOTE]: 'the plan for monday' })
    await writeNoteText(ws, NOTE, 'the plan for monday', 'the plan for tuesday')
    disk.set(NOTE, 'Re: the plan for tuesday')
    await undoLastFileAction(ws as unknown as PutsBack)
    expect(disk.get(NOTE)).toBe('Re: the plan for monday')
  })
})
describe('a closed note written to after the change was worked out', () => {
  const NOTE = `${SPACE}/plan.md`
  const change = {
    path: NOTE,
    before: 'the plan #two words#',
    after: 'the plan #two-words',
    edits: [{ from: 9, to: 20, insert: '#two-words' }],
    back: [{ from: 9, to: 19, insert: '#two words#' }],
  }
  test('keeps what was written meanwhile, and the change goes on around it', async () => {
    const { ws } = space({ [NOTE]: change.before })
    disk.set(NOTE, 'Re: the plan #two words#')
    await replaceInNotes(ws, [change])
    expect(disk.get(NOTE)).toBe('Re: the plan #two-words')
    expect(sent).toContainEqual({
      command: 'snapshot_note',
      path: NOTE,
      content: 'Re: the plan #two words#',
    })
  })
  test('and leaves the note alone where what was written overlaps the change', async () => {
    const { ws } = space({ [NOTE]: change.before })
    disk.set(NOTE, 'the plan #two words and more#')
    await replaceInNotes(ws, [change])
    expect(disk.get(NOTE)).toBe('the plan #two words and more#')
    expect(sent.some((one) => one.command === 'write_note')).toBe(false)
    expect(ws.undone.stack).toEqual([])
  })
  describe('in a file with other line endings than the change was worked out on', () => {
    const lf = {
      path: NOTE,
      before: 'one\nthe plan #two words#\nthree\n',
      after: 'one\nthe plan #two-words\nthree\n',
      edits: [{ from: 13, to: 24, insert: '#two-words' }],
      back: [{ from: 13, to: 23, insert: '#two words#' }],
    }
    test('takes them for the same words, and puts them back', async () => {
      const { ws } = space({ [NOTE]: 'one\r\nthe plan #two words#\r\nthree\r\n' })
      expect(await replaceInNotes(ws, [lf])).toBe(1)
      expect(disk.get(NOTE)).toBe('one\r\nthe plan #two-words\r\nthree\r\n')
      await undoLastFileAction(ws as unknown as PutsBack)
      expect(disk.get(NOTE)).toBe('one\r\nthe plan #two words#\r\nthree\r\n')
    })
    test('carries the change past what was written meanwhile', async () => {
      const { ws } = space({ [NOTE]: 'Re: one\r\nthe plan #two words#\r\nthree\r\n' })
      expect(await replaceInNotes(ws, [lf])).toBe(1)
      expect(disk.get(NOTE)).toBe('Re: one\r\nthe plan #two-words\r\nthree\r\n')
    })
    test('writes a line it adds the way the file writes them', async () => {
      const { ws } = space({ [NOTE]: 'one\r\ntwo\r\n' })
      const adding = {
        path: NOTE,
        before: 'one\ntwo\n',
        after: 'one\nnew\nmore\ntwo\n',
        edits: [{ from: 4, to: 4, insert: 'new\nmore\n' }],
        back: [{ from: 4, to: 13, insert: '' }],
      }
      expect(await replaceInNotes(ws, [adding])).toBe(1)
      expect(disk.get(NOTE)).toBe('one\r\nnew\r\nmore\r\ntwo\r\n')
    })
    test('leaves a mixed file its other lines, and takes them back the same way', async () => {
      const mixed = '# T\none\r\nthe plan #two words#\r\nthree\n'
      const { ws } = space({ [NOTE]: mixed })
      const change = {
        path: NOTE,
        before: '# T\none\nthe plan #two words#\nthree\n',
        after: '# T\none\nthe plan #two-words\nthree\n',
        edits: [{ from: 17, to: 28, insert: '#two-words' }],
        back: [{ from: 17, to: 27, insert: '#two words#' }],
      }
      expect(await replaceInNotes(ws, [change])).toBe(1)
      expect(disk.get(NOTE)).toBe('# T\none\r\nthe plan #two-words\r\nthree\n')
      disk.set(NOTE, '# Title\none\r\nthe plan #two-words\r\nthree\n')
      await undoLastFileAction(ws as unknown as PutsBack)
      expect(disk.get(NOTE)).toBe('# Title\none\r\nthe plan #two words#\r\nthree\n')
    })
    test('writes a mixed file the disk then rewrites, as a save would', async () => {
      const { ws } = space({ [NOTE]: 'one\r\nthe plan #two words#\nthree\r\n' })
      expect(await replaceInNotes(ws, [lf])).toBe(1)
      expect(disk.get(NOTE)).toBe('one\r\nthe plan #two-words\nthree\r\n')
      disk.set(NOTE, 'Re: one\r\nthe plan #two-words\r\nthree\r\n')
      await undoLastFileAction(ws as unknown as PutsBack)
      expect(disk.get(NOTE)).toBe('Re: one\r\nthe plan #two words#\r\nthree\r\n')
    })
  })
  test('and writes nothing at all for a note that has gone', async () => {
    const { ws } = space({ [NOTE]: change.before })
    disk.delete(NOTE)
    await replaceInNotes(ws, [change])
    expect(disk.has(NOTE)).toBe(false)
  })
})
describe('with another window here', () => {
  test('a write that throws leaves the note owed and the rest of the list written', async () => {
    const { ws, saving } = space({ '/space/a.md': 'one\n', '/space/b.md': 'two\n' }, '/space/a.md')
    meetAcross({
      alone: false,
      writing: () => Promise.reject(new Error('refused')),
      wroteHere: () => Promise.resolve(),
    } as never)
    const change = (path: string, before: string, after: string) => ({
      path,
      before,
      after,
      edits: [{ from: 0, to: 3, insert: after.slice(0, 3) }],
      back: [{ from: 0, to: 3, insert: before.slice(0, 3) }],
    })
    await replaceInNotes(ws, [change('/space/a.md', 'one\n', 'ONE\n'), change('/space/b.md', 'two\n', 'TWO\n')])
    expect(saving.writing).toBe(true)
    expect(ws.documents[0]?.dirty).toBe(true)
    expect(disk.get('/space/b.md')).toBe('TWO\n')
  })
  test('a note open here goes down through the turn that takes in what is on the disk', async () => {
    const { ws } = space({ '/space/a.md': 'one\ntwo\n' }, '/space/a.md')
    const note = ws.documents[0]!
    const seen: { base: string | null; words: string; dirty: boolean }[] = []
    const across = {
      alone: false,
      writing: async (one: typeof note, _path: string, write: (words: string, was: Was) => Promise<unknown>) => {
        seen.push({ base: one.onDisk, words: one.text, dirty: one.dirty })
        await write(one.text, { kind: 'text', text: one.onDisk ?? '', token: tokenOf(one.onDisk ?? '') })
        one.onDisk = one.text
        return { words: one.text, revision: one.revision }
      },
    }
    meetAcross(across as never)
    await replaceInNotes(ws, [
      {
        path: '/space/a.md',
        before: 'one\ntwo\n',
        after: 'ONE\ntwo\n',
        edits: [{ from: 0, to: 3, insert: 'ONE' }],
        back: [{ from: 0, to: 3, insert: 'one' }],
      },
    ])
    expect(seen).toEqual([{ base: 'one\ntwo\n', words: 'ONE\ntwo\n', dirty: true }])
    expect(disk.get('/space/a.md')).toBe('ONE\ntwo\n')
    expect(note.dirty).toBe(false)
    expect(note.onDisk).toBe('ONE\ntwo\n')
  })
  test('news heard while the version is kept merges against what the file said', async () => {
    const { ws } = space({ '/space/a.md': 'one\n' }, '/space/a.md')
    const note = ws.documents[0]!
    meetAcross({ alone: false, writing: () => Promise.resolve(null) } as never)
    let letGo = () => undefined as unknown
    holding = { command: 'snapshot_note', until: new Promise((go) => (letGo = () => go())) }
    const writing = replaceInNotes(ws, [
      {
        path: '/space/a.md',
        before: 'one\n',
        after: 'ONE\n',
        edits: [{ from: 0, to: 3, insert: 'ONE' }],
        back: [{ from: 0, to: 3, insert: 'one' }],
      },
    ])
    await vi.waitFor(() => expect(sent.some((one) => one.command === 'snapshot_note')).toBe(true))
    expect(note.onDisk).toBe('one\n')
    expect(note.dirty).toBe(true)
    letGo()
    await writing
  })
  test('a note that went from under it stays owed rather than clean', async () => {
    const { ws } = space({ '/space/a.md': 'one\n' }, '/space/a.md')
    const note = ws.documents[0]!
    meetAcross({ alone: false, writing: () => Promise.resolve(null) } as never)
    await replaceInNotes(ws, [
      {
        path: '/space/a.md',
        before: 'one\n',
        after: 'ONE\n',
        edits: [{ from: 0, to: 3, insert: 'ONE' }],
        back: [{ from: 0, to: 3, insert: 'one' }],
      },
    ])
    expect(note.dirty).toBe(true)
    expect(note.text).toBe('ONE\n')
  })
  test('a window alone looks at the disk first as well: a file has more writers', async () => {
    const { ws } = space({ '/space/a.md': 'one\n' }, '/space/a.md')
    const writing = vi.fn((_note: unknown, _path: string, write: (w: string, was: Was) => Promise<unknown>) =>
      write('ONE\n', { kind: 'text', text: 'one\n', token: tokenOf('one\n') }).then(() => ({
        words: 'ONE\n',
        revision: ws.documents[0]?.revision,
      })),
    )
    meetAcross({ alone: true, writing } as never)
    await replaceInNotes(ws, [
      {
        path: '/space/a.md',
        before: 'one\n',
        after: 'ONE\n',
        edits: [{ from: 0, to: 3, insert: 'ONE' }],
        back: [{ from: 0, to: 3, insert: 'one' }],
      },
    ])
    expect(writing).toHaveBeenCalledOnce()
    expect(disk.get('/space/a.md')).toBe('ONE\n')
  })
  test('a closed note is read and written in one turn of the file', async () => {
    const { ws } = space({ '/space/a.md': 'one\n' })
    const turns: string[] = []
    const locks = {
      request: async (name: string, ...rest: unknown[]) => {
        const run = rest.at(-1) as (lock: unknown) => Promise<unknown>
        if (!name.startsWith('orden:file:')) return run({ name })
        turns.push(`in ${name}`)
        const answer = await run({ name })
        turns.push(`out ${name}`)
        return answer
      },
    }
    const alone = navigator
    vi.stubGlobal('navigator', { locks })
    try {
      await replaceInNotes(ws, [
        {
          path: '/space/a.md',
          before: 'one\n',
          after: 'ONE\n',
          edits: [{ from: 0, to: 3, insert: 'ONE' }],
          back: [{ from: 0, to: 3, insert: 'one' }],
        },
      ])
    } finally {
      vi.stubGlobal('navigator', alone)
    }
    expect(turns).toEqual(['in orden:file:/space/a.md', 'out orden:file:/space/a.md'])
    expect(disk.get('/space/a.md')).toBe('ONE\n')
  })
})
describe('a protected note while it is shut', () => {
  const SHUT = `${SPACE}/Diary.md`
  const OPEN = `${SPACE}/Plans.md`
  const change = (path: string) => ({
    path,
    before: 'before',
    after: 'after',
    edits: [{ from: 0, to: 6, insert: 'after' }],
    back: [{ from: 0, to: 5, insert: 'before' }],
  })
  beforeEach(() => protection.set(SPACE, SHUT, 'password'))
  afterEach(() => {
    unlocks.lockAll()
    protection.set(SPACE, SHUT, null)
  })
  test('takes no replacement, while the open notes beside it take theirs', async () => {
    const { ws } = space({ [SHUT]: 'before', [OPEN]: 'before' })
    expect(await replaceInNotes(ws, [change(SHUT), change(OPEN)])).toBe(1)
    expect(disk.get(SHUT)).toBe('before')
    expect(disk.get(OPEN)).toBe('after')
    expect(sent.some((one) => one.command === 'write_note' && one.path === SHUT)).toBe(false)
  })
  test('keeps its tags when a tag is renamed or removed everywhere', async () => {
    const { ws } = space({ [SHUT]: 'Dear #work\n', [OPEN]: 'Plan #work\n' })
    expect(await retagNotes(ws, 'work', 'job')).toBe(1)
    expect(disk.get(SHUT)).toBe('Dear #work\n')
    expect(await retagNotes(ws, 'job', null)).toBe(1)
    expect(disk.get(SHUT)).toBe('Dear #work\n')
    expect(disk.get(OPEN)).toBe('Plan\n')
  })
  test('nor is it written from a hover card, nor a task in it ticked', async () => {
    const { ws } = space({ [SHUT]: '- [ ] wash up\n' })
    await writeNoteText(ws, SHUT, '- [ ] wash up\n', '- [ ] dry up\n')
    expect(await toggleTaskAt(ws, SHUT, 0)).toBe(false)
    expect(disk.get(SHUT)).toBe('- [ ] wash up\n')
  })
  test('is written again once it is unlocked', async () => {
    const { ws } = space({ [SHUT]: 'before' })
    unlocks.unlock(protection.covering(SHUT))
    expect(await replaceInNotes(ws, [change(SHUT)])).toBe(1)
    expect(disk.get(SHUT)).toBe('after')
  })
  test('is still written by a change that says it goes through locks', async () => {
    const { ws } = space({ [SHUT]: 'before' })
    expect(await replaceInNotes(ws, [change(SHUT)], { throughLocks: true })).toBe(1)
    expect(disk.get(SHUT)).toBe('after')
  })
})
