import { blank } from '@orden/pass/envelope'
import type { Keyring } from '@orden/pass/keyring'
import type { Content, Envelope, Item, Login, Vault } from '@orden/pass/types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import app from '../src'
import { signIn, type TestEnv, testEnv } from './harness'

const FAST = { m: 64, t: 1, p: 1 }
const PASSWORD = 'correct horse battery staple'
const FIRST_ID = '00000000-0000-4000-8000-000000000000'
interface KeyringRow {
  keyring: Keyring
  rev: number
  pending: boolean
}
interface Rows {
  keyringRow: KeyringRow | null
  itemRows: Map<string, { vault: string; id: string; pending: boolean; deleted: boolean }>
  versionRows: { id: string; rev: number; key: string; body: string }[]
  meta: Map<string, unknown>
  write(change: unknown): void
}
interface Device {
  rows: Rows
  held: { vaults: Map<string, { key: Uint8Array<ArrayBuffer> }> } | null
  items: Item[]
  vaults: Vault[]
  world(api: unknown, account: string, email: string): unknown
  setup(password: string, name?: string): Promise<string>
  makeVault(name: string, id?: string): Promise<string>
  removeVault(id: string): Promise<void>
  unlock(password: string): Promise<boolean>
  lock(): void
  create(vault: string, content: Content): Promise<string>
  change(id: string, next: (envelope: Envelope) => Envelope): Promise<void>
  remove(id: string): Promise<void>
  move(id: string, vault: string): Promise<void>
  item(id: string): Item
  history(id: string): Promise<Item[]>
  vaultNamed(name: string): Vault
  pending(): unknown[]
}
type Opened = object
interface Kit {
  TestDevice: new (kdf: typeof FAST) => Device
  PassApi: new (call: unknown, from?: () => string | null) => { putItem(...sent: unknown[]): Promise<unknown> }
  fetchCall(fetcher: (request: Request) => Promise<Response>, base: string, token: string): unknown
  syncOnce(world: unknown): Promise<string>
  adoptedChange(rows: Rows, held: unknown, account: object, opened: unknown, name: string): Promise<unknown>
  accountKeyringOf(rows: Rows): Promise<{ keyring: Keyring; rev: number } | null>
  openWithPassword(keyring: Keyring, password: string): Promise<Opened>
  openWithRecovery(keyring: Keyring, code: string): Promise<Opened>
  changePassword(keyring: Keyring, opened: Opened, password: string, params: typeof FAST): Promise<Keyring>
  newRecovery(keyring: Keyring, opened: Opened): Promise<{ keyring: Keyring; recovery: string }>
  changedKeyring(row: KeyringRow, keyring: Keyring): unknown
  changedVaultRow(box: unknown, given: { name: string }): Promise<unknown>
  supersededOf(rows: Rows): Promise<string[]>
  openVersion(
    key: Uint8Array<ArrayBuffer>,
    vault: string,
    id: string,
    rev: number,
    sealed: string,
    body: string,
  ): Promise<unknown>
}
async function kit(): Promise<Kit> {
  const at = (file: string) => new URL(`../../../${file}`, import.meta.url).href
  const loaded = await Promise.all(
    [
      ...['test-device', 'sync', 'exchange', 'adopt', 'synced', 'vault-made'].map(
        (file) => `apps/desktop/src/lib/pass-sync/src/${file}.ts`,
      ),
      'packages/pass/src/keys.ts',
    ].map((file) => import(/* @vite-ignore */ at(file)) as Promise<object>),
  )
  return Object.assign({}, ...loaded) as Kit
}
let env: TestEnv
let k: Kit
let token: string
let account: string
const EMAIL = 'ada@example.com'
async function begun(): Promise<void> {
  env = testEnv()
  k = await kit()
  token = await signIn(env, EMAIL)
  account = (env.db.prepare('select id from users where email = ?').get(EMAIL) as { id: string }).id
}
beforeEach(begun)
afterEach(() => vi.useRealTimers())
function worker(request: Request): Promise<Response> {
  return Promise.resolve(app.fetch(request, env))
}
function oldServer(request: Request): Promise<Response> {
  if (new URL(request.url).pathname.startsWith('/v2/pass')) {
    return Promise.resolve(new Response('404 Not Found', { status: 404 }))
  }
  return worker(request)
}
function synced(device: Device, fetcher = worker): Promise<string> {
  const api = new k.PassApi(k.fetchCall(fetcher, 'https://orden.so', token))
  return k.syncOnce(device.world(api, account, EMAIL))
}
function login(title: string, more: Partial<Login> = {}): Login {
  return { ...blank('login'), title, ...more }
}
const content = (device: Device, id: string) => device.item(id).content as Login
const written = (one: Envelope, more: Partial<Login>): Envelope => ({
  ...one,
  content: { ...one.content, ...more } as Login,
  modified: Date.now(),
})
const placesOf = (id: string) =>
  env.db
    .prepare('select vault_id from pass_items where id = ? and deleted_at is null')
    .all(id)
    .map((one) => (one as { vault_id: string }).vault_id)
