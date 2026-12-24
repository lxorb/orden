import { blank } from '@orden/pass/envelope'
import type { Attachment, Envelope, Item, Note } from '@orden/pass/types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import app from '../src'
import { sweepLeftovers } from '../src/sync-server-engine/src/leftovers'
import { signIn, type TestEnv, testEnv } from './harness'

const FAST = { m: 64, t: 1, p: 1 }
const PASSWORD = 'correct horse battery staple'
const EMAIL = 'ada@example.com'
const BASE = 'https://orden.so'
interface Part {
  item: string
  file: string
  part: number
  parts: number
  bytes: Uint8Array<ArrayBuffer>
}
interface Rows {
  read(key: string): Promise<unknown>
  write(change: object): void
}
interface Device {
  rows: Rows
  items: Item[]
  held: { items: Map<string, { key: Uint8Array<ArrayBuffer> }> } | null
  world(api: unknown, account: string, email: string): Record<string, unknown>
  setup(password: string, name?: string): Promise<string>
  makeVault(name: string): Promise<string>
  unlock(password: string): Promise<boolean>
  lock(): void
  create(vault: string, content: Note): Promise<string>
  change(id: string, next: (envelope: Envelope) => Envelope): Promise<void>
  remove(id: string): Promise<void>
  move(id: string, vault: string): Promise<void>
  removeVault(id: string): Promise<void>
  item(id: string): Item
  pending(): { key: string; body: string }[]
}
interface FileApi {
  get(vault: string, item: string, file: string, part: number): Promise<Uint8Array<ArrayBuffer>>
}
interface Asker {
  ask<T>(question: (token: string) => Promise<T>): Promise<T>
}
interface Kit {
  TestDevice: new (kdf: typeof FAST) => Device
  PassApi: new (call: unknown) => { putItem(vault: string, id: string, sent: object): Promise<unknown> }
  fetchCall(fetcher: (request: Request) => Promise<Response>, base: string, token: string): unknown
  syncOnce(world: unknown): Promise<string>
  fileApi(base: string, me: Asker, fetcher: (input: string, init: RequestInit) => Promise<Response>): FileApi
  queuedUpload(rows: Rows, item: string, file: string, parts: number): Promise<unknown>
  forgottenAttachment(rows: Rows, vault: string, item: string, file: string): Promise<object>
  waitingFiles(rows: Rows): Promise<unknown[]>
  sealFile(
    key: Uint8Array<ArrayBuffer>,
    item: string,
    file: string,
    bytes: Uint8Array,
  ): Promise<{ key: string; parts: Uint8Array<ArrayBuffer>[] }>
  openFile(
    key: Uint8Array<ArrayBuffer>,
    item: string,
    file: string,
    sealed: string,
    parts: Uint8Array[],
    size: number,
  ): Promise<Uint8Array<ArrayBuffer>>
  FILE_PART: number
}
async function kit(): Promise<Kit> {
  const at = (file: string) => new URL(`../../../${file}`, import.meta.url).href
  const loaded = await Promise.all(
    [
      ...['test-device', 'sync', 'exchange', 'file-api', 'file-queue'].map(
        (file) => `apps/desktop/src/lib/pass-sync/src/${file}.ts`,
      ),
      'packages/pass/src/files.ts',
      'packages/pass/src/file-sizes.ts',
    ].map((file) => import(/* @vite-ignore */ at(file)) as Promise<object>),
  )
  return Object.assign({}, ...loaded) as Kit
}
let env: TestEnv
let k: Kit
let token: string
let account: string
beforeEach(async () => {
  env = testEnv()
  k = await kit()
  token = await signIn(env, EMAIL)
  account = (env.db.prepare('select id from users where email = ?').get(EMAIL) as { id: string }).id
})
afterEach(() => env.close())
function worker(request: Request): Promise<Response> {
  return Promise.resolve(app.fetch(request, env))
}
function withLength(init: RequestInit): RequestInit {
  if (!(init.body instanceof Uint8Array)) return init
  const headers = new Headers(init.headers)
  headers.set('content-length', String(init.body.byteLength))
  return { ...init, headers }
}
const me: Asker = { ask: (question) => question(token) }
const fetched = (input: string, init: RequestInit) => worker(new Request(input, withLength(init)))
class Kept {
  readonly parts: Part[] = []
  of(item: string, file: string): Promise<Part[]> {
    return Promise.resolve(this.parts.filter((one) => one.item === item && one.file === file))
  }
}
function synced(device: Device, kept: Kept): Promise<string> {
  const api = new k.PassApi(k.fetchCall(worker, BASE, token))
  const world = {
    ...device.world(api, account, EMAIL),
    files: () =>
      Promise.resolve({
        api: k.fileApi(BASE, me, fetched),
        parts: (item: string, file: string) => kept.of(item, file),
      }),
  }
  return k.syncOnce(world)
}
async function attached(device: Device, kept: Kept, id: string, bytes: Uint8Array): Promise<Attachment> {
  const key = device.held?.items.get(id)?.key
  if (!key) throw new Error('no item key')
  const file = crypto.randomUUID()
  const sealed = await k.sealFile(key, id, file, bytes)
  const parts = sealed.parts.length
  kept.parts.push(...sealed.parts.map((one, part) => ({ item: id, file, part, parts, bytes: one })))
  device.rows.write({ meta: [await k.queuedUpload(device.rows, id, file, parts)] })
  const attachment = {
    id: file,
    name: 'scan.pdf',
    type: 'application/pdf',
    size: bytes.length,
    key: sealed.key,
  }
  await device.change(id, (one) => ({ ...one, attachments: [...one.attachments, attachment] }))
  return attachment
}
async function downloaded(device: Device, id: string, attachment: Attachment): Promise<Uint8Array> {
  const item = device.item(id)
  const key = device.held?.items.get(id)?.key
  if (!key) throw new Error('no item key')
  const api = k.fileApi(BASE, me, fetched)
  const count = Math.max(1, Math.ceil(attachment.size / k.FILE_PART))
  const parts: Uint8Array[] = []
  for (let part = 0; part < count; part++) {
    parts.push(await api.get(item.vault, id, attachment.id, part))
  }
  return await k.openFile(key, id, attachment.id, attachment.key, parts, attachment.size)
}
async function another(): Promise<Device> {
  const device = new k.TestDevice(FAST)
  await synced(device, new Kept())
  expect(await device.unlock(PASSWORD)).toBe(true)
  await synced(device, new Kept())
  return device
}
const objects = () => env.keys().filter((key) => key.startsWith('pass/files/'))
describe('a file attached on one device', () => {
  test('reaches the account in its parts and opens on the other device', async () => {
    const a = new k.TestDevice(FAST)
    const keptA = new Kept()
    const personal = await a.setup(PASSWORD)
    const id = await a.create(personal, { ...blank('note'), title: 'Passport' })
    const bytes = new Uint8Array(k.FILE_PART + 100).fill(42)
    const attachment = await attached(a, keptA, id, bytes)
    expect(await synced(a, keptA)).toBe('synced')
    expect(await k.waitingFiles(a.rows)).toEqual([])
    expect(objects()).toHaveLength(2)
    const b = new k.TestDevice(FAST)
    expect(await synced(b, new Kept())).toBe('synced')
    expect(await b.unlock(PASSWORD)).toBe(true)
    expect(await synced(b, new Kept())).toBe('synced')
    expect(b.item(id).attachments).toEqual([attachment])
    const opened = await downloaded(b, id, attachment)
    expect(opened.length).toBe(bytes.length)
    expect(opened.every((one) => one === 42)).toBe(true)
  })
  test('goes in the same exchange as the new item it belongs to', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const personal = await a.setup(PASSWORD)
    const id = await a.create(personal, { ...blank('note'), title: 'Deed' })
    await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    expect(await synced(a, kept)).toBe('synced')
    expect(objects()).toHaveLength(1)
  })
  test('is deleted on the account when it is taken off the item', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const personal = await a.setup(PASSWORD)
    const id = await a.create(personal, { ...blank('note'), title: 'Deed' })
    const attachment = await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    await synced(a, kept)
    a.rows.write(await k.forgottenAttachment(a.rows, personal, id, attachment.id))
    await a.change(id, (one) => ({ ...one, attachments: [] }))
    expect(await synced(a, kept)).toBe('synced')
    await sweepLeftovers(env)
    expect(objects()).toEqual([])
    expect(await k.waitingFiles(a.rows)).toEqual([])
  })
  test('that the account does not take is never called synced', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const id = await a.create(await a.setup(PASSWORD), { ...blank('note'), title: 'Deed' })
    const attachment = await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    kept.parts.length = 0
    expect(await synced(a, kept)).toBe('unsent')
    expect(await synced(a, kept)).toBe('unsent')
    expect(await k.waitingFiles(a.rows)).toMatchObject([{ file: attachment.id, refused: 'not a file' }])
  })
  test('waits until the account took the item it belongs to', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const id = await a.create(await a.setup(PASSWORD), { ...blank('note'), title: 'Deed' })
    expect(await synced(a, kept)).toBe('synced')
    const file = await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    const real = app.fetch
    const refused = vi.spyOn(app, 'fetch').mockImplementation((request, ...rest) => {
      const isItem = request.method === 'PUT' && request.url.includes('/items/')
      return isItem ? Response.json({ error: 'the vault has a newer key' }, { status: 409 }) : real(request, ...rest)
    })
    expect(await synced(a, kept)).toBe('unsent')
    expect(objects()).toEqual([])
    expect(await k.waitingFiles(a.rows)).toMatchObject([{ file: file.id }])
    refused.mockRestore()
    expect(await synced(a, kept)).toBe('synced')
    expect(objects()).toHaveLength(1)
  })
  test('goes along with an item moved out of a vault that is deleted right after', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const old = await a.setup(PASSWORD)
    const home = await a.makeVault('Home')
    const id = await a.create(old, { ...blank('note'), title: 'Deed' })
    const file = await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    expect(await synced(a, kept)).toBe('synced')
    await a.move(id, home)
    await a.removeVault(old)
    expect(await synced(a, kept)).toBe('synced')
    expect(a.item(id)).toMatchObject({ vault: home, attachments: [{ id: file.id }] })
    expect(await downloaded(a, id, a.item(id).attachments[0]!)).toEqual(new Uint8Array([1, 2, 3]))
  })
  test('is sent again with an item moved out of a vault that another device deleted before', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const old = await a.setup(PASSWORD)
    const home = await a.makeVault('Home')
    const id = await a.create(old, { ...blank('note'), title: 'Deed' })
    await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    expect(await synced(a, kept)).toBe('synced')
    const b = new k.TestDevice(FAST)
    expect(await synced(b, new Kept())).toBe('synced')
    expect(await b.unlock(PASSWORD)).toBe(true)
    expect(await synced(b, new Kept())).toBe('synced')
    await a.move(id, home)
    await b.removeVault(old)
    expect(await synced(b, new Kept())).toBe('synced')
    a.lock()
    expect(await synced(a, kept)).toBe('unsent')
    expect(await a.unlock(PASSWORD)).toBe(true)
    expect(await synced(a, kept)).toBe('synced')
    expect(await synced(b, new Kept())).toBe('synced')
    expect(b.item(id).vault).toBe(home)
    expect(await downloaded(b, id, b.item(id).attachments[0]!)).toEqual(new Uint8Array([1, 2, 3]))
  })
  async function twoPlaces(holder: 'Home' | 'Personal' | null) {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const personal = await a.setup(PASSWORD)
    const home = await a.makeVault('Home')
    const id = await a.create(personal, { ...blank('note'), title: 'Deed' })
    await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    expect(await synced(a, kept)).toBe('synced')
    const b = await another()
    await b.change(id, (one) => ({ ...one, content: { ...one.content, title: 'Newer' } }))
    const [{ key, body } = { key: '', body: '' }] = b.pending()
    await a.move(id, home)
    expect(await synced(a, kept)).toBe('synced')
    const api = new k.PassApi(k.fetchCall(worker, BASE, token))
    await api.putItem(personal, id, { rev: 2, key, body, keyVersion: 1 })
    const at = holder === null ? crypto.randomUUID() : holder === 'Home' ? home : personal
    env.db.prepare('update pass_file_parts set vault_id = ?').run(at)
    const places = () => env.db.prepare('select vault_id from pass_items where id = ? and deleted_at is null').all(id)
    expect(places()).toHaveLength(2)
    for (const one of [a, b, a]) expect(await synced(one, kept)).toBe('synced')
    return { a, b, id, at, places }
  }
  test.each(['Home', 'Personal'] as const)(
    'keeps the place that holds it of an item in two vaults: %s (lxorb/orden-issues#2725)',
    async (holder) => {
      const { a, b, id, at, places } = await twoPlaces(holder)
      expect(places()).toEqual([{ vault_id: at }])
      for (const one of [a, b]) {
        expect(one.item(id)).toMatchObject({ vault: at, content: { title: 'Newer' } })
        expect(await downloaded(one, id, one.item(id).attachments[0]!)).toEqual(new Uint8Array([1, 2, 3]))
      }
    },
  )
  test('deletes neither place of its item when neither is known to hold it (lxorb/orden-issues#2689)', async () => {
    const { places } = await twoPlaces(null)
    expect(places()).toHaveLength(2)
  })
  test('is sent under a new id where a copy of its item in another vault has its own', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const id = await a.create(await a.setup(PASSWORD), { ...blank('note'), title: 'Deed' })
    const file = await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    env.db
      .prepare('insert into pass_file_parts values (?, ?, 0, 1, ?, ?, 3, 0)')
      .run(id, file.id, crypto.randomUUID(), account)
    const write = a.rows.write.bind(a.rows)
    vi.spyOn(a.rows, 'write').mockImplementation((change: { files?: Part[] }) => {
      kept.parts.push(...(change.files ?? []))
      write(change)
    })
    expect(await synced(a, kept)).toBe('synced')
    expect(await k.waitingFiles(a.rows)).toEqual([])
    const [sent] = a.item(id).attachments
    expect(sent!.id).not.toBe(file.id)
    expect(await downloaded(a, id, sent!)).toEqual(new Uint8Array([1, 2, 3]))
  })
  describe('while another device', () => {
    let a: Device
    let b: Device
    let kept: Kept
    let id: string
    const bytes = new Uint8Array([1, 2, 3])
    beforeEach(async () => {
      a = new k.TestDevice(FAST)
      kept = new Kept()
      id = await a.create(await a.setup(PASSWORD), { ...blank('note'), title: 'Deed' })
      await synced(a, kept)
      b = await another()
      const write = a.rows.write.bind(a.rows)
      vi.spyOn(a.rows, 'write').mockImplementation((change: { files?: Part[] }) => {
        kept.parts.push(...(change.files ?? []))
        write(change)
      })
    })
    test('takes it off the item and deletes that, stays with the item that was changed since', async () => {
      const file = await attached(a, kept, id, bytes)
      await synced(a, kept)
      await synced(b, new Kept())
      b.rows.write(await k.forgottenAttachment(b.rows, b.item(id).vault, id, file.id))
      await b.change(id, (one) => ({ ...one, attachments: [] }))
      await b.remove(id)
      await a.change(id, (one) => ({ ...one, content: { ...one.content, title: 'Newer' } }))
      await synced(a, kept)
      expect(await synced(b, new Kept())).toBe('synced')
      expect(await downloaded(b, id, b.item(id).attachments[0]!)).toEqual(bytes)
    })
    test('deletes its item before it was sent, is kept in an item of its own', async () => {
      await attached(a, kept, id, bytes)
      const real = app.fetch
      const cut = vi.spyOn(app, 'fetch').mockImplementation((request, ...rest) => {
        if (request.url.includes('/files/')) throw new TypeError('Failed to fetch')
        return real(request, ...rest)
      })
      expect(await synced(a, kept)).toBe('unsent')
      cut.mockRestore()
      await synced(b, new Kept())
      await b.remove(id)
      await synced(b, new Kept())
      a.lock()
      await synced(a, kept)
      expect(await a.unlock(PASSWORD)).toBe(true)
      await synced(a, kept)
      expect(await synced(a, kept)).toBe('synced')
      const [own] = a.items
      expect(own?.id).not.toBe(id)
      expect(await downloaded(a, own!.id, own!.attachments[0]!)).toEqual(bytes)
    })
  })
  test('goes with its item', async () => {
    const a = new k.TestDevice(FAST)
    const kept = new Kept()
    const personal = await a.setup(PASSWORD)
    const id = await a.create(personal, { ...blank('note'), title: 'Deed' })
    await attached(a, kept, id, new Uint8Array([1, 2, 3]))
    await synced(a, kept)
    await a.remove(id)
    expect(await synced(a, kept)).toBe('synced')
    await sweepLeftovers(env)
    expect(objects()).toEqual([])
  })
})
