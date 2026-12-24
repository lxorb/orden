import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { EditorState } from '@orden/editor'
import { oneWriteAt, Windows } from '../../platform/src/windows'
import { NoteDoc } from '../../documents/src/api'
import { Across, type Desk, relaySignOut } from './across'
import type { FileOp } from '../../file-ops/src/api'
import type { End } from '../../accounts/src/api'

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
function aWindow(line: ReturnType<ReturnType<typeof channel>['end']>, disk: Map<string, string>) {
  let failing = false
  let reachable = true
  let live = false
  let moved: (() => void) | null = null
  let reading: (() => void) | null = null
  let held: { reached: () => void; until: Promise<void> } | null = null
  const documents: NoteDoc[] = []
  const heard: FileOp[] = []
  const owed: NoteDoc[] = []
  const edited: NoteDoc[] = []
  const versions: string[] = []
  const desk: Desk = {
    documents,
    tell: async (op) => {
      heard.push(op)
      if (op.op === 'removed')
        documents.filter((n) => n.dirty && n.path === op.path).forEach((note) => desk.draftOf(note))
      if (op.op === 'removed') documents.splice(0, documents.length, ...documents.filter((n) => n.path))
    },
    follow: () => undefined,
    loadTree: async () => undefined,
    loadSpaces: async () => undefined,
    owed: (note) => owed.push(note),
    draftOf: (note) => {
      note.path = null
      note.onDisk = null
      note.unlanded()
    },
    joined: () => (live ? { free: Promise.resolve(), landing: async () => 'go' as const } : null),
    noteSaved: () => undefined,
    look: async (path) => {
      await Promise.resolve()
      const read = failing ? null : (disk.get(path) ?? null)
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
      return disk.has(path) || failing ? { kind: 'unread' } : { kind: 'gone' }
    },
    gone: async () => reachable,
    pause: async () => {
      moved?.()
    },
    keepVersion: async (_path, text) => versions.push(text) > 0,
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
      disk.set(path, down)
    })
    if (written !== null) note.landedAt(written.revision)
    return written
  }
  const type = (note: NoteDoc, words: string) => {
    note.live.edit([{ from: note.live.text.length, to: note.live.text.length, insert: words }])
  }
  const failRead = (on: boolean) => {
    failing = on
  }
  const outOfReach = (on: boolean) => {
    reachable = !on
  }
  const liveWithOthers = (on: boolean) => {
    live = on
  }
  const whileReading = (run: () => void) => {
    reading = run
  }
  const holdRead = () => {
    let release: () => void = () => undefined
    let reached: () => void = () => undefined
    const at = new Promise<void>((done) => (reached = done))
    held = { reached, until: new Promise<void>((done) => (release = done)) }
    return { at, release }
  }
  const renamedSoon = (note: NoteDoc, to: string) => {
    moved = () => {
      note.path = to
    }
  }
  return {
    across,
    windows,
    open,
    save,
    type,
    heard,
    owed,
    edited,
    versions,
    documents,
    failRead,
    outOfReach,
    liveWithOthers,
    renamedSoon,
    whileReading,
    holdRead,
    draftOf: (note: NoteDoc) => desk.draftOf(note),
  }
}
const BASE = '# Both\n\nbase line\n'
function twoWindows(text = BASE) {
  const wires = channel()
  const disk = new Map([[PATH, text]])
  const a = aWindow(wires.end(), disk)
  const b = aWindow(wires.end(), disk)
  const deliver = async () => {
    await wires.deliver()
    await Promise.all([a.across.heardSoFar(), b.across.heardSoFar()])
    await wires.deliver()
    await Promise.all([a.across.heardSoFar(), b.across.heardSoFar()])
  }
  return { wires: { deliver }, disk, a, b }
}
describe('one note in two windows', () => {
  test('what one writes reaches the other, which stays clean', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    a.type(inA, 'FROM-A ')
    await a.save(inA)
    await wires.deliver()
    expect(disk.get(PATH)).toBe(`${BASE}FROM-A `)
    expect(inB.text).toBe(`${BASE}FROM-A `)
    expect(inB.dirty).toBe(false)
    expect(b.owed).toEqual([])
  })
  test('a note that edits live with the writer leaves its words to the live document', async () => {
    const { wires, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    b.liveWithOthers(true)
    a.type(inA, 'FROM-A ')
    b.type(inB, 'FROM-A ')
    b.type(inB, 'MORE ')
    await a.save(inA)
    await wires.deliver()
    expect(inB.text).toBe(`${BASE}FROM-A MORE `)
    expect(inB.onDisk).toBe(`${BASE}FROM-A `)
  })
  test('a window that starts hearing late takes in what was written before it listened', async () => {
    const wires = channel()
    const disk = new Map([[PATH, BASE]])
    const a = aWindow(wires.end(), disk)
    const inA = a.open(BASE)
    a.type(inA, 'FROM-A ')
    await a.save(inA)
    await wires.deliver()
    const b = aWindow(wires.end(), disk)
    const inB = b.open(BASE)
    await b.across.heardSoFar()
    expect(inB.text).toBe(`${BASE}FROM-A `)
    expect(inB.dirty).toBe(false)
    expect(b.owed).toEqual([])
  })
  test('a write that has not heard the last one keeps both, and no word goes', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    a.type(inA, 'FROM-A ')
    await a.save(inA)
    b.type(inB, 'FROM-B ')
    await b.save(inB)
    expect(disk.get(PATH)).toContain('FROM-A')
    expect(disk.get(PATH)).toContain('FROM-B')
    expect(inB.text).toBe(disk.get(PATH))
    await wires.deliver()
    expect(inA.text).toBe(disk.get(PATH))
    expect(inB.text).toBe(disk.get(PATH))
  })
  test('words typed here are merged with what arrives, and owed to the file', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    inB.live.edit([{ from: 0, to: 0, insert: 'TOP ' }])
    a.type(inA, 'FROM-A ')
    await a.save(inA)
    await wires.deliver()
    expect(inB.text).toBe(`TOP ${BASE}FROM-A `)
    expect(inB.dirty).toBe(true)
    expect(b.owed).toEqual([inB])
    await b.save(inB)
    await wires.deliver()
    expect(disk.get(PATH)).toBe(`TOP ${BASE}FROM-A `)
    expect(inA.text).toBe(disk.get(PATH))
  })
  test('a key pressed while a merge is on its way stays', async () => {
    const { disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    a.type(inA, 'FROM-A ')
    await a.save(inA)
    b.type(inB, 'FROM-B ')
    const saving = b.save(inB)
    inB.live.edit([{ from: 0, to: 0, insert: 'KEY ' }])
    await saving
    expect(disk.get(PATH)).toContain('FROM-A')
    expect(inB.text).toContain('KEY')
    expect(inB.text).toContain('FROM-A')
    expect(inB.text).toContain('FROM-B')
  })
  test('both at one place in one moment come to the same words in both', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    a.type(inA, 'AAA')
    b.type(inB, 'BBB')
    await Promise.all([a.save(inA), b.save(inB)])
    await wires.deliver()
    for (let round = 0; round < 3; round += 1) {
      if (inA.dirty) await a.save(inA)
      if (inB.dirty) await b.save(inB)
      await wires.deliver()
    }
    expect(disk.get(PATH)).toContain('AAA')
    expect(disk.get(PATH)).toContain('BBB')
    expect(inA.text).toBe(disk.get(PATH))
    expect(inB.text).toBe(disk.get(PATH))
  })
  test('a note deleted in one does not come back when the other types, and keeps its words', async () => {
    const { wires, disk, a, b } = twoWindows()
    a.open(BASE)
    const inB = b.open(BASE)
    b.type(inB, 'AFTER-DELETE')
    disk.delete(PATH)
    a.windows.say('file-op', {
      op: { op: 'removed', path: PATH, kind: 'file', root: '/Notes' } satisfies FileOp,
    })
    await wires.deliver()
    expect(b.heard.at(-1)).toMatchObject({ op: 'removed', heard: true })
    expect(inB.path).toBeNull()
    expect(inB.text).toContain('AFTER-DELETE')
    expect(await b.save(inB)).toBeNull()
    expect(disk.has(PATH)).toBe(false)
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
    expect(inB.path).toBeNull()
    expect(inB.onDisk).toBeNull()
    inB.path = '/Notes/Other.md'
    expect(await b.save(inB)).not.toBeNull()
    expect(disk.get('/Notes/Other.md')).toBe(`${BASE}typed`)
    expect(inB.path).toBe('/Notes/Other.md')
  })
  test('a file gone from under a write it has not heard of is not written back', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed')
    disk.delete(PATH)
    expect(await b.save(inB)).toBeNull()
    expect(disk.has(PATH)).toBe(false)
    expect(inB.path).toBeNull()
    expect(inB.text).toContain('typed')
  })
  test('a version of what a write replaces is the file as it stood, its line endings too', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open('{"nodes":[]}', 'canvas')
    disk.set(PATH, '{\r\n"nodes":[1]\r\n}')
    b.type(inB, ' ')
    await b.save(inB)
    expect(b.versions).toEqual(['{\r\n"nodes":[1]\r\n}'])
  })
  test('a card added in each of two windows is in both, and what a write replaces is kept as a version', async () => {
    const plane = (...ids: string[]) =>
      JSON.stringify({ nodes: ids.map((id) => ({ id, type: 'text', text: id, x: 0, y: 0, width: 100, height: 60 })) })
    const cards = (text = '') => (JSON.parse(text) as { nodes: { id: string }[] }).nodes.map((one) => one.id).sort()
    const { wires, disk, a, b } = twoWindows(plane('old'))
    const inA = a.open(plane('old'), 'canvas')
    const inB = b.open(plane('old'), 'canvas')
    inA.replace(plane('old', 'a'))
    await a.save(inA)
    inB.replace(plane('old', 'b'))
    await b.save(inB)
    expect(cards(disk.get(PATH))).toEqual(['a', 'b', 'old'])
    expect(b.versions).toEqual([plane('old', 'a')])
    await wires.deliver()
    expect([inA.text, inA.dirty, inB.text]).toEqual([disk.get(PATH), false, disk.get(PATH)])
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
const count = (text: string, token: string) => text.split(token).length - 1
describe('a whole file written by the app in this window', () => {
  test('reaches the note open on it, which stays clean', async () => {
    const disk = new Map([[PATH, BASE]])
    const one = aWindow(channel().end(), disk)
    const note = one.open(BASE)
    disk.set(PATH, `${BASE}- [ ] added by the app\n`)
    await one.across.wroteHere(PATH)
    expect(note.text).toBe(`${BASE}- [ ] added by the app\n`)
    expect(note.dirty).toBe(false)
  })
  test('merges with words typed there and not yet written, and owes them to the file', async () => {
    const disk = new Map([[PATH, BASE]])
    const one = aWindow(channel().end(), disk)
    const note = one.open(BASE)
    one.type(note, 'typed ')
    disk.set(PATH, `top\n${BASE}`)
    await one.across.wroteHere(PATH)
    expect(note.text).toBe(`top\n${BASE}typed `)
    expect(note.dirty).toBe(true)
    await one.save(note)
    expect(disk.get(PATH)).toBe(`top\n${BASE}typed `)
  })
  test('leaves a note on another path alone', async () => {
    const disk = new Map([[PATH, BASE]])
    const one = aWindow(channel().end(), disk)
    const note = one.open(BASE)
    disk.set('/Notes/Other.md', 'other')
    await one.across.wroteHere('/Notes/Other.md')
    expect(note.text).toBe(BASE)
  })
})
describe('whatever order the news arrives in', () => {
  test('a write that met the disk and then hears of it does not bring it in twice', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    a.type(inA, 'ONE ')
    await a.save(inA)
    a.type(inA, 'TWO ')
    await a.save(inA)
    b.type(inB, 'BEE ')
    await b.save(inB)
    await wires.deliver()
    for (const token of ['ONE ', 'TWO ', 'BEE ']) {
      expect(count(disk.get(PATH) ?? '', token)).toBe(1)
      expect(count(inA.text, token)).toBe(1)
      expect(count(inB.text, token)).toBe(1)
    }
  })
  test.each(Array.from({ length: 80 }, (_, seed) => seed))(
    'three windows, seed %i: no word lost and none twice',
    async (seed) => {
      const pick = random(seed + 1)
      const wires = channel()
      const start = 'one\ntwo\nthree\nfour\nfive\n'
      const disk = new Map([[PATH, start]])
      const windows = [0, 1, 2].map(() => aWindow(wires.end(), disk))
      const notes = windows.map((one) => one.open(start))
      const tokens: string[] = []
      const running: Promise<unknown>[] = []
      const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
      for (let step = 0; step < 30; step += 1) {
        const at = pick(3)
        const window = windows[at]
        const note = notes[at]
        if (!window || !note) continue
        const move = pick(4)
        if (move === 0) {
          const token = `tk${String(tokens.length)}z`
          tokens.push(token)
          const lines = note.live.text.toString().split('\n')
          const line = pick(lines.length)
          const from = lines.slice(0, line).join('\n').length + (line ? 1 : 0)
          note.live.edit([{ from, to: from, insert: `${token} ` }])
        } else if (move === 1) {
          running.push(window.save(note))
        } else if (wires.flight.length) {
          const [one] = wires.flight.splice(pick(wires.flight.length), 1)
          one?.()
        }
        if (pick(2)) await tick()
      }
      await Promise.all(running)
      for (let round = 0; round < 12; round += 1) {
        while (wires.flight.length) {
          const [one] = wires.flight.splice(pick(wires.flight.length), 1)
          one?.()
          await tick()
        }
        await Promise.all(windows.map((one) => one.across.heardSoFar()))
        await tick()
        await Promise.all(windows.map(async (one, at) => (notes[at]?.dirty ? await one.save(notes[at]) : null)))
        await tick()
        await Promise.all(windows.map((one) => one.across.heardSoFar()))
      }
      const final = disk.get(PATH) ?? ''
      for (const token of tokens) expect([token, count(final, token)]).toEqual([token, 1])
      for (const note of notes) expect(note.text).toBe(final)
    },
  )
})
describe('around one write', () => {
  test('words that arrive while the disk is being read go down with it', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    a.type(inA, 'FROM-A ')
    await a.save(inA)
    b.type(inB, 'FROM-B ')
    const saving = b.save(inB)
    await wires.deliver()
    await saving
    await wires.deliver()
    for (let round = 0; round < 3; round += 1) {
      if (inB.dirty) await b.save(inB)
      if (inA.dirty) await a.save(inA)
      await wires.deliver()
    }
    expect(disk.get(PATH)).toContain('FROM-A')
    expect(disk.get(PATH)).toContain('FROM-B')
    expect(inA.text).toBe(disk.get(PATH))
    expect(inB.text).toBe(disk.get(PATH))
  })
  test('a file that will not read is not an empty file: nothing doubles, and the write is refused', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed')
    b.failRead(true)
    await expect(b.save(inB)).rejects.toMatchObject({ name: 'WillNotRead' })
    expect(disk.get(PATH)).toBe(BASE)
    expect(count(inB.text, 'base line')).toBe(1)
    b.failRead(false)
    expect(await b.save(inB)).toBeTruthy()
    expect(disk.get(PATH)).toBe(`${BASE}typed`)
  })
  test('a write racing a rename follows the note, and it does not go draft', async () => {
    const { disk, b } = twoWindows()
    const inB = b.open(BASE)
    b.type(inB, 'typed')
    disk.delete(PATH)
    disk.set('/Notes/Moved.md', BASE)
    b.renamedSoon(inB, '/Notes/Moved.md')
    expect(await b.save(inB)).toBeNull()
    expect(inB.path).toBe('/Notes/Moved.md')
    expect(b.owed).toEqual([inB])
    expect(disk.has(PATH)).toBe(false)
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
function savingLikeTheCrate(window: ReturnType<typeof aWindow>, disk: Map<string, string>) {
  return async (note: NoteDoc) => {
    const path = note.path
    if (path === null) return null
    const written = await window.across.writing(note, path, async (down) => {
      const crlf = (disk.get(path) ?? '').includes('\r\n')
      disk.set(path, crlf ? down.replace(/\n/g, '\r\n') : down)
    })
    if (written !== null) note.landedAt(written.revision)
    return written
  }
}
const CRLF = '# Title\r\n\r\nFirst paragraph here.\r\n\r\nSecond paragraph here.\r\n\r\nThird one.\r\n'
const LF = CRLF.replace(/\r\n/g, '\n')
describe('a file with CRLF endings', () => {
  test('holds one line ending, whatever way the words came in', () => {
    const doc = new NoteDoc({ kind: 'note', path: PATH, name: 'Both.md', text: CRLF, dirty: false }, () => undefined)
    expect(doc.text).toBe(LF)
    expect(doc.onDisk).toBe(LF)
    doc.replace('a\r\nb\rc\n', false)
    expect(doc.text).toBe('a\nb\nc\n')
    expect(doc.onDisk).toBe('a\nb\nc\n')
    doc.replace('p\r\nq', true)
    expect(doc.text).toBe('p\nq')
    doc.edited([], 'p\r\nq', 'p\r\nq')
    expect(doc.dirty).toBe(false)
    expect(doc.onDisk).toBe('p\nq')
  })
  test('the first write still keeps the file as it was', () => {
    const doc = new NoteDoc({ kind: 'note', path: PATH, name: 'Both.md', text: CRLF, dirty: false }, () => undefined)
    expect(doc.firstVersion()).toBe(CRLF)
  })
  test('a clean window hears the other, and what it types afterwards is still owed', async () => {
    const { wires, disk, a, b } = twoWindows(CRLF)
    const inA = a.open(CRLF)
    const inB = b.open(CRLF)
    b.type(inB, 'FROM-B ')
    await savingLikeTheCrate(b, disk)(inB)
    await wires.deliver()
    expect(inA.text).toBe(`${LF}FROM-B `)
    expect(inA.dirty).toBe(false)
    inA.live.edit([{ from: 0, to: 0, insert: 'FROM-A ' }])
    expect(inA.dirty).toBe(true)
    expect(a.edited).toEqual([inA])
    await savingLikeTheCrate(a, disk)(inA)
    await wires.deliver()
    const words = `FROM-A ${LF}FROM-B `
    expect(inA.text).toBe(words)
    expect(inB.text).toBe(words)
    expect(disk.get(PATH)).toBe(words.replace(/\n/g, '\r\n'))
  })
  test('words typed before the news arrives merge with it, in both orders', async () => {
    const { wires, disk, a, b } = twoWindows(CRLF)
    const inA = a.open(CRLF)
    const inB = b.open(CRLF)
    inA.live.edit([{ from: 2, to: 2, insert: 'AAA ' }])
    b.type(inB, 'BBB ')
    await savingLikeTheCrate(b, disk)(inB)
    await wires.deliver()
    expect(inA.text).toContain('AAA')
    expect(inA.text).toContain('BBB')
    expect(inA.text).not.toContain('\r')
    await savingLikeTheCrate(a, disk)(inA)
    await wires.deliver()
    expect(disk.get(PATH)).toContain('AAA')
    expect(disk.get(PATH)).toContain('BBB')
    expect(inB.text).toBe(inA.text)
    expect(count(inB.text, 'Third one.')).toBe(1)
  })
  test.each([
    ['at the end', (end: number) => ({ from: end, to: end, insert: 'TYPED' })],
    ['in a word', () => ({ from: 15, to: 15, insert: 'TYPED' })],
    ['a paragraph', () => ({ from: 31, to: 31, insert: '\n\nA whole new paragraph\n' })],
    ['a word out', () => ({ from: 9, to: 15, insert: '' })],
    ['a word changed', () => ({ from: 9, to: 14, insert: 'Changed' })],
  ])('a write of an edit %s, with another window here', async (_name, edit) => {
    const { disk, a } = twoWindows(CRLF)
    const inA = a.open(CRLF)
    inA.live.edit([edit(inA.live.text.length)])
    const wanted = inA.live.text.toString()
    await savingLikeTheCrate(a, disk)(inA)
    expect(disk.get(PATH)?.replace(/\r\n/g, '\n')).toBe(wanted)
    expect(inA.text).toBe(wanted)
    expect(inA.dirty).toBe(false)
    expect(a.versions).toEqual([])
  })
  test('a file another program turned to CRLF is no news, and no merge', async () => {
    const { wires, disk, a, b } = twoWindows(LF)
    const inA = a.open(LF)
    b.open(LF)
    disk.set(PATH, CRLF)
    a.type(inA, 'TYPED')
    await savingLikeTheCrate(a, disk)(inA)
    await wires.deliver()
    expect(disk.get(PATH)).toBe(`${LF}TYPED`.replace(/\n/g, '\r\n'))
    expect(count(inA.text, 'First paragraph')).toBe(1)
  })
  test.each(Array.from({ length: 20 }, (_, seed) => seed))(
    'three windows on it, seed %i: no word lost and none twice',
    async (seed) => {
      const pick = random(seed + 101)
      const wires = channel()
      const disk = new Map([[PATH, 'one\r\ntwo\r\nthree\r\nfour\r\n']])
      const windows = [0, 1, 2].map(() => aWindow(wires.end(), disk))
      const notes = windows.map((one) => one.open('one\r\ntwo\r\nthree\r\nfour\r\n'))
      const saves = windows.map((one) => savingLikeTheCrate(one, disk))
      const tokens: string[] = []
      const running: Promise<unknown>[] = []
      const tick = () => new Promise((resolve) => setTimeout(resolve, 0))
      for (let step = 0; step < 24; step += 1) {
        const at = pick(3)
        const note = notes[at]
        if (!note) continue
        const move = pick(4)
        if (move === 0) {
          const token = `${String.fromCharCode(65 + tokens.length)}-${String(tokens.length)}-${String.fromCharCode(97 + tokens.length)}`
          tokens.push(token)
          const lines = note.live.text.toString().split('\n')
          const line = pick(lines.length)
          const from = lines.slice(0, line).join('\n').length + (line ? 1 : 0)
          note.live.edit([{ from, to: from, insert: token }])
        } else if (move === 1) {
          const save = saves[at]
          if (save) running.push(save(note))
        } else if (wires.flight.length) {
          const [one] = wires.flight.splice(pick(wires.flight.length), 1)
          one?.()
        }
        if (pick(2)) await tick()
      }
      await Promise.all(running)
      for (let round = 0; round < 12; round += 1) {
        while (wires.flight.length) {
          const [one] = wires.flight.splice(pick(wires.flight.length), 1)
          one?.()
          await tick()
        }
        await Promise.all(windows.map((one) => one.across.heardSoFar()))
        await tick()
        await Promise.all(notes.map(async (note, at) => (note.dirty ? await saves[at]?.(note) : null)))
        await tick()
        await Promise.all(windows.map((one) => one.across.heardSoFar()))
      }
      const final = (disk.get(PATH) ?? '').replace(/\r\n/g, '\n')
      for (const token of tokens) expect([token, count(final, token)]).toEqual([token, 1])
      for (const note of notes) expect(note.text).toBe(final)
    },
  )
})
describe('a merge that throws does not stop the saving', () => {
  const refusing = (note: NoteDoc) => {
    const arrived = vi.spyOn(note.live, 'arrived').mockImplementation(() => {
      throw new RangeError('Invalid change range')
    })
    return () => arrived.mockRestore()
  }
  test.each([
    ['replace', (note: NoteDoc) => vi.spyOn(note.live, 'replace')],
    ['edit', (note: NoteDoc) => vi.spyOn(note.live, 'edit')],
  ] as const)('a throw out of the rope in %s leaves typing owed', (name, spy) => {
    const edited: NoteDoc[] = []
    const note = new NoteDoc({ kind: 'note', path: PATH, name: 'Both.md', text: BASE, dirty: false }, (one) =>
      edited.push(one),
    )
    const stub = spy(note).mockImplementation(() => {
      throw new RangeError('no')
    })
    const act: Record<typeof name, () => void> = {
      replace: () => note.replace('x', false),
      edit: () => note.edited([{ from: 0, to: 0, insert: 'x' }], `x${BASE}`),
    }
    expect(act[name]).toThrow()
    stub.mockRestore()
    note.live.edit([{ from: 0, to: 0, insert: 'typed' }])
    expect(note.dirty).toBe(true)
    expect(edited).toEqual([note])
  })
  test('took: the rope refuses, and typing afterwards is still owed', () => {
    const edited: NoteDoc[] = []
    const note = new NoteDoc({ kind: 'note', path: PATH, name: 'Both.md', text: BASE, dirty: false }, (one) =>
      edited.push(one),
    )
    const restore = refusing(note)
    expect(() => note.took({ from: 0, to: 0, insert: 'x' })).toThrow()
    restore()
    note.live.edit([{ from: 0, to: 0, insert: 'typed' }])
    expect(note.dirty).toBe(true)
    expect(edited).toEqual([note])
  })
  test('heard: the words still come in, and the note stays clean', async () => {
    const { wires, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    const restore = refusing(inA)
    b.type(inB, 'FROM-B ')
    await b.save(inB)
    await wires.deliver()
    restore()
    expect(inA.text).toBe(`${BASE}FROM-B `)
    expect(inA.dirty).toBe(false)
    inA.live.edit([{ from: 0, to: 0, insert: 'typed' }])
    expect(inA.dirty).toBe(true)
  })
  test('heard with words of its own: both stay, and they are owed', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    inA.live.edit([{ from: 0, to: 0, insert: 'TOP ' }])
    const restore = refusing(inA)
    b.type(inB, 'FROM-B ')
    await b.save(inB)
    await wires.deliver()
    restore()
    expect(inA.text).toBe(`TOP ${BASE}FROM-B `)
    expect(inA.dirty).toBe(true)
    expect(a.owed).toContain(inA)
    await a.save(inA)
    expect(disk.get(PATH)).toBe(`TOP ${BASE}FROM-B `)
  })
  test('at a write: the write goes down with both', async () => {
    const { disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    b.type(inB, 'FROM-B ')
    await b.save(inB)
    inA.live.edit([{ from: 0, to: 0, insert: 'TOP ' }])
    const restore = refusing(inA)
    expect(await a.save(inA)).toBeTruthy()
    restore()
    expect(disk.get(PATH)).toBe(`TOP ${BASE}FROM-B `)
    expect(inA.dirty).toBe(false)
  })
  test('the fallback leaves the version the first write keeps as it was', () => {
    const note = new NoteDoc({ kind: 'note', path: PATH, name: 'Both.md', text: BASE, dirty: false }, () => undefined)
    const { disk, a } = twoWindows()
    a.documents.push(note)
    note.live.edit([{ from: 0, to: 0, insert: 'X' }])
    const restore = refusing(note)
    disk.set(PATH, `${BASE}NEWER`)
    return a.save(note).then(() => {
      restore()
      expect(note.firstVersion()).toBe(BASE)
    })
  })
  test('where nothing will take them, the write says so rather than saying nothing', async () => {
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    b.type(inB, 'FROM-B ')
    await b.save(inB)
    inA.live.edit([{ from: 0, to: 0, insert: 'TOP ' }])
    const restore = refusing(inA)
    const replacing = vi.spyOn(inA.live, 'replace').mockImplementation(() => {
      throw new RangeError('no')
    })
    await expect(a.save(inA)).rejects.toThrow()
    await wires.deliver()
    expect(a.owed).toContain(inA)
    expect(inA.dirty).toBe(true)
    expect(inA.text).toContain('TOP')
    restore()
    replacing.mockRestore()
    expect(await a.save(inA)).toBeTruthy()
    expect(disk.get(PATH)).toBe(`TOP ${BASE}FROM-B `)
  })
  test('A merge from disk that fails halfway on a clean note is owed', async () => {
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
    const { wires, disk, a, b } = twoWindows()
    const inA = a.open(BASE)
    const inB = b.open(BASE)
    const view = composing(inA)
    b.type(inB, 'ONE ')
    await b.save(inB)
    await wires.deliver()
    b.type(inB, 'TWO ')
    await b.save(inB)
    await wires.deliver()
    view.composing = false
    inA.live.settle()
    await wires.deliver()
    await a.save(inA)
    await wires.deliver()
    for (const token of ['ONE ', 'TWO ']) {
      expect(count(disk.get(PATH) ?? '', token)).toBe(1)
      expect(count(inA.text, token)).toBe(1)
    }
    expect(inA.text).toBe(disk.get(PATH))
  })
})
describe('a file operation in another window', () => {
  test('a delete waits for a write in the air, and the file stays gone', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    a.type(inA, 'WORDS ')
    const saving = a.save(inA)
    const deleting = oneWriteAt(PATH, async () => void disk.delete(PATH))
    await Promise.all([saving, deleting])
    expect(disk.has(PATH)).toBe(false)
  })
  test('a delete ahead of the write: the write finds it gone', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    a.type(inA, 'WORDS ')
    const deleting = oneWriteAt(PATH, async () => void disk.delete(PATH))
    const saving = a.save(inA)
    await Promise.all([saving, deleting])
    expect(disk.has(PATH)).toBe(false)
    expect(inA.path).toBeNull()
    expect(inA.text).toContain('WORDS')
  })
  test('a rename heard during the read: the write follows the note', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    a.type(inA, 'WORDS ')
    const to = '/Notes/Moved.md'
    const saving = a.save(inA)
    await Promise.resolve()
    inA.path = to
    disk.set(to, disk.get(PATH) ?? '')
    await saving
    expect(disk.get(PATH)).toBe(BASE)
    expect(a.owed).toContain(inA)
  })
})
describe('a share gone offline', () => {
  test('is not a file gone: the note keeps its path, and the write says it was refused', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    a.type(inA, 'WORDS ')
    disk.delete(PATH)
    a.outOfReach(true)
    await expect(a.save(inA)).rejects.toThrow()
    expect(inA.path).toBe(PATH)
    expect(inA.dirty).toBe(true)
    a.outOfReach(false)
    disk.set(PATH, BASE)
    expect(await a.save(inA)).toBeTruthy()
    expect(disk.get(PATH)).toBe(`${BASE}WORDS `)
  })
  test('a file gone from a share that answers is still gone', async () => {
    const { disk, a } = twoWindows()
    const inA = a.open(BASE)
    a.type(inA, 'WORDS ')
    disk.delete(PATH)
    const saved = await a.save(inA)
    expect(saved).toBeNull()
    expect(inA.path).toBeNull()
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
describe('leaving the account in one window (lxorb/orden-issues#2175)', () => {
  test.each([
    ['told', { kept: false, accountGone: false, pressed: true }],
    ['deleted', { kept: true, accountGone: true, pressed: true }],
    ['expired', { kept: false, accountGone: false, pressed: false }],
  ] as const)('is said as %s in the words a tab of an older version reads', async (how, words) => {
    const say = vi.fn()
    const here = anAccount()
    relaySignOut(here, { say, hear: () => () => undefined })
    await here.signOut(how)
    expect(say).toHaveBeenCalledWith('signed-out', words)
  })
  function anAccount() {
    type Clear = Parameters<Parameters<typeof relaySignOut>[0]['forgetWithSession']>[0]
    const hooks: Clear[] = []
    const left: string[] = []
    return {
      left,
      forgetWithSession: (clear: Clear) => void hooks.push(clear),
      signOut: (how: End) => {
        left.push(how)
        for (const clear of hooks) clear(how)
        return Promise.resolve()
      },
    }
  }
  test('signs every other window out the same way, a deleted account as deleted, and is not said back', async () => {
    for (const how of ['told', 'deleted', 'expired'] as const) {
      const line = channel()
      const [here, there] = [anAccount(), anAccount()]
      const ends = [line.end(), line.end()]
      relaySignOut(here, new Windows(() => ends[0] ?? null))
      relaySignOut(there, new Windows(() => ends[1] ?? null))
      await here.signOut(how)
      await line.deliver()
      expect([how, here.left, there.left]).toEqual([how, [how], [how]])
    }
  })
})
