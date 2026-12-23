import { BUSY, WriteRefused } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse, settle } from '../../../../test/effects/settle'
import { AT_REST, next, type Said, type Step } from './owed-words'

const sent: { command: string; path: string; content: string }[] = []
let holding: Promise<void> | null = null
let holdingVersion: Promise<void> | null = null
const refusing = new Map<string, number>()
let refusal = 'the disk is full'
vi.mock('../../platform/src/tauri', () => ({
  invoke: async (command: string, args?: Record<string, unknown>) => {
    sent.push({
      command,
      path: typeof args?.path === 'string' ? args.path : '',
      content: typeof args?.content === 'string' ? args.content : '',
    })
    if (command === 'write_note' && holding) await holding
    if (command === 'snapshot_note' && holdingVersion) await holdingVersion
    const path = typeof args?.path === 'string' ? args.path : ''
    const left = refusing.get(path) ?? 0
    if (command === 'write_note' && left > 0) {
      refusing.set(path, left - 1)
      throw Object.assign(new Error(refusal), { name: '' })
    }
    if (command === 'read_note' || command === 'read_asset') throw new Error('nothing there')
    return ''
  },
  isNative: false,
  joinPath: (dir: string, relative: string) => `${dir}/${relative}`,
}))
vi.mock('../../link-index/src/api', () => ({ links: { noteSaved: () => undefined } }))
vi.mock('../../sync-store/src/api', () => ({ sync: { nudge: () => undefined, wrote: () => undefined } }))
const { IN_THE_AIR_AT_MOST, Saving } = await import('./saving.svelte')
const { owes, settleUp } = await import('../../parting/src/api')
const { TURN_HUNG_AFTER } = await import('../../platform/src/api')
const { NoteDoc, Tab, UNTITLED, fetchAcross } = await import('../../documents/src/api')
type Across = import('../../documents/src/api').Across
const { writesAsTold } = await import('../../../../test/writes-as-told')
let writer: Across | null = writesAsTold
const asTold = () =>
  Promise.resolve<Across>({
    ...writesAsTold,
    writing: (...args) => (writer ? writer.writing(...args) : Promise.reject(new Error('no writer for open notes'))),
  })
fetchAcross(asTold)
type Writes = ConstructorParameters<typeof Saving>[0]
type Doc = import('../../documents/src/api').NoteDoc
type Entry = import('./workspace.svelte').Entry
const SPACE = '/space'
const notStalled = () => Promise.reject(new Error('stalled'))
function row(path: string): Entry {
  return {
    name: path.slice(path.lastIndexOf('/') + 1),
    path,
    is_dir: false,
    modified: 0,
    created: 0,
    children: [],
  }
}
function listing(paths: readonly string[]): Entry {
  return { ...row(SPACE), is_dir: true, children: paths.map(row) }
}
const written = (path?: string) =>
  sent.filter((one) => one.command === 'write_note' && (path === undefined || one.path === path))
