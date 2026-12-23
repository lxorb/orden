import 'fake-indexeddb/auto'
import { newKey } from '@orden/pass/crypto'
import { blank } from '@orden/pass/envelope'
import { newKeyring, sealVault, wrapVaultKey } from '@orden/pass/keys'
import { keyProofOf } from '@orden/pass/trust'
import type { VaultRow } from '@orden/pass/wire'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import '../test/fake-device'
import { deviceRows } from './device-rows'
import { forgetLocal, inPassTurn, readItems, readKeyring, readMeta, readVaults, type Meta } from './local'
import { appliedChanges } from './pull'
import { configurePass, PassStore } from './store.svelte'
import { accountKeyringMeta, accountKeyringOf, cursorMeta, cursorOf } from './synced'

const FAST = { m: 64, t: 1, p: 1 }
const NOTHING_NEW = { seq: 9, more: false, keyring: null, vaults: [], items: [], invites: [] }
const MINE = 'the password on this device'
const ACCOUNT = 'the password of the account'
configurePass({ kdf: FAST, pinKdf: FAST })
async function opened(): Promise<PassStore> {
  const store = new PassStore()
  await store.start()
  await store.setup(MINE)
  return store
}
async function kept(...meta: Meta[]): Promise<void> {
  await inPassTurn(() => Promise.resolve({ change: { meta } }))
}
beforeEach(async () => {
  await forgetLocal()
  vi.stubGlobal('localStorage', memoryStorage())
})
describe('the store under sync', () => {
  test('tells its listeners after a change of its own, and not after one sync made', async () => {
    const store = await opened()
    const heard = vi.fn()
    store.onLocalChange(heard)
    await store.create(store.vaults[0]?.id ?? '', { ...blank('login'), title: 'Bank' })
    await vi.waitFor(() => expect(heard).toHaveBeenCalledTimes(1))
    await store.exclusive(() => Promise.resolve({ answer: null }))
    await Promise.resolve()
    expect(heard).toHaveBeenCalledTimes(1)
  })
  test('lends its keys to sync only while open', async () => {
    const store = await opened()
    expect(await store.exclusive((held) => Promise.resolve({ answer: held !== null }))).toBe(true)
    store.lock()
    expect(await store.exclusive((held) => Promise.resolve({ answer: held !== null }))).toBe(false)
  })
  test('shows what sync wrote, and nothing while locked', async () => {
    const store = await opened()
    const item = await store.create(store.vaults[0]?.id ?? '', { ...blank('login'), title: 'A' })
    const [row] = await readItems()
    if (!row) throw new Error('nothing was kept')
    const wrote = (deleted: boolean) =>
      store.exclusive(() => Promise.resolve({ change: { items: [{ ...row, deleted }] }, answer: null }))
    await wrote(true)
    expect(store.items).toEqual([])
    await wrote(false)
    expect(store.items).toEqual([item])
    store.lock()
    await wrote(false)
    expect(store.items).toEqual([])
  })
  test('opens although a row kept for the history cannot be read', async () => {
    const store = await opened()
    store.lock()
    await kept(['replaced', [null, { vault: 3 }]])
    expect(await store.unlock({ password: MINE })).toBe(true)
  })
  test('a keyring taken from the account makes a new device ask for the password', async () => {
    const store = new PassStore()
    await store.start()
    expect(store.state).toBe('new')
    const { keyring } = await newKeyring(ACCOUNT, FAST)
    await store.exclusive(() =>
      Promise.resolve({ change: { keyring: { keyring, rev: 1, pending: false } }, answer: null }),
    )
    expect(store.state).toBe('locked')
  })
  test('folds this device’s Pass into the account’s with the account’s password', async () => {
    const store = await opened()
    const item = await store.create(store.vaults[0]?.id ?? '', {
      ...blank('login'),
      title: 'Mail',
      password: 'local',
    })
    await store.setHibpKey('hibp-key')
    await store.useLock('device')
    const account = await newKeyring(ACCOUNT, FAST)
    await kept(accountKeyringMeta({ keyring: account.keyring, rev: 3 }), cursorMeta({ account: 'ada', seq: 0 }))
    store.conflict = true
    expect(await store.adoptAccountPass('wrong')).toBe(false)
    expect(store.conflict).toBe(true)
    expect(await store.adoptAccountPass(ACCOUNT)).toBe(true)
    expect(store.conflict).toBe(false)
    expect(store.state).toBe('open')
    expect(store.vaults.map((one) => one.name)).toEqual(['From this device'])
    expect(store.items.map((one) => [one.id, one.content.title])).toEqual([[item.id, 'Mail']])
    expect(await store.hibpKey()).toBe('hibp-key')
    expect(store.settings.lock).toBe('password')
    expect((await readKeyring())?.keyring.pub).toBe(account.keyring.pub)
    expect(await accountKeyringOf(deviceRows)).toBeNull()
    expect(await cursorOf(deviceRows)).toBeNull()
    const pending = (await readItems()).filter((one) => one.pending)
    expect(pending.map((one) => one.id)).toEqual([item.id])
    store.lock()
    expect(await store.unlock({ password: MINE })).toBe(false)
    expect(await store.unlock({ password: ACCOUNT })).toBe(true)
    expect(store.items.map((one) => one.content.title)).toEqual(['Mail'])
  })
  test('folds a locked device in when its password is the same', async () => {
    const store = await opened()
    await store.create(store.vaults[0]?.id ?? '', { ...blank('login'), title: 'Mail' })
    store.lock()
    const account = await newKeyring(MINE, FAST)
    await kept(accountKeyringMeta({ keyring: account.keyring, rev: 1 }))
    expect(await store.adoptAccountPass(MINE)).toBe(true)
    expect(store.items.map((one) => one.content.title)).toEqual(['Mail'])
  })
  test('folds in what opens, and leaves a row that does not where it is, with the keyring it was sealed for', async () => {
    const store = await opened()
    const vault = store.vaults[0]?.id ?? ''
    await store.create(vault, { ...blank('login'), title: 'Mail' })
    const broken = await store.create(vault, { ...blank('login'), title: 'Broken' })
    const row = (await readItems()).find((one) => one.id === broken.id)
    const mine = await readKeyring()
    if (!row || !mine) throw new Error('nothing was kept')
    const kind = { ...row, body: 'cut short' }
    await store.exclusive(() => Promise.resolve({ change: { items: [kind] }, answer: null }))
    const account = await newKeyring(ACCOUNT, FAST)
    await kept(accountKeyringMeta({ keyring: account.keyring, rev: 1 }))
    expect(await store.adoptAccountPass(ACCOUNT)).toBe(true)
    expect(store.items.map((one) => one.content.title)).toEqual(['Mail'])
    expect((await readItems()).find((one) => one.id === broken.id)).toEqual({ ...kind, pending: false })
    expect((await readVaults()).find((one) => one.id === vault)).toMatchObject({ deleted: false, pending: false })
    expect(await readMeta(`left:${mine.keyring.pub}`)).toEqual(mine)
  })
  test('folds everything in on the next try when the device could not write the first time', async () => {
    const store = await opened()
    await store.create(store.vaults[0]?.id ?? '', { ...blank('login'), title: 'Mail' })
    const account = await newKeyring(ACCOUNT, FAST)
    await kept(accountKeyringMeta({ keyring: account.keyring, rev: 1 }))
    const real = Reflect.get(IDBObjectStore.prototype, 'put')
    const full = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, ...row) {
      if (this.name === 'keyring') throw new DOMException('full', 'QuotaExceededError')
      return real.apply(this, row)
    })
    await expect(store.adoptAccountPass(ACCOUNT)).rejects.toThrow('full')
    full.mockRestore()
    expect(await store.adoptAccountPass(ACCOUNT)).toBe(true)
    expect(store.items.map((one) => one.content.title)).toEqual(['Mail'])
  })
  test('keeps what another window wrote last when it takes a renewed vault key', async () => {
    const ahead = await opened()
    const vault = ahead.vaults[0]
    if (!vault) throw new Error('no vault')
    const { id } = await ahead.create(vault.id, { ...blank('login'), title: 'old' })
    const behind = new PassStore()
    await behind.start()
    await behind.unlock({ password: MINE })
    await ahead.update(id, (now) => ({ ...now, title: 'new' }))
    await behind.exclusive(async (held) => {
      const box = held?.vaults.get(vault.id)
      const signer = held?.opened.signer
      if (!box || !signer) throw new Error('not open')
      const key = newKey()
      const renewed: VaultRow = {
        id: vault.id,
        rev: 2,
        keyVersion: 2,
        role: 'owner',
        owner: true,
        members: 1,
        deleted: false,
        handovers: [],
        meta: await sealVault(key, vault.id, { ...vault, v: 1 }),
        key: await wrapVaultKey(key, held.opened.pair.pub, vault.id),
        proof: await keyProofOf(signer, vault.id, 2, key, null),
        accepted: box.row.accepted ?? null,
      }
      const world = { rows: deviceRows, account: 'ada' }
      return await appliedChanges(
        world as Parameters<typeof appliedChanges>[0],
        held,
        { ...NOTHING_NEW, vaults: [renewed] },
        [],
      )
    })
    await behind.update(id, (now) => ({ ...now, note: 'x' }))
    expect(behind.items.map((one) => one.content)).toMatchObject([{ title: 'new', note: 'x' }])
  })
})
