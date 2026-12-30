import '../../sync-ports'
import 'fake-indexeddb/auto'
import { providePort, type SyncPairing } from '@orden/contracts'
import { Clock, ReferenceAccount, sha256 } from '@orden/sync-core/sim'
import { flushSync } from 'svelte'
import { afterEach, describe, expect, test, vi } from 'vitest'
import { root, watch } from '../../../../test/effects/runes.svelte'
import { elapse } from '../../../../test/effects/settle'
import { keep, pads } from '../../platform/src/api'
import { listing, testWorld, through } from '../test/test-world'
import { MemoryDisk } from './memory-disk'
import { Refused } from './transport'
import { crate, crateStore } from './memory-crate'

const at = vi.hoisted(
  (): { world: () => unknown; isDesktop: boolean; invoke: (command: string, path: string) => unknown } => ({
    world: () => null,
    isDesktop: true,
    invoke: () => null,
  }),
)
vi.mock('./store', (original) => crateStore(original as never))
vi.mock('../../platform/src/tauri', () => ({
  get isDesktop() {
    return at.isDesktop
  },
  isNative: true,
  invoke: (command: string, args?: { path?: string }) => Promise.resolve(at.invoke(command, args?.path ?? '')),
}))
vi.mock('./watching', () => ({
  watchFolders: () => ({ stop: () => undefined, follow: () => undefined, caughtUp: () => undefined }),
}))
vi.mock('./app-world', () => ({ appWorld: () => at.world() }))
at.world = () => testWorld(new MemoryDisk())
const paired: ReturnType<SyncPairing['pairs']>[] = []
providePort('sync.pairing', {
  pairSpaces: (_by, pairing) => Promise.resolve(void paired.push(pairing.pairs())),
  placedApart: () => Promise.resolve(null),
})
const { runner } = await import('./runner.svelte')
const { hub } = await import('../../hub/src/api')
const { account } = await import('../../accounts/src/account.svelte')
const { usage } = await import('../../accounts/src/api')
const { firstPass, freshDevice } = await import('../test/sim-device')
test('a space paired, renamed or forgotten after the sidebar asked which it is reaches the sidebar (#2071)', async () => {
  const ids: (Record<string, string> | undefined)[] = []
  const stopIds = root(() => watch(() => void ids.push(runner.engine?.core.spaceIds)))
  const seen: (string | null)[] = []
  const stop = root(() => watch(() => void seen.push(runner.remoteIdFor('/Spaces/Team'))))
  flushSync()
  expect(seen).toEqual([null])
  Object.assign(account, { user: { id: 'u7' } })
  try {
    await runner.start()
    const engine = runner.engine
    expect(engine).not.toBeNull()
    engine?.core.addSpace('s-team', '/Spaces/Team', 'write')
    flushSync()
    expect(seen.at(-1)).toBe('s-team')
    expect(ids.at(-1)).toEqual({ '/Spaces/Team': 's-team' })
    engine?.core.rootMoved('s-team', '/Spaces/Crew')
    flushSync()
    expect(ids.at(-1)).toEqual({ '/Spaces/Crew': 's-team' })
    engine?.core.forgetSpace('s-team')
    flushSync()
    expect(seen.at(-1)).toBeNull()
    expect(ids.at(-1)).toEqual({})
  } finally {
    stop()
    stopIds()
    await runner.stop()
    Object.assign(account, { user: null })
  }
})
test('a space heard to be gone just after the list was read has the list read again, and again (lxorb/orden-issues#2544)', async () => {
  const listing = vi.spyOn(account, 'loadSpaces').mockResolvedValue(undefined)
  Object.assign(account, { user: { id: 'u8' }, token: 'session' })
  try {
    await runner.start()
    await runner.passNow()
    const engine = runner.engine!
    engine.core.addSpace('s-gone', '/Spaces/Gone', 'write')
    engine.core.firstDone('s-gone')
    await engine.core.commit()
    vi.spyOn(engine, 'pass').mockRejectedValue(new Refused(404, 'no such space'))
    listing.mockClear()
    runner.kick({ space: 's-gone' })
    await vi.waitFor(() => expect(listing).toHaveBeenCalledTimes(2), 4000)
  } finally {
    await runner.stop()
    Object.assign(account, { user: null, token: null })
    vi.restoreAllMocks()
  }
})
test('a round that begins while the engine still starts is said to be syncing until it ends (lxorb/orden-issues#3409)', async () => {
  let answers: () => void = () => undefined
  vi.spyOn(account, 'loadSpaces').mockReturnValue(new Promise<void>((resolve) => (answers = resolve)))
  const runs = runner.runs.bind(runner)
  vi.spyOn(runner, 'runs').mockImplementation((engine) => {
    runs(engine)
    runner.kick('everywhere')
  })
  Object.assign(account, { user: { id: 'u8' }, token: 'session' })
  try {
    await runner.start()
    expect(runner.status).toBe('syncing')
    answers()
    await vi.waitFor(() => expect(runner.status).not.toBe('syncing'), 4000)
  } finally {
    await runner.stop()
    Object.assign(account, { user: null, token: null })
    vi.restoreAllMocks()
  }
})
describe('the scratchpad of the account (lxorb/orden-issues#3427)', () => {
  const HOME = '/Notes/.orden/.pads'
  const padOf = (id: string) => `${HOME}/${id}/Scratchpad.md`
  const disk = new MemoryDisk()
  const servers = new Map<string, ReferenceAccount>()
  const asked: string[] = []
  const made: string[] = []
  const born = new Map<string, number>()
  const failing: Response[] = []
  let away = false
  let silent = false
  const enters = async (id: string) => {
    Object.assign(account, { user: { id }, token: 'session' })
    await runner.start()
  }
  const rounds = async () => {
    for (let round = 0; round < 4; round += 1) await runner.passNow()
    return [runner.status, runner.lastError, Object.fromEntries(disk.files), pads().now]
  }
  const whole = (id: string, words: string) => ['idle', null, { [padOf(id)]: words }, { [id]: { folder: id } }]
  const setUp = (drives: boolean) => {
    servers.clear()
    for (const id of ['ida', 'ben']) {
      const words = id === 'ida' ? 'milk\neggs\n' : ''
      servers.set(id, new ReferenceAccount(new Clock(), [{ id: `n-${id}`, name: 'Scratchpad.md', text: words }]))
    }
    at.invoke = async (command, path) => {
      if (command === 'spaces_root') return '/Notes'
      if (command === 'delete_note') return disk.remove(path).then(() => ({ took: true, made: null }))
      if (command === 'remove_empty_folder') return disk.rmdir(path).then(() => null)
      if (command !== 'create_folder' && command !== 'fresh_folder') return null
      if (command === 'fresh_folder' && !disk.folders.has(path.slice(0, path.lastIndexOf('/'))))
        throw new Error('no such folder')
      made.push(path)
      if (!disk.folders.has(path)) born.set(path, made.length)
      await disk.mkdir(path)
      return path
    }
    at.world = () => {
      const { id } = account.user!
      return testWorld(disk, {
        drives,
        rootIdentity: (path) =>
          Promise.resolve(disk.folders.has(path) ? `disk-${drives ? String(born.get(path)) : 'of all'}` : null),
        list: listing(disk),
        ancestor: (_id, hash) => Promise.resolve(hash === sha256('milk\neggs\n') ? 'milk\neggs\n' : null),
        account: {
          ask: async (route, body, space) => {
            asked.push(`${route} ${space}`)
            if (away) throw new TypeError('Failed to fetch')
            if (silent && route === 'pull') return { docs: [] }
            return route === 'prepare' ? {} : through(servers.get(id)!, 'here').ask(route, body, space)
          },
        },
      })
    }
    vi.stubGlobal('fetch', (_url: string, init?: RequestInit) =>
      init?.method === 'PUT'
        ? Promise.resolve(failing.pop() ?? Response.json({ space: `pad-${account.user!.id}` }))
        : Promise.reject(new TypeError('Failed to fetch')),
    )
    vi.spyOn(account, 'loadSpaces').mockResolvedValue(undefined)
    hub.state = 'open'
  }
  afterEach(async () => {
    away = silent = false
    hub.state = 'off'
    await runner.stop()
    crate.reset()
    for (const path of [...disk.files.keys()]) await disk.remove(path)
    disk.folders.clear()
    made.length = 0
    pads().change(() => ({}))
    Object.assign(account, { user: null, token: null })
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })
  test.each([true, false])(
    'is paired with nothing, made again where every folder of it went, and read when its news comes, with drives told apart: %s',
    async (drives) => {
      setUp(drives)
      const on = vi.spyOn(hub, 'on')
      failing.push(new Response('', { status: 503 }))
      paired.length = 0
      await enters('ida')
      expect(await rounds()).toEqual(whole('ida', 'milk\neggs\n'))
      expect([failing, paired.flat()]).toEqual([[], []])
      await disk.remove(padOf('ida'))
      disk.folders.clear()
      expect(await rounds()).toEqual(whole('ida', 'milk\neggs\n'))
      expect(made).toEqual([`${HOME}/ida`, HOME, `${HOME}/ida`])
      asked.length = 0
      for (const [type, listener] of on.mock.calls) if (type === 'pad') listener({ t: 'pad' } as never)
      await vi.waitFor(() => expect(asked).toEqual(['feed pad-ida']))
    },
  )
  test('is told to be here only once its words are', async () => {
    setUp(true)
    silent = true
    await enters('ida')
    await rounds()
    expect([[...disk.files], pads().now]).toEqual([[], {}])
    silent = false
    expect(await rounds()).toEqual(whole('ida', 'milk\neggs\n'))
  })
  test('goes from the device with its person once all of it was sent, and comes back as the account has it', async () => {
    setUp(true)
    await enters('ida')
    await rounds()
    await runner.signedOut('ida')
    expect([[...disk.files], disk.folders.has(`${HOME}/ida`), pads().now]).toEqual([[], false, {}])
    await enters('ben')
    expect(await rounds()).toEqual(whole('ben', ''))
    await runner.signedOut('ben')
    await enters('ida')
    expect(await rounds()).toEqual(whole('ida', 'milk\neggs\n'))
  })
  test('stays, with what the account had of it, while words are not sent, and joins them once after another person was here', async () => {
    setUp(true)
    await enters('ida')
    await rounds()
    away = true
    await disk.typed(padOf('ida'), 'milk\neggs\nbread\n')
    await runner.wrote(padOf('ida'))
    await runner.signedOut('ida')
    expect(disk.files.get(padOf('ida'))).toBe('milk\neggs\nbread\n')
    away = false
    const phone = await freshDevice(servers.get('ida')!, 'phone', {}, undefined, undefined, 'pad-ida')
    await firstPass(phone.engine.core, phone.space(), null)
    await phone.engine.pass('pad-ida')
    const there = `${phone.space().row.root}/Scratchpad.md`
    await phone.disk.typed(there, 'eggs\n')
    await phone.engine.foreign(there)
    await phone.engine.pass('pad-ida')
    await enters('ben')
    await rounds()
    await runner.signedOut('ben')
    await enters('ida')
    expect(await rounds()).toEqual(whole('ida', 'eggs\nbread\n'))
    await phone.engine.pass('pad-ida')
    expect([...phone.disk.files]).toEqual([[there, 'eggs\nbread\n']])
  })
})
describe('a save in one of three spaces (lxorb/orden-issues#3257)', () => {
  const asked: string[] = []
  const away = new Set<string>()
  const PLAN = '/Spaces/a/Plan.md'
  const disk = new MemoryDisk()
  const forNow = async () => {
    const server = new Map(
      ['a', 'b', 'c'].map((id) => [
        id,
        new ReferenceAccount(new Clock(), [{ id: `n-${id}`, name: 'Plan.md', text: 'plan\n' }]),
      ]),
    )
    at.world = () =>
      testWorld(disk, {
        now: () => Date.now(),
        list: listing(disk),
        account: {
          ask: async (route, body, space) => {
            asked.push(`${route} ${space}`)
            if (away.has(space)) throw new TypeError('Failed to fetch')
            return route === 'prepare' ? {} : through(server.get(space)!, 'here').ask(route, body, space)
          },
        },
      })
    vi.spyOn(account, 'loadSpaces').mockImplementation(() => Promise.resolve(void asked.push('list')))
    Object.assign(account, { user: { id: 'u9' }, token: 'session' })
    hub.state = 'open'
    await runner.start()
    for (const id of server.keys()) {
      disk.folders.add(`/Spaces/${id}`)
      runner.engine?.core.addSpace(id, `/Spaces/${id}`, 'owner')
    }
    await vi.waitFor(async () => {
      await runner.passNow()
      expect([runner.status, runner.lastError, disk.files.get(PLAN)]).toEqual(['idle', null, 'plan\n'])
    }, 4000)
    return async (words: string) => {
      asked.length = 0
      await disk.typed(PLAN, words)
      await runner.wrote(PLAN)
    }
  }
  afterEach(async () => {
    away.clear()
    hub.state = 'off'
    await runner.stop()
    crate.reset()
    Object.assign(account, { user: null, token: null })
    vi.restoreAllMocks()
  })
  test('asks for that space only, again too when the account did not answer', async () => {
    const saves = await forNow()
    await saves('plan, once\n')
    await vi.waitFor(() => expect(asked).toContain('push a'), 4000)
    await vi.waitFor(() => expect(runner.passing).toBe(false))
    expect(asked).toEqual(['push a'])
    away.add('a')
    await saves('plan, twice\n')
    await vi.waitFor(() => expect(asked.length).toBeGreaterThan(0), 4000)
    away.clear()
    await vi.waitFor(() => expect(runner.status).toBe('idle'), 8000)
    expect(new Set(asked.map((one) => one.split(' ').at(-1)))).toEqual(new Set(['a']))
  })
  test('is offline only when the account was not reached, and syncing while it was and has left something out (lxorb/orden-issues#3409)', async () => {
    await forNow()
    const passed = (reached: boolean, finished: boolean) => ({
      ...{ pulled: 0, pushed: 0, full: false, unanswered: new Map<string, string>(), stranger: false },
      ...{ reached, finished, resting: false },
    })
    const passes = vi.spyOn(runner.engine!, 'pass')
    const light = async (reached: boolean, finished: boolean) => {
      passes.mockResolvedValue(passed(reached, finished))
      runner.kick('everywhere')
      await runner.passNow()
      return runner.status
    }
    expect(await light(false, false)).toBe('offline')
    expect(await light(true, false)).toBe('syncing')
    expect(await light(true, true)).toBe('idle')
    vi.useFakeTimers()
    try {
      await light(true, false)
      passes.mockClear()
      await elapse(5_000)
      expect(passes).toHaveBeenCalled()
      await elapse(120_000)
      expect(passes.mock.calls.filter(([space]) => space === 'a').length).toBeLessThan(12)
    } finally {
      vi.useRealTimers()
    }
  })
  test('says syncing while a file set aside is missing, whichever space it saves in, and tries again only at the next round (lxorb/orden-issues#3416)', async () => {
    const saves = await forNow()
    const { core } = runner.engine!
    const file = { kind: 'file', parent: null, deleted: false, mtime: null, size: null, local_path: '' } as const
    const row = { ...file, id: 'p', space_id: 'b', name: 'p.png', seq: 1, file_key: 'h', written_hash: null }
    core.spaces.get('b')!.add(row)
    core.refusedBytes.set('p', { why: 'unanswered', at: Date.now(), hash: 'h', times: 3, wait: 3_600_000 })
    vi.useFakeTimers()
    try {
      const passes = vi.spyOn(runner.engine!, 'pass')
      runner.kick('everywhere')
      await elapse(1_000)
      expect(runner.status).toBe('syncing')
      passes.mockClear()
      const ended = runner.lastSyncedAt
      await elapse(120_000)
      expect(passes).not.toHaveBeenCalled()
      expect(runner.lastSyncedAt).toBe(ended)
      await saves('plan, again\n')
      await elapse(5_000)
      expect(new Set(passes.mock.calls.map(([space]) => space))).toEqual(new Set(['a']))
      expect(runner.status).toBe('syncing')
      await elapse(300_000)
      expect(passes.mock.calls.filter(([space]) => space === 'b')).toHaveLength(1)
      core.refusedBytes.delete('p')
      runner.kick('everywhere')
      await elapse(1_000)
      expect(runner.status).toBe('idle')
    } finally {
      vi.useRealTimers()
    }
  })
  test('no longer says the account is full once a pass waits only for files set aside (lxorb/orden-issues#3416)', async () => {
    await forNow()
    const full = vi.spyOn(usage, 'syncFull')
    const passes = vi.spyOn(runner.engine!, 'pass')
    const said = async (how: { full: boolean; resting: boolean }) => {
      const none = { pulled: 0, pushed: 0, unanswered: new Map<string, string>(), stranger: false }
      passes.mockResolvedValue({ ...none, reached: true, finished: false, ...how })
      runner.kick('everywhere')
      await runner.passNow()
      return full.mock.lastCall
    }
    expect(await said({ full: true, resting: false })).toEqual([true])
    expect(await said({ full: false, resting: true })).toEqual([false])
  })
  test('counts what is missing in every space but one that is locked or whose folder is gone (lxorb/orden-issues#3409)', async () => {
    await forNow()
    const spaces = [...runner.engine!.core.spaces.values()]
    for (const one of spaces) one.put([...one.entries.values()][0]!, { local_path: '' })
    const left = async () => (await runner.missing())?.left
    expect(await left()).toBe(3)
    const locked = vi.spyOn(account, 'lockedSpaces', 'get').mockReturnValue(['a'])
    expect(await left()).toBe(2)
    spaces[1]!.folderGone = true
    expect(await left()).toBe(1)
    locked.mockRestore()
  })
  test('with nothing to send asks for nothing while the live connection is open, and for the feed once it is not (lxorb/orden-issues#3244)', async () => {
    const saves = await forNow()
    const passes = vi.spyOn(runner.engine!, 'pass')
    await saves('plan\n')
    await vi.waitFor(() => expect(passes).toHaveBeenCalledTimes(1), 4000)
    await vi.waitFor(() => expect(runner.passing).toBe(false))
    expect(asked).toEqual([])
    hub.state = 'connecting'
    await saves('plan\n')
    await vi.waitFor(() => expect(asked[0]).toBe('feed a'), 4000)
  })
  test('is not needed for the rounds to go on after the clock was set back an hour', async () => {
    await forNow()
    vi.useFakeTimers()
    try {
      runner.kick('everywhere')
      await elapse(1_000)
      hub.state = 'off'
      vi.setSystemTime(Date.now() - 3_600_000)
      runner.kick({ space: 'a' })
      await elapse(1_000)
      asked.length = 0
      await elapse(10_000)
      expect(asked).toContain('list')
    } finally {
      vi.useRealTimers()
    }
  })
  test('heard of from the live connection asks for that space alone, and for the list where the change is one of it', async () => {
    const on = vi.spyOn(hub, 'on')
    await forNow()
    const hears = (seq: number, space = 'a') => {
      for (const [type, listener] of on.mock.calls) if (type === 'poke') listener({ t: 'poke', space, seq } as never)
    }
    const all = ['list', 'feed a', 'feed b', 'feed c']
    for (const [said, wanted] of [
      [() => hears(7), ['feed a']],
      [() => hears(0), ['list', 'feed a']],
      [() => hears(0, '*'), all],
    ] as const) {
      asked.length = 0
      said()
      await vi.waitFor(() => expect(runner.passing).toBe(false))
      await vi.waitFor(() => expect(asked.filter((one) => !one.startsWith('pull'))).toEqual(wanted))
    }
  })
  test('is followed by the feed where it makes a note, and a change heard of while the account does not answer is read once it does (lxorb/orden-issues#3244)', async () => {
    const on = vi.spyOn(hub, 'on')
    await forNow()
    asked.length = 0
    await disk.typed('/Spaces/a/New.md', 'new\n')
    await runner.engine!.created('/Spaces/a/New.md', false, 'new\n')
    await runner.wrote('/Spaces/a/New.md')
    await vi.waitFor(() => expect(asked.slice(0, 2)).toEqual(['ops a', 'feed a']), 4000)
    await vi.waitFor(() => expect(runner.passing).toBe(false))
    away.add('a')
    asked.length = 0
    for (const [type, listener] of on.mock.calls)
      if (type === 'poke') listener({ t: 'poke', space: 'a', seq: 9 } as never)
    await vi.waitFor(() => expect(asked).toEqual(['feed a']))
    away.clear()
    await vi.waitFor(() => expect(asked.slice(0, 2)).toEqual(['feed a', 'feed a']), 8000)
  })
  test('has the feed of every space read when it is open again, for what was said meanwhile (lxorb/orden-issues#3244)', async () => {
    const opened = vi.spyOn(hub, 'opened')
    await forNow()
    asked.length = 0
    for (const [again] of opened.mock.calls) again()
    const read = () => asked.filter((one) => !one.startsWith('pull'))
    await vi.waitFor(() => expect(read()).toEqual(['list', 'feed a', 'feed b', 'feed c']))
  })
  test('is not enough where a part of Orden names the files that changed: the feed is read (lxorb/orden-issues#3244)', async () => {
    await forNow()
    asked.length = 0
    runner.nudge({ paths: ['/Spaces/a/Plan.md'] })
    await vi.waitFor(() => expect(asked[0]).toBe('feed a'), 4000)
  })
  test('is not needed for a new space to be known, whoever made it: the list is asked for by itself', async () => {
    const { workspace } = await import('../../workspace/src/api')
    await forNow()
    asked.length = 0
    try {
      workspace.changeSpaces((all) => [...all, { id: 'w-new', name: 'New', root: '/Spaces/New' }])
      await vi.waitFor(() => expect(asked).toContain('list'), 4000)
    } finally {
      workspace.changeSpaces((all) => all.filter((one) => one.id !== 'w-new'))
    }
  })
  test('left alone, asks nothing for four minutes while the live connection is open, and for everything once after that', async () => {
    await forNow()
    vi.useFakeTimers()
    try {
      runner.kick('everywhere')
      await elapse(1_000)
      expect(runner.passing).toBe(false)
      asked.length = 0
      await elapse(4 * 60_000)
      expect(asked).toEqual([])
      await elapse(2 * 60_000)
      expect(asked).toEqual(['list', 'feed a', 'feed b', 'feed c'])
      asked.length = 0
      hub.state = 'off'
      await elapse(5_000)
      expect(asked.slice(0, 4)).toEqual(['list', 'feed a', 'feed b', 'feed c'])
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('a folder nothing shows to be the one its space was in', () => {
  const [AT, APART] = ['/Spaces/Notes', '/Spaces/Notes 2']
  const leftBy0234 = () => {
    const notes = { 'Plan.md': { id: 'n0', version: 0, hash: sha256('plan\n') } }
    const mirror = { spaceId: 'sim', root: AT, cursor: 0, notes, offered: {}, files: {}, dropped: false, shared: false }
    keep('orden:left-record', JSON.stringify({ account: 'u1', seen: true, mirrors: { [AT]: mirror } }))
  }
  async function signedIn() {
    const server = new ReferenceAccount(new Clock(), [{ id: 'n0', name: 'Plan.md', text: 'plan\n' }])
    const disk = new MemoryDisk()
    disk.folders.add(AT)
    at.world = () =>
      testWorld(disk, {
        account: {
          ask: async (route, ...asked) => (route === 'prepare' ? {} : through(server, 'here').ask(route, ...asked)),
        },
        list: listing(disk),
        rootIdentity: (path) => Promise.resolve(disk.folders.has(path) ? path : null),
        drives: true,
      })
    const placedApart = vi.fn(async (): Promise<string | null> => {
      for (const [path, text] of [...disk.files]) {
        if (!path.startsWith(`${AT}/`)) continue
        await disk.typed(path.replace(AT, APART), text)
        await disk.remove(path)
      }
      return AT
    })
    providePort('sync.pairing', { pairSpaces: () => Promise.resolve(), placedApart })
    Object.assign(account, { user: { id: 'u1' } })
    await runner.start()
    const engine = runner.engine
    if (!engine) throw new Error('no engine')
    engine.core.addSpace('sim', AT, 'owner')
    await engine.core.commit()
    const comes = () =>
      vi.waitFor(async () => {
        await runner.passNow()
        expect(disk.files.get(`${AT}/Plan.md`)).toBe('plan\n')
        expect([runner.status, runner.lastError]).toEqual(['idle', null])
      }, 4000)
    const parted = async () => {
      expect(Object.fromEntries(disk.files)).toEqual({ [`${AT}/Plan.md`]: 'plan\n', [`${APART}/Mine.md`]: 'mine\n' })
      expect((await server.view()).entries.map((one) => one.name)).toEqual(['Plan.md'])
    }
    return { disk, engine, placedApart, comes, parted }
  }
  afterEach(async () => {
    await runner.stop()
    crate.reset()
    localStorage.clear()
    Object.assign(account, { user: null })
  })
  test('stands apart after a sign-out, and its space goes on in a folder of its own', async () => {
    leftBy0234()
    const { disk, placedApart, comes, parted } = await signedIn()
    await disk.typed(`${AT}/Mine.md`, 'mine\n')
    await comes()
    await parted()
    expect(placedApart.mock.calls).toEqual([[AT, 'sim']])
  })
  test('is why sync says it does not sync while it cannot be set apart', async () => {
    leftBy0234()
    const { disk, placedApart, comes, parted } = await signedIn()
    placedApart.mockRejectedValueOnce(new Error('in use'))
    await disk.typed(`${AT}/Mine.md`, 'mine\n')
    await runner.passNow()
    expect([runner.status, runner.lastError]).toEqual(['error', 'in use'])
    await comes()
    await parted()
  })
  test('stands apart while signed in, too', async () => {
    const { disk, engine, placedApart, comes, parted } = await signedIn()
    await comes()
    const space = engine.core.spaces.get('sim')
    if (!space) throw new Error('no space')
    Object.assign(space, { rootId: null })
    await disk.remove(`${AT}/Plan.md`)
    await disk.typed(`${AT}/Mine.md`, 'mine\n')
    await comes()
    await parted()
    expect(placedApart).toHaveBeenCalledTimes(1)
  })
})
describe('an account back on a device where another one was since (lxorb/orden-issues#3275)', () => {
  const AT = '/Spaces/Notes'
  const notes = ['Plan', 'Two', 'Three'].map((name) => ({ id: name, name: `${name}.md`, text: name }))
  const newcomer = (disk: MemoryDisk, server: ReferenceAccount, drives: boolean) => async (who: string) => {
    at.world = () =>
      testWorld(disk, {
        account: {
          ask: async (route, ...asked) => (route === 'prepare' ? {} : through(server, 'here').ask(route, ...asked)),
        },
        list: listing(disk),
        rootIdentity: () => Promise.resolve('1:1'),
        drives,
      })
    const user = { id: who, email: `${who}@example.com`, name: null, nicks: {} }
    await account.arrive(account.question(), `session-${who}`, { user })
    await runner.start()
  }
  const passed = () =>
    vi.waitFor(async () => {
      await runner.passNow()
      expect([runner.status, runner.lastError]).toEqual(['idle', null])
    }, 4000)
  const cutOff = async () => {
    await runner.stop()
    await account.signOut()
  }
  afterEach(async () => {
    vi.restoreAllMocks()
    await cutOff()
    crate.reset()
    localStorage.clear()
    at.isDesktop = true
  })
  test.each([
    ['a computer', true],
    ['a phone', false],
  ])('on %s keeps the notes the other one deleted, though its own sign-out was cut off', async (_, drives) => {
    at.isDesktop = drives
    const disk = new MemoryDisk()
    const [mine, others] = [new ReferenceAccount(new Clock(), notes), new ReferenceAccount(new Clock(), notes)]
    vi.stubGlobal('fetch', () => Promise.resolve(new Response(JSON.stringify({ spaces: [], deleted: [] }))))
    disk.folders.add(AT)
    const come = { a: newcomer(disk, mine, drives), b: newcomer(disk, others, drives) }
    for (const who of ['a', 'b'] as const) {
      await come[who](who)
      runner.engine!.core.addSpace(`of ${who}`, AT, 'owner')
      await passed()
      if (who === 'b') await disk.remove(`${AT}/Two.md`)
      await cutOff()
    }
    await come.a('a')
    const { core } = runner.engine!
    const space = core.spaces.get('of a')!
    const known = [...space.entries.values()]
    expect(known).toHaveLength(3)
    if (drives) await runner.engine!.rooted(space)
    await vi.waitFor(() => expect(space.rootId).toBe('1:1'))
    const away = known.filter((one) => one.local_path === 'Two.md')
    await runner.engine!.missed(space, known, away, [])
    await passed()
    expect((await mine.view()).entries.map((one) => one.name).sort()).toEqual(['Plan.md', 'Three.md', 'Two.md'])
    await vi.waitFor(() => expect(disk.files.has(`${AT}/Two.md`)).toBe(true))
  })
  test('does not sync while this device cannot keep who is in', async () => {
    const kept = localStorage
    const setItem = (key: string, value: string) => {
      if (key === 'orden:left-record') throw new DOMException('full', 'QuotaExceededError')
      kept.setItem(key, value)
    }
    vi.stubGlobal('localStorage', Object.create(kept, { setItem: { value: setItem } }))
    await newcomer(new MemoryDisk(), new ReferenceAccount(new Clock(), []), true)('a')
    expect(runner.engine).toBeNull()
    vi.stubGlobal('localStorage', kept)
    await runner.start()
    expect(runner.engine).not.toBeNull()
  })
})
