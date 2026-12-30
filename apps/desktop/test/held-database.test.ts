import 'fake-indexeddb/auto'
import { afterEach, expect, test, vi } from 'vitest'
import { pieces } from '../src/lib/dictation/src/recorder/pieces'
import { dump, unpack } from '../src/lib/handoff/src/api'
import { oweTogether } from '../src/lib/held-database/src/api'
import { changeMeta, inPassTurn, spendPinTry, writeDevice, writeFileParts } from '../src/lib/pass-sync/src/local'
import { keysLeft, writeSession } from '../src/lib/session/src/written'
import { padDisk } from '../src/lib/scratchpad/src/disk'
import { openTodoDisk } from '../src/lib/tasks-model/src/disk'
import { forgetOthers, keepSource } from '../src/lib/theme-looks/src/wallpaper/kept'
import { openTimeDisk } from '../src/lib/time/src/disk'
import { carryDatabase } from '../src/lib/web-backend/src/web/carry-database'
import { scans } from '../src/lib/web-backend/src/web/scans'
import { dropSeen, type Held, lookAt, meta, rowsAt, snapshots } from '../src/lib/web-backend/src/web/store'
import { memoryStorage } from './storage'

vi.stubGlobal('localStorage', memoryStorage())
const WRITES = ['add', 'put', 'delete', 'clear'] as const
const WAYS = ['is refused', 'is taken back'] as const
afterEach(() => vi.restoreAllMocks())
function refusing(database: string, kth: number, way: (typeof WAYS)[number]): () => number {
  let count = 0
  for (const name of WRITES) {
    const real = Reflect.get(IDBObjectStore.prototype, name) as (...said: unknown[]) => IDBRequest
    const write = function (this: IDBObjectStore, ...said: unknown[]): IDBRequest {
      const { transaction } = this
      if (transaction.db.name !== database || ++count !== kth) return real.apply(this, said)
      if (way === 'is refused') throw new DOMException('no room', 'QuotaExceededError')
      const request = real.apply(this, said)
      request.addEventListener('success', () => transaction.abort())
      return request
    }
    vi.spyOn(IDBObjectStore.prototype, name).mockImplementation(write as never)
  }
  return () => count
}
const rows = rowsAt('/')
const put = async (path: string, held: Held) => rows.swap(path, (await rows.at(path)) ?? null, held, true)
const beside = ['.pdf']
const binned = { id: 'bin', kind: 'note', name: 'a.md', trashedAt: 1 }
const note = { path: '/s/a.md', headings: [] } as never
const span = (id: string, at = 1) => ({ kind: 'span', id, value: { start: at }, seq: 1, own: null, at })
const todo = (id: string, title: string) => ({ id, fields: { title }, stamps: { title: '1' }, dirty: [] }) as never
const piece = (at: number) => ({
  ...{ id: 'one', at, account: null, into: 'note', space: null, started: 1, written: 1, type: 'audio/webm' },
  bytes: new ArrayBuffer(1),
})
const item = { vault: 'v', id: 'i', rev: 1, key: 'k', body: 'b', keyVersion: 1, at: 1, pending: true, deleted: false }
const part = (at: number) => ({ item: 'i', file: 'f', part: at, parts: 2, bytes: new Uint8Array(1) })
const words = (share: string) => ({ kind: 'note', name: share, path: null, dirty: true, doc: share, share })
const seal = { way: 'pin', salt: null, sealed: 'x', tries: 0 } as const
const kdf = { m: 65536, t: 3, p: 1 }
const handed = async (name: string, to = name) => {
  const one = await dump(name)
  if (!one) throw new Error(`${name} is not here`)
  return { ...one, name: to }
}
const USERS: [string, string, () => Promise<unknown>, () => Promise<unknown>][] = [
  ['a note written over', 'orden', () => put('/s/a.md', { content: 'old' }), () => put('/s/a.md', { content: 'new' })],
  [
    'a note moved with what stands beside it',
    'orden',
    async () => {
      await put('/s/a.md', { content: 'a' })
      await put('/s/a.md.pdf', { data: 'YQ==' })
    },
    () => rows.move('/s/a.md', '/t/b.md', beside),
  ],
  ['a folder copied', 'orden', () => put('/t/c.md', { content: 'c' }), () => rows.copy('/t', '/u', [])],
  [
    'a folder removed',
    'orden',
    () => rows.mkdir('/u'),
    async () => {
      const seen = (await rows.stats('/u')).map((one) => [one.path.slice('/u/'.length), one.modified])
      await rows.remove('/u', Object.fromEntries(seen))
    },
  ],
  ['a note deleted', 'orden', () => put('/s/a.md', { content: 'a' }), () => rows.trash.take('/s/a.md', binned, [])],
  [
    'a note brought back',
    'orden',
    () => Promise.resolve(),
    () => rows.trash.restore('bin', () => ({ path: '/s/a.md', clear: [] })),
  ],
  [
    'a space let go',
    'orden',
    () => rows.trash.take('/s/a.md', binned, []),
    async () => dropSeen('/s', await lookAt('/s'), 'a'),
  ],
  ['a scratchpad', 'orden-pad', () => padDisk().keep({ a: 1 }), () => padDisk().keep({ a: 2, b: 3 })],
  [
    'two keys of the app',
    'orden',
    () => meta.put('two', '2'),
    () => meta.change('one', () => '1', { two: null, three: '3' }),
  ],
  [
    'an older version past the most',
    'orden',
    () => snapshots.add({ notePath: '/s/a.md', content: 'a', taken_at: 1, size: 1 }, 1),
    () => snapshots.add({ notePath: '/s/a.md', content: 'b', taken_at: 2, size: 1 }, 1),
  ],
  [
    'what was read of the notes',
    'orden-scans',
    () => scans.keep([{ path: '/s/a.md', turn: '1', note }]),
    () => scans.keep(['/s/a.md', '/s/b.md'].map((path) => ({ path, turn: '2', note }))),
  ],
  [
    'time records with the place reached',
    'orden-time',
    async () => (await openTimeDisk(null)).put([span('a')], (_, row) => row, { since: 0, cursor: 1 }),
    async () => (await openTimeDisk(null)).put([span('a', 2), span('b')], (_, row) => row, { since: 1, cursor: 2 }),
  ],
  [
    'time records let go',
    'orden-time',
    async () => (await openTimeDisk(null)).keepMinutes([{ at: 1 } as never], 0),
    async () => (await openTimeDisk(null)).drop([span('a', 2), span('b')], 5),
  ],
  [
    'todos with the place reached',
    'orden-todos',
    async () => (await openTodoDisk(null)).put([todo('a', 'old')], (_, one) => one as never, 1),
    async () => (await openTodoDisk(null)).put([todo('b', 'new'), todo('c', 'new')], (_, one) => one as never, 2),
  ],
  ['pieces of a recording', 'orden-recordings', () => pieces.put([piece(1)]), () => pieces.put([piece(2), piece(3)])],
  [
    'what is owed',
    'orden-owed',
    () => oweTogether([{ by: ['k', 'w', 'a'], next: () => 1 }]),
    () => oweTogether(['a', 'b'].map((key) => ({ by: ['k', 'w', key], next: () => 2 }))),
  ],
  [
    'a change of Pass',
    'orden-pass',
    () => writeDevice({ seal, kdf }),
    () =>
      inPassTurn(async (keep) => {
        await keep({ device: null, items: [item], versions: [{ ...item }], files: [part(0)], meta: [['m', 1]] })
        return {}
      }),
  ],
  ['the parts of a file in Pass', 'orden-pass', () => Promise.resolve(), () => writeFileParts([part(0), part(1)])],
  ['what Pass keeps beside', 'orden-pass', () => Promise.resolve(), () => changeMeta('m', () => 2)],
  [
    'a try at the PIN',
    'orden-pass',
    () => writeDevice({ seal, kdf }),
    async () => (await spendPinTry())?.seal.tries === 1,
  ],
  [
    'pictures no longer named',
    'orden-wallpaper',
    async () => {
      for (const key of ['a', 'b', 'c']) await keepSource(new Blob(['a']), key)
    },
    async () => {
      await forgetOthers(['a'])
      return false
    },
  ],
  [
    'unwritten words',
    'orden-unwritten',
    async () => {
      await writeSession('orden:workspace', { tabs: [words('a'), words('b')] })
      await keysLeft(0)
    },
    async () => {
      await writeSession('orden:workspace', { tabs: [words('a'), words('c'), words('d')] })
      await keysLeft(0)
      return false
    },
  ],
  [
    'a space brought from another address',
    'orden',
    () => put('/s/z.md', { content: 'z' }),
    async () => {
      const { stores, ...one } = await handed('orden')
      const all = stores.map((store) =>
        store.name === 'files' ? { ...store, keys: ['/n.md'], values: [{ path: '/n.md', modified: 1 }] } : store,
      )
      await unpack({ kind: 'orden-handoff', databases: [{ ...one, stores: all }], local: [] })
    },
  ],
  [
    'a database under its former name',
    'orden-later',
    async () => {
      await unpack({ kind: 'orden-handoff', databases: [await handed('orden', 'orden-former')], local: [] })
      const { stores, ...later } = await handed('orden', 'orden-later')
      const empty = stores.map((store) => ({ ...store, keys: [], values: [] }))
      await unpack({ kind: 'orden-handoff', databases: [{ ...later, stores: empty }], local: [] })
    },
    () => carryDatabase('orden-former', 'orden-later'),
  ],
]
async function refusedAtEach(name: string, change: () => Promise<unknown>): Promise<number> {
  const was = await dump(name)
  for (let kth = 1; ; kth++) {
    for (const way of WAYS) {
      const writes = refusing(name, kth, way)
      const said = await change().catch(() => false)
      vi.restoreAllMocks()
      if (writes() < kth) return kth - 1
      expect(said, `write ${kth} ${way}, and the change says it landed`).toBe(false)
      expect(await dump(name), `write ${kth} ${way}`).toEqual(was)
    }
  }
}
test.each(USERS)(
  '%s: a write that fails takes the whole change back, whichever it is',
  async (_, name, before, change) => {
    await before()
    const was = await dump(name)
    expect(await refusedAtEach(name, change)).toBeGreaterThan(0)
    expect(await dump(name)).not.toEqual(was)
  },
)
