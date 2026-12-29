import 'fake-indexeddb/auto'
import { newKey } from '@orden/pass/crypto'
import { blank } from '@orden/pass/envelope'
import { newKeyring, sealVault, ownKey, wrapVaultKey } from '@orden/pass/keys'
import { keyProofOf } from '@orden/pass/trust'
import type { VaultRow } from '@orden/pass/wire'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import '../test/fake-device'
import { deviceRows } from './device-rows'
import {
  forgetLocal,
  inPassTurn,
  readFileParts,
  readItems,
  readKeyring,
  readMeta,
  readVaults,
  type Meta,
} from './local'
import { onePlace } from './one-place'
import { appliedChanges } from './pull'
import { configurePass, PassStore } from './store.svelte'
import { accountKeyringMeta, accountKeyringOf, cursorMeta, cursorOf, itemBaseMeta } from './synced'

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
  localStorage.clear()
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
  test('links an item and shares a vault only once the account has it', async () => {
    const store = await opened()
    const { id, vault } = await store.create(store.vaults[0]?.id ?? '', { ...blank('login'), title: 'Bank' })
    await expect(store.itemOnAccount(id)).rejects.toThrow('Not synced yet')
    await expect(store.members(vault)).rejects.toThrow('Not synced yet')
    store.synced = () => kept(...itemBaseMeta(vault, id, { rev: 1, key: 'k', body: 'b', keyVersion: 1 }))
    expect((await store.itemOnAccount(id)).id).toBe(id)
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
      password: 'first',
    })
    await store.update(item.id, (now) => ({ ...now, password: 'local' }))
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
    expect((await store.history(item.id)).map((one) => one.content)).toMatchObject([{ password: 'first' }])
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
  test('keeps an unsent item, or only its unsent files, in an own vault when a vault goes, whole or not at all', async () => {
    const store = await opened()
    store.fileSource = () => Promise.resolve(null)
    const shared = await store.createVault({ name: 'Family' })
    const note = await store.create(shared.id, { ...blank('note'), title: 'Deed' })
    const scan = { id: 'scan-1', name: 'scan.pdf', type: 'application/pdf', bytes: new Uint8Array([4, 2]) }
    const { attachments } = await store.attach(note.id, scan)
    const known = await store.create(shared.id, { ...blank('login'), title: 'Bank' })
    await store.attach(known.id, { ...scan, id: 'scan-2', bytes: new Uint8Array([7]) })
    await store.attach(known.id, { ...scan, id: 'scan-3', name: 'damaged.pdf' })
    await inPassTurn(() => Promise.resolve({ change: { dropFiles: [{ item: known.id, file: 'scan-3' }] } }))
    const sent = (await readItems()).filter((one) => one.id === known.id)
    const bases = sent.flatMap((one) => itemBaseMeta(one.vault, one.id, one))
    const items = sent.map((one) => ({ ...one, pending: false }))
    await inPassTurn(() => Promise.resolve({ change: { items, meta: bases } }))
    const work = await store.createVault({ name: 'Work' })
    const [row] = (await readVaults()).filter((one) => one.id === shared.id)
    if (!row) throw new Error('nothing was kept')
    const others = { owner: false, members: 1, handovers: [], proof: null, accepted: null }
    const gone: VaultRow = { ...row, ...others, role: 'editor', deleted: true }
    const files = () => Promise.resolve({ parts: readFileParts })
    const world = { rows: deviceRows, account: 'ada', files, defaultVault: () => work.id }
    const pulled = () =>
      store.whole((held) =>
        appliedChanges(
          world as unknown as Parameters<typeof appliedChanges>[0],
          held,
          { ...NOTHING_NEW, vaults: [gone] },
          [],
        ),
      )
    store.lock()
    expect(await pulled()).toBe('deferred')
    expect(await store.unlock({ password: MINE })).toBe(true)
    const sealing = vi.spyOn(crypto.subtle, 'encrypt').mockRejectedValueOnce(new Error('no memory'))
    await expect(pulled()).rejects.toThrow('no memory')
    sealing.mockRestore()
    expect(await store.fileBytes(known.id, 'scan-2')).toEqual(new Uint8Array([7]))
    expect(await pulled()).toBe('pulled')
    expect(store.vaults.map((one) => one.name).sort()).toEqual(['Personal', 'Work'])
    const copy = store.items.find((one) => one.id !== note.id)
    if (!copy) throw new Error('nothing was copied')
    const [moved] = store.items.filter((one) => one.id === note.id)
    expect(moved).toMatchObject({ vault: work.id, content: { title: 'Deed' } })
    expect(copy).toMatchObject({ vault: work.id, content: { kind: 'note', title: 'Bank' } })
    const file = attachments[0]?.id ?? ''
    const copied = copy.attachments[0]?.id ?? ''
    expect(await store.fileBytes(note.id, file)).toEqual(new Uint8Array([4, 2]))
    expect(await store.fileBytes(copy.id, copied)).toEqual(new Uint8Array([7]))
    expect(copy.attachments.map((one) => one.name)).toEqual(['scan.pdf', 'damaged.pdf'])
    await expect(store.fileBytes(copy.id, copy.attachments[1]?.id ?? '')).rejects.toThrow('has not reached')
    expect(await readMeta('files-waiting')).toEqual([
      { item: note.id, file, parts: 1, gone: null },
      { item: copy.id, file: copied, parts: 1, gone: null },
    ])
  })
  test('clears the history of an item, and not a file still to be sent from the vault it was moved out of', async () => {
    const store = await opened()
    store.fileSource = () => Promise.resolve(null)
    await store.createVault({ name: 'Work' })
    const [shown = '', left = ''] = store.vaults.map((one) => one.id).sort()
    const { id } = await store.create(shown, { ...blank('note'), title: 'Deed' })
    const [moved] = await readItems()
    if (!moved) throw new Error('nothing was kept')
    await store.move([id], left)
    const scan = { id: 'scan', name: 'scan.pdf', type: 'application/pdf', bytes: new Uint8Array([4, 2]) }
    const { attachments } = await store.attach(id, scan)
    await store.exclusive(() => Promise.resolve({ change: { items: [{ ...moved, pending: false }] }, answer: null }))
    expect(store.items).toMatchObject([{ id, vault: shown, attachments: [] }])
    await store.clearHistory(id)
    expect(await readFileParts(id, attachments[0]?.id ?? '')).toHaveLength(1)
  })
  test('moves all of a vault but an item the other vault has as well, and never one onto the other', async () => {
    const store = await opened()
    await store.createVault({ name: 'Work' })
    const [shown = '', left = ''] = store.vaults.map((one) => one.id).sort()
    const { id } = await store.create(shown, { ...blank('note'), title: 'here' })
    const [here] = await readItems()
    if (!here) throw new Error('nothing was kept')
    await store.move([id], left)
    await store.update(id, (now) => ({ ...now, title: 'there' }))
    await store.exclusive(() => Promise.resolve({ change: { items: [{ ...here, pending: false }] }, answer: null }))
    const there = (await readItems()).find((one) => one.vault === left)
    const free = await store.create(shown, { ...blank('note'), title: 'free' })
    await store.moveAll(shown, left)
    expect(store.items.map((one) => [one.id, one.vault]).sort()).toEqual(
      [
        [id, shown],
        [free.id, left],
      ].sort(),
    )
    await expect(store.move([id], left)).rejects.toMatchObject({
      message: '',
      cause: 'pass: the item is in that vault already',
    })
    expect((await readItems()).find((one) => one.id === id && one.vault === left)).toEqual(there)
  })
  test('does not offer an item another device moved as one deleted there (lxorb/orden-issues#3281)', async () => {
    const store = await opened()
    const work = await store.createVault({ name: 'Work' })
    const { id } = await store.create(store.vaultForNew(), { ...blank('login'), title: 'Bank' })
    const settled = async () => (await readItems()).map((one) => ({ ...one, pending: false }))
    const before = await settled()
    await store.move([id], work.id)
    await store.update(id, (now) => ({ ...now, title: 'Bank anew' }))
    const items = await settled()
    const nowhere = items.map((one) => ({ ...one, key: '', body: '', deleted: true }))
    await inPassTurn(() => Promise.resolve({ change: { items: [...nowhere, ...before], dropVersions: [id] } }))
    const world = { rows: deviceRows, account: 'ada', gone: new Set() } as unknown as Parameters<
      typeof appliedChanges
    >[0]
    await store.whole((held) => appliedChanges(world, held, { ...NOTHING_NEW, items }, []))
    await store.whole(() => Promise.resolve({ answer: null }))
    expect(store.items).toMatchObject([{ id, vault: work.id, content: { title: 'Bank anew' } }])
    expect(await store.deletedElsewhere()).toEqual([])
  })
  test('leaves an item where another window moved it meanwhile', async () => {
    const ahead = await opened()
    const { id } = await ahead.create(ahead.vaults[0]?.id ?? '', { ...blank('login'), title: 'Bank' })
    const work = await ahead.createVault({ name: 'Work' })
    const behind = new PassStore()
    await behind.start()
    await behind.unlock({ password: MINE })
    await ahead.move([id], work.id)
    const world = { rows: deviceRows, gone: new Set() } as unknown as Parameters<typeof onePlace>[0]
    expect(await behind.whole((held) => onePlace(world, held))).toBe('apart')
    expect(behind.items).toMatchObject([{ id, vault: work.id }])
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
    await behind.whole(async (held) => {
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
        key: await wrapVaultKey(key, ownKey(held.opened).pub, vault.id),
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
