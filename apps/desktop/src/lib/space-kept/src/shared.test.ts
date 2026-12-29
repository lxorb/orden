import { beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { settleUp } from '../../parting/src/api'
import { serveSyncStore } from '../../../../test/sync-store'

type Wire = Record<string, unknown>
interface Server {
  held: Wire
  meanwhile: (() => void) | null
  lost: 'asked' | 'answer' | 'refused' | null
  sent: number
  drops: boolean
  refuses: number
  role: string
  remote: string
  listed: (() => void) | null
  answering: Promise<void> | null
}
const server = vi.hoisted((): Server => ({
  held: {},
  meanwhile: null,
  lost: null,
  sent: 0,
  drops: false,
  refuses: 0,
  role: 'owner',
  remote: 'remote',
  listed: null,
  answering: null,
}))
const Refused = vi.hoisted(
  () =>
    class extends Error {
      constructor(
        readonly body: unknown,
        readonly status = 409,
      ) {
        super('refused')
      }
    },
)
vi.mock('../../accounts/src/api', () => {
  const save = async (written: Wire, was: Wire): Promise<Wire> => {
    server.sent++
    const { meanwhile, lost } = server
    server.meanwhile = server.lost = null
    await server.answering
    if (lost === 'asked') throw new Error('offline')
    if (server.refuses) throw new Refused({ error: 'that is too much' }, server.refuses)
    if (lost === 'refused') throw new Refused({ error: 'that has changed since', ...server.held })
    meanwhile?.()
    const names = Object.keys(written)
    if (names.some((one) => JSON.stringify(was[one]) !== JSON.stringify(server.held[one])))
      throw new Refused({ error: 'that has changed since', ...server.held })
    if (server.drops) return structuredClone(server.held)
    server.held = structuredClone(written)
    if (lost === 'answer') throw new Error('offline')
    return structuredClone(written)
  }
  return {
    account: {
      signIn: {},
      get spaces() {
        return [{ id: server.remote, role: server.role }]
      },
      loadSpaces: () => Promise.resolve(server.listed?.()),
    },
    fromServer: (error: unknown) => error instanceof Refused,
    api: {
      saveSpacePart: (_token: string, _id: string, _part: string, { was, ...written }: Wire) =>
        save(written, was as Wire),
    },
  }
})
const { Archive, Bookmarks, Excluded, FolderIcons, SpaceGraphSettings } = await import('./api')
const { Arranged } = await import('../../tree/src/api')
const ROOT = '/s'
const DEFAULT_GRAPH = new SpaceGraphSettings(() => ROOT).here
serveSyncStore({ remoteIdFor: () => server.remote })
interface Store {
  adopt: (root: string, heard: object, account: string) => Promise<void>
}
interface Kind {
  readers?: true
  stamped?: true
  first: Wire
  paced?: true
  open: () => { store: Store; turn: (at: number) => void }
  there: (at: number) => void
  on: (at: number) => boolean
}
const list = (key: string) => server.held[key] as unknown[]
const listed = (key: string, one: (at: number) => unknown, is = one) => ({
  there: (at: number) => {
    const rest = list(key).filter((held) => JSON.stringify(held) !== JSON.stringify(one(at)))
    server.held[key] = rest.length === list(key).length ? [...rest, one(at)] : rest
  },
  on: (at: number) => list(key).some((held) => JSON.stringify(held) === JSON.stringify(is(at))),
})
const mark = (at: number) => ({ kind: 'search', path: '', text: `${at}` }) as const
const DIALS = ['orphans', 'attachments', 'gather', 'arrows', 'sized'] as const
const map = (key: string) => server.held[key] as Record<string, unknown>
const dial = (at: number) => ({ ...DEFAULT_GRAPH, ...map('graph') })[DIALS[at]!]
const keptBefore = (sent: boolean) => {
  for (const key of Object.keys(localStorage)) {
    const rows = JSON.parse(localStorage.getItem(key) ?? '{}') as Record<string, Wire>
    const older = Object.entries(rows).map(([root, { said: _said, tried: _tried, ...row }]) => [root, { ...row, sent }])
    localStorage.setItem(key, JSON.stringify(Object.fromEntries(older)))
  }
}
const ROUNDS = Number(process.env.ROUNDS ?? 60)
let clock = 0
const start = (kind: Kind) => {
  const { store, turn } = kind.open()
  return { turn, adopt: (heard: object = server.held) => store.adopt(ROOT, heard, 'me') }
}
const kinds: Record<string, Kind> = {
  excluded: {
    first: { excluded: [] },
    open: () => {
      const store = new Excluded(() => ROOT)
      return { store, turn: (at) => store.toggle(`${ROOT}/${at}`) }
    },
    ...listed('excluded', String),
  },
  bookmarks: {
    readers: true,
    first: { bookmarks: [] },
    open: () => {
      const store = new Bookmarks(() => ROOT)
      return { store, turn: (at) => store.toggle(mark(at)) }
    },
    ...listed('bookmarks', mark),
  },
  icons: {
    paced: true,
    first: { icons: {}, tints: {} },
    open: () => {
      const store = new FolderIcons(() => ROOT)
      return {
        store,
        turn: (at) => store.set(`${ROOT}/${at}`, store.iconOf(`${ROOT}/${at}`) ? null : 'rocket'),
      }
    },
    there: (at) => {
      const { [at]: held, ...rest } = map('icons')
      server.held.icons = held ? rest : { ...rest, [at]: 'rocket' }
    },
    on: (at) => `${at}` in map('icons'),
  },
  arranged: {
    paced: true,
    first: { arranged: {} },
    open: () => {
      const store = new Arranged(() => ROOT)
      return {
        store,
        turn: (at) => store.set(`${ROOT}/${at}`, store.of(ROOT)[at] ? [] : ['b.md', 'a.md']),
      }
    },
    there: (at) => {
      const { [at]: held, ...rest } = map('arranged')
      server.held.arranged = held ? rest : { ...rest, [at]: ['b.md', 'a.md'] }
    },
    on: (at) => `${at}` in map('arranged'),
  },
  graph: {
    paced: true,
    first: { graph: {} },
    open: () => {
      const store = new SpaceGraphSettings(() => ROOT)
      return {
        store,
        turn: (at) => store.set({ [DIALS[at]!]: !store.here[DIALS[at]!] }),
      }
    },
    there: (at) => {
      server.held.graph = { ...map('graph'), [DIALS[at]!]: !dial(at) }
    },
    on: (at) => dial(at) !== DEFAULT_GRAPH[DIALS[at]!],
  },
  archive: {
    paced: true,
    stamped: true,
    first: { archived: {} },
    open: () => {
      const store = new Archive(() => ROOT)
      return {
        store,
        turn: (at) => {
          vi.setSystemTime(++clock)
          const on = store.has(`${ROOT}/${at}`)
          store.change(ROOT, on ? [] : [`${at}`], on ? [`${at}`] : [])
        },
      }
    },
    there: (at) => {
      const held = Number(map('archived')[at] ?? 0)
      server.held.archived = { ...map('archived'), [at]: held > 0 ? -++clock : ++clock }
    },
    on: (at) => Number(map('archived')[at]) > 0,
  },
}
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  server.sent = 0
  server.drops = false
  server.refuses = 0
  server.role = 'owner'
  server.remote = 'remote'
  server.listed = null
  return () => vi.useRealTimers()
})
describe.each(Object.entries(kinds))('%s, changed here and on another device at once', (_name, kind) => {
  const settled = () => elapse(2000)
  test('keeps what was changed on both, whichever request or answer is lost, and a restart between', async () => {
    let seed = 7
    const upTo = (most: number) => (seed = (seed * 48271) % 2147483647) % most
    for (let round = 0; round < ROUNDS; round++) {
      localStorage.clear()
      clock = 1000
      server.held = structuredClone(kind.first)
      const on = [false, false, false, false, false]
      let here = start(kind)
      await here.adopt()
      const change = (at: number, who: (at: number) => void) => {
        on[at] = !on[at]
        who(at)
      }
      for (let step = 0; step < 8; step++) {
        const act = upTo(6)
        if (act < 3) change(upTo(3), here.turn)
        else if (act === 3) change(3 + upTo(2), kind.there)
        else if (act === 4) server.meanwhile = () => change(3 + upTo(2), kind.there)
        else await here.adopt()
        if (upTo(3) === 0) server.lost = upTo(2) ? 'asked' : 'answer'
        if (upTo(3)) await settled()
        if (upTo(8) === 0) {
          await settled()
          here = start(kind)
        }
      }
      server.lost = server.meanwhile = null
      await settled()
      await here.adopt()
      await settled()
      expect(
        on.map((_, at) => kind.on(at)),
        `round ${round}`,
      ).toEqual(on)
    }
  })
  test('is not sent before the account was heard, nor again when it refuses what it has just said', async () => {
    server.held = structuredClone(kind.first)
    const here = start(kind)
    here.turn(0)
    await settled()
    expect(server.sent).toBe(0)
    server.lost = 'refused'
    await here.adopt()
    await settled()
    expect(server.sent).toBe(1)
    expect(kind.on(0)).toBe(false)
    await here.adopt()
    await settled()
    expect(kind.on(0)).toBe(true)
  })
  test('is sent once and lists the spaces for nothing, when the account takes it and keeps something else', async () => {
    server.held = structuredClone(kind.first)
    server.drops = true
    const here = start(kind)
    let lists = 0
    server.listed = () => {
      lists += 1
    }
    await here.adopt()
    here.turn(0)
    await settled()
    expect([server.sent, lists]).toEqual([1, 0])
    await here.adopt()
    await settled()
    expect(server.sent).toBe(1)
    server.drops = false
    await start(kind).adopt()
    await settled()
    expect(kind.on(0)).toBe(true)
  })
  test('is not asked again unchanged once the account refused it, and what is changed after it is', async () => {
    server.held = structuredClone(kind.first)
    server.refuses = 400
    const here = start(kind)
    await here.adopt()
    here.turn(0)
    for (let listed = 0; listed < 3; listed++) {
      await settled()
      await here.adopt()
    }
    expect(server.sent).toBe(1)
    here.turn(1)
    await settled()
    expect(server.sent).toBe(2)
    server.refuses = 0
    here.turn(2)
    await settled()
    expect([0, 1, 2].map(kind.on)).toEqual([true, true, true])
  })
  test('is not sent as the app goes, but at the next start', async () => {
    server.held = structuredClone(kind.first)
    const here = start(kind)
    await here.adopt()
    server.lost = kind.paced ? null : 'asked'
    here.turn(0)
    settleUp()
    await vi.dynamicImportSettled()
    expect(server.sent).toBe(kind.paced ? 0 : 1)
    vi.clearAllTimers()
    await start(kind).adopt()
    await settled()
    expect(kind.on(0)).toBe(true)
  })
  test('stays, and is not sent, with an account that does not know it yet', async () => {
    server.held = structuredClone(kind.first)
    const here = start(kind)
    here.turn(0)
    await here.adopt({})
    await settled()
    expect(server.sent).toBe(0)
    await here.adopt()
    await settled()
    expect(kind.on(0)).toBe(true)
  })
  test('is not sent when it was changed back before the request', async () => {
    server.held = structuredClone(kind.first)
    const here = start(kind)
    await here.adopt()
    here.turn(0)
    here.turn(0)
    await settled()
    expect(server.sent).toBe(kind.stamped ? 1 : 0)
  })
  test.each([false, true])('is read as an app before kept it, sent: %s', async (sent) => {
    server.held = structuredClone(kind.first)
    const before = start(kind)
    await before.adopt()
    server.lost = sent ? null : 'asked'
    before.turn(0)
    await settled()
    keptBefore(sent)
    kind.there(3)
    server.sent = 0
    await start(kind).adopt()
    await settled()
    expect([kind.on(0), kind.on(3), server.sent]).toEqual([true, true, sent ? 0 : 1])
  })
  test('is sent when it is the first change after an update, made before the account was heard', async () => {
    server.held = structuredClone(kind.first)
    const before = start(kind)
    await before.adopt()
    before.turn(0)
    before.turn(1)
    await settled()
    keptBefore(true)
    const here = start(kind)
    here.turn(0)
    here.turn(2)
    await settled()
    kind.there(3)
    await start(kind).adopt()
    await settled()
    expect([0, 1, 2, 3].map(kind.on)).toEqual([false, true, true, true])
  })
  test('stays gone when another device took it back while the app was updated', async () => {
    server.held = structuredClone(kind.first)
    const before = start(kind)
    await before.adopt()
    before.turn(0)
    before.turn(1)
    await settled()
    keptBefore(true)
    kind.there(0)
    server.sent = 0
    await start(kind).adopt()
    await settled()
    expect([kind.on(0), kind.on(1), server.sent]).toEqual([false, true, 0])
  })
  test('is owed no more once the account tells it, though the answer to it was lost', async () => {
    server.held = structuredClone(kind.first)
    const here = start(kind)
    await here.adopt()
    server.lost = 'answer'
    here.turn(0)
    await settled()
    await here.adopt()
    here.turn(1)
    here.turn(1)
    await settled()
    expect([kind.on(0), kind.on(1), server.sent]).toEqual([true, false, kind.stamped ? 2 : 1])
  })
  test('changed back after an answer was lost, it stays so though the app is gone at once', async () => {
    server.held = structuredClone(kind.first)
    const here = start(kind)
    await here.adopt()
    server.lost = 'answer'
    here.turn(0)
    await settled()
    here.turn(0)
    vi.clearAllTimers()
    await start(kind).adopt()
    await settled()
    expect(kind.on(0)).toBe(false)
  })
  test('is sent by who may only read the space where it is their own list, and else stays here', async () => {
    server.held = structuredClone(kind.first)
    server.role = 'read'
    const here = start(kind)
    await here.adopt()
    here.turn(0)
    await settled()
    expect(server.sent).toBe(kind.readers ? 1 : 0)
  })
  test('is sent one request at a time, however often it changes and is heard meanwhile', async () => {
    server.held = structuredClone(kind.first)
    const here = start(kind)
    await here.adopt()
    let answer = (): void => undefined
    server.answering = new Promise((done) => (answer = done))
    for (const at of [0, 1, 2]) {
      here.turn(at)
      await settled()
      void here.adopt()
    }
    await settled()
    expect(server.sent).toBe(1)
    server.answering = null
    answer()
    await settled()
    expect([0, 1, 2].map(kind.on)).toEqual([true, true, true])
    expect(server.sent).toBe(2)
  })
})
test.each(['icons', 'arranged'] as const)(
  'a folder moved to a path longer than one may be is told once, without its %s, and what is changed after it is kept (lxorb/orden-issues#2948)',
  async (part) => {
    const kind = kinds[part]!
    server.held = structuredClone(kind.first)
    const store = part === 'icons' ? new FolderIcons(() => ROOT) : new Arranged(() => ROOT)
    const dress = (at: string) => (store instanceof Arranged ? store.set(at, ['b.md']) : store.set(at, 'rocket'))
    await store.adopt(ROOT, server.held, 'me')
    dress(`${ROOT}/a/${'b'.repeat(160)}`)
    await elapse(2000)
    server.sent = 0
    let lists = 0
    server.listed = () => {
      lists += 1
    }
    store.moved(`${ROOT}/a`, `${ROOT}/${'a'.repeat(160)}`, ROOT)
    await elapse(2000)
    expect([server.sent, lists, map(part)]).toEqual([1, 1, {}])
    dress(`${ROOT}/c`)
    await elapse(2000)
    expect([server.sent, Object.keys(map(part))]).toEqual([2, ['c']])
  },
)
test.each([
  ['the person may not write there', 403, 'remote'],
  ['the space is not there', 404, 'remote'],
  ['the value is wrong for the space that was in this folder before', 400, 'another'],
])('what was refused because %s is asked again with the next listing', async (_, status, remote) => {
  const { store, turn } = kinds.icons!.open()
  server.held = structuredClone(kinds.icons!.first)
  await store.adopt(ROOT, server.held, 'me')
  server.refuses = status
  turn(0)
  await elapse(2000)
  expect(server.sent).toBe(1)
  server.refuses = 0
  server.remote = remote
  await store.adopt(ROOT, server.held, 'me')
  await elapse(2000)
  expect([server.sent, kinds.icons!.on(0)]).toEqual([2, true])
})
test('an order the rows have places for is not sent, however else this device names them', async () => {
  const names = (one: string[]) => ({ '': one, Old: ['z.md', 'a.md'] })
  server.held = { arranged: names(['Q: a.md', 'b.md']) }
  const store = new Arranged(() => ROOT)
  store.placeBy({
    namesIn: () => [],
    folders: () => new Map([['', ['Q_ a.md', 'mine.url', 'b.md']]]),
    arrange: () => null,
  })
  for (let round = 0; round < 3; round++) {
    await store.adopt(ROOT, server.held, 'me')
    store.fromPlaces(ROOT)
    await elapse(2000)
  }
  expect([server.sent, store.of(ROOT)]).toEqual([0, names(['Q_ a.md', 'mine.url', 'b.md'])])
  store.set(`${ROOT}/Old`, ['a.md', 'z.md'])
  await elapse(2000)
  expect([server.sent, (server.held.arranged as Wire).Old]).toEqual([1, ['a.md', 'z.md']])
})
