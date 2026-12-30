import '../../sync-ports'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { owesWords } from '../test/owes'
import { seededStore, spaceRows } from '../test/sim-device'
import { testWorld, through } from '../test/test-world'
import { locksOf } from '../test/window-pair'
import { Engine } from './engine'
import { Indexing } from './indexing'
import type { Windows } from '../../platform/src/windows'
import type { World } from './api'

const beside = vi.hoisted(() => ({}) as { other: Windows })
vi.mock('../../platform/src/windows', async (original) => {
  const real = await original<typeof import('../../platform/src/windows')>()
  const [mine, theirs] = (await import('../test/window-pair')).linePair()
  beside.other = new real.Windows(() => theirs)
  return { windows: new real.Windows(() => mine) }
})
const given = vi.hoisted(() => ({ store: (): unknown => null, world: (): unknown => null }))
vi.mock('./store', () => ({
  openSyncStore: () => Promise.resolve(given.store()),
}))
vi.mock('./app-world', () => ({ appWorld: () => given.world() }))
await import('../../platform/src/windows')
const { other } = beside
const { MemoryDisk, MemoryStore, runner } = await import('./api')
const { keptAway } = await import('../../away/src/api')
const { account } = await import('../../accounts/src/api')
const { workspace } = await import('../../workspace/src/api')
type Said = Parameters<Parameters<typeof other.hear>[1]>[0]
const ROOT = '/browser/space'
const SPACE = 'sim'
const seeded = (id: string) => seededStore(id, spaceRows(SPACE, ROOT))
function worldOf(account: ReferenceAccount, id: string, lazy: boolean, disk = new MemoryDisk()): World {
  let tick = 1000
  return testWorld(disk, {
    account: {
      ask: async (route, body, space) => {
        const answer = (await through(account, id).ask(route, body, space)) as Record<string, unknown> | null
        return route === 'feed' ? { ...answer, index: true } : answer
      },
    },
    name: id,
    now: () => (tick += 1),
    lazy,
  })
}
async function device(account: ReferenceAccount, id: string, lazy: boolean) {
  const disk = new MemoryDisk()
  return {
    disk,
    engine: await Engine.start(worldOf(account, id, lazy, disk), (await seeded(id)).open()),
  }
}
let locks: ReturnType<typeof locksOf>
const stops: (() => void)[] = []
const heard = (...kinds: string[]) => {
  const out: Said[] = []
  for (const kind of kinds) stops.push(other.hear(kind, (said) => out.push(said)))
  return out
}
const leading = async (
  id: string,
  store = new MemoryStore(id),
  world: unknown = worldOf(new ReferenceAccount(new Clock(), SEEDED), id, false),
) => {
  given.store = () => store.open()
  given.world = () => world
  Object.assign(account, { user: { id } })
  await runner.start()
  const engine = runner.engine
  if (!engine) throw new Error('the window did not take the engine')
  return engine
}
const following = (id: string, asked: (said: Said) => void) => {
  Object.assign(account, { user: { id } })
  locks.busy(`orden-sync:${id}`)
  stops.push(other.hear('sync-ask', asked))
  void runner.start()
}
const answer = (said: Said, kind: string, value: unknown) =>
  other.say(kind, { account: said.account, id: said.id, to: said.from, value })
