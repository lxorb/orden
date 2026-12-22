import { BUSY, WriteRefused } from '@orden/contracts'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { settle } from '../../../../test/effects/settle'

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
const light = { status: 'off', lastError: null as string | null }
vi.mock('../../sync-store/src/api', () => ({
  sync: Object.assign(light, { nudge: () => undefined, wrote: () => undefined }),
}))
const { IN_THE_AIR_AT_MOST, Saving } = await import('./saving.svelte')
const { owes, settleUp } = await import('../../parting/src/api')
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
type Writes = import('./saving.svelte').Writes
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
    saving.follow({ op: 'removed', path: note.path ?? '', kind: 'file', root: SPACE })
    ws.tabs.length = 0
    ws.documents.length = 0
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
  light.status = 'off'
  light.lastError = null
  vi.useRealTimers()
})
afterEach(async () => {
  vi.useRealTimers()
  holding = null
  refusing.clear()
  await Promise.all(stores.map((one) => one.settled()))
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
  test('and the page ending, as a reload or a closing window ends it, puts the session down as well (lxorb/orden-issues#2122)', () => {
    const page = new EventTarget()
    vi.stubGlobal('window', page)
    vi.stubGlobal('document', new EventTarget())
    try {
      const { note, ws } = open(PATH)
      note.replace('# a\n\nthe last sentence')
      const was = ws.persisted
      page.dispatchEvent(new Event('pagehide'))
      expect(ws.persisted).toBe(was + 1)
    } finally {
      vi.unstubAllGlobals()
    }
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
      await expect(saving.write(note)).rejects.toThrow('the writer did not load')
      expect(written(A)).toEqual([])
      expect(note.dirty).toBe(true)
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
      await saving.holdingWrites(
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
  ])('told on the light %s, and the light goes back when the write lands', async (_, why, waits) => {
    vi.useFakeTimers()
    const { note, saving } = open(A)
    refusing.set(A, waits.length)
    refusal = why
    note.replace('# a\n\nrefused')
    for (const wait of waits) {
      expect(light.status).toBe('off')
      await vi.advanceTimersByTimeAsync(wait)
    }
    expect(light.status).toBe('error')
    await vi.advanceTimersByTimeAsync(60_000)
    await saving.settled()
    expect(written(A).at(-1)?.content).toBe('# a\n\nrefused')
    expect(light.status).toBe('off')
    expect(light.lastError).toBe(null)
  })
  test('says why where the file has gone past reading: nothing in the tab mends that', async () => {
    vi.useFakeTimers()
    const { note } = open(A)
    writer = {
      ...writesAsTold,
      writing: () => Promise.reject(Object.assign(new Error(`${A} would not read`), { name: 'WillNotRead' })),
    }
    note.replace('# a\n\nrefused')
    await vi.advanceTimersByTimeAsync(400 + 2000 + 4000)
    expect(light.status).toBe('error')
    expect(light.lastError).toContain('64 MB')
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
  test.each<[string, (it: ReturnType<typeof open>) => unknown, boolean, number]>([
    ['the pause', ({ note }) => note.replace('# a typed'), true, 400],
    ['an asked write', ({ note, saving }) => saving.now(note, A), false, 0],
  ])('and the third refusal in a row is on the light, when %s began it', async (_, start, typed, first) => {
    vi.useFakeTimers()
    const it = open(A)
    refusing.set(A, 10)
    await start(it)
    await vi.advanceTimersByTimeAsync(first + 2000 + 4000)
    expect(light.status).toBe('error')
    expect(light.lastError).toContain('a')
    expect(it.note.dirty).toBe(typed)
  })
})
describe('a note renamed while its write was in the air', () => {
  test('is renamed only once the write has landed', async () => {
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
    const renaming = saving.holding([note], async () => {
      order.push(`rename after ${String(written().length)} write`)
      note.path = `${SPACE}/b.md`
    })
    await Promise.resolve()
    expect(order).toEqual([])
    letGo()
    await Promise.all([writing, renaming])
    expect(order).toEqual(['rename after 1 write'])
    expect(written().map((one) => one.path)).toEqual([`${SPACE}/a.md`])
    expect(note.path).toBe(`${SPACE}/b.md`)
  })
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
    const moving = saving.holdingWrites(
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
  test('by sync does not wait for what is held waiting on the engine', async () => {
    const { saving, note } = open(`${SPACE}/a.md`)
    let passOver = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    const pass = new Promise<void>((go) => {
      passOver = () => go()
    })
    const renaming = saving.holding([note], () => pass)
    let ran = false
    await saving.holdingWrites(
      `${SPACE}/a.md`,
      async () => {
        ran = true
      },
      notStalled,
    )
    expect(ran).toBe(true)
    passOver()
    await renaming
  })
  test('by sync takes along a note whose tab closed on the way to its write', async () => {
    const { saving, note, closed, deleted } = open(`${SPACE}/a.md`)
    let letGo = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    holdingVersion = new Promise<void>((go) => {
      letGo = () => go()
    })
    note.replace('# a typed')
    closed()
    await vi.waitFor(() => expect(versions()).toHaveLength(1))
    await saving.holdingWrites(
      `${SPACE}/a.md`,
      async () => {
        saving.follow({
          op: 'moved',
          from: `${SPACE}/a.md`,
          to: `${SPACE}/b.md`,
          kind: 'file',
          root: SPACE,
        })
      },
      notStalled,
    )
    letGo()
    holdingVersion = null
    await saving.settled()
    expect(written().map((one) => one.path)).toEqual([`${SPACE}/b.md`])
    note.replace('# a again')
    await saving.write(note)
    expect(written().map((one) => one.path)).toEqual([`${SPACE}/b.md`, `${SPACE}/b.md`])
    deleted()
    note.replace('# a once more')
    await saving.write(note)
    expect(written()).toHaveLength(2)
  })
  test('here waits for the write of a note whose tab has closed', async () => {
    const { saving, note, closed } = open(`${SPACE}/a.md`)
    const order: string[] = []
    let letGo = () => {
      // Replaced the moment the promise below hands over its resolver.
    }
    holding = new Promise<void>((go) => {
      letGo = () => go()
    })
    note.replace('# a typed')
    closed()
    await vi.waitFor(() => expect(written()).toHaveLength(1))
    const renaming = saving.holdingUnder(`${SPACE}/a.md`, async () => {
      order.push('renamed')
    })
    await settle()
    expect(order).toEqual([])
    letGo()
    holding = null
    await renaming
    expect(order).toEqual(['renamed'])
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
    note.replace('# a typed')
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
    const moving = saving.holdingWrites(`${SPACE}/a.md`, run, later)
    await vi.advanceTimersByTimeAsync(IN_THE_AIR_AT_MOST - 1)
    expect(stalled).toBe(0)
    await vi.advanceTimersByTimeAsync(1)
    await moving
    expect(stalled).toBe(1)
    expect(ran).toBe(false)
    await saving.holdingWrites(`${SPACE}/a.md`, run, later)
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
    const moving2 = saving.holdingWrites(`${SPACE}/a.md`, run, later)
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
        writer = refusedOnce()
        type('# a typed')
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
    [A, ({ note, saving }) => saving.holding([note], () => Promise.resolve())],
    [null, placed],
    [
      null,
      async (it) => {
        writer = refusedOnce()
        await placed(it)
      },
    ],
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
        it.deleted()
        await it.saving.write(it.note)
      },
    ],
  ]
  test('Saving keeps nothing of a note that owes nothing and has no work', async () => {
    for (const [path, work] of works) {
      const it = open(path, { text: '' })
      await work(it)
      await it.saving.settled()
      it.closed()
      const was = it.note.path
      it.saving.follow({ op: 'moved', from: SPACE, to: '/moved', kind: 'folder', root: SPACE })
      expect(it.note.path).toBe(was)
      expect(it.saving.writing).toBe(false)
    }
  })
  test('A closed note held twice is still waited for under its path until the second hold ends', async () => {
    const it = open(A)
    const order: string[] = []
    const [one, two] = [gate(), gate()]
    const first = it.saving.holding([it.note], () => one.shut)
    const second = it.saving.holding([it.note], () => two.shut.then(() => void order.push('second')))
    it.closed()
    one.go()
    await first
    await settle()
    const under = it.saving.settledUnder([A]).then(() => order.push('settled'))
    await settle()
    const beforeSecond = [...order]
    two.go()
    await Promise.all([second, under])
    expect(beforeSecond).toEqual([])
    expect(order).toEqual(['second', 'settled'])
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
  test('A placed note whose file went is not told as new later', async () => {
    const it = open(null, { text: '' })
    writer = refusedOnce()
    const path = await placed(it)
    it.deleted()
    await it.saving.write(it.note)
    it.ws.tabs.push(it.tab)
    it.ws.documents.push(it.note)
    it.type('# a more')
    await it.saving.settled()
    expect(written(path)).toHaveLength(1)
    expect(it.came).toEqual([])
  })
  test('settled() waits for a write asked by now()', async () => {
    const it = open(A)
    const air = gate()
    holding = air.shut
    const asked = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    holding = null
    const order: string[] = []
    const settling = it.saving.settled().then(() => order.push('settled'))
    await settle()
    const before = [...order]
    air.go()
    await Promise.all([asked, settling])
    expect(before).toEqual([])
    expect(order).toEqual(['settled'])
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
    const moving = it.saving.holdingWrites(A, async () => void order.push('moved'), notStalled)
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
  test('An older landing after a newer one leaves the note unsaved', async () => {
    const it = open(A)
    const [one, two] = [gate(), gate()]
    holding = one.shut
    const first = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    it.type('# a newer')
    holding = two.shut
    const second = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(2))
    holding = null
    two.go()
    await second
    one.go()
    await first
    expect(it.note.dirty).toBe(true)
  })
  test('An asked write leaves no record behind', async () => {
    const it = open(A)
    it.closed()
    expect(await it.saving.now(it.note, A)).toMatchObject({ kind: 'written' })
    it.saving.follow({ op: 'moved', from: SPACE, to: '/moved', kind: 'folder', root: SPACE })
    expect(it.note.path).toBe(A)
  })
  test('A placed note kept as a draft is not told as new when it lands on a file that was there', async () => {
    const it = open(null, { text: '' })
    writer = refusedOnce()
    await placed(it)
    it.type('# a more')
    it.note.path = null
    it.note.onDisk = null
    await it.saving.settled()
    const B = `${SPACE}/b.md`
    it.note.adopt({ path: B, name: 'b.md', text: '# b' })
    it.type('# b more')
    await it.saving.settled()
    expect(written(B)).toHaveLength(1)
    expect(it.came).toEqual([])
  })
  test('Saving is writing while a write asked by now() is in the air', async () => {
    const it = open(A)
    const air = gate()
    holding = air.shut
    const asked = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    holding = null
    const was = it.saving.writing
    air.go()
    await asked
    expect(was).toBe(true)
    expect(it.saving.writing).toBe(false)
  })
  test('A placed note that takes on a file there while its write waits is not told as new', async () => {
    const it = open(null, { text: '' })
    writer = refusedOnce()
    const path = await placed(it)
    const B = `${SPACE}/b.md`
    const hold = it.saving.holdingWrites(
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
  test('A write that fails under a delete counts toward the light', async () => {
    const it = open(A)
    refusing.set(A, 10)
    it.type('# a typed')
    await it.saving.settledUnder([A])
    await it.saving.settled()
    await it.saving.settled()
    expect(written(A)).toHaveLength(3)
    expect(light.status).toBe('error')
  })
  test('A write that lands under a delete leaves the light of another note on', async () => {
    const it = open(A)
    const B = `${SPACE}/b.md`
    const other = it.beside(B)
    refusing.set(A, 10)
    it.type('# a typed')
    for (let round = 0; round < 3; round++) await it.saving.settled()
    expect(light.status).toBe('error')
    other.replace('# b typed')
    await it.saving.settledUnder([B])
    expect(written(B)).toHaveLength(1)
    expect(light.status).toBe('error')
  })
  test('A WriteRefused under a delete is dropped and not tried again', async () => {
    const it = open(A)
    writer = refusedOnce()
    it.type('# a typed')
    await it.saving.settledUnder([A])
    await it.saving.settled()
    expect(writer).toBe(writesAsTold)
    expect(written(A)).toEqual([])
    expect(it.saving.writing).toBe(false)
  })
  test('An app move waits for a write asked by now() that is in the air', async () => {
    const it = open(A)
    const air = gate()
    holding = air.shut
    const asked = it.saving.now(it.note, A)
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    holding = null
    const order: string[] = []
    const moving = it.saving.holdingUnder(A, async () => void order.push('moved'))
    await settle()
    const before = [...order]
    air.go()
    await Promise.all([asked, moving])
    expect(before).toEqual([])
    expect(order).toEqual(['moved'])
  })
  test('A hold whose run asks for a write and waits for it does not stall', async () => {
    const it = open(A)
    it.type('# a typed')
    const saved: unknown[] = []
    await it.saving.holdingUnder(A, async () => void saved.push(await it.saving.now(it.note, A)))
    expect(saved).toMatchObject([{ kind: 'written' }])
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
    await it.saving.holdingWrites(A, run, notStalled)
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
  test('A note that only reads is not owed again when its asked write fails', async () => {
    const it = open(A)
    it.note.reads = true
    const saved = await it.saving.now(it.note, A, () => Promise.reject(new Error('no version')))
    await it.saving.settled()
    expect(saved).toEqual({ kind: 'deferred' })
    expect(written(A)).toEqual([])
    expect(it.saving.writing).toBe(false)
  })
  test('A background write that fails while its note only reads for a moment is owed again', async () => {
    const it = open(A)
    const air = gate()
    holding = air.shut
    refusing.set(A, 1)
    it.type('# a typed')
    const round = it.saving.settled()
    await vi.waitFor(() => expect(written(A)).toHaveLength(1))
    holding = null
    it.note.reads = true
    air.go()
    await round
    it.note.reads = false
    await it.saving.settled()
    expect(written(A).at(-1)?.content).toBe('# a typed')
    expect(written(A)).toHaveLength(2)
    expect(it.note.dirty).toBe(false)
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