const versions = () => sent.filter((one) => one.command === 'snapshot_note')
const stores: InstanceType<typeof Saving>[] = []
interface Starting {
  text?: string
  kind?: 'note' | 'canvas' | 'pages'
}
function open(path: string | null, { text = '# a', kind = 'note' }: Starting = {}) {
  let tree = listing(path?.startsWith(`${SPACE}/`) ? [path] : [])
  const came: { path: string; key: string | undefined }[] = []
  const ws: Writes & { persisted: number; lists: number } = {
    tabs: [],
    documents: [],
    active: null,
    previewTabId: null,
    persisted: 0,
    lists: 0,
    isShown: (note) => ws.tabs.some((tab) => tab.note === note),
    keep: () => undefined,
    wroteAll: () => undefined,
    scheduleSession: () => undefined,
    async loadTree() {
      this.lists += 1
    },
    persist() {
      this.persisted += 1
    },
    nameTaken: (folder: string) => {
      const taken = new Set([
        ...tree.children.map((one) => one.path),
        ...ws.documents.flatMap((one) => (one.path === null ? [] : [one.path])),
      ])
      return (name: string) => taken.has(`${folder}/${name}`)
    },
    born: () => undefined,
    touched: () => undefined,
    keepPaper: () => Promise.resolve(),
    fileCame: async (path: string, _kind: 'file' | 'folder', key?: string) => void came.push({ path, key }),
  }
  const saving = new Saving(ws)
  stores.push(saving)
  const note: Doc = new NoteDoc(
    { kind, path, name: path?.slice(path.lastIndexOf('/') + 1) ?? UNTITLED, text, dirty: false },
    (one) => saving.edited(one),
  )
  const tab = new Tab(note, 'p1')
  ws.tabs.push(tab)
  ws.documents.push(note)
  Object.defineProperty(ws, 'active', { get: () => tab })
  const deleted = () => {
    tree = listing([])
    ws.tabs.length = 0
    ws.documents.length = 0
    note.path = null
  }
  const closed = () => {
    ws.tabs.length = 0
    ws.documents.length = 0
    saving.closed(note)
  }
  const beside = (other: string, words = '# b') => {
    tree = listing([...(path ? [path] : []), other])
    const second: Doc = new NoteDoc(
      {
        kind: 'note',
        path: other,
        name: other.slice(other.lastIndexOf('/') + 1),
        text: words,
        dirty: false,
      },
      (one) => saving.edited(one),
    )
    ws.tabs.push(new Tab(second, 'p2'))
    ws.documents.push(second)
    return second
  }
  const type = (words: string) => {
    note.live.replace(words, true)
  }
  return { saving, note, tab, ws, deleted, closed, beside, type, came }
}
beforeEach(() => {
  sent.length = 0
  holding = null
  refusing.clear()
  refusal = 'the disk is full'
  vi.useRealTimers()
})
afterEach(async () => {
  vi.useRealTimers()
  holding = null
  refusing.clear()
  await Promise.all(stores.map((one) => one.settled()))
})
interface World {
  readonly step: Step<number>
  readonly dirty: boolean
  readonly allowed: boolean
  readonly asked: boolean
}
const TOLD = (['written', 'placed', 'deferred', 'refused', 'gone'] as const).map((kind): Said => ({ kind }))
const MISSED = ['the disk is full', BUSY].map((error): Said => ({ kind: 'missed', error }))
function after({ step, dirty, allowed, asked }: World): World[] {
  const owed = { step: next(step, { kind: 'owed' }), asked: true }
  const worlds: World[] = [
    { ...owed, dirty: true, allowed: true },
    { ...owed, dirty, allowed },
  ]
  const write = [1, 2, 3].find((one) => !step.air.includes(one))
  if (write !== undefined) {
    const sent = { step: next(step, { kind: 'sent', write }), asked: false }
    worlds.push({ ...sent, dirty: true, allowed: true }, { ...sent, dirty, allowed })
  }
  for (const write of step.air) {
    for (const said of (step.failed?.times ?? 0) < 4 ? [...TOLD, ...MISSED] : TOLD) {
      const { kind } = said
      for (const left of kind === 'written' && dirty ? [true, false] : [dirty]) {
        const back = next(step, { kind: 'back', write, said, dirty: left })
        worlds.push({ step: back, dirty: left, allowed: allowed && kind !== 'gone', asked })
      }
    }
  }
  return worlds
}
test('in every order of typing, writes and answers, words no file has are owed, asked about or in the air, a write asked for is made, and a failure is remembered, and told once it was told, exactly as long as the words wait', () => {
  const seen = new Map<string, World>()
  const due: World[] = [{ step: AT_REST, dirty: false, allowed: true, asked: false }]
  for (let world = due.pop(); world; world = due.pop()) {
    const key = JSON.stringify(world)
    if (seen.has(key)) continue
    seen.set(key, world)
    due.push(...after(world))
  }
  const worlds = [...seen.values()]
  const held = ({ step }: World) => step.owes !== 'nothing' || step.air.length > 0
  expect(worlds.filter((one) => one.dirty && one.allowed && !held(one))).toEqual([])
  expect(worlds.filter((one) => one.asked && one.step.owes !== 'write')).toEqual([])
  expect(worlds.filter((one) => one.step.failed && !held(one))).toEqual([])
  const unsaved = [...MISSED, ...TOLD.filter(({ kind }) => kind !== 'written' && kind !== 'gone')]
  const forgets = ({ step }: World) =>
    step.air.some((write) =>
      unsaved.some((said) => {
        const { failed } = next(step, { kind: 'back', write, said, dirty: true })
        return !failed || (step.failed?.told && !failed.told)
      }),
    )
  expect(worlds.filter((one) => one.step.failed && forgets(one))).toEqual([])
  expect(worlds.length).toBeGreaterThan(100)
})
describe('what the pause after the typing writes', () => {
  test('is every note typed in since the last one, once each, well inside a second', async () => {
    vi.useFakeTimers()
    const { note } = open(`${SPACE}/a.md`)
    note.replace('# a again')
    note.replace('# a once more')
    expect(written()).toEqual([])
    await vi.advanceTimersByTimeAsync(400)
    expect(written()).toEqual([{ command: 'write_note', path: `${SPACE}/a.md`, content: '# a once more' }])
  })
  test('and never waits more than two seconds while the typing never stops', async () => {
    vi.useFakeTimers()
    const { note } = open(`${SPACE}/a.md`)
    for (let at = 0; at < 10; at++) {
      note.replace(`# a ${String(at)}`)
      await vi.advanceTimersByTimeAsync(250)
    }
    expect(written().length).toBeGreaterThanOrEqual(1)
  })
  test('and keeps no version of its own: only the words as the sitting began', async () => {
    vi.useFakeTimers()
    const { note } = open(`${SPACE}/a.md`, { text: '# this morning' })
    note.replace('# a')
    await vi.advanceTimersByTimeAsync(400)
    note.replace('# a b')
    await vi.advanceTimersByTimeAsync(400)
    expect(versions()).toEqual([{ command: 'snapshot_note', path: `${SPACE}/a.md`, content: '# this morning' }])
    expect(written()).toHaveLength(2)
  })
})
describe('a draft', () => {
  test('stays a tab however much is written in it', async () => {
    vi.useFakeTimers()
    const { note, type, saving } = open(null, { text: '' })
    type('# Plan for Monday\n\nwords')
    await vi.advanceTimersByTimeAsync(2500)
    await saving.settled()
    expect(note.path).toBeNull()
    expect(written()).toEqual([])
  })
  test('given a place, is a file there at once, under the name it is given', async () => {
    const { note, type, saving, came } = open(null, { text: '' })
    type('# Plan')
    const landed = await saving.place(note, `${SPACE}/Work`, 'Monday.md')
    expect(landed).toBe(`${SPACE}/Work/Monday.md`)
    expect(note.path).toBe(landed)
    expect(note.dirty).toBe(false)
    expect(written()).toEqual([{ command: 'write_note', path: landed, content: '# Plan' }])
    expect(came).toEqual([{ path: landed, key: note.key }])
  })
  test('steps aside from a name the folder already has', async () => {
    const { note, saving, beside } = open(null, { text: 'x' })
    beside(`${SPACE}/Plan.md`)
    expect(await saving.place(note, SPACE, 'Plan.md')).toBe(`${SPACE}/Plan 2.md`)
  })
  test('a plane is written as it stands, drawn on or not', async () => {
    const { note, saving } = open(null, { text: '{"nodes":[]}', kind: 'canvas' })
    await saving.place(note, SPACE, 'Board.canvas')
    expect(written()).toEqual([{ command: 'write_note', path: `${SPACE}/Board.canvas`, content: '{"nodes":[]}' }])
  })
  test('given a place the disk refuses, says it is not there yet', async () => {
    const { note, saving } = open(null, { text: 'words' })
    refusing.set(`${SPACE}/Refused.md`, 1)
    expect(await saving.place(note, SPACE, 'Refused.md')).toBeNull()
    expect(note.dirty).toBe(true)
  })
  test('given a place twice is written once', async () => {
    const { note, saving } = open(null, { text: 'x' })
    await saving.place(note, SPACE, 'A.md')
    expect(await saving.place(note, SPACE, 'B.md')).toBeNull()
    expect(written()).toHaveLength(1)
  })
  test('says nothing of white space: a blank draft stays a tab', async () => {
    const { note, type, saving } = open(null, { text: '' })
    type('   \n\n')
    await saving.settled()
    expect(note.path).toBeNull()
    expect(written()).toEqual([])
  })
  test('closed leaves nothing behind on the disk', async () => {
    const { type, closed, saving } = open(null, { text: '' })
    type('words')
    closed()
    await saving.settled()
    expect(written()).toEqual([])
  })
  test('two given places together never land on one file', async () => {
    const { note, saving, ws } = open(null, { text: 'P' })
    const other = new NoteDoc({ kind: 'note', path: null, name: UNTITLED, text: 'P', dirty: false }, (one) =>
      saving.edited(one),
    )
    ws.tabs.push(new Tab(other, 'p2'))
    ws.documents.push(other)
    await Promise.all([saving.place(note, SPACE, 'P.md'), saving.place(other, SPACE, 'P.md')])
    expect(new Set([note.path, other.path]).size).toBe(2)
  })
})
describe('the window going while the typing is still warm', () => {
  const PATH = `${SPACE}/parting.md`
  test('writes the note that was waiting for the typing to stop', async () => {
    vi.useFakeTimers()
    const { note } = open(PATH)
    note.replace('# a\n\nthe last sentence')
    expect(written(PATH)).toEqual([])
    settleUp()
    await vi.advanceTimersByTimeAsync(0)
    expect(written(PATH)).toEqual([{ command: 'write_note', path: PATH, content: '# a\n\nthe last sentence' }])
  })
  test('and puts the same words in the session, which storage takes at once', () => {
    const { note, ws } = open(PATH)
    note.replace('# a\n\nthe last sentence')
    const was = ws.persisted
    settleUp()
    expect(ws.persisted).toBe(was + 1)
  })
  test('and says it is writing until the write has landed', async () => {
    const { note, saving } = open(PATH)
    note.replace('# a\n\nthe last sentence')
    expect(saving.writing).toBe(true)
    await saving.settled()
    expect(saving.writing).toBe(false)
  })
})
describe('Ctrl+S', () => {
  test('runs nothing that only the end of the session may', async () => {
    const { saving } = open(`${SPACE}/ended.md`)
    const ended = vi.fn()
    owes('end', ended)
    await saving.writeNow()
    expect(ended).not.toHaveBeenCalled()
    settleUp()
    expect(ended).toHaveBeenCalledOnce()
  })
  test('writes what is waiting now, keeps the note in front as a version, and asks nothing', async () => {
    const PATH = `${SPACE}/pressed.md`
    const { note, saving } = open(PATH)
    note.replace('# a\n\ntyped')
    await saving.writeNow()
    expect(written(PATH)).toEqual([{ command: 'write_note', path: PATH, content: '# a\n\ntyped' }])
    expect(versions().at(-1)).toEqual({
      command: 'snapshot_note',
      path: PATH,
      content: '# a\n\ntyped',
    })
  })
  test('and on a blank new tab does nothing at all', async () => {
    const { saving, note, ws } = open(null, { text: '' })
    await saving.writeNow()
    expect(note.path).toBeNull()
    expect(ws.lists).toBe(0)
  })
})
describe('a note deleted while the typing was still warm', () => {
  test('is not written back to the disk by the write that was waiting', async () => {
    vi.useFakeTimers()
    const { note, deleted } = open(`${SPACE}/a.md`)
    note.replace('# a\n\nthe last thing typed')
    deleted()
    await vi.advanceTimersByTimeAsync(5000)
    expect(written()).toEqual([])
  })
  test('while a tab closed on a note that is still there is written at once', async () => {
    const { note, closed, saving } = open(`${SPACE}/a.md`)
    note.replace('# a\n\nthe last thing typed')
    closed()
    await saving.settled()
    expect(written()).toEqual([
      { command: 'write_note', path: `${SPACE}/a.md`, content: '# a\n\nthe last thing typed' },
    ])
  })
})
describe('what is worth keeping a version of', () => {
  test('is every open note with a file, written or not', () => {
    const { saving, note } = open(`${SPACE}/a.md`)
    expect(saving.worthKeeping).toEqual([
      { key: note.key, path: `${SPACE}/a.md`, text: '# a', revision: note.revision },
    ])
  })
  test('and never a note that has no file yet', () => {
    const { saving } = open(null)
    expect(saving.worthKeeping).toEqual([])
  })
})
describe('a write the disk refuses', () => {
  const A = `${SPACE}/a.md`
  test('with no writer, the words stay in the note and nothing writes them another way', async () => {
    fetchAcross(() => Promise.reject(new Error('the writer did not load')))
    try {
      const { note, saving } = open(A)
      note.replace('# a\n\nkept')
      expect(await saving.write(note)).toMatchObject({ kind: 'missed' })
      expect(written(A)).toEqual([])
      expect([note.dirty, saving.unwritten]).toEqual([true, [note]])
      expect(note.text).toBe('# a\n\nkept')
    } finally {
      fetchAcross(asTold)
    }
  })
  test('a sync hold that starts while the writer is on its way is not written inside', async () => {
    const coming: { arrive: (() => void) | null } = { arrive: null }
    fetchAcross(
      () =>
        new Promise<Across>((go) => {
          coming.arrive = () => go(writesAsTold)
        }),
    )
    try {
      const { note, saving } = open(A)
      note.replace('# a\n\nheld')
      const writing = saving.write(note)
      await vi.waitFor(() => expect(coming.arrive).not.toBeNull())
      const inside: number[] = []
      await saving.holding(
        A,
        async () => {
          coming.arrive?.()
          await settle()
          inside.push(written(A).length)
        },
        notStalled,
      )
      await writing
      expect(inside).toEqual([0])
      expect(written(A).at(-1)?.content).toBe('# a\n\nheld')
    } finally {
      fetchAcross(asTold)
    }
  })
  const B = `${SPACE}/b.md`
  test.each([
    ['at the third refusal', 'the disk is full', [400, 2000, 4000]],
    ['at the fifth where the space is only busy', BUSY, [400, 2000, 4000, 8000, 16_000]],
  ])('told %s, until the write lands', async (_, why, waits) => {
    vi.useFakeTimers()
    const { note, saving } = open(A)
    refusing.set(A, waits.length)
    refusal = why
    note.replace('# a\n\nrefused')
    for (const wait of waits) {
      expect(saving.trouble).toBeNull()
      await vi.advanceTimersByTimeAsync(wait)
    }
    expect(saving.trouble).toBe('a could not be written.')
    await vi.advanceTimersByTimeAsync(60_000)
    await saving.settled()
    expect(written(A).at(-1)?.content).toBe('# a\n\nrefused')
    expect(saving.trouble).toBeNull()
  })
  test('told while a write has no answer for as long as three may take, until it lands', async () => {
    vi.useFakeTimers()
    const { note, saving } = open(A)
    let land = () => undefined as unknown
    holding = new Promise<void>((done) => (land = done))
    note.replace('# a\n\nslow')
    await elapse(3 * TURN_HUNG_AFTER)
    expect(saving.trouble).toBeNull()
    await elapse(1000)
    expect(saving.trouble).toBe('a could not be written.')
    land()
    holding = null
    await saving.settled()
    expect([note.dirty, saving.trouble]).toEqual([false, null])
  })
  test('and one put off after that because its note moved is made in the same settling', async () => {
    const { note, saving } = open(A)
    refusing.set(A, 1)
    note.replace('# a\n\nmoved')
    await saving.settled()
    expect(note.dirty).toBe(true)
    writer = {
      ...writesAsTold,
      writing: () => {
        writer = writesAsTold
        saving.owed(note)
        return Promise.resolve(null)
      },
    }
    await saving.settled()
    expect([note.dirty, written(A).at(-1)?.content]).toEqual([false, '# a\n\nmoved'])
  })
  test('says why where the file has gone past reading: nothing in the tab mends that', async () => {
    vi.useFakeTimers()
    const { note, saving } = open(A)
    writer = {
      ...writesAsTold,
      writing: () => Promise.reject(Object.assign(new Error(`${A} would not read`), { name: 'WillNotRead' })),
    }
    note.replace('# a\n\nrefused')
    await vi.advanceTimersByTimeAsync(400 + 2000 + 4000)
    expect(saving.trouble).toContain('64 MB')
    writer = writesAsTold
  })
  test('is tried again a moment later without another keystroke, whether the pause or a delete wrote it', async () => {
    vi.useFakeTimers()
    const starts = [() => Promise.resolve(), (saving: InstanceType<typeof Saving>) => saving.settledUnder([A])]
    for (const start of starts) {
      sent.length = 0
      const { note, saving } = open(A)
      refusing.set(A, 1)
      let go = () => undefined as unknown
      holding = new Promise<void>((done) => (go = done))
      note.replace('# a\n\nthe last sentence')
      const started = start(saving)
      await vi.advanceTimersByTimeAsync(3000)
      expect(written(A)).toHaveLength(1)
      go()
      holding = null
      await started
      expect(note.dirty).toBe(true)
      await vi.advanceTimersByTimeAsync(2000)
      expect(written(A)).toHaveLength(2)
      expect(note.dirty).toBe(false)
    }
  })
  test('and does not keep the notes waiting beside it from going down', async () => {
    vi.useFakeTimers()
    const { note, beside } = open(A)
    const other = beside(B)
    refusing.set(A, 1)
    note.replace('# a typed')
    other.replace('# b typed')
    await vi.advanceTimersByTimeAsync(400)
    expect(written(B)).toEqual([{ command: 'write_note', path: B, content: '# b typed' }])
    expect(other.dirty).toBe(false)
  })
  const asked = ({ note, saving }: ReturnType<typeof open>) => {
    note.edited([{ from: 0, to: 0, insert: 'x' }], 'x# a')
    return saving.now(note, A)
  }
  test.each<[string, (it: ReturnType<typeof open>) => unknown, number]>([
    ['the pause', ({ note }) => note.replace('# a typed'), 400],
    ['an asked write', asked, 0],
  ])('and the third refusal in a row is told, when %s began it', async (_, start, first) => {
    vi.useFakeTimers()
    const it = open(A)
    refusing.set(A, 10)
    await start(it)
    await vi.advanceTimersByTimeAsync(first + 2000 + 4000)
    expect([it.saving.trouble, it.note.dirty]).toEqual(['a could not be written.', true])
  })
})
describe('a note renamed while its write was in the air', () => {
  test('by sync waits for the write in the air, and the next write follows it', async () => {
    const { saving, note } = open(`${SPACE}/a.md`)
    const order: string[] = []
    let letGo = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    holding = new Promise<void>((go) => {
      letGo = () => go()
    })
    note.replace('# a typed')
    const writing = saving.write(note)
    await vi.waitFor(() => expect(written()).toHaveLength(1))
    note.replace('# a typed more')
    const next = saving.write(note)
    let moved = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    const renamed = new Promise<void>((go) => {
      moved = () => go()
    })
    const moving = saving.holding(
      `${SPACE}/a.md`,
      async () => {
        order.push(`rename after ${String(written().length)} write`)
        await renamed
        note.path = `${SPACE}/b.md`
      },
      notStalled,
    )
    expect(order).toEqual([])
    letGo()
    holding = null
    await writing
    await vi.waitFor(() => expect(order).toEqual(['rename after 1 write']))
    expect(written()).toHaveLength(1)
    moved()
    await Promise.all([moving, next])
    expect(written().map((one) => one.path)).toEqual([`${SPACE}/a.md`, `${SPACE}/b.md`])
  })
  test.each([
    ['sync moves it', notStalled],
    ['the app moves it', undefined],
  ])('is not written while %s, though it was opened after the move began', async (_, stalled) => {
    const { saving, beside } = open(null)
    const at = (folder: string) => `${SPACE}/${folder}/late.md`
    await saving.holding(
      `${SPACE}/F`,
      async () => {
        const late = beside(at('F'))
        late.replace('# late')
        void saving.settled()
        await settle()
        expect(written()).toEqual([])
        late.path = at('G')
      },
      stalled,
    )
    await saving.settled()
    expect(written().map((one) => one.path)).toEqual([at('G')])
  })
  test('by sync waits for a write in the air only so long', async () => {
    vi.useFakeTimers()
    const { saving, note } = open(`${SPACE}/a.md`)
    let letGo = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    holding = new Promise<void>((go) => {
      letGo = () => go()
    })
    const writing = saving.write(note)
    await vi.advanceTimersByTimeAsync(0)
    expect(written()).toHaveLength(1)
    let ran = false
    const run = async () => {
      ran = true
    }
    let stalled = 0
    const later = async () => {
      stalled += 1
    }
    const moving = saving.holding(`${SPACE}/a.md`, run, later)
    await vi.advanceTimersByTimeAsync(IN_THE_AIR_AT_MOST - 1)
    expect(stalled).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    await moving
    expect(stalled).toBe(1)
    expect(ran).toBe(false)
    await saving.holding(`${SPACE}/a.md`, run, later)
    expect(stalled).toBe(2)
    let landSecond = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    holding = new Promise<void>((go) => {
      landSecond = () => go()
    })
    const second = saving.now(note, `${SPACE}/a.md`)
    await settle()
    expect(written()).toHaveLength(2)
    letGo()
    holding = null
    await writing
    const moving2 = saving.holding(`${SPACE}/a.md`, run, later)
    await settle()
    expect(ran).toBe(false)
    landSecond()
    await Promise.all([second, moving2])
    expect(ran).toBe(true)
    expect(stalled).toBe(2)
    vi.useRealTimers()
  })
  test('by something that did not wait stays where it went, and is written there', async () => {
    const { saving, note } = open(`${SPACE}/a.md`)
    let letGo = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    holding = new Promise<void>((go) => {
      letGo = () => go()
    })
    note.replace('# a typed')
    const writing = saving.write(note)
    await vi.waitFor(() => expect(written()).toHaveLength(1))
    note.path = `${SPACE}/b.md`
    holding = null
    letGo()
    await writing
    await saving.settled()
    expect(note.path).toBe(`${SPACE}/b.md`)
    expect(written().map((one) => one.path)).toEqual([`${SPACE}/a.md`, `${SPACE}/b.md`])
    expect(note.dirty).toBe(false)
  })
})
describe('what saving keeps of a note', () => {
  const A = `${SPACE}/a.md`
  const refusedOnce = (): Across => ({
    ...writesAsTold,
    writing: (_note, path) => {
      writer = writesAsTold
      return Promise.reject(new WriteRefused(path, 'unguarded'))
    },
  })
  type Opened = ReturnType<typeof open>
  const gate = () => {
    const opened = { go: () => undefined as unknown }
    const shut = new Promise<void>((go) => (opened.go = go))
    return { shut, go: () => opened.go() }
  }
  const placed = async ({ note, type, saving }: Opened) => {
    type('# a')
    return (await saving.place(note, SPACE, 'a.md')) ?? ''
  }
  const works: [string | null, (it: Opened) => Promise<unknown>][] = [
    [
      A,
      async ({ type, saving }) => {
        type('# a typed')
        await saving.settled()
      },
    ],
    [
      A,
      async ({ type, saving }) => {
        refusing.set(A, 1)
        type('# a typed')
        await saving.settled()
        await saving.settled()
      },
    ],
    [
      A,
      async ({ type, saving }) => {
        type('# a typed')
        await saving.settledUnder([A])
      },
    ],
    [A, ({ saving }) => saving.holding(A, () => Promise.resolve())],
    [null, placed],
    [
      null,
      async (it) => {
        writer = refusedOnce()
        await placed(it)
        it.type('# a more')
        await it.saving.settled()
      },
    ],
    [
      null,
      async (it) => {
        writer = refusedOnce()
        await placed(it)
        it.type('# a more')
        it.deleted()
      },
    ],
  ]
  test('Saving keeps nothing of a note that owes nothing and has no work', async () => {
    for (const [path, work] of works) {
      const it = open(path, { text: '' })
      await work(it)
      await it.saving.settled()
      it.closed()
      expect([it.saving.unwritten, it.saving.writing]).toEqual([[], false])
    }
  })
  test('A placed note whose first write is refused is told as new when a later write lands', async () => {
    const it = open(null, { text: '' })
    writer = refusedOnce()
    const path = await placed(it)
    expect(it.came).toEqual([])
    it.type('# a more')
    await it.saving.settled()
    expect(written(path)).toHaveLength(1)
    expect(it.came).toEqual([{ path, key: it.note.key }])
  })
  test.each<[string, string | null, (it: Opened, first: Promise<string>) => Promise<unknown>]>([
    ['a write asked by now()', A, ({ note, saving }, first) => saving.now(note, A, () => first)],
    ['a new draft', null, ({ note, saving }, home) => saving.place(note, home, 'a.md')],
  ])('settled() waits for %s from the moment it is asked', async (_, path, ask) => {
    const it = open(path)
    let go: (home: string) => void = () => undefined
    const asked = ask(it, new Promise((done) => (go = done)))
    const before: number[] = []
    const settling = it.saving.settled().then(() => before.push(written(A).length))
    await settle()
    go(SPACE)
    await Promise.all([asked, settling])
    expect(before).toEqual([1])
  })
  test('A move waits for the words to land, not for what follows, and one that never comes back leaves the words owed and told, whatever else is saved', async () => {
    vi.useFakeTimers()
    const it = open(null, { text: '# a' })
    stores.length = 0
    it.ws.loadTree = () => new Promise(() => undefined)
    void it.saving.place(it.note, SPACE, 'a.md')
    await settle()
    const [moved, move] = [[] as number[], gate()]
    void it.saving.holding(`${SPACE}/a.md`, () => {
      moved.push(written().length)
      return move.shut
    })
    await settle()
    expect(moved).toEqual([1])
    it.type('# a typed')
    const other = it.beside(`${SPACE}/b.md`)
    for (let second = 0; second < 4 * TURN_HUNG_AFTER; second += 5000) {
      other.live.replace(`# b ${String(second)}`, true)
      await elapse(5000)
    }
    expect([written(A).length, it.saving.unwritten, it.saving.trouble]).toEqual([
      1,
      [it.note],
      'a could not be written.',
    ])
    move.go()
    await elapse(TURN_HUNG_AFTER)
    expect([written(A).at(-1)?.content, it.saving.trouble]).toEqual(['# a typed', null])
  })
  test('A sync hold waits for two writes of one note in the air', async () => {
    const it = open(A)
    const [one, two] = [gate(), gate()]
    holding = one.shut
    const first = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    holding = two.shut
    const second = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(2))
    holding = null
    const order: string[] = []
    const moving = it.saving.holding(A, async () => void order.push('moved'), notStalled)
    two.go()
    await second
    await settle()
    const beforeFirst = [...order]
    one.go()
    await Promise.all([first, moving])
    expect(beforeFirst).toEqual([])
    expect(order).toEqual(['moved'])
  })
  test('Typing during a write keeps the note unsaved and its own', async () => {
    const it = open(A)
    const air = gate()
    holding = air.shut
    const asked = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    holding = null
    it.type('# a typed')
    air.go()
    await asked
    expect(it.note.dirty).toBe(true)
    expect(it.note.holdsOwn).toBe(true)
  })
  test('A placed note that takes on a file there while its write waits is not told as new', async () => {
    const it = open(null, { text: '' })
    writer = refusedOnce()
    const path = await placed(it)
    const B = `${SPACE}/b.md`
    const hold = it.saving.holding(
      path,
      async () => {
        await settle()
        it.note.adopt({ path: B, name: 'b.md', text: '# b' })
      },
      notStalled,
    )
    expect(await it.saving.now(it.note, path)).toMatchObject({ kind: 'gone' })
    await hold
    it.type('# b more')
    await it.saving.settled()
    expect(written(B)).toHaveLength(1)
    expect(it.came).toEqual([])
  })
  test('A write that fails under a delete counts toward the third refusal', async () => {
    const it = open(A)
    refusing.set(A, 10)
    it.type('# a typed')
    await it.saving.settledUnder([A])
    await it.saving.settled()
    await it.saving.settled()
    expect(written(A)).toHaveLength(3)
    expect(it.saving.trouble).toBe('a could not be written.')
  })
  test('A write that lands under a delete leaves another note told', async () => {
    const it = open(A)
    const B = `${SPACE}/b.md`
    const other = it.beside(B)
    refusing.set(A, 10)
    it.type('# a typed')
    for (let round = 0; round < 3; round++) await it.saving.settled()
    other.replace('# b typed')
    await it.saving.settledUnder([B])
    expect(written(B)).toHaveLength(1)
    expect(it.saving.trouble).toBe('a could not be written.')
  })
  test('A refused write is not tried again until the roles change, and its words stay owed though the tab closes', async () => {
    const it = open(A)
    writer = refusedOnce()
    it.type('# a typed')
    await it.saving.settledUnder([A])
    await it.saving.settled()
    expect(writer).toBe(writesAsTold)
    expect(written(A)).toEqual([])
    expect(it.saving.writing).toBe(false)
    it.closed()
    it.ws.documents.push(...it.saving.unwritten)
    it.saving.rolesChanged()
    await it.saving.settled()
    expect(written(A)).toHaveLength(1)
  })
  test('An app move waits for a write asked by now() that is in the air', async () => {
    const it = open(A)
    const air = gate()
    holding = air.shut
    const asked = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    holding = null
    const order: string[] = []
    const moving = it.saving.holding(A, async () => void order.push('moved'))
    await settle()
    const before = [...order]
    air.go()
    await Promise.all([asked, moving])
    expect(before).toEqual([])
    expect(order).toEqual(['moved'])
  })
  test('A hold whose run asks for a write and waits for it does not stall: the write follows the hold', async () => {
    const it = open(A)
    it.type('# a typed')
    const saved: unknown[] = []
    await it.saving.holding(A, async () => void saved.push(await it.saving.now(it.note, A), written(A).length))
    await it.saving.settled()
    expect([...saved, written(A).length]).toEqual([{ kind: 'deferred' }, 0, 1])
  })
  test('A sync hold does not wait for the owed write it parks', async () => {
    const it = open(A)
    const snapshot = gate()
    holdingVersion = snapshot.shut
    it.type('# a typed')
    const saving = it.saving.settled()
    await vi.waitFor(() => expect(versions()).toHaveLength(1))
    holdingVersion = null
    const inside: number[] = []
    const run = async () => {
      snapshot.go()
      await settle()
      inside.push(written(A).length)
    }
    await it.saving.holding(A, run, notStalled)
    await saving
    expect(inside).toEqual([0])
    expect(written(A)).toHaveLength(1)
  })
  test('A WriteRefused asked by now() is dropped and not tried again', async () => {
    const it = open(A)
    writer = refusedOnce()
    expect(await it.saving.now(it.note, A)).toMatchObject({ kind: 'refused' })
    await it.saving.settled()
    expect(written(A)).toEqual([])
    expect(it.saving.writing).toBe(false)
  })
  test('A page whose paper is not kept leaves its place free and stays a draft', async () => {
    const it = open(null, { text: '', kind: 'pages' })
    it.ws.keepPaper = () => Promise.reject(new Error('the paper module did not load'))
    await expect(it.saving.place(it.note, SPACE, 'Paper.pages')).rejects.toThrow('did not load')
    expect(it.note.path).toBe(null)
    it.ws.keepPaper = () => Promise.resolve()
    expect(await it.saving.place(it.note, SPACE, 'Paper.pages')).toBe(`${SPACE}/Paper.pages`)
  })
  test('A write that fails while another of its round is in the air is owed at once, so a delete flushes it', async () => {
    const it = open(A)
    const B = `${SPACE}/b.md`
    const other = it.beside(B)
    const slow = gate()
    writer = {
      ...writesAsTold,
      writing: (note, path, down) =>
        (path === B ? slow.shut : Promise.resolve()).then(() => writesAsTold.writing(note, path, down)),
    }
    refusing.set(A, 1)
    it.type('# a typed')
    other.replace('# b typed')
    const round = it.saving.settled()
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    await settle()
    await it.saving.settledUnder([A])
    const flushed = written(A).length
    slow.go()
    await round
    writer = writesAsTold
    expect(flushed).toBe(2)
  })
})
