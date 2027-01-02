import '../../sync-ports'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { SharedDoc } from '@orden/editor'
import { emptyCanvas, readCanvas } from '@orden/markdown/canvas'
import type { PlaneSurface } from '@orden/markdown/plane'
import { MINE, TEXT } from '@orden/rooms'
import type { NoteDoc } from '../../documents/src/api'
import type { Said } from '../../platform/src/api'
import type { Windows } from '../../platform/src/windows'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { noteOf } from '../test/note-of'
import { forgiven, owesWords, settled } from '../test/owes'
import { freshDevice } from '../test/sim-device'
import { listing, testWorld } from '../test/test-world'
import { locksOf } from '../test/window-pair'

const beside = vi.hoisted(() => ({}) as Record<'other' | 'third', Windows>)
vi.mock('../../platform/src/windows', async (original) => {
  const real = await original<typeof import('../../platform/src/windows')>()
  const end = (await import('../test/window-pair')).lineHub()
  const window = () => {
    const line = end()
    return new real.Windows(() => line)
  }
  const windows = window()
  Object.assign(beside, { other: window(), third: window() })
  return { windows }
})
const opening = vi.hoisted(() => ({
  open: (_account: string): Promise<unknown> => Promise.reject(new Error('the store refused')),
  forgotten: [] as string[],
}))
vi.mock('./store', () => ({
  openSyncStore: (account: string) => opening.open(account),
  forgetSyncStore: (account: string) => {
    opening.forgotten.push(account)
    return Promise.resolve()
  },
}))
const worlds = vi.hoisted(() => ({ made: (): unknown => null }))
vi.mock('./app-world', () => ({ appWorld: () => worlds.made() }))
const leaving = vi.hoisted(() => ({
  asked: 0,
  steps: [] as string[],
  proof: null as Promise<ReadonlyMap<string, readonly []>> | null,
}))
vi.mock('./left', () => ({
  leaveUnsent: () => {
    leaving.asked += 1
    return Promise.resolve(false)
  },
  ownRoots: () => [],
  sentRoots: () => {
    const { proof } = leaving
    leaving.proof = null
    return proof ?? Promise.resolve(new Map())
  },
  dropLeft: () => {
    leaving.steps.push(`${opening.forgotten.join()} forgotten, spaces dropped`)
    return Promise.resolve(() => {
      leaving.steps.push('no longer shown')
      return Promise.resolve()
    })
  },
}))
const joining = vi.hoisted(() => ({
  real: false,
  attached: (): Promise<void> => Promise.resolve(),
  bound: (): boolean => true,
}))
vi.mock('./binding', async (original) => {
  interface Holder {
    hold(id: string): Promise<unknown>
    letGo(id: string): Promise<void>
  }
  const real = await original<{ attach: (engine: Holder, id: string, ...rest: unknown[]) => unknown }>()
  return {
    attach: async (engine: Holder, id: string, ...rest: unknown[]) => {
      if (joining.real) return real.attach(engine, id, ...rest)
      await engine.hold(id)
      await joining.attached()
      return Object.assign(() => void engine.letGo(id), { bound: joining.bound })
    },
  }
})
const { windows } = await import('../../platform/src/windows')
const { other, third } = beside
const { MemoryDisk, MemoryStore, runner } = await import('./api')
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const { rooms } = await import('../../collab/src/api')
const { Mirrors } = await import('./mirrors')
const { pagesAndTheEngine } = await import('../test/pages')
const flush = async () => {
  for (let at = 0; at < 30; at += 1) await Promise.resolve()
}
const signedInAs = (id: string) => {
  account.user = { id, email: `${id}@example.com` } as never
}
const leading = async (id: string, store = new MemoryStore(`device-${id}`), world?: unknown) => {
  opening.open = () => Promise.resolve(store.open())
  const disk = new MemoryDisk()
  worlds.made = () => world ?? testWorld(disk)
  const page = { addEventListener: () => undefined, removeEventListener: () => undefined }
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', { ...page, hidden: false, visibilityState: 'visible' })
  signedInAs(id)
  await runner.start()
  const engine = runner.engine
  if (!engine) throw new Error('the window did not take the engine')
  return { engine, disk }
}
const following = async (id: string, answers: Record<string, unknown>) => {
  signedInAs(id)
  locks.busy(`orden-sync:${id}`)
  void runner.start()
  const asked: unknown[] = []
  stops.push(
    other.hear('sync-ask', (said) => {
      asked.push([said.what, said.args])
      other.say('sync-said', { account: id, id: said.id, to: windows.me, value: answers[said.what as string] })
    }),
  )
  await flush()
  return asked
}
let locks: ReturnType<typeof locksOf>
const stops: (() => void)[] = []
const heardByOther = (kind: string) => {
  const heard: Said[] = []
  stops.push(other.hear(kind, (said) => heard.push(said)))
  return heard
}
beforeEach(() => {
  locks = locksOf()
  vi.stubGlobal('navigator', { locks: locks.manager })
  opening.forgotten.length = 0
  opening.open = () => Promise.reject(new Error('the store refused'))
})
afterEach(async () => {
  for (const stop of stops.splice(0)) stop()
  await runner.stop()
  await forgiven('a')
  vi.unstubAllGlobals()
  localStorage.clear()
})
describe('a window with no engine and nobody who has one', () => {
  test('after an engine that would not start, a pass answers at once', async () => {
    signedInAs('a')
    await runner.start().catch(() => undefined)
    let answer: boolean | undefined
    void runner.passNow().then((said) => (answer = said))
    await flush()
    expect(answer).toBe(false)
  })
  test('while its own engine is starting, too', async () => {
    signedInAs('a')
    let refuse: () => void = () => undefined
    opening.open = () => new Promise((_, reject) => (refuse = () => reject(new Error('the store refused'))))
    const starting = runner.start().catch(() => undefined)
    await flush()
    let answer: boolean | undefined
    void runner.passNow().then((said) => (answer = said))
    await flush()
    expect(answer).toBe(false)
    refuse()
    await starting
  })
})
describe('what a window owes', () => {
  test('is taken by the next window that syncs, though every window quit in between (lxorb/orden-issues#2351)', async () => {
    const store = new MemoryStore('device-a')
    const { engine, disk } = await leading('a', store)
    engine.core.addSpace('s1', '/s', 'owner')
    engine.core.firstDone('s1')
    await engine.core.commit()
    await disk.typed('/s/a.md', 'words')
    const id = await engine.created('/s/a.md', false, 'words')
    await runner.stop()
    await following('a', {})
    await disk.typed('/s/a.md', 'words typed')
    await runner.wrote('/s/a.md')
    await disk.move('/s/a.md', '/s/b.md')
    await runner.follow({ op: 'moved', from: '/s/a.md', to: '/s/b.md', kind: 'file', root: '/s' })
    await runner.stop()
    locks.free('orden-sync:a')
    const next = await leading('a', store, worlds.made())
    expect(next.engine.entryAt('/s/b.md')?.id).toBe(id)
    expect((await noteOf(next.engine, id ?? ''))?.text()).toBe('words typed')
  })
})
describe('the engine’s window', () => {
  test('takes in a file made here that nobody told of, as when the page ended right after writing it', async () => {
    const store = new MemoryStore('device-a')
    const { engine, disk } = await leading('a', store)
    engine.core.addSpace('s1', '/s', 'owner')
    engine.core.firstDone('s1')
    await engine.core.commit()
    await runner.stop()
    await disk.typed('/s/untold.md', 'words')
    const next = await leading('a', store, { ...testWorld(disk), list: listing(disk) })
    await vi.waitFor(() => expect(next.engine.entryAt('/s/untold.md')).toBeTruthy())
  })
  test('takes in a file made here before syncing started', async () => {
    const store = new MemoryStore('device-a')
    const { engine, disk } = await leading('a', store)
    engine.core.addSpace('s1', '/s', 'owner')
    engine.core.firstDone('s1')
    await engine.core.commit()
    await runner.stop()
    await disk.typed('/s/early.md', 'words')
    await runner.follow({ op: 'created', path: '/s/early.md', kind: 'file', root: '/s' })
    const next = await leading('a', store, worlds.made())
    expect((await noteOf(next.engine, next.engine.entryAt('/s/early.md')?.id ?? ''))?.text()).toBe('words')
  })
  test('takes nothing written under the account that came while it was still leaving, which gets it', async () => {
    const { engine } = await leading('a')
    const read = vi.spyOn(engine, 'foreign').mockResolvedValue()
    account.user = { id: 'b', email: 'b@example.com' } as never
    await runner.wrote('/s/of-b.md')
    expect(read).not.toHaveBeenCalled()
    await runner.stop()
    await leading('b')
    await settled('b')
  })
  test('takes a rename its own account owes, though another one signs in meanwhile', async () => {
    const { owedSync } = await import('./owed')
    const { engine, disk } = await leading('a')
    engine.core.addSpace('s1', '/s', 'owner')
    engine.core.firstDone('s1')
    await engine.core.commit()
    await disk.typed('/s/two.md', 'two')
    const id = await engine.created('/s/two.md', false, 'two')
    await disk.move('/s/two.md', '/s/new.md')
    const op = { op: 'moved', from: '/s/two.md', to: '/s/new.md', kind: 'file', root: '/s' } as const
    await owedSync.owe('a', 'x1', { kind: 'wrote', path: '/s/new.md' })
    await owedSync.owe('a', 'x2', { kind: 'op', op })
    vi.spyOn(engine, 'foreign').mockImplementation(() => {
      account.user = { id: 'b', email: 'b@example.com' } as never
      return Promise.resolve()
    })
    other.say('sync-owed', { account: 'a' })
    await settled('a')
    expect(await owedSync.of('b')).toEqual([])
    expect(engine.entryAt('/s/new.md')?.id).toBe(id)
  })
  test('takes what its own account owes and nothing of another’s', async () => {
    const { engine } = await leading('b')
    const read = vi.spyOn(engine, 'foreign').mockResolvedValue()
    await owesWords(other, 'a', '/s/of-a.md')
    await owesWords(other, 'b', '/s/of-b.md')
    await settled('b')
    expect(read.mock.calls).toEqual([['/s/of-b.md']])
  })
  test('answers another window asking what id sync gave a file', async () => {
    const { engine, disk } = await leading('a')
    engine.core.addSpace('s1', '/s', 'owner')
    await engine.core.commit()
    await disk.typed('/s/Plan.md', '# Plan\n')
    const id = await engine.created('/s/Plan.md', false, '# Plan\n')
    expect(engine.entryAt('/s/Plan.md')?.id).toBe(id)
    const said = heardByOther('sync-said')
    other.say('sync-ask', { account: 'a', id: 'q1', what: 'id-at', args: { path: '/s/Plan.md' } })
    await vi.waitFor(() => expect(said).toHaveLength(1))
    expect(said[0]).toMatchObject({ id: 'q1', to: other.me, value: { id, own: true } })
  })
  test('is told what is still missing at once, though another ask takes long (lxorb/orden-issues#3409)', async () => {
    await leading('a')
    let ended: (done: boolean) => void = () => undefined
    const slow = vi.spyOn(runner, 'passNow').mockReturnValue(new Promise((done) => (ended = done)))
    const said = heardByOther('sync-said')
    other.say('sync-ask', { account: 'a', id: 'q1', what: 'pass', args: {} })
    other.say('sync-ask', { account: 'a', id: 'q2', what: 'missing', args: {} })
    await vi.waitFor(() => expect(said).toHaveLength(1))
    expect(said[0]).toMatchObject({ id: 'q2', to: other.me, value: { left: 0, stuck: 0 } })
    ended(true)
    await vi.waitFor(() => expect(said).toHaveLength(2))
    slow.mockRestore()
  })
  test('a beat of another window asks for a round only while the live connection is not open (lxorb/orden-issues#3257)', async () => {
    await leading('a')
    const { hub } = await import('../../hub/src/api')
    const kicks = vi.spyOn(runner, 'kick').mockImplementation(() => undefined)
    stops.push(() => kicks.mockRestore())
    stops.push(() => (hub.state = 'off'))
    const asked = (state: typeof hub.state, beat: boolean) => {
      kicks.mockClear()
      hub.state = state
      other.say('sync-kick', { account: 'a', beat })
      return kicks.mock.calls.length
    }
    expect([asked('open', true), asked('off', true), asked('open', false)]).toEqual([0, 1, 1])
  })
  test('on a follower, focus, coming back online and a visible window’s beat reach it (#2321)', async () => {
    const listeners = new Map<string, () => void>()
    vi.stubGlobal('window', {
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: () => undefined,
    })
    vi.stubGlobal('document', {
      hidden: false,
      visibilityState: 'visible',
      addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
      removeEventListener: () => undefined,
    })
    vi.useFakeTimers()
    try {
      signedInAs('a')
      locks.busy('orden-sync:a')
      void runner.start()
      await flush()
      other.say('sync-leader', { account: 'a' })
      await flush()
      const kicks = heardByOther('sync-kick')
      const met = vi.spyOn(Mirrors.prototype, 'unjoined')
      stops.push(() => met.mockRestore())
      listeners.get('focus')?.()
      expect(kicks).toHaveLength(1)
      listeners.get('online')?.()
      expect(kicks).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(kicks).toHaveLength(3)
      expect(met).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('a note open in the engine’s window', () => {
  const opened = async (store?: InstanceType<typeof MemoryStore>, words = 'words') => {
    const { engine, disk } = await leading('a', store)
    engine.core.addSpace('s1', '/s', 'owner')
    engine.core.firstDone('s1')
    await engine.core.commit()
    await disk.typed('/s/a.md', words)
    const id = await engine.created('/s/a.md', false, words)
    if (id === null) throw new Error('the note was not made')
    const note = { key: 'k', path: '/s/a.md', kind: 'note' } as unknown as NoteDoc
    const open = vi.spyOn(workspace, 'openNotes', 'get').mockReturnValue([{ key: 'k', path: '/s/a.md', note }])
    stops.push(() => {
      open.mockRestore()
      joining.attached = () => Promise.resolve()
    })
    other.say('live-want', { account: 'a', ids: [id] })
    return { id, note, engine, open, disk }
  }
  const isJoined = (note: NoteDoc) => 'landing' in (runner.joinedOf(note) ?? {})
  const failing = (fails: number) => {
    const tried = { times: 0 }
    joining.attached = () =>
      ++tried.times <= fails ? Promise.reject(new Error('the room would not attach')) : Promise.resolve()
    return tried
  }
  const tries = async (tried: { times: number }, times: number) => {
    for (let at = 0; at < times; at += 1) {
      const before = tried.times
      await runner.passNow()
      await vi.waitFor(() => expect(tried.times).toBeGreaterThan(before))
    }
  }
  test('is not joined, so nothing writes to it, until its live session is attached', async () => {
    let attach: () => void = () => undefined
    joining.attached = () => new Promise((done) => (attach = done))
    const { id, note, engine } = await opened()
    await vi.waitFor(() => expect(engine.core.pinned.has(id)).toBe(true))
    expect(isJoined(note)).toBe(false)
    attach()
    await vi.waitFor(() => expect(isJoined(note)).toBe(true))
  })
  test('stays not joined when its live session fails to attach', async () => {
    const tried = failing(Infinity)
    const { id, note, engine } = await opened()
    await vi.waitFor(() => expect(tried.times).toBeGreaterThan(0))
    const said = heardByOther('sync-said')
    other.say('sync-ask', { account: 'a', id: 'm1', what: 'live-meet', args: { id, mine: 'words', base: 'words' } })
    await vi.waitFor(() => expect(said.map((one) => one.id)).toContain('m1'))
    expect(isJoined(note)).toBe(false)
    expect(engine.core.pinned.has(id)).toBe(false)
  })
  test('is attached again with each pass until it is joined, and not after', async () => {
    const tried = failing(Infinity)
    const { note } = await opened()
    await tries(tried, 3)
    const last = failing(0)
    await tries(last, 1)
    await vi.waitFor(() => expect(isJoined(note)).toBe(true))
    await runner.passNow()
    await runner.passNow()
    expect(last.times).toBe(1)
  })
  test('is tried no more once it closed while its live session kept failing', async () => {
    const tried = failing(Infinity)
    const { id, engine, open } = await opened()
    await tries(tried, 2)
    open.mockReturnValue([])
    other.say('live-want', { account: 'a', ids: [] })
    await flush()
    const before = tried.times
    await runner.passNow()
    await runner.passNow()
    await flush()
    expect(tried.times).toBe(before)
    expect(engine.core.pinned.has(id)).toBe(false)
  })
  test('one that fails to attach keeps no other from its live session', async () => {
    failing(1)
    const { engine, disk, note, open } = await opened()
    await disk.typed('/s/b.md', 'more')
    const id = await engine.created('/s/b.md', false, 'more')
    expect(id).not.toBeNull()
    const second = { key: 'l', path: '/s/b.md', kind: 'note' } as unknown as NoteDoc
    open.mockReturnValue([
      { key: 'k', path: '/s/a.md', note },
      { key: 'l', path: '/s/b.md', note: second },
    ])
    await runner.passNow()
    await vi.waitFor(() => expect(isJoined(second)).toBe(true))
    expect(isJoined(note)).toBe(true)
  })
  test('is attached again when its text was read anew while the first attach ran', async () => {
    const { bound } = joining
    joining.bound = () => false
    stops.push(() => (joining.bound = bound))
    const tried = failing(0)
    const { id, note, engine } = await opened()
    await vi.waitFor(() => expect(engine.core.pinned.has(id)).toBe(true))
    await runner.passNow()
    expect(isJoined(note)).toBe(false)
    expect(tried.times).toBeGreaterThan(0)
    joining.bound = bound
    await runner.passNow()
    await vi.waitFor(() => expect(isJoined(note)).toBe(true))
  })
  test('is not attached again with each pass while it waits for an answer', async () => {
    const { bound } = joining
    joining.bound = () => false
    stops.push(() => (joining.bound = bound))
    const tried = failing(0)
    const { engine } = await opened()
    vi.spyOn(engine.core, 'isHeld').mockReturnValue(true)
    await vi.waitFor(() => expect(tried.times).toBe(1))
    await runner.passNow()
    await runner.passNow()
    await flush()
    expect(tried.times).toBe(1)
  })
  test('whose room did not open is entered again with the next pass', async () => {
    const { id, note, engine } = await opened()
    await vi.waitFor(() => expect(isJoined(note)).toBe(true))
    const entry = engine.core.entry(id)
    if (!entry) throw new Error('no entry')
    engine.core.spaceOf(id)?.put(entry, { seq: 1 })
    Object.assign(note, { live: new SharedDoc() })
    vi.stubGlobal(
      'WebSocket',
      class {
        close = () => undefined
      },
    )
    const listing = vi.spyOn(account, 'loadSpaces').mockRejectedValue(new TypeError('offline'))
    stops.push(() => {
      listing.mockRestore()
      Object.assign(account, { token: null })
    })
    Object.assign(account, { token: 'first' })
    const reached = vi.spyOn(rooms, 'reach').mockImplementationOnce(() => {
      Object.assign(account, { token: 'renewed' })
      return Promise.resolve()
    })
    await runner.passNow()
    await vi.waitFor(() => expect(reached).toHaveBeenCalled())
    await vi.waitFor(() => expect(rooms.has('k')).toBe(false))
    reached.mockRestore()
    await runner.passNow()
    await vi.waitFor(() => expect(rooms.has('k')).toBe(true))
  })
  test('keeps each change apart while its room sends each by itself (lxorb/orden-issues#3104)', async () => {
    const { id, note, engine } = await opened()
    await vi.waitFor(() => expect(isJoined(note)).toBe(true))
    const entry = engine.core.entry(id)
    if (!entry) throw new Error('no entry')
    engine.core.spaceOf(id)?.put(entry, { seq: 1 })
    const listing = vi.spyOn(account, 'loadSpaces').mockRejectedValue(new TypeError('offline'))
    const carry = vi.spyOn(rooms, 'carry').mockResolvedValue(null)
    stops.push(() => {
      for (const spy of [listing, carry]) spy.mockRestore()
      Object.assign(account, { token: null })
    })
    Object.assign(account, { token: 'first' })
    await runner.passNow()
    await vi.waitFor(() => expect(carry).toHaveBeenCalled())
    const doc = engine.core.docs.get(id)
    const typed = (on: boolean) => {
      carry.mock.lastCall?.[1].carrying.live?.(on)
      const before = doc?.pending.length ?? 0
      for (const word of ['one ', 'two ']) {
        doc?.open().transact((turn) => turn.doc.getText(TEXT).insert(0, word), MINE)
      }
      doc?.flush()
      return (doc?.pending.length ?? 0) - before
    }
    expect([typed(true), typed(false)]).toEqual([2, 1])
  })
  test('is attached by the engine that follows one stopped while its attach ran', async () => {
    let release: () => void = () => undefined
    let started = false
    joining.attached = () => {
      started = true
      return new Promise((done) => (release = done))
    }
    const first = new MemoryStore('device-a')
    const { note } = await opened(first)
    await vi.waitFor(() => expect(started).toBe(true))
    await runner.stop()
    joining.attached = () => Promise.resolve()
    const { engine } = await leading('a', first, worlds.made())
    release()
    await runner.passNow()
    await vi.waitFor(() => expect(isJoined(note)).toBe(true))
    expect(runner.engine).toBe(engine)
  })
  const heldMeanwhile = async (save: () => unknown, begin: (id: string) => void) => {
    const { id, engine, disk, open } = await opened()
    open.mockReturnValue([])
    other.say('live-want', { account: 'a', ids: [] })
    await runner.passNow()
    await vi.waitFor(() => expect(engine.core.pinned.has(id)).toBe(false))
    const look = disk.look.bind(disk)
    let release: () => void = () => undefined
    let reading = false
    vi.spyOn(disk, 'look').mockImplementation(async (path: string) => {
      if (reading || !engine.core.pinned.has(id)) return look(path)
      reading = true
      await disk.typed('/s/a.md', 'words typed')
      const seen = await look(path)
      await new Promise<void>((done) => (release = done))
      return seen
    })
    open.mockRestore()
    begin(id)
    await vi.waitFor(() => expect(reading).toBe(true))
    await flush()
    const saving = save()
    await flush()
    release()
    await saving
    return { id, engine, disk }
  }
  const reaches = async ({ id, engine, disk }: Awaited<ReturnType<typeof heldMeanwhile>>) => {
    await runner.passNow()
    await vi.waitFor(async () => expect((await noteOf(engine, id))?.text()).toBe('words typed'))
    expect(disk.files.get('/s/a.md')).toBe('words typed')
  }
  test('gets the words another window saved while its relay was being held', async () => {
    await reaches(
      await heldMeanwhile(
        () => owesWords(other, 'a', '/s/a.md'),
        (id) => other.say('live-want', { account: 'a', ids: [], meeting: [id] }),
      ),
    )
  })
  test.each([0, 1])('gets the words saved here while its attach ran, which then failed %s times', async (fails) => {
    const held = await heldMeanwhile(
      () => runner.wrote('/s/a.md'),
      () => {
        failing(fails)
        const note = { key: 'k', path: '/s/a.md', kind: 'note' } as unknown as NoteDoc
        const open = vi.spyOn(workspace, 'openNotes', 'get').mockReturnValue([{ key: 'k', path: '/s/a.md', note }])
        stops.push(() => open.mockRestore())
        void runner.passNow()
      },
    )
    await reaches(held)
  })
  test('a canvas drawn anew takes the live session over from the drawing that went', async () => {
    const { engine, disk } = await leading('a')
    engine.core.addSpace('s1', '/s', 'owner')
    engine.core.firstDone('s1')
    await engine.core.commit()
    const empty = '{"nodes":[],"edges":[]}'
    await disk.typed('/s/b.canvas', empty)
    await engine.created('/s/b.canvas', false, empty)
    const note = { key: 'c', path: '/s/b.canvas', kind: 'canvas', onDisk: empty } as unknown as NoteDoc
    const open = vi.spyOn(workspace, 'openNotes', 'get').mockReturnValue([{ key: 'c', path: '/s/b.canvas', note }])
    stops.push(() => {
      open.mockRestore()
      rooms.drawing('c', null)
    })
    const drawn = (): { -readonly [Part in keyof PlaneSurface]: PlaneSurface[Part] } => ({
      canvas: emptyCanvas(),
      shared: null,
      follow: () => undefined,
      arrived(canvas) {
        this.canvas = canvas
      },
      handsAre: () => undefined,
      historyIs: () => undefined,
    })
    const [first, second] = [drawn(), drawn()]
    rooms.drawing('c', first)
    await vi.waitFor(() => expect(first.shared).not.toBeNull())
    rooms.drawing('c', null)
    rooms.drawing('c', second)
    await vi.waitFor(() => expect(second.shared).not.toBeNull())
    expect(first.shared).toBeNull()
    const card = (id: string) => ({ id, type: 'text', x: 0, y: 0, width: 9, height: 9, text: id })
    second.canvas = readCanvas(JSON.stringify({ nodes: [card('here')], edges: [] }))
    second.shared?.push(emptyCanvas(), second.canvas)
    await disk.typed('/s/b.canvas', JSON.stringify({ nodes: [card('there')], edges: [] }))
    await runner.wrote('/s/b.canvas')
    await runner.wrote('/s/b.canvas')
    expect(second.canvas.nodes.map((one) => one.id).sort()).toEqual(['here', 'there'])
  })
})
describe('signing out in a window with no engine', () => {
  test('tells nothing to delete under the engine: the store goes once its window let go', async () => {
    signedInAs('a')
    locks.busy('orden-sync:local')
    locks.busy('orden-sync:a')
    void runner.start()
    await flush()
    const leaving = runner.signedOut('a')
    await flush()
    expect(opening.forgotten).toEqual([])
    locks.free('orden-sync:a')
    locks.free('orden-sync:local')
    await leaving
    expect(opening.forgotten).toEqual(['a'])
  })
})
describe('signing out, asked, where the engine runs', () => {
  const over = () => {
    if (!leaving.steps.includes('session over')) leaving.steps.push('session over')
    return undefined
  }
  const inOrder = ['a forgotten, spaces dropped', 'session over', 'no longer shown']
  const proving = () => {
    let proven: () => void = () => undefined
    leaving.proof = new Promise((done) => {
      proven = () => {
        done(new Map())
      }
    })
    return proven
  }
  beforeEach(() => {
    leaving.steps.length = 0
  })
  test('ends the session only after all that goes has gone from the disk, however often it is asked', async () => {
    await leading('a')
    const proven = proving()
    const first = runner.signOut(over)
    await vi.waitFor(() => expect(leaving.proof).toBeNull())
    await runner.signOut(over)
    proven()
    await first
    expect(leaving.steps).toEqual(inOrder)
  })
  test('does the same when another window asks, for the session of that moment', async () => {
    await leading('a')
    const ending = vi.spyOn(account, 'ending').mockReturnValue(over)
    const answers = heardByOther('sync-said')
    other.say('sync-ask', { account: 'a', id: 'x', what: 'leave', args: {} })
    await vi.waitFor(() => expect(leaving.steps).toEqual(inOrder))
    expect(answers.map((one) => one.value)).toEqual([true])
    expect(ending).toHaveBeenCalledOnce()
    ending.mockRestore()
  })
  test('leaves the engine of another account alone, who came while the first was being proven', async () => {
    await leading('a')
    const proven = proving()
    const out = runner.signOut(over)
    await vi.waitFor(() => expect(leaving.proof).toBeNull())
    await runner.signedOut('a')
    const { engine } = await leading('b')
    proven()
    await out
    expect(runner.engine).toBe(engine)
    expect(leaving.steps.at(-1)).toBe('session over')
  })
  test('is not lost while an older session is still leaving', async () => {
    await leading('a')
    const proven = proving()
    const older = runner.signedOut('a')
    await vi.waitFor(() => expect(leaving.proof).toBeNull())
    signedInAs('b')
    const out = runner.signOut(over)
    await flush()
    expect(leaving.steps).toEqual([])
    proven()
    await Promise.all([older, out])
    expect(leaving.steps).toEqual(['a forgotten, spaces dropped', 'no longer shown', 'session over'])
  })
  test('ends the session though sync does not stop in order', async () => {
    const { engine } = await leading('a')
    vi.spyOn(engine, 'stop').mockImplementationOnce(() => {
      throw new Error('stop')
    })
    await runner.signOut(over)
    expect(leaving.steps).toEqual(['session over'])
  })
})
describe('signing out, asked, in a window with no engine', () => {
  const leader = (unsent: boolean, leaves: true | null) => {
    stops.push(
      other.hear('sync-ask', (said) => {
        const value =
          said.what === 'unsent' ? unsent : said.what === 'pass' ? true : said.what === 'leave' ? leaves : null
        other.say('sync-said', { account: 'a', id: said.id, to: windows.me, value })
      }),
    )
  }
  test.each([
    { unsent: true, leaves: null, ended: 0 },
    { unsent: false, leaves: null, ended: 1 },
    { unsent: false, leaves: true as const, ended: 0 },
  ])(
    'asks the reader only when changes are unsent, and ends the session itself only where the window of the engine does not: %o',
    async ({ unsent, leaves, ended }) => {
      leaving.asked = 0
      signedInAs('a')
      locks.busy('orden-sync:a')
      void runner.start()
      await flush()
      other.say('sync-leader', { account: 'a' })
      await flush()
      leader(unsent, leaves)
      let ends = 0
      await runner.signOut(() => {
        ends += 1
        return undefined
      })
      expect([leaving.asked, ends]).toEqual([unsent ? 1 : 0, ended])
    },
  )
})
describe('the id sync gave a file, in a window that does not run sync', () => {
  test('is none while nobody runs it, and asked of the window that does', async () => {
    const answers: Record<string, unknown> = { 'id-at': { id: 'a1', own: true } }
    const asked = await following('a', answers)
    expect(await runner.idAt('/s/Notepad.application')).toEqual({ none: 'not-running' })
    other.say('sync-leader', { account: 'a' })
    expect(await runner.idAt('/s/Notepad.application')).toEqual({ id: 'a1', own: true })
    expect(asked).toEqual([['id-at', { path: '/s/Notepad.application' }]])
    answers['id-at'] = null
    expect(await runner.idAt('/s/Notepad.application')).toEqual({ none: 'not-running' })
  })
})
describe('whether a note at a path is the one sync brought back, in a window that does not run sync', () => {
  test('is asked of the window that does, both its id and its words', async () => {
    const answers: Record<string, unknown> = { 'id-at': { id: 'a1', own: true }, holds: true }
    const asked = await following('a', answers)
    other.say('sync-leader', { account: 'a' })
    expect(await runner.broughtBack('a1', '/s/A/kept.md')).toBe(true)
    expect(asked).toEqual([
      ['id-at', { path: '/s/A/kept.md' }],
      ['holds', { path: '/s/A/kept.md' }],
    ])
    answers.holds = false
    expect(await runner.broughtBack('a1', '/s/A/kept.md')).toBe(false)
    expect(await runner.broughtBack('another', '/s/A/kept.md')).toBe(false)
  })
})
async function pairedWithSim(root: string, run: (listing: unknown) => Promise<void>) {
  const spaces = workspace.spaces
  workspace.changeSpaces(() => [])
  Object.assign(account, { token: 'session' })
  const listing = vi.spyOn(account, 'loadSpaces').mockImplementation(() => {
    Object.assign(account, { spaces: [{ id: 'sim', name: 'here', role: 'owner' }] })
    return Promise.resolve()
  })
  const adopting = vi.spyOn(workspace, 'adoptSpace').mockResolvedValue(root)
  try {
    await run(listing)
  } finally {
    listing.mockRestore()
    adopting.mockRestore()
    workspace.changeSpaces(() => spaces)
    Object.assign(account, { token: null, spaces: [] })
  }
}
describe('the engine’s window reconciling with the folder of a space away', () => {
  test('keeps the words written here and not sent, and they reach the account (lxorb/orden-issues#2225)', async () => {
    const reference = new ReferenceAccount(new Clock(), SEEDED)
    const network = { on: true }
    const here = await freshDevice(reference, 'here', {}, () => (network.on ? undefined : null))
    const before = here.engine
    const root = here.space().row.root
    await before.pass('sim')
    before.core.firstDone('sim')
    await before.core.commit()
    expect(await here.disk.read(`${root}/Plan.md`)).not.toBeNull()
    network.on = false
    const at = `${root}/Plan.md`
    await here.disk.typed(at, `${(await here.disk.read(at)) ?? ''}\nmk77z not sent\n`)
    await before.foreign(at)
    await before.pass('sim')
    const world = before.core.world
    await before.quit()
    before.stop()
    await before.core.store.close()
    Object.assign(world, { there: () => Promise.resolve(false) })
    for (const path of [...here.disk.files.keys()]) if (path.startsWith(`${root}/`)) await here.disk.remove(path)
    here.disk.folders.delete(root)
    await pairedWithSim(`${root} 2`, async (listing) => {
      const { engine } = await leading('u1', here.store, world)
      await runner.passNow()
      expect(listing).toHaveBeenCalled()
      expect(engine.core.spaces.get('sim')?.row.root).toBe(root)
      network.on = true
      let sent = ''
      for (let round = 0; round < 8 && !sent.includes('mk77z'); round += 1) {
        await engine.pass('sim')
        sent = (await reference.view()).texts.n1 ?? ''
      }
      expect(sent).toContain('mk77z')
    })
  })
})
describe('what is done before the first pass of a space, in a window with no engine (lxorb/orden-issues#2558)', () => {
  test.each([true, false])('holds on the account, whether another window runs sync (%s)', async (led) => {
    const reference = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(reference, 'here', Object.fromEntries(SEEDED.map((one) => [one.name, one.text])))
    const { root } = here.space().row
    const [plan, ideas, later] = [`${root}/Plan.md`, `${root}/Ideas.md`, `${root}/Later.md`]
    await here.engine.core.store.close()
    here.engine.stop()
    worlds.made = () => here.world
    await pairedWithSim(root, async () => {
      workspace.changeSpaces(() => [{ id: 'local', name: 'here', root }])
      signedInAs('u1')
      if (led) await following('u1', {})
      const { fileOps } = workspace
      await fileOps.doing({ op: 'removed', path: plan, kind: 'file', root }, () => here.disk.remove(plan))
      await fileOps.doing({ op: 'moved', from: ideas, to: later, kind: 'file', root }, () =>
        here.disk.move(ideas, later),
      )
      if (led) {
        await runner.stop()
        locks.free('orden-sync:u1')
      }
      const { engine } = await leading('u1', here.store, here.world)
      await runner.passNow()
      for (let round = 0; round < 4; round += 1) await engine.pass('sim')
    })
    expect((await reference.view()).entries.map((one) => one.name)).toEqual(['Later.md'])
    expect([...here.disk.files.keys()]).toEqual([later])
  })
  test('holds on the account when the folder of the space is renamed after it', async () => {
    const reference = new ReferenceAccount(new Clock(), SEEDED)
    const here = await freshDevice(reference, 'here', Object.fromEntries(SEEDED.map((one) => [one.name, one.text])))
    const { root } = here.space().row
    const [plan, renamed] = [`${root}/Plan.md`, '/fresh/renamed']
    await here.engine.core.store.close()
    here.engine.stop()
    worlds.made = () => here.world
    await pairedWithSim(renamed, async () => {
      workspace.changeSpaces(() => [{ id: 'local', name: 'here', root }])
      const { engine } = await leading('u1', here.store, here.world)
      const { fileOps } = workspace
      await fileOps.doing({ op: 'removed', path: plan, kind: 'file', root }, () => here.disk.remove(plan))
      await here.disk.move(root, renamed)
      here.disk.folders.add(renamed)
      workspace.changeSpaces(() => [{ id: 'local', name: 'renamed', root: renamed }])
      await runner.follow({ op: 'moved', from: root, to: renamed, kind: 'space', root, into: renamed })
      await runner.passNow()
      for (let round = 0; round < 4; round += 1) await engine.pass('sim')
    })
    expect((await reference.view()).entries.map((one) => one.name)).toEqual(['Ideas.md'])
    expect([...here.disk.files.keys()]).toEqual([`${renamed}/Ideas.md`])
  })
})
test.each(['no engine here, nor a list of the folder', 'the first pass under way', 'the first pass over'])(
  'what a person does to files is done while the account never answers: %s (lxorb/orden-issues#2558)',
  async (when) => {
    const reference = new ReferenceAccount(new Clock(), SEEDED)
    const notes = Object.fromEntries(SEEDED.map((one) => [one.name, one.text]))
    const waiting: ((answer: null) => void)[] = []
    let silent = when !== 'the first pass over'
    const here = await freshDevice(reference, 'here', { ...notes, 'Trips/Rome.md': 'rome\n' }, () =>
      silent ? new Promise<null>((answer) => waiting.push(answer)) : undefined,
    )
    const { root } = here.space().row
    const at = (path: string) => `${root}/${path}`
    await here.engine.core.store.close()
    here.engine.stop()
    worlds.made = () => here.world
    await pairedWithSim(root, async () => {
      workspace.changeSpaces(() => [{ id: 'local', name: 'here', root }])
      if (when.startsWith('no engine here')) {
        await following('u1', {})
        Object.assign(here.world, { list: () => Promise.reject(new Error('not listed')) })
      } else {
        await leading('u1', here.store, here.world)
        const passed = runner.passNow()
        if (silent) await vi.waitFor(() => expect(waiting).not.toHaveLength(0))
        else await passed
        silent = true
        void runner.passNow()
      }
      const { fileOps } = workspace
      const moves = (from: string, to: string, kind: 'file' | 'folder') =>
        fileOps.doing({ op: 'moved', from: at(from), to: at(to), kind, root }, () => here.disk.move(at(from), at(to)))
      await fileOps.doing({ op: 'created', path: at('New.md'), kind: 'file', root }, () =>
        here.disk.typed(at('New.md'), 'new\n'),
      )
      await moves('Ideas.md', 'Later.md', 'file')
      await moves('Trips', 'Voyages', 'folder')
      await fileOps.doing({ op: 'removed', path: at('Plan.md'), kind: 'file', root }, () =>
        here.disk.remove(at('Plan.md')),
      )
      expect([...here.disk.files.keys()].sort()).toEqual(['Later.md', 'New.md', 'Voyages/Rome.md'].map(at))
      for (const answer of waiting) answer(null)
      silent = false
    })
  },
)
describe('pages of two and three windows on the real engine', () => {
  const follower = (line: typeof windows) => {
    const mirrors = new Mirrors({
      say: (kind, what) => line.say(kind, { ...what, account: 'a' }),
      ask: (what, args) =>
        new Promise((done) => {
          const id = String(Math.random())
          line.hear('sync-said', (said) => said.id === id && done(said.value))
          line.say('sync-ask', { account: 'a', id, what, args })
        }),
      who: () => ({ name: 'Firefox', accent: 'green', id: 'u1', person: 'Emil' }),
      scheme: () => 'light',
    })
    line.hear('live-down', (said) => mirrors.heard(said))
    line.hear('live-free', (said) => mirrors.free(String(said.id)))
    let seen: string | null = null
    return {
      joined: (note: NoteDoc) => mirrors.joined(note) ?? (seen ? mirrors.away(seen, note) : null),
      follow: (shown: { key: string; path: string; note: NoteDoc }[], idAt: () => string) => {
        seen = idAt()
        mirrors.follow(shown, idAt)
      },
      unjoined: mirrors.unjoined.bind(mirrors),
      clear: mirrors.clear.bind(mirrors),
    }
  }
  pagesAndTheEngine({ others: [other, third], follower, opening, worlds, joining })
})
describe('the locks these windows share', () => {
  test('a request that gives up after it was granted keeps its lock, and the next in line still gets it', async () => {
    const ends = new Map<string, () => void>()
    const holding = (who: string) => () => new Promise<string>((done) => ends.set(who, () => done(who)))
    const giving = new AbortController()
    void locks.manager.request('n', holding('a'))
    const late = locks.manager.request('n', { signal: giving.signal }, holding('b'))
    const next = locks.manager.request('n', holding('c'))
    ends.get('a')?.()
    await vi.waitFor(() => expect(ends.has('b')).toBe(true))
    giving.abort()
    ends.get('b')?.()
    expect(await late).toBe('b')
    await vi.waitFor(() => expect(ends.has('c')).toBe(true))
    ends.get('c')?.()
    expect(await next).toBe('c')
  })
})