async function browsing() {
  const reference = new ReferenceAccount(new Clock(), SEEDED)
  const kept = await device(reference, 'o', false)
  await kept.engine.pass(SPACE)
  await kept.disk.mkdir(`${ROOT}/F`)
  await kept.engine.created(`${ROOT}/F`, true)
  for (const name of ['a.md', 'b.md']) {
    await kept.disk.typed(`${ROOT}/F/${name}`, `# ${name}\n`)
    await kept.engine.created(`${ROOT}/F/${name}`, false, `# ${name}\n`)
  }
  await kept.engine.pass(SPACE)
  const disk = new MemoryDisk()
  await leading('b', await seeded('b'), worldOf(reference, 'b', true, disk))
  await runner.passNow()
  await vi.waitFor(() => expect(keptAway.under(`${ROOT}/F`)).toHaveLength(2))
  return disk
}
const away = (name: string) => ({ id: name, path: `${ROOT}/${name}`, size: 1, modified: 1 })
const page = (name: string) => ({ hits: [{ path: `${ROOT}/${name}` }], loose: [] })
beforeEach(() => {
  locks = locksOf()
  vi.stubGlobal('navigator', { locks: locks.manager })
  const page = { addEventListener: () => undefined, removeEventListener: () => undefined }
  vi.stubGlobal('window', page)
  vi.stubGlobal('document', { ...page, hidden: false, visibilityState: 'visible' })
})
afterEach(async () => {
  for (const stop of stops.splice(0)) stop()
  await runner.stop()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  localStorage.clear()
  Object.assign(account, { user: null })
  keptAway.clear()
})
test('of several moves held as one act sync makes one pass, when the act is over (lxorb/orden-issues#3337)', async () => {
  await browsing()
  await vi.waitFor(() => expect(runner.passing).toBe(false))
  const passes = vi.spyOn(Engine.prototype, 'pass')
  const paths = ['a.md', 'b.md'].map((name) => `${ROOT}/F/${name}`)
  const moves = async (from: string) => {
    const to = from.replace('/F/', '/')
    await runner.doer({ op: 'moved', from, to, kind: 'file', root: ROOT }, () => Promise.resolve())
    expect(runner.passing).toBe(false)
  }
  const [a = '', b = ''] = paths
  await runner.holder([() => a, () => b], async () => {
    await moves(a)
    await moves(b)
  })
  expect(runner.passing).toBe(true)
  await vi.waitFor(() => expect(runner.passing).toBe(false))
  expect(passes).toHaveBeenCalledOnce()
})
test('the index of the notes kept away goes on when a pass reached the account and left something out, and rests when it did not (lxorb/orden-issues#3409)', async () => {
  await browsing()
  await vi.waitFor(() => expect(runner.passing).toBe(false))
  const passes = vi.spyOn(Engine.prototype, 'pass')
  const index = vi.spyOn(Indexing.prototype, 'refresh').mockResolvedValue([])
  const heardOf = async (reached: boolean) => {
    passes.mockResolvedValue({
      ...{ pulled: 0, pushed: 0, full: false, unanswered: new Map(), stranger: false },
      ...{ reached, finished: false },
    })
    index.mockClear()
    runner.kick('everywhere')
    await runner.passNow()
    return index.mock.calls.length > 0
  }
  expect(await heardOf(false)).toBe(false)
  expect(await heardOf(true)).toBe(true)
})
describe('a browser moving a folder of notes it keeps no words of', () => {
  test('lists them at their new place only once the move is done, and says each moved', async () => {
    await browsing()
    const moved: string[] = []
    vi.spyOn(workspace, 'fileMoved').mockImplementation((from, to) =>
      Promise.resolve(void moved.push(`${from} -> ${to}`)),
    )
    await vi.waitFor(() => expect(runner.passing).toBe(false))
    let during: number | null = null
    await runner.doer({ op: 'moved', from: `${ROOT}/F`, to: `${ROOT}/G`, kind: 'folder', root: ROOT }, async () => {
      await runner.passNow()
      during = keptAway.under(`${ROOT}/G`).length
    })
    expect(during).toBe(0)
    expect(
      keptAway
        .under(`${ROOT}/G`)
        .map((one) => one.path)
        .sort(),
    ).toEqual([`${ROOT}/G/a.md`, `${ROOT}/G/b.md`])
    expect(keptAway.under(`${ROOT}/F`)).toEqual([])
    expect(moved.sort()).toEqual([`${ROOT}/F/a.md -> ${ROOT}/G/a.md`, `${ROOT}/F/b.md -> ${ROOT}/G/b.md`])
  })
  test('are listed in another window too, which brings one back through the window syncing', async () => {
    const told = heard('sync-away')
    const disk = await browsing()
    const all = (runner.engine?.awayFiles() ?? []).map(({ id, path, size, modified }) => ({ id, path, size, modified }))
    expect(all.map((one) => one.path)).toEqual(expect.arrayContaining([`${ROOT}/F/a.md`, `${ROOT}/F/b.md`]))
    expect(all.length).toBeGreaterThan(2)
    await vi.waitFor(() => expect(told.at(-1)?.files).toEqual(all))
    const files = told.at(-1)?.files
    const said = heard('sync-said')
    other.say('sync-ask', { account: 'b', id: 'f1', what: 'fetch-away', args: { path: `${ROOT}/F/a.md` } })
    await vi.waitFor(() => expect(said).toContainEqual(expect.objectContaining({ id: 'f1', value: true })))
    expect(await disk.read(`${ROOT}/F/a.md`)).toBe('# a.md\n')
    await runner.stop()
    const asked: unknown[] = []
    following('b', (one) => {
      asked.push([one.what, one.args])
      answer(one, 'sync-said', true)
    })
    other.say('sync-away', { account: 'b', files })
    expect(keptAway.under(`${ROOT}/F`)).toHaveLength(2)
    expect(await keptAway.bringBack(`${ROOT}/F/a.md`)).toBe(true)
    expect(asked).toEqual([['fetch-away', { path: `${ROOT}/F/a.md` }]])
    expect(keptAway.under(`${ROOT}/F`).map((one) => one.path)).toEqual([`${ROOT}/F/b.md`])
  })
  test('are brought back many at a time through the window syncing, which hands an opened one over meanwhile', async () => {
    const paths = [`${ROOT}/F/a.md`, `${ROOT}/F/b.md`]
    const engine = await leading('a')
    const held: Record<string, () => void> = {}
    vi.spyOn(engine, 'fetch').mockImplementation(
      (...some) => new Promise((done) => (held[some.join()] = () => done(true))),
    )
    const said = heard('sync-said')
    other.say('sync-ask', { account: 'a', id: 'f1', what: 'fetch-many', args: { paths } })
    other.say('sync-ask', { account: 'a', id: 'f2', what: 'fetch-away', args: { path: paths[1] } })
    await vi.waitFor(() => expect(Object.keys(held)).toEqual([paths.join(), paths[1]]))
    held[paths[1] ?? '']?.()
    await vi.waitFor(() => expect(said.map((one) => [one.id, one.value])).toEqual([['f2', true]]))
    held[paths.join()]?.()
    await vi.waitFor(() => expect(said.map((one) => [one.id, one.value])).toContainEqual(['f1', true]))
  })
  test('are asked for together in another window, and one by one of an older window that knows no such question', async () => {
    const asked: unknown[] = []
    let older = false
    following('b', (one) => {
      asked.push([one.what, one.args])
      answer(one, 'sync-said', older ? null : true)
    })
    const paths = [`${ROOT}/a.md`, `${ROOT}/b.md`]
    other.say('sync-away', { account: 'b', files: [away('a.md'), away('b.md')] })
    await keptAway.bringAhead(paths)
    expect(asked).toEqual([['fetch-many', { paths }]])
    expect(keptAway.all()).toEqual([])
    older = true
    other.say('sync-away', { account: 'b', files: [away('a.md'), away('b.md')] })
    await keptAway.bringAhead(paths)
    expect(keptAway.all().map((one) => one.path)).toEqual(paths)
  })
  test('a search in another window hears each page as it is found, even from an older window', async () => {
    let streams = true
    const finals: (() => void)[] = []
    following('b', (said) => {
      if (said.what !== 'search-away') return
      if (streams) answer(said, 'sync-part', page('a.md'))
      const last = streams ? [{ hits: [], loose: [], ended: 'slow' }] : []
      finals.push(() => answer(said, 'sync-said', [page('a.md'), page('b.md'), ...last]))
    })
    other.say('sync-away', { account: 'b', files: [away('a.md')] })
    const query = { text: 'a' } as never
    const heard: string[] = []
    const found = (one: { hits: { path: string }[] }) => heard.push(...one.hits.map((hit) => hit.path))
    const searching = keptAway.search(ROOT, query, [], 10, found)
    await vi.waitFor(() => expect(heard).toEqual([`${ROOT}/a.md`]))
    expect(finals).toHaveLength(1)
    finals[0]?.()
    expect(await searching).toBe('slow')
    expect(heard).toEqual([`${ROOT}/a.md`, `${ROOT}/b.md`])
    streams = false
    heard.length = 0
    const older = keptAway.search(ROOT, query, [], 10, found)
    await vi.waitFor(() => expect(finals).toHaveLength(2))
    expect(heard).toEqual([])
    finals[1]?.()
    expect(await older).toBe('unread')
    expect(heard).toEqual([`${ROOT}/a.md`, `${ROOT}/b.md`])
  })
  test('the window syncing answers a search at once, not after the writes waiting their turn', async () => {
    const engine = await leading('a')
    let written: () => void = () => undefined
    const saving = vi.spyOn(engine, 'foreign').mockImplementation(() => new Promise((done) => (written = done)))
    await owesWords(other, 'a', `${ROOT}/b.md`)
    await vi.waitFor(() => expect(saving).toHaveBeenCalled())
    keptAway.keep([away('a.md')], () => Promise.resolve(true))
    keptAway.answeredBy(new Map(), (_root, _query, _terms, _limit, onFound) => {
      onFound(page('a.md') as never)
      return Promise.resolve('slow')
    })
    const said = heard('sync-part', 'sync-said')
    const args = { root: ROOT, query: { text: 'a' }, terms: [], limit: 10, excluded: [] }
    try {
      other.say('sync-ask', { account: 'a', id: 'q1', what: 'search-away', args })
      await vi.waitFor(() => expect(said.map((one) => one.kind)).toEqual(['sync-part', 'sync-said']))
      expect(said[1]?.value).toEqual([page('a.md'), { hits: [], loose: [], ended: 'slow' }])
    } finally {
      written()
    }
  })
  test('another window waits for a long fetch for as long as the window syncing says it is still at it', async () => {
    const asked: Said[] = []
    following('b', (said) => asked.push(said))
    other.say('sync-away', { account: 'b', files: [away('a.md')] })
    vi.useFakeTimers()
    try {
      let brought: boolean | null = null
      void keptAway.bringBack(`${ROOT}/a.md`).then((here) => (brought = here))
      for (let at = 0; at < 6; at++) {
        await vi.advanceTimersByTimeAsync(20_000)
        for (const one of asked) other.say('sync-alive', { account: 'b', id: one.id, to: one.from })
      }
      expect(brought).toBeNull()
      expect(asked).toHaveLength(1)
      for (const one of asked) answer(one, 'sync-said', true)
      await vi.waitFor(() => expect(brought).toBe(true))
    } finally {
      vi.useRealTimers()
    }
  })
  test('the window syncing says it is still at a long fetch until it answers', async () => {
    const engine = await leading('a')
    const said = heard('sync-alive', 'sync-said')
    vi.useFakeTimers()
    try {
      vi.spyOn(engine, 'fetch').mockImplementation(() => new Promise((done) => setTimeout(() => done(true), 25_000)))
      other.say('sync-ask', { account: 'a', id: 'f1', what: 'fetch-away', args: { path: `${ROOT}/a.md` } })
      await vi.advanceTimersByTimeAsync(26_000)
      expect(said.map((one) => one.kind)).toEqual(['sync-alive', 'sync-alive', 'sync-said'])
      expect(said.at(-1)?.value).toBe(true)
      await vi.advanceTimersByTimeAsync(30_000)
      expect(said).toHaveLength(3)
    } finally {
      vi.useRealTimers()
    }
  })
})
describe('a browser keeping no words of a note the engine has just heard of', () => {
  test('finds it away and brings it back before the away list is retold', async () => {
    const account = new ReferenceAccount(new Clock(), SEEDED)
    const other = await device(account, 'o', false)
    await other.engine.pass(SPACE)
    await other.disk.typed(`${ROOT}/Board.md`, '# Board\n')
    await other.engine.created(`${ROOT}/Board.md`, false, '# Board\n')
    await other.engine.pass(SPACE)
    const browser = await device(account, 'b', true)
    await browser.engine.pass(SPACE)
    keptAway.clear()
    keptAway.reach(
      (path) => browser.engine.awayAt(path),
      async (path) => (await browser.engine.fetch(path)) === true,
    )
    expect(keptAway.all()).toEqual([])
    expect(keptAway.at(`${ROOT}/Board.md`)?.path).toBe(`${ROOT}/Board.md`)
    expect(await keptAway.bringBack(`${ROOT}/Board.md`)).toBe(true)
    expect(await browser.disk.read(`${ROOT}/Board.md`)).toBe('# Board\n')
    expect(keptAway.at(`${ROOT}/Board.md`)).toBeNull()
    keptAway.clear()
  })
})