async function keysOf(device: Device, password = PASSWORD): Promise<{ row: KeyringRow; opened: Opened }> {
  const row = device.rows.keyringRow
  if (!row) throw new Error('no keyring')
  return { row, opened: await k.openWithPassword(row.keyring, password) }
}
async function twoDevices(): Promise<{ a: Device; b: Device; id: string }> {
  const a = new k.TestDevice(FAST)
  const personal = await a.setup(PASSWORD)
  const id = await a.create(personal, login('Bank', { username: 'ada', password: 'one' }))
  expect(await synced(a)).toBe('synced')
  const b = new k.TestDevice(FAST)
  expect(await synced(b)).toBe('synced')
  expect(await b.unlock(PASSWORD)).toBe(true)
  expect(await synced(b)).toBe('synced')
  return { a, b, id }
}
describe('Pass on two devices of one account', () => {
  test('sends what the first device holds and opens it on the second with the password', async () => {
    const a = new k.TestDevice(FAST)
    const personal = await a.setup(PASSWORD)
    const id = await a.create(personal, login('Bank', { password: 'hunter2' }))
    expect(await synced(a)).toBe('synced')
    expect(a.pending()).toEqual([])
    expect(a.rows.keyringRow?.pending).toBe(false)
    const b = new k.TestDevice(FAST)
    expect(await synced(b)).toBe('synced')
    expect(b.rows.keyringRow?.keyring.pub).toBe(a.rows.keyringRow?.keyring.pub)
    expect(b.items).toEqual([])
    expect(await b.unlock('wrong')).toBe(false)
    expect(await b.unlock(PASSWORD)).toBe(true)
    expect(b.items).toEqual([])
    expect(await synced(b)).toBe('synced')
    expect(content(b, id)).toMatchObject({ title: 'Bank', password: 'hunter2' })
    expect(b.vaults.map((one) => one.name)).toEqual(['Personal'])
  })
  test('syncs one window at a time', async () => {
    const { a } = await twoDevices()
    await a.create(a.vaultNamed('Personal').id, login('Mail'))
    const asked: string[] = []
    const as = (window: string) => (request: Request) => {
      if (asked.at(-1) !== window) asked.push(window)
      return worker(request)
    }
    expect(await Promise.all([synced(a, as('one')), synced(a, as('two'))])).toEqual(['synced', 'synced'])
    expect(asked).toEqual(['one', 'two'])
  })
  test('meets two edits of different fields in one item', async () => {
    const { a, b, id } = await twoDevices()
    await b.change(id, (one) => ({
      ...one,
      content: { ...one.content, password: 'two' } as Login,
      modified: 100,
    }))
    await a.change(id, (one) => ({
      ...one,
      content: { ...one.content, note: 'from a' },
      modified: 200,
    }))
    expect(await synced(b)).toBe('synced')
    expect(await synced(a)).toBe('synced')
    expect(content(a, id)).toMatchObject({ password: 'two', note: 'from a' })
    expect(a.pending()).toEqual([])
    expect(await synced(b)).toBe('synced')
    expect(content(b, id)).toMatchObject({ password: 'two', note: 'from a' })
  })
  test('sends a merged item in the same exchange although the account has no room for another one', async () => {
    const { a, b, id } = await twoDevices()
    await b.change(id, (one) => ({ ...one, content: { ...one.content, note: 'from b' } }))
    expect(await synced(b)).toBe('synced')
    await a.change(id, (one) => ({ ...one, content: { ...one.content, password: 'two' } as Login }))
    const big = await a.create(a.vaultNamed('Personal').id, login('Big'))
    const full = (request: Request) =>
      request.method === 'PUT' && request.url.endsWith(big)
        ? Promise.resolve(Response.json({ error: 'out of space' }, { status: 507 }))
        : worker(request)
    expect(await synced(a, full)).toBe('unsent')
    expect(a.pending()).toEqual([expect.objectContaining({ id: big })])
    expect(await synced(b)).toBe('synced')
    expect(content(b, id)).toMatchObject({ password: 'two', note: 'from b' })
  })
  test('gives one field to the newer edit and keeps the other as a version', async () => {
    const { a, b, id } = await twoDevices()
    await b.change(id, (one) => ({
      ...one,
      content: { ...one.content, password: 'from b' } as Login,
      modified: 300,
    }))
    await a.change(id, (one) => ({
      ...one,
      content: { ...one.content, password: 'from a' } as Login,
      modified: 200,
    }))
    expect(await synced(b)).toBe('synced')
    expect(await synced(a)).toBe('synced')
    expect(content(a, id).password).toBe('from b')
    expect(a.rows.versionRows.some((one) => one.id === id)).toBe(true)
  })
  test('takes a deletion from the other device', async () => {
    const { a, b, id } = await twoDevices()
    await b.remove(id)
    expect(await synced(b)).toBe('synced')
    expect(await synced(a)).toBe('synced')
    expect(a.items).toEqual([])
    expect([...a.rows.itemRows.values()].every((one) => one.deleted && !one.pending)).toBe(true)
  })
  test('keeps the last copy of an item deleted on the other device for 30 days', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { a, b, id } = await twoDevices()
    await b.remove(id)
    expect(await synced(b)).toBe('synced')
    a.lock()
    expect(await synced(a)).toBe('synced')
    expect(await a.unlock(PASSWORD)).toBe(true)
    expect(await synced(a)).toBe('synced')
    expect(a.items.some((one) => one.id === id)).toBe(false)
    const kept = a.rows.versionRows.filter((one) => one.id === id)
    expect(kept).toHaveLength(1)
    const vault = a.vaultNamed('Personal')
    const box = a.held!.vaults.get(vault.id)!
    const opened = (await k.openVersion(box.key, vault.id, id, kept[0]!.rev, kept[0]!.key, kept[0]!.body)) as {
      envelope: { content: Login }
    }
    expect(opened.envelope.content.password).toBe('one')
    vi.setSystemTime(Date.now() + 31 * 24 * 3600e3)
    await a.create(vault.id, login('Later'))
    expect(await synced(a)).toBe('synced')
    expect(a.rows.versionRows.filter((one) => one.id === id)).toEqual([])
  })
  test('keeps an edit made while the other device deleted the item', async () => {
    const { a, b, id } = await twoDevices()
    await a.change(id, (one) => ({
      ...one,
      content: { ...one.content, note: 'kept' },
      modified: 500,
    }))
    expect(await synced(a)).toBe('synced')
    await b.remove(id)
    expect(await synced(b)).toBe('synced')
    expect(content(b, id).note).toBe('kept')
  })
  test('moves an item into another vault', async () => {
    const { a, b, id } = await twoDevices()
    const work = await a.makeVault('Work')
    await a.move(id, work)
    expect(await synced(a)).toBe('synced')
    expect(a.pending()).toEqual([])
    expect(await synced(b)).toBe('synced')
    expect(b.item(id).vault).toBe(work)
    expect(b.vaultNamed('Work').id).toBe(work)
    expect(b.items).toHaveLength(1)
  })
  test('leaves an item in one place when one device moves it and the other edits it (lxorb/orden-issues#2689)', async () => {
    const { a, b, id } = await twoDevices()
    const home = a.vaultNamed('Personal').id
    const work = await a.makeVault('Work')
    await synced(a)
    await synced(b)
    const moved = async (first: Device, second: Device, to: string, password: string) => {
      await (first === a ? a.move(id, to) : b.change(id, (one) => written(one, { password })))
      await (first === a ? b.change(id, (one) => written(one, { password })) : a.move(id, to))
      expect(await synced(first)).toBe('synced')
      expect(await synced(second)).toBe('synced')
      expect(await synced(first)).toBe('synced')
      expect([a, b].map((one) => one.items)).toMatchObject(Array(2).fill([{ vault: to, content: { password } }]))
      expect(placesOf(id)).toEqual([to])
    }
    await moved(a, b, work, 'after the move')
    await moved(b, a, home, 'before the move')
  })
  test('meets an edit made while the item left its vault, although the exchange broke off (lxorb/orden-issues#2689)', async () => {
    const { a, b, id } = await twoDevices()
    const work = await a.makeVault('Work', FIRST_ID)
    const third = await a.makeVault('Third')
    await synced(a)
    await synced(b)
    await b.move(id, work)
    await synced(b)
    await a.change(id, (one) => written(one, { password: 'two' }))
    let writes = -Infinity
    const api = new k.PassApi(
      k.fetchCall(
        (request) => {
          if (request.url.includes('/changes')) writes = 0
          return worker(request)
        },
        'https://orden.so',
        token,
      ),
    )
    const world = a.world(api, account, EMAIL) as { exclusive(run: unknown): Promise<unknown> }
    const exclusive = (run: unknown) => (++writes === 2 ? Promise.reject(new Error('cut')) : world.exclusive(run))
    await expect(k.syncOnce({ ...world, exclusive })).rejects.toThrow('cut')
    await a.move(id, third)
    expect(await synced(a)).toBe('synced')
    expect(await synced(b)).toBe('synced')
    expect(placesOf(id)).toHaveLength(1)
    expect([a, b].map((one) => content(one, id).password)).toEqual(['two', 'two'])
  })
  function cutSync(
    device: Device,
    at: number,
    then: () => Promise<unknown> = () => Promise.reject(new Error('cut')),
  ): Promise<string> {
    let steps = 0
    const step = async () => {
      if (steps++ === at) await then()
    }
    const fetcher = async (request: Request) => {
      await step()
      const answer = await worker(request)
      await step()
      return answer
    }
    const api = new k.PassApi(k.fetchCall(fetcher, 'https://orden.so', token))
    const world = device.world(api, account, EMAIL) as Record<'exclusive' | 'whole', (run: Run) => Promise<unknown>>
    type Run = (held: unknown) => Promise<unknown>
    const cut = (run: Run) => async (held: unknown) => {
      const done = await run(held)
      await step()
      return done
    }
    const exclusive = (run: Run) => world.exclusive(cut(run))
    const whole = (run: Run) => world.whole(cut(run))
    return k.syncOnce({ ...world, exclusive, whole })
  }
  const before: [string, (b: Device, id: string) => Promise<void>, string, boolean][] = [
    ['nothing', () => Promise.resolve(), 'one', true],
    ['an edit', (b, id) => b.change(id, (one) => written(one, { password: 'two' })), 'two', true],
    ['a deletion', (b, id) => b.remove(id), 'one', false],
  ]
  test.each(before)(
    'ends a move whole wherever the exchange is cut, after %s elsewhere',
    async (_, meanwhile, password, isMoved) => {
      let said = 'cut'
      let at = 0
      for (; said === 'cut'; at++) {
        await begun()
        const { a, b, id } = await twoDevices()
        const home = a.vaultNamed('Personal').id
        const work = await a.makeVault('Work')
        await synced(a)
        await meanwhile(b, id)
        await synced(b)
        await a.move(id, work)
        said = await cutSync(a, at).catch((error: unknown) => (error as Error).message)
        const rows = [home, work].map((vault) => a.rows.itemRows.get(`${vault}\n${id}`))
        const isHalf = isMoved && placesOf(id).includes(work) && rows[0]?.pending !== rows[1]?.pending
        expect(isHalf, String(at)).toBe(false)
        for (const { pending, deleted, vault, ...row } of a.rows.itemRows.values()) {
          const base = a.rows.meta.get(`base:item:${vault}:${row.id}`) as { body: string } | undefined
          if (!pending) expect(base?.body ?? '', String(at)).toBe(deleted ? '' : (row as { body?: string }).body)
        }
        for (const device of [a, b, a]) expect(await synced(device), String(at)).toBe('synced')
        expect([a, b].map((one) => one.pending())).toEqual([[], []])
        const shown = (one: Device) => one.items.map((item) => [item.vault, (item.content as Login).password])
        expect([a, b].map(shown), String(at)).toEqual(Array(2).fill([[work, password]]))
      }
      expect(at).toBeGreaterThan(8)
    },
  )
  const titles = (one: Device) => one.items.map((item) => item.content.title).sort()
  interface Locks {
    request(name: string, ...asked: unknown[]): Promise<unknown>
  }
  async function apart(run: () => Promise<unknown>): Promise<void> {
    const { locks } = Reflect.get(globalThis, 'navigator') as { locks: Locks }
    const request = locks.request.bind(locks)
    const ofItsOwn = vi.spyOn(locks, 'request')
    ofItsOwn.mockImplementation((name, ...asked) => request(`b/${name}`, ...asked))
    await run().finally(() => ofItsOwn.mockRestore())
  }
  interface Two {
    b: Device
    work: string
    home: string
    bank: string
    safe: string
  }
  const BANK = 'Bank one'
  const elsewhere: [string, (two: Two) => Promise<unknown>, seen: string[], unseen: string[]][] = [
    ['nothing', () => Promise.resolve(), [BANK], [BANK]],
    [
      'an edit',
      ({ b, safe }) => b.change(safe, (one) => written(one, { password: 'two' })),
      [BANK],
      [BANK, 'Safe two'],
    ],
    ['a new item', ({ b, work }) => b.create(work, login('New', { password: 'two' })), [BANK], [BANK, 'New two']],
    ['an item moved in', ({ b, bank, work }) => b.move(bank, work), [], [BANK]],
    ['an item moved out', ({ b, safe, home }) => b.move(safe, home), [BANK, 'Safe one'], [BANK, 'Safe one']],
    ['a deletion', ({ b, safe }) => b.remove(safe), [BANK], [BANK]],
    ['the same deletion', ({ b, work }) => b.removeVault(work), [BANK], [BANK]],
  ]
  test.each(elsewhere)(
    'deletes with a vault what the device had seen and keeps the rest, wherever the exchange is cut, after %s elsewhere (lxorb/orden-issues#3098)',
    async (_, act, seen, unseen) => {
      const { a, b } = await twoDevices()
      const home = a.vaultNamed('Personal').id
      for (const when of ['taken', 'not taken', 'during'] as const) {
        let isReached = true
        let at = 0
        for (; isReached; at++) {
          for (const { id } of a.items) await a.remove(id)
          const bank = await a.create(home, login('Bank', { password: 'one' }))
          const work = await a.makeVault('Work')
          await a.create(work, login('Door', { password: 'one' }))
          const safe = await a.create(work, login('Safe', { password: 'one' }))
          await synced(a)
          await synced(b)
          const acts = async () => {
            await act({ b, work, home, bank, safe })
            await synced(b)
          }
          if (when !== 'during') await acts()
          if (when === 'taken') await synced(a)
          if (a.vaults.some((one) => one.id === work)) await a.removeVault(work)
          isReached = false
          const cut = async () => {
            isReached = true
            if (when !== 'during') throw new Error('cut')
            await apart(acts)
          }
          await cutSync(a, at, cut).catch((error: unknown) => expect((error as Error).message).toBe('cut'))
          for (const device of [a, b, a, b]) expect(await synced(device), `${when} ${String(at)}`).toBe('synced')
          const shown = (one: Device) =>
            one.items.map((item) => `${item.content.title} ${(item.content as Login).password}`).sort()
          const isUntouched = when === 'during' && !isReached
          const kept = isUntouched ? [BANK] : when === 'taken' ? seen : unseen
          expect([a, b].map(shown), `${when} ${String(at)}`).toEqual([kept, kept])
          expect([a, b].map((one) => one.pending())).toEqual([[], []])
        }
        expect(at).toBeGreaterThan(4)
      }
    },
  )
  test('deletes with a vault what the device itself wrote there, wherever that exchange was cut (lxorb/orden-issues#3098)', async () => {
    const { a, b } = await twoDevices()
    for (const isKnown of [true, false]) {
      let said = 'cut'
      for (let at = 0; said === 'cut'; at++) {
        const work = await a.makeVault('Work')
        const safe = await a.create(work, login('Safe', { password: 'one' }))
        if (isKnown) await synced(a)
        await a.change(safe, (one) => written(one, { password: 'two' }))
        await a.create(work, login('New', { password: 'two' }))
        said = await cutSync(a, at).catch((error: unknown) => (error as Error).message)
        await synced(b)
        const isThere = b.vaults.some((one) => one.id === work)
        if (isThere) await b.create(work, login('Late'))
        await synced(b)
        await a.removeVault(work)
        for (const device of [a, b, a, b]) expect(await synced(device), String(at)).toBe('synced')
        const all = isThere ? ['Bank', 'Late'] : ['Bank']
        expect([a, b].map(titles), String(at)).toEqual([all, all])
        if (isThere) await a.removeVault(work)
        for (const device of [a, b]) expect(await synced(device), String(at)).toBe('synced')
        expect([a, b].map((one) => one.vaults.length)).toEqual([1, 1])
      }
    }
  })
  test('brings a vault back as the account has it, whenever it was deleted in an exchange (lxorb/orden-issues#3098)', async () => {
    const { a, b } = await twoDevices()
    let isReached = true
    for (let at = 0; isReached; at++) {
      const work = await a.makeVault('Work')
      await a.create(work, login('Door'))
      await synced(a)
      await synced(b)
      isReached = false
      let asked = 0
      await synced(a, async (request) => {
        if (asked++ === at) {
          isReached = true
          b.rows.write({ vaults: [await k.changedVaultRow(b.held?.vaults.get(work), { name: 'Renamed' })] })
          await b.create(work, login('New'))
          await apart(() => synced(b))
          await a.removeVault(work)
        }
        return await worker(request)
      })
      for (const device of [a, b, a, b]) expect(await synced(device), String(at)).toBe('synced')
      expect(titles(b), String(at)).toEqual(titles(a))
      expect(b.vaults.map((one) => one.name).sort(), String(at)).toEqual(a.vaults.map((one) => one.name).sort())
      expect(titles(a).includes('New'), String(at)).toBe(isReached)
      expect(titles(a).includes('Door'), String(at)).toBe(!isReached)
      await a.removeVault(work)
    }
  })
  test('deletes a vault with an item it cannot open (lxorb/orden-issues#3098)', async () => {
    const { a } = await twoDevices()
    const work = await a.makeVault('Work')
    await synced(a)
    const unreadable = { rev: 0, key: 'AAAA', body: 'AAAA', keyVersion: 1 }
    await new k.PassApi(k.fetchCall(worker, 'https://orden.so', token)).putItem(work, FIRST_ID, unreadable)
    await synced(a)
    expect(placesOf(FIRST_ID)).toEqual([work])
    await a.removeVault(work)
    expect(await synced(a)).toBe('synced')
    expect(placesOf(FIRST_ID)).toEqual([])
    expect(a.vaults).toHaveLength(1)
  })
  test('keeps no words of a vault that went away while Pass was locked', async () => {
    const { a, b } = await twoDevices()
    const work = await a.makeVault('Work')
    const id = await a.create(work, login('Door', { password: 'one' }))
    await synced(a)
    await synced(b)
    b.lock()
    await a.change(id, (one) => written(one, { password: 'two' }))
    await synced(a)
    await synced(b)
    expect(b.rows.meta.get('replaced')).toHaveLength(1)
    await a.removeVault(work)
    await synced(a)
    await synced(b)
    expect(b.rows.meta.get('replaced')).toEqual([])
  })
  test('an item takes its earlier words along to another vault, on every device (lxorb/orden-issues#3281)', async () => {
    const { a, b, id } = await twoDevices()
    const said = async (one: Device) => (await one.history(id)).map((it) => (it.content as Login).password)
    const [first, second] = [await a.makeVault('First'), await a.makeVault('Second')]
    await a.move(id, first)
    await a.change(id, (one) => written(one, { password: 'two' }))
    await synced(a)
    await synced(b)
    expect(await said(b)).toEqual(['one'])
    await a.change(id, (one) => written(one, { password: 'three' }))
    await a.move(id, second)
    await a.removeVault(first)
    await synced(a)
    await synced(b)
    for (const one of [a, b]) expect(await said(one)).toEqual(['two', 'one'])
    b.lock()
    await a.change(id, (one) => written(one, { password: 'four' }))
    await a.move(id, a.vaultNamed('Personal').id)
    await a.removeVault(second)
    await synced(a)
    await synced(b)
    expect(await b.unlock(PASSWORD)).toBe(true)
    await synced(b)
    for (const one of [a, b]) expect(await said(one)).toEqual(['three', 'two', 'one'])
    await a.remove(id)
    await synced(a)
    await synced(b)
    expect(a.rows.versionRows.filter((one) => one.id === id)).toEqual([])
    expect(b.rows.versionRows.filter((one) => one.id === id)).toHaveLength(4)
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31 * 24 * 3600e3 })
    await synced(b)
    expect(b.rows.versionRows.filter((one) => one.id === id)).toEqual([])
  })
  test('keeps what a deleted item said last, and what this device last showed, though all of it came while locked (lxorb/orden-issues#3295)', async () => {
    const { a, b, id } = await twoDevices()
    const work = await a.makeVault('Work')
    await synced(a)
    await synced(b)
    b.lock()
    for (const password of ['two', 'three', 'four', 'five', 'six']) {
      await a.change(id, (one) => written(one, { password }))
      if (password === 'three') await a.move(id, work)
      await synced(a)
      await synced(b)
    }
    await a.remove(id)
    await synced(a)
    await synced(b)
    expect(await b.unlock(PASSWORD)).toBe(true)
    const said = (await b.history(id)).map((one) => (one.content as Login).password)
    expect([said[0], said.at(-1)]).toEqual(['six', 'one'])
  })
  async function twoPlaces(): Promise<{ a: Device; b: Device; id: string }> {
    const { a, b, id } = await twoDevices()
    const work = await a.makeVault('Work')
    await b.change(id, (one) => written(one, { password: 'hidden' }))
    const { key, body } = b.pending()[0] as { key: string; body: string }
    await a.move(id, work)
    await synced(a)
    const sent = { rev: 2, key, body, keyVersion: 1 }
    await new k.PassApi(k.fetchCall(worker, 'https://orden.so', token)).putItem(a.vaultNamed('Personal').id, id, sent)
    expect(placesOf(id)).toHaveLength(2)
    expect(await synced(a)).toBe('synced')
    expect(await synced(b)).toBe('synced')
    return { a, b, id }
  }
  test('makes one of an item the account has in two vaults, with the last edit (lxorb/orden-issues#2689)', async () => {
    const { a, b, id } = await twoPlaces()
    expect(placesOf(id)).toEqual([a.item(id).vault])
    expect([a, b].map((one) => content(one, id).password)).toEqual(['hidden', 'hidden'])
  })
  test('takes what arrived while locked when it next opens, and keeps what it replaced', async () => {
    const { a, b, id } = await twoDevices()
    b.lock()
    for (const password of ['two', 'three']) {
      await a.change(id, (one) => ({ ...one, content: { ...one.content, password } as Login }))
      expect(await synced(a)).toBe('synced')
      expect(await synced(b)).toBe('synced')
    }
    expect(await b.unlock(PASSWORD)).toBe(true)
    expect(content(b, id).password).toBe('three')
    expect((await b.history(id)).map((one) => (one.content as Login).password)).toEqual(['two', 'one'])
  })
  test('sends what an open window does to items a locked window took the changes of', async () => {
    const { a, b: open, id: back } = await twoDevices()
    const saying = (password: string) => (one: Envelope) => ({
      ...one,
      content: { ...one.content, password } as Login,
      modified: Date.now(),
    })
    const work = await a.makeVault('Work')
    const personal = a.vaultNamed('Personal').id
    const gone = await a.create(personal, login('Gone', { password: 'one' }))
    const moved = await a.create(personal, login('Moved', { password: 'one' }))
    expect(await synced(a)).toBe('synced')
    expect(await synced(open)).toBe('synced')
    for (const id of [back, gone, moved]) await a.change(id, saying('two'))
    expect(await synced(a)).toBe('synced')
    expect(await synced(Object.assign(new k.TestDevice(FAST), { rows: open.rows }))).toBe('synced')
    await open.change(back, saying('one'))
    await open.remove(gone)
    await open.move(moved, work)
    expect(await synced(open)).toBe('synced')
    expect(await synced(a)).toBe('synced')
    for (const device of [a, open]) {
      expect(device.items.map((one) => one.id).sort()).toEqual([back, moved].sort())
      expect(content(device, back).password).toBe('one')
      expect(device.item(moved).vault).toBe(work)
    }
    const kept = open.rows.versionRows.filter((one) => one.id === back)
    expect(kept.map((one) => one.rev).sort()).toEqual([1, 2])
  })
  test('sends and takes nothing from an account without Pass, and loses nothing', async () => {
    const a = new k.TestDevice(FAST)
    const personal = await a.setup(PASSWORD)
    await a.create(personal, login('Bank'))
    expect(await synced(a, oldServer)).toBe('old-server')
    expect(a.pending()).toHaveLength(1)
    expect(a.rows.keyringRow?.pending).toBe(true)
    expect(a.items).toHaveLength(1)
    expect(await synced(a)).toBe('synced')
    expect(a.pending()).toEqual([])
  })
  test('asks before it meets a Pass made on this device with the account’s, then folds it in', async () => {
    const { a } = await twoDevices()
    const c = new k.TestDevice(FAST)
    const own = await c.setup('another password')
    const mine = await c.create(own, login('Mail', { password: 'local' }))
    expect(await synced(c)).toBe('conflict')
    expect(c.pending()).toHaveLength(1)
    const theirs = await k.accountKeyringOf(c.rows)
    if (!theirs) throw new Error('the account keyring was not kept')
    const opened = await k.openWithPassword(theirs.keyring, PASSWORD)
    c.rows.write(await k.adoptedChange(c.rows, c.held, theirs, opened, 'From this device'))
    c.lock()
    expect(await c.unlock(PASSWORD)).toBe(true)
    expect(await synced(c)).toBe('synced')
    expect(c.vaults.map((one) => one.name).sort()).toEqual(['From this device', 'Personal'])
    expect(c.items.map((one) => one.content.title).sort()).toEqual(['Bank', 'Mail'])
    expect(await synced(a)).toBe('synced')
    expect(content(a, mine)).toMatchObject({ title: 'Mail', password: 'local' })
    expect(a.item(mine).vault).toBe(a.vaultNamed('From this device').id)
  })
  test('keeps a password and a recovery key changed apart, and tells who lost the same change', async () => {
    const { a, b } = await twoDevices()
    const changed = async (device: Device, password: string, old?: string) => {
      const { opened, row } = await keysOf(device, old)
      device.rows.write(k.changedKeyring(row, await k.changePassword(row.keyring, opened, password, FAST)))
    }
    await changed(a, 'from a')
    const { opened, row } = await keysOf(b)
    const made = await k.newRecovery(row.keyring, opened)
    b.rows.write(k.changedKeyring(row, made.keyring))
    expect(await synced(a)).toBe('synced')
    expect(await synced(b)).toBe('synced')
    expect(await synced(a)).toBe('synced')
    for (const device of [a, b]) {
      const { keyring } = (await keysOf(device, 'from a')).row
      await k.openWithRecovery(keyring, made.recovery)
      expect(await k.supersededOf(device.rows)).toEqual([])
    }
    await changed(b, 'older from b', 'from a')
    await changed(a, 'newer from a', 'from a')
    expect(await synced(a)).toBe('synced')
    expect(await synced(b)).toBe('synced')
    expect(await k.supersededOf(b.rows)).toEqual(['password'])
    expect(await b.unlock('newer from a')).toBe(true)
  })
  test('does not hand one account’s Pass to another', async () => {
    const { a } = await twoDevices()
    const other = await signIn(env, 'bob@example.com')
    const api = new k.PassApi(k.fetchCall(worker, 'https://orden.so', other))
    expect(await k.syncOnce(a.world(api, 'someone-else', 'bob@example.com'))).toBe('other-account')
  })
})
