import '../../sync-ports'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import type { NoteDoc } from '../../documents/src/api'
import type { Said } from '../../platform/src/windows'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { memoryStorage } from '../test/memory-storage'
import { freshDevice } from '../test/sim-device'
import { locksOf } from '../test/window-pair'

vi.mock('../../platform/src/windows', async (original) => {
  const real = await original<typeof import('../../platform/src/windows')>()
  const [mine, theirs] = (await import('../test/window-pair')).linePair()
  return { ...real, windows: new real.Windows(() => mine), other: new real.Windows(() => theirs) }
})
const opening = vi.hoisted(() => ({
  open: (_account: string): Promise<unknown> => Promise.reject(new Error('the store refused')),
  forgotten: [] as string[],
}))
vi.mock('./store', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./store')>()),
  openSyncStore: (account: string) => opening.open(account),
  forgetSyncStore: (account: string) => {
    opening.forgotten.push(account)
    return Promise.resolve()
  },
}))
const worlds = vi.hoisted(() => ({ made: (): unknown => null }))
vi.mock('./app-world', () => ({ appWorld: () => worlds.made() }))
const leaving = vi.hoisted(() => ({ asked: 0 }))
vi.mock('./left', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./left')>()),
  leaveUnsent: () => {
    leaving.asked += 1
    return Promise.resolve(false)
  },
}))
const joining = vi.hoisted(() => ({ attached: (): Promise<void> => Promise.resolve() }))
vi.mock('./binding', async (original) => ({
  ...(await original<object>()),
  attach: async (engine: { hold(id: string): Promise<unknown>; letGo(id: string): Promise<void> }, id: string) => {
    await engine.hold(id)
    await joining.attached()
    return Object.assign(() => void engine.letGo(id), { bound: () => true })
  },
}))
vi.stubGlobal('localStorage', memoryStorage())
const channel = await import('../../platform/src/windows')
const { windows } = channel
const { other } = channel as unknown as { other: typeof windows }
const { MemoryDisk, MemoryStore, put, runner } = await import('./api')
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
const flush = async () => {
  for (let at = 0; at < 30; at += 1) await Promise.resolve()
}
const signedInAs = (id: string) => {
  account.user = { id } as never
}
const leading = async (id: string, store = new MemoryStore(`device-${id}`), world?: unknown) => {
  opening.open = () => Promise.resolve(store.open())
  const disk = new MemoryDisk()
  worlds.made = () =>
    world ?? {
      disk,
      account: { ask: () => Promise.resolve(null) },
      name: 'here',
      now: () => 1000,
      random: Math.random,
      digest: (text: string) => Promise.resolve(text),
      join: (root: string, path: string) => `${root}/${path}`,
      foldsCase: true,
      platform: 'other',
    }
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
  vi.unstubAllGlobals()
  vi.stubGlobal('localStorage', memoryStorage())
})
describe('a window with no engine and nobody who has one', () => {
  test('after an engine that would not start, a pass answers at once and nothing is owed', async () => {
    signedInAs('a')
    await runner.start().catch(() => undefined)
    let answer: boolean | undefined
    void runner.passNow().then((said) => (answer = said))
    await flush()
    expect(answer).toBe(false)
    const owed = heardByOther('sync-owed')
    await runner.wrote('/s/a.md', 'words')
    expect(owed).toEqual([])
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
  test('is bounded, and one note is owed once', async () => {
    signedInAs('a')
    locks.busy('orden-sync:a')
    void runner.start()
    await flush()
    const owedToALeader = async () => {
      const owed = heardByOther('sync-owed')
      other.say('sync-leader', { account: 'a' })
      await vi.waitFor(() => expect(owed.length).toBeGreaterThan(0))
      return owed.length
    }
    for (let at = 0; at < 5; at += 1) await runner.wrote('/s/one.md', `words ${String(at)}`)
    expect(await owedToALeader()).toBe(1)
    for (let at = 0; at < 5_000; at += 1) await runner.wrote(`/s/${String(at)}.md`, 'x')
    const owed = await owedToALeader()
    expect(owed).toBeGreaterThan(1)
    expect(owed).toBeLessThanOrEqual(1_000)
  })
  test('goes with the account: nothing of A is said once B is here', async () => {
    signedInAs('a')
    locks.busy('orden-sync:a')
    locks.busy('orden-sync:b')
    void runner.start()
    await flush()
    await runner.wrote('/s/secret.md', 'words of A')
    await runner.stop()
    signedInAs('b')
    void runner.start()
    await flush()
    const owed = heardByOther('sync-owed')
    other.say('sync-leader', { account: 'b' })
    await flush()
    expect(owed).toEqual([])
    other.say('sync-leader', { account: 'a' })
    await flush()
    expect(owed).toEqual([])
  })
})
describe('the engine’s window', () => {
  test('takes what its own account owes and nothing of another’s', async () => {
    const { engine } = await leading('b')
    const saved = vi.spyOn(engine, 'saved').mockResolvedValue()
    const took = heardByOther('sync-took')
    const item = (id: string, text: string) => ({ id, what: { kind: 'wrote', path: '/s/a.md', text } })
    other.say('sync-owed', { account: 'a', item: item('1', 'words of A') })
    other.say('sync-owed', { account: 'b', item: item('2', 'words of B') })
    await vi.waitFor(() => expect(took.map((one) => one.id)).toEqual(['2']))
    expect(saved.mock.calls).toEqual([['/s/a.md', 'words of B']])
  })
  test('answers another window asking what id sync gave a file', async () => {
    const { engine, disk } = await leading('a')
    await engine.core.commit(engine.core.addSpace('s1', '/s', 'owner'))
    await disk.typed('/s/Plan.md', '# Plan\n')
    const id = await engine.created('/s/Plan.md', false, '# Plan\n')
    expect(engine.entryAt('/s/Plan.md')?.id).toBe(id)
    const said = heardByOther('sync-said')
    other.say('sync-ask', { account: 'a', id: 'q1', what: 'id-at', args: { path: '/s/Plan.md' } })
    await vi.waitFor(() => expect(said).toHaveLength(1))
    expect(said[0]).toMatchObject({ id: 'q1', to: other.me, value: { id, own: true } })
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
      listeners.get('focus')?.()
      expect(kicks).toHaveLength(1)
      listeners.get('online')?.()
      expect(kicks).toHaveLength(2)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(kicks).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('a note open in the engine’s window', () => {
  const opened = async () => {
    const { engine, disk } = await leading('a')
    await engine.core.commit(engine.core.addSpace('s1', '/s', 'owner'))
    await disk.typed('/s/a.md', 'words')
    const id = await engine.created('/s/a.md', false, 'words')
    if (id === null) throw new Error('the note was not made')
    const note = { key: 'k', path: '/s/a.md', kind: 'note', arrivals: 0 } as unknown as NoteDoc
    const open = vi.spyOn(workspace, 'openNotes', 'get').mockReturnValue([{ key: 'k', path: '/s/a.md', note }])
    stops.push(() => {
      open.mockRestore()
      joining.attached = () => Promise.resolve()
    })
    other.say('live-want', { account: 'a', ids: [id] })
    await vi.waitFor(() => expect(engine.core.pinned.has(id)).toBe(true))
    return { id, note }
  }
  test('is not joined, so nothing writes to it, until its live session is attached', async () => {
    let attach: () => void = () => undefined
    joining.attached = () => new Promise((done) => (attach = done))
    const { note } = await opened()
    expect(runner.joinedOf(note)).toBeNull()
    attach()
    await vi.waitFor(() => expect(runner.joinedOf(note)?.text()).toBe('words'))
  })
  test('stays not joined when its live session fails to attach', async () => {
    joining.attached = () => Promise.reject(new Error('the room would not attach'))
    const { id, note } = await opened()
    const said = heardByOther('sync-said')
    other.say('sync-ask', { account: 'a', id: 'm1', what: 'live-meet', args: { id, mine: 'words', base: 'words' } })
    await vi.waitFor(() => expect(said.map((one) => one.id)).toContain('m1'))
    expect(runner.joinedOf(note)).toBeNull()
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
describe('signing out, asked, in a window with no engine', () => {
  const leader = (unsent: boolean) => {
    stops.push(
      other.hear('sync-ask', (said) => {
        const value = said.what === 'unsent' ? unsent : said.what === 'pass' ? true : null
        other.say('sync-said', { account: 'a', id: said.id, to: windows.me, value })
      }),
    )
  }
  for (const unsent of [true, false]) {
    test(`asks the engine's window, and asks the reader only when changes are unsent (${String(unsent)})`, async () => {
      leaving.asked = 0
      signedInAs('a')
      locks.busy('orden-sync:a')
      void runner.start()
      await flush()
      other.say('sync-leader', { account: 'a' })
      await flush()
      leader(unsent)
      const left = await runner.sentBeforeLeaving()
      expect(leaving.asked).toBe(unsent ? 1 : 0)
      expect(left).toBe(!unsent)
    })
  }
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
describe('the engine’s window reconciling with the folder of a space away', () => {
  test('keeps the words written here and not sent, and they reach the account (lxorb/orden-issues#2225)', async () => {
    const reference = new ReferenceAccount(new Clock(), SEEDED)
    const network = { on: true }
    const here = await freshDevice(reference, 'here', {}, () => (network.on ? undefined : null))
    const before = here.engine
    const root = here.space().row.root
    await before.pass('sim')
    await before.core.commit([put('meta', { key: 'first:sim', value: 1 })])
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
    const spaces = workspace.spaces
    Object.assign(workspace, { spaces: [] })
    Object.assign(account, { token: 'session' })
    const listing = vi.spyOn(account, 'loadSpaces').mockImplementation(() => {
      Object.assign(account, { spaces: [{ id: 'sim', name: 'here', role: 'owner' }] })
      return Promise.resolve()
    })
    const adopting = vi.spyOn(workspace, 'adoptSpace').mockResolvedValue(`${root} 2`)
    try {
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
    } finally {
      listing.mockRestore()
      adopting.mockRestore()
      Object.assign(workspace, { spaces })
      Object.assign(account, { token: null, spaces: [] })
    }
  })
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
