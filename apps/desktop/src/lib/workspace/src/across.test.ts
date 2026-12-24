import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EditorState } from '@orden/editor'
import { oneWriteAt, Windows } from '../../platform/src/windows'
import { NoteDoc } from '../../documents/src/api'
import { Across, type Desk, saySignedOut } from './across'
import type { FileOp } from '../../file-ops/src/api'
import type { Absent } from '../../platform/src/api'

vi.mock('../../platform/src/log', () => ({ log: vi.fn() }))
function fakeLocks(): LockManager {
  const tails = new Map<string, Promise<unknown>>()
  return {
    request(name: string, ...rest: unknown[]) {
      const run = rest.at(-1) as (lock: unknown) => unknown
      const options = (rest.length > 1 ? rest[0] : {}) as { ifAvailable?: boolean }
      if (options.ifAvailable) return Promise.resolve(run({ name }))
      const done = (tails.get(name) ?? Promise.resolve()).then(() => run({ name }))
      tails.set(
        name,
        done.catch(() => undefined),
      )
      return done
    },
  } as unknown as LockManager
}
beforeEach(() => vi.stubGlobal('navigator', { locks: fakeLocks() }))
afterEach(() => vi.unstubAllGlobals())
function channel() {
  const ends: { onmessage: ((event: MessageEvent<unknown>) => void) | null }[] = []
  const flight: (() => void)[] = []
  const end = () => {
    const line = {
      onmessage: null as ((event: MessageEvent<unknown>) => void) | null,
      postMessage: (message: unknown) => {
        for (const one of ends) {
          if (one !== line) {
            flight.push(() => one.onmessage?.({ data: message } as MessageEvent<unknown>))
          }
        }
      },
    }
    ends.push(line)
    return line
  }
  return {
    end,
    flight,
    deliver: async () => {
      while (flight.length) {
        flight.shift()?.()
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    },
  }
}
const PATH = '/Notes/Both.md'
const GONE = {} as Absent
type Line = ReturnType<ReturnType<typeof channel>['end']>
function aWindow(line: Line, disk: Map<string, string>) {
  const now = { failing: false, reachable: true, live: false }
  let moved: (() => void) | null = null
  let reading: (() => void) | null = null
  let held: { reached: () => void; until: Promise<void> } | null = null
  const documents: NoteDoc[] = []
  const owed: NoteDoc[] = []
  const edited: NoteDoc[] = []
  const versions: string[] = []
  const full = new Set<string>()
  const draftOf = (note: NoteDoc) => {
    note.path = null
    note.onDisk = null
    note.unlanded()
  }
  const desk: Desk = {
    documents,
    tell: async (op) => {
      if (op.op === 'removed' && op.heard) documents.filter((one) => one.path === op.path).forEach(draftOf)
    },
    follow: () => undefined,
    loadTree: async () => undefined,
    loadSpaces: async () => undefined,
    owed: (note) => owed.push(note),
    draftOf,
    joined: () => (now.live ? { free: Promise.resolve(), landing: async () => 'go' as const } : null),
    noteSaved: () => undefined,
    look: async (path) => {
      await Promise.resolve()
      const read = now.failing ? null : (disk.get(path) ?? null)
      const run = reading
      reading = null
      run?.()
      const gate = held
      held = null
      if (gate) {
        gate.reached()
        await gate.until
      }
      if (read !== null) return { kind: 'text', text: read }
      return disk.has(path) || now.failing ? { kind: 'unread' } : { kind: 'gone' }
    },
    gone: async () => (now.reachable ? GONE : null),
    pause: async () => {
      moved?.()
    },
    keepVersion: async (_path, text) => {
      if (versions.push(text) && full.has(text)) throw new Error('no room')
      return true
    },
  }
  const windows = new Windows(() => line)
  const across = new Across(desk, windows)
  const open = (text: string, kind: NoteDoc['kind'] = 'note') => {
    const note = new NoteDoc({ kind, path: PATH, name: 'Both.md', text, dirty: false }, (one) => edited.push(one))
    documents.push(note)
    return note
  }
  const save = async (note: NoteDoc) => {
    const path = note.path
    if (path === null) return null
    const written = await across.writing(note, path, async (down) => {
      disk.set(path, disk.get(path)?.includes('\r\n') ? down.replace(/\n/g, '\r\n') : down)
    })
    if (written !== null) note.landedAt(written.revision)
    return written
  }
  const type = (note: NoteDoc, insert: string, at = note.live.text.length) =>
    note.live.edit([{ from: at, to: at, insert }])
  const whileReading = (run: () => void) => (reading = run)
  const holdRead = () => {
    let release: () => void = () => undefined
    let reached: () => void = () => undefined
    const at = new Promise<void>((done) => (reached = done))
    held = { reached, until: new Promise<void>((done) => (release = done)) }
    return { at, release }
  }
  const renamedSoon = (note: NoteDoc, to: string) => (moved = () => (note.path = to))
  return {
    across,
    windows,
    now,
    open,
    save,
    type,
    owed,
    edited,
    versions,
    full,
    renamedSoon,
    whileReading,
    holdRead,
    draftOf,
  }
}
const BASE = '# Both\n\nbase line\n'
const count = (text: string, token: string) => text.split(token).length - 1
function twoWindows(text = BASE) {
  const wires = channel()
  const disk = new Map([[PATH, text]])
  const a = aWindow(wires.end(), disk)
  const b = aWindow(wires.end(), disk)
  const deliver = async () => {
    for (let round = 0; round < 2; round += 1) {
      await wires.deliver()
      await Promise.all([a.across.heardSoFar(), b.across.heardSoFar()])
    }
  }
  return { deliver, disk, a, b }
}
describe('one note in two windows', () => {
  test('what one writes reaches the other, which stays clean and owes what is typed there next', async () => {
    const crlf = BASE.replace(/\n/g, '\r\n')
    const { deliver, disk, a, b } = twoWindows(crlf)
    const inA = a.open(crlf)
    const inB = b.open(crlf)
    a.type(inA, 'FROM-A ')
    await a.save(inA)
    await deliver()
    expect([inB.text, inB.dirty, b.owed, b.edited]).toEqual([`${BASE}FROM-A `, false, [], []])
    b.type(inB, 'FROM-B ', 0)
    expect([inB.dirty, b.edited]).toEqual([true, [inB]])
    await b.save(inB)
    await deliver()
    const words = `FROM-B ${BASE}FROM-A `
    expect([inA.text, inB.text, disk.get(PATH)]).toEqual([words, words, words.replace(/\n/g, '\r\n')])
  })
  test('a note that edits live with the writer leaves its words to the live document', async () => {
    const { deliver, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    b.now.live = true
    a.type(inA, 'FROM-A ')
    b.type(inB, 'FROM-A MORE ')
    await a.save(inA)
    await deliver()
    expect([inB.text, inB.onDisk]).toEqual([`${BASE}FROM-A MORE `, `${BASE}FROM-A `])
  })
  test('a window that starts hearing late takes in what was written before it listened', async () => {
    const disk = new Map([[PATH, `${BASE}FROM-A `]])
    const b = aWindow(channel().end(), disk)
    const inB = b.open(BASE)
    await b.across.heardSoFar()
    expect([inB.text, inB.dirty, b.owed]).toEqual([`${BASE}FROM-A `, false, []])
  })
  test('words typed here are merged with what the app writes itself, and owed to the file', async () => {
    const { disk, a } = twoWindows()
    const note = a.open(BASE)
    await a.across.heardSoFar()
    a.type(note, 'typed ')
    disk.set(PATH, `top\n${BASE}`)
    await a.across.wroteHere(PATH)
    await a.across.wroteHere(PATH)
    expect([note.text, note.dirty, a.owed]).toEqual([`top\n${BASE}typed `, true, [note]])
    await a.save(note)
    expect([note.text, disk.get(PATH)]).toEqual([`top\n${BASE}typed `, `top\n${BASE}typed `])
  })
  test('a note deleted in one does not come back when the other types, and keeps its words', async () => {
    const { deliver, disk, a, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'AFTER-DELETE')
    disk.delete(PATH)
    a.windows.say('file-op', { op: { op: 'removed', path: PATH, kind: 'file', root: '/Notes' } satisfies FileOp })
    await deliver()
    expect([inB.path, inB.text, disk.has(PATH)]).toEqual([null, `${BASE}AFTER-DELETE`, false])
  })
  test('a card added in each of two windows is in both, and what a write replaces is kept as the file stood', async () => {
    const plane = (...ids: string[]) =>
      JSON.stringify(
        { nodes: ids.map((id) => ({ id, type: 'text', text: id, x: 0, y: 0, width: 100, height: 60 })) },
        null,
        1,
      )
    const cards = (text = '') => (JSON.parse(text) as { nodes: { id: string }[] }).nodes.map((one) => one.id).sort()
    const crlf = (text: string) => text.replace(/\n/g, '\r\n')
    const { deliver, disk, a, b } = twoWindows(crlf(plane('old')))
    const inA = a.open(plane('old'), 'canvas')
    const inB = b.open(plane('old'), 'canvas')
    inA.replace(plane('old', 'a'))
    await a.save(inA)
    inB.replace(plane('old', 'b'))
    await b.save(inB)
    expect(cards(disk.get(PATH))).toEqual(['a', 'b', 'old'])
    expect(b.versions).toEqual([crlf(plane('old', 'a'))])
    await deliver()
    expect([inA.text, inA.dirty, crlf(inB.text)]).toEqual([inB.text, false, disk.get(PATH)])
  })
  test('where the version of what a write replaces could not be kept, the file stays as it stood', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open('{"nodes":[]}', 'canvas')
    disk.set(PATH, '{"nodes":[1]}')
    b.full.add('{"nodes":[1]}')
    b.type(inB, ' ')
    await expect(b.save(inB)).rejects.toThrow('no room')
    expect([disk.get(PATH), inB.dirty]).toEqual(['{"nodes":[1]}', true])
  })
  test('a save whose turn another window took while this one was stuck writes nothing stale, and saves again in its next turn', async () => {
    let steal: (() => void) | undefined
    let stolen = false
    vi.stubGlobal('navigator', {
      locks: {
        request(name: string, ...rest: unknown[]) {
          const run = rest.at(-1) as (lock: unknown) => unknown
          const options = (rest.length > 1 ? rest[0] : {}) as { ifAvailable?: boolean }
          if (options.ifAvailable || !name.startsWith('orden:file:')) return Promise.resolve(run({ name }))
          return new Promise((resolve, reject) => {
            steal ??= () => reject(new DOMException('stolen', 'AbortError'))
            Promise.resolve(run({ name })).then(resolve, reject)
          })
        },
      },
    })
    class Taken extends Map<string, string> {
      override get(key: string) {
        if (steal && !stolen) {
          stolen = true
          steal()
          super.set(key, `${BASE}FROM-B `)
        }
        return super.get(key)
      }
    }
    const disk = new Taken([[PATH, BASE]])
    const a = aWindow(channel().end(), disk)
    const inA = a.open(BASE)
    a.type(inA, 'FROM-A ')
    const saved = await a.save(inA)
    expect(saved?.words).toBe(inA.text)
    expect(disk.get(PATH)).toBe(inA.text)
    expect(inA.text.split('FROM-B')).toHaveLength(2)
    expect(inA.text.split('FROM-A')).toHaveLength(2)
  })
})
function random(seed: number) {
  let state = seed * 2654435761 + 1
  return (below: number) => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state % below
  }
}
const runs = Array.from({ length: 80 }, (_, seed) => [seed, seed % 4 ? '\n' : '\r\n'] as const)
test.each(runs)('three windows, seed %i, lines ending in %j: no word lost and none twice', async (seed, end) => {
  const pick = random(seed + 1)
  const wires = channel()
  const start = ['one', 'two', 'three', 'four', 'five', ''].join(end)
  const disk = new Map([[PATH, start]])
  const windows = [0, 1, 2].map(() => {
    const window = aWindow(wires.end(), disk)
    return { window, note: window.open(start) }
  })
  const tokens: string[] = []
  const running: Promise<unknown>[] = []
  const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
  const hear = () => wires.flight.splice(pick(wires.flight.length), 1)[0]?.()
  const heard = async () => {
    await Promise.all(windows.map((one) => one.window.across.heardSoFar()))
    await tick()
  }
  for (let step = 0; step < 30; step += 1) {
    const { window, note } = windows[pick(3)]!
    const move = pick(4)
    if (move === 0) {
      const token = `tk${String(tokens.length)}z`
      tokens.push(token)
      const lines = note.text.split('\n')
      const above = lines.slice(0, pick(lines.length)).map((one) => `${one}\n`)
      window.type(note, `${token} `, above.join('').length)
    } else if (move === 1) running.push(window.save(note))
    else if (wires.flight.length) hear()
    if (pick(2)) await tick()
  }
  await Promise.all(running)
  for (let round = 0; round < 12; round += 1) {
    while (wires.flight.length) {
      hear()
      await tick()
    }
    await heard()
    await Promise.all(windows.map(async ({ window, note }) => (note.dirty ? await window.save(note) : null)))
    await heard()
  }
  const final = (disk.get(PATH) ?? '').replaceAll(end, '\n')
  for (const token of tokens) expect([token, count(final, token)]).toEqual([token, 1])
  for (const { note } of windows) expect(note.text).toBe(final)
})
describe('around one write', () => {
  test('a file another program turned to CRLF is no news, no merge and no version', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    disk.set(PATH, BASE.replace(/\n/g, '\r\n'))
    a.type(inA, 'typed')
    await a.save(inA)
    expect([inA.text, a.versions]).toEqual([`${BASE}typed`, []])
    expect(disk.get(PATH)).toBe(`${BASE}typed`.replace(/\n/g, '\r\n'))
  })
  test('a file that will not read is not an empty file: nothing doubles, and the write is refused', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed')
    b.now.failing = true
    await expect(b.save(inB)).rejects.toMatchObject({ name: 'WillNotRead' })
    expect([disk.get(PATH), inB.text]).toEqual([BASE, `${BASE}typed`])
    b.now.failing = false
    await b.save(inB)
    expect(disk.get(PATH)).toBe(`${BASE}typed`)
  })
  test('a note made a draft while its write was reading the disk stays a draft, and its words save under a new name', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed')
    b.whileReading(() => {
      disk.delete(PATH)
      b.draftOf(inB)
    })
    expect(await b.save(inB)).toBeNull()
    expect([inB.path, inB.onDisk, b.owed]).toEqual([null, null, []])
    inB.path = '/Notes/Other.md'
    expect(await b.save(inB)).not.toBeNull()
    expect([...disk]).toEqual([['/Notes/Other.md', `${BASE}typed`]])
  })
  test.each(['while the write reads', 'after the write found its file gone'])(
    'a note renamed %s is owed at its new name, and nothing is written at the old one',
    async (when) => {
      const { disk, b } = twoWindows()
      const inB = b.open(BASE)
      b.type(inB, 'typed')
      const to = '/Notes/Moved.md'
      disk.delete(PATH)
      disk.set(to, BASE)
      if (when.startsWith('while')) b.whileReading(() => (inB.path = to))
      else b.renamedSoon(inB, to)
      expect(await b.save(inB)).toBeNull()
      expect([inB.path, b.owed, [...disk]]).toEqual([to, [inB], [[to, BASE]]])
    },
  )
  test('a delete waits for a write in the air, and the next write finds the file gone and makes no new one', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    a.type(inA, 'WORDS ')
    const saving = a.save(inA)
    await Promise.all([saving, oneWriteAt(PATH, async () => void disk.delete(PATH))])
    expect([inA.path, disk.has(PATH)]).toEqual([PATH, false])
    expect(await a.save(inA)).toBeNull()
    expect([inA.path, inA.text, disk.has(PATH)]).toEqual([null, `${BASE}WORDS `, false])
  })
  test('news of the file waits for a write in the air', async () => {
    const { disk, a } = twoWindows()
    const note = a.open(BASE)
    await a.across.heardSoFar()
    let lands: () => void = () => undefined
    const writing = oneWriteAt(PATH, () => new Promise<void>((done) => (lands = done)))
    disk.set(PATH, 'half')
    const hearing = a.across.wroteHere(PATH)
    await new Promise((done) => setTimeout(done, 0))
    expect(note.text).toBe(BASE)
    disk.set(PATH, `${BASE}whole`)
    lands()
    await Promise.all([writing, hearing])
    expect(note.text).toBe(`${BASE}whole`)
  })
  test('a file on a share gone offline is not gone: the note keeps its path, and the write says it was refused', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    a.type(inA, 'WORDS ')
    disk.delete(PATH)
    a.now.reachable = false
    await expect(a.save(inA)).rejects.toThrow('out of reach')
    expect([inA.path, inA.dirty]).toEqual([PATH, true])
  })
})
describe('without locks, a read that another write of the same note overtook (lxorb/orden-issues#2285)', () => {
  beforeEach(() => vi.stubGlobal('navigator', {}))
  test('a write does not put the old file back over the words written meanwhile and typed since', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed ')
    await b.across.heardSoFar()
    const read = b.holdRead()
    const slow = b.save(inB)
    await read.at
    await b.save(inB)
    b.type(inB, 'more ')
    read.release()
    await slow
    expect(disk.get(PATH)).toBe(`${BASE}typed more `)
    expect(inB.text).toBe(`${BASE}typed more `)
  })
  test('news of the file does not take the old file back into the note', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed ')
    await b.across.heardSoFar()
    const read = b.holdRead()
    const hearing = b.across.wroteHere(PATH)
    await read.at
    await b.save(inB)
    read.release()
    await hearing
    expect(disk.get(PATH)).toBe(`${BASE}typed `)
    expect(inB.text).toBe(`${BASE}typed `)
  })
  test('a write whose every read is overtaken stops after a few and is refused, its words kept', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed ')
    await b.across.heardSoFar()
    let reads = 0
    const overtaken = () => {
      reads += 1
      inB.onDisk = `${BASE}${String(reads)}`
      if (reads < 10) b.whileReading(overtaken)
    }
    b.whileReading(overtaken)
    await expect(b.save(inB)).rejects.toThrow(PATH)
    expect(reads).toBe(3)
    expect(disk.get(PATH)).toBe(BASE)
    expect(inB.text).toBe(`${BASE}typed `)
  })
})
describe('a merge that throws does not stop the saving', () => {
  const no = () => {
    throw new RangeError('no')
  }
  test('what is typed after a change the rope refused is still heard', () => {
    const { a } = twoWindows()
    const note = a.open(BASE)
    const refusing = [vi.spyOn(note.live, 'replace'), vi.spyOn(note.live, 'arrived')]
    for (const one of refusing) one.mockImplementation(no)
    expect(() => note.edited([{ from: 0, to: 0, insert: 'x' }], `x${BASE}`)).toThrow()
    expect(() => note.took({ from: 0, to: 0, insert: 'x' })).toThrow()
    for (const one of refusing) one.mockRestore()
    a.type(note, 'typed')
    expect([note.dirty, note.holdsOwn, a.edited]).toEqual([true, true, [note]])
  })
  test('the words still come in, those typed here stay, and the version the first write keeps is as it was', async () => {
    const { disk, a } = twoWindows()
    const note = a.open(BASE)
    a.type(note, 'TOP ', 0)
    disk.set(PATH, `${BASE}FROM-B `)
    const refusing = vi.spyOn(note.live, 'arrived').mockImplementation(no)
    await a.save(note)
    refusing.mockRestore()
    expect([disk.get(PATH), note.dirty, note.firstVersion]).toEqual([`TOP ${BASE}FROM-B `, false, BASE])
  })
  test('where nothing will take them, the write says so rather than saying nothing', async () => {
    const { disk, a } = twoWindows()
    const note = a.open(BASE)
    await a.across.heardSoFar()
    a.type(note, 'TOP ', 0)
    disk.set(PATH, `${BASE}FROM-B `)
    const refusing = [vi.spyOn(note.live, 'arrived'), vi.spyOn(note.live, 'replace')]
    for (const one of refusing) one.mockImplementation(no)
    await expect(a.save(note)).rejects.toThrow()
    await a.across.wroteHere(PATH)
    expect([note.text, note.dirty, a.owed]).toEqual([`TOP ${BASE}`, true, [note]])
    for (const one of refusing) one.mockRestore()
    await a.save(note)
    expect(disk.get(PATH)).toBe(`TOP ${BASE}FROM-B `)
  })
  test('a merge from disk that fails halfway on a clean note is owed', async () => {
    const { disk, a } = twoWindows()
    const note = a.open(BASE)
    await a.across.heardSoFar()
    const arrived = note.live.arrived.bind(note.live)
    const halfway = vi.spyOn(note.live, 'arrived').mockImplementation((changes) => {
      const [one] = changes as { from: number; to: number; insert: string }[]
      if (one) arrived([{ ...one, insert: one.insert.slice(0, 3) }])
      throw new RangeError('Invalid change range')
    })
    const replacing = vi.spyOn(note.live, 'replace').mockImplementation(() => {
      throw new RangeError('no')
    })
    disk.set(PATH, `${BASE}FROM-B `)
    await a.across.wroteHere(PATH)
    halfway.mockRestore()
    replacing.mockRestore()
    expect(note.text).toBe(`${BASE}FRO`)
    expect(note.dirty).toBe(true)
    expect(a.owed).toEqual([note])
  })
})
describe('while an input method is composing', () => {
  const composing = (note: NoteDoc) => {
    const view = {
      state: EditorState.create({ doc: note.live.text }),
      dispatch: () => undefined,
      composing: true,
    }
    note.live.join(view)
    return view
  }
  test('two writes heard are taken in once it ends, with none lost and none twice', async () => {
    const { deliver, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    const view = composing(inA)
    b.type(inB, 'ONE ')
    await b.save(inB)
    await deliver()
    b.type(inB, 'TWO ')
    await b.save(inB)
    await deliver()
    view.composing = false
    inA.live.settle()
    await deliver()
    await a.save(inA)
    await deliver()
    for (const token of ['ONE ', 'TWO ']) {
      expect(count(disk.get(PATH) ?? '', token)).toBe(1)
      expect(count(inA.text, token)).toBe(1)
    }
    expect(inA.text).toBe(disk.get(PATH))
  })
})
describe('a space made in another window', () => {
  test('the list of spaces is read again', async () => {
    const said = new Map<string, (what: Record<string, unknown>) => void>()
    let lists = 0
    const windows = {
      alone: false,
      say: () => undefined,
      hear: (kind: string, listener: (what: Record<string, unknown>) => void) => {
        said.set(kind, listener)
        return () => undefined
      },
    }
    const across = new Across(
      {
        documents: [],
        tell: () => Promise.resolve(),
        follow: () => undefined,
        loadTree: () => Promise.resolve(),
        loadSpaces: async () => {
          lists += 1
        },
      } as never,
      windows as never,
    )
    said.get('spaces-again')?.({})
    await across.heardSoFar()
    expect(lists).toBe(1)
  })
})
test.each([
  ['told', { kept: false, accountGone: false, pressed: true }],
  ['deleted', { kept: true, accountGone: true, pressed: true }],
  ['expired', { kept: false, accountGone: false, pressed: false }],
] as const)('a session that ended is said as %s in the words a tab of an older version reads', (how, words) => {
  const say = vi.fn()
  const forgetWithSession = (clear: (how: 'told' | 'deleted' | 'expired') => void) => clear(how)
  saySignedOut({ holdsSession: false, forgetWithSession }, { say })
  expect(say, 'the device holds a newer session').not.toHaveBeenCalled()
  saySignedOut({ holdsSession: true, forgetWithSession }, { say })
  expect(say).toHaveBeenCalledWith('signed-out', words)
})
