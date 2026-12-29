import 'fake-indexeddb/auto'
import { blank, newEnvelope } from '@orden/pass/envelope'
import { openExport } from '@orden/pass/export'
import { parseOrden } from '@orden/pass/import/orden'
import type { Login, Website } from '@orden/pass/types'
import { ITEM_TOO_LONG, MOST_ITEM_BYTES, MOST_VAULTS, TOO_MANY_VAULTS } from '@orden/pass/wire'
import { beforeEach, describe, expect, test, vi } from 'vitest'
import { elapse } from '../../../../test/effects/settle'
import { fake } from '../test/fake-device'
import { deviceRows } from './device-rows'
import { forgetLocal, inPassTurn, passVersion } from './local'
import { newId, sealPuts } from './rows'
import { configurePass, PassStore } from './store.svelte'
import { newVaultRow } from './vault-made'
import { syncWord } from './words'

const FAST = { m: 64, t: 1, p: 1 }
const PASSWORD = 'correct horse battery staple'
const SECRET = 'hunter2-very-secret'
const TITLE = 'Secret Bank Title'
configurePass({ kdf: FAST, pinKdf: FAST })
function login(title: string, more: Partial<Login> = {}): Login {
  return { ...blank('login'), title, ...more }
}
function site(url: string, match: Website['match'] = 'domain'): Website {
  return { url, match }
}
async function started(): Promise<PassStore> {
  const store = new PassStore()
  await store.start()
  return store
}
async function fresh(): Promise<{ store: PassStore; recovery: string }> {
  const store = await started()
  expect(store.state).toBe('new')
  const recovery = await store.setup(PASSWORD)
  return { store, recovery }
}
async function reopened(): Promise<PassStore> {
  const store = await started()
  expect(store.state).toBe('locked')
  expect(await store.unlock({ password: PASSWORD })).toBe(true)
  return store
}
function personal(store: PassStore): string {
  const vault = store.vaults[0]
  if (!vault) throw new Error('no vault')
  return vault.id
}
function request<T>(asked: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    asked.onsuccess = () => resolve(asked.result)
    asked.onerror = () => reject(asked.error ?? new Error('failed'))
  })
}
async function everythingKept(): Promise<string> {
  const db = await request(indexedDB.open('orden-pass'))
  const rows: unknown[] = []
  for (const name of Array.from(db.objectStoreNames)) {
    rows.push(...(await request(db.transaction(name).objectStore(name).getAll())))
  }
  db.close()
  return JSON.stringify(rows)
}
beforeEach(async () => {
  await forgetLocal()
  localStorage.clear()
})
describe('setting up and unlocking', () => {
  test('a first setup opens Pass with one vault, Personal, and a recovery code', async () => {
    const { store, recovery } = await fresh()
    expect(store.state).toBe('open')
    expect(recovery).toMatch(/^[0-9A-Z]{4}(-[0-9A-Z]{1,4})+$/)
    expect(store.vaults).toHaveLength(1)
    expect(store.vaults[0]).toMatchObject({ name: 'Personal', color: 'purple', icon: 'home' })
    expect(store.vaults[0]?.role).toBe('owner')
  })
  test('locking empties everything, and the password opens it again', async () => {
    const { store } = await fresh()
    await store.create(personal(store), login('Mail'))
    store.lock()
    expect(store.state).toBe('locked')
    expect(store.items).toEqual([])
    expect(store.vaults).toEqual([])
    await expect(store.create('x', login('No'))).rejects.toThrow(/locked/)
    expect(await store.unlock({ password: PASSWORD })).toBe(true)
    expect(store.items.map((item) => item.content.title)).toEqual(['Mail'])
  })
  test('locking while an item is written shows nothing, and the item is kept', async () => {
    const { store } = await fresh()
    const put = Reflect.get(IDBObjectStore.prototype, 'put')
    const writing = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...row
    ) {
      if (this.name === 'items') store.lock()
      return put.apply(this, row)
    })
    await store.create(personal(store), login('Mail'))
    writing.mockRestore()
    expect(store.state).toBe('locked')
    expect(store.items).toEqual([])
    expect((await reopened()).items.map((item) => item.content.title)).toEqual(['Mail'])
  })
  test('locking keeps every write begun before it, shows none of them, and begins none after it', async () => {
    const { store } = await fresh()
    const vault = personal(store)
    const begun = Promise.all([store.create(vault, login('Mail')), store.create(vault, login('Bank'))])
    store.lock()
    const late = store.create(vault, login('Late'))
    expect(store.state).toBe('locked')
    await expect(late).rejects.toThrow(/locked/)
    await begun
    expect(store.items).toEqual([])
    expect((await reopened()).items.map((item) => item.content.title).sort()).toEqual(['Bank', 'Mail'])
  })
  test('a new recovery code nobody can be shown any more is not made, and the old one still opens Pass', async () => {
    const { store, recovery } = await fresh()
    const refused = expect(store.newRecovery(PASSWORD)).rejects.toThrow(/locked/)
    store.lock()
    await refused
    expect(await store.unlock({ recovery })).toBe(true)
  })
  test('a write that is still held up long after the lock has no keys left, and says so', async () => {
    const { store } = await fresh()
    let free: () => void = () => undefined
    const busy = navigator.locks.request('orden:pass', () => new Promise<void>((done) => (free = done)))
    const refused = expect(store.create(personal(store), login('Mail'))).rejects.toThrow(/locked/)
    vi.useFakeTimers()
    store.lock()
    await elapse(10_000)
    vi.useRealTimers()
    free()
    await Promise.all([refused, busy])
    expect((await reopened()).items).toEqual([])
  })
  test.each([false, true])(
    'a machine left takes the keys at once, from a write already locked out too (%s), unless Pass never locks',
    async (byHand) => {
      const page = new EventTarget()
      vi.stubGlobal('window', page)
      vi.stubGlobal('document', new EventTarget())
      const { store } = await fresh()
      vi.unstubAllGlobals()
      store.setSetting('relockAfter', 0)
      page.dispatchEvent(new Event('orden-left'))
      expect(store.state).toBe('open')
      store.setSetting('relockAfter', 60)
      let free: () => void = () => undefined
      const busy = navigator.locks.request('orden:pass', () => new Promise<void>((done) => (free = done)))
      const refused = expect(store.create(personal(store), login('Mail'))).rejects.toThrow(/locked/)
      if (byHand) store.lock()
      page.dispatchEvent(new Event('orden-left'))
      expect(store.state).toBe('locked')
      free()
      await Promise.all([refused, busy])
      expect((await reopened()).items).toEqual([])
    },
  )
  test('locking while the password is checked keeps it locked', async () => {
    const { store } = await fresh()
    await store.create(personal(store), login('Mail'))
    store.lock()
    const opening = store.unlock({ password: PASSWORD })
    store.lock()
    expect(await opening).toBe(false)
    expect(store.state).toBe('locked')
    expect(store.items).toEqual([])
  })
  test('the recovery code opens it and asks for a new password', async () => {
    const { store, recovery } = await fresh()
    store.lock()
    expect(await store.unlock({ recovery: 'AAAA-BBBB' })).toBe(false)
    expect(await store.unlock({ recovery })).toBe(true)
    expect(store.mustChangePassword).toBe(true)
    expect(await store.changePassword('', 'a new password')).toBe(true)
    expect(store.mustChangePassword).toBe(false)
    store.lock()
    expect(await store.unlock({ password: PASSWORD })).toBe(false)
    expect(await store.unlock({ password: 'a new password' })).toBe(true)
    expect(store.mustChangePassword).toBe(false)
  })
  test('a password is changed only with the old one', async () => {
    const { store } = await fresh()
    expect(await store.changePassword('wrong', 'other')).toBe(false)
    expect(await store.changePassword(PASSWORD, 'other')).toBe(true)
    expect(await store.confirmPassword('other')).toBe(true)
    expect(await store.confirmPassword(PASSWORD)).toBe(false)
  })
  test('a new recovery code replaces the old one', async () => {
    const { store, recovery } = await fresh()
    expect(await store.newRecovery('wrong')).toBeNull()
    const next = await store.newRecovery(PASSWORD)
    expect(next).not.toBeNull()
    expect(next).not.toBe(recovery)
    store.lock()
    expect(await store.unlock({ recovery })).toBe(false)
    expect(await store.unlock({ recovery: next ?? '' })).toBe(true)
  })
})
describe('the PIN', () => {
  test('opens Pass, and survives a restart', async () => {
    const { store } = await fresh()
    expect(store.canPin).toBe(true)
    expect(await store.useLock('pin', '12')).toBe(false)
    expect(await store.useLock('pin', '1234')).toBe(true)
    expect(store.settings.lock).toBe('pin')
    expect(fake.secrets.get('pass-device')).toBeTruthy()
    store.lock()
    expect(await store.unlock({ pin: '1234' })).toBe(true)
    const again = await started()
    expect(again.settings.lock).toBe('pin')
    expect(await again.unlock({ pin: '1234' })).toBe(true)
  })
  test('five wrong PINs forget it, and only the password opens Pass then', async () => {
    const { store } = await fresh()
    await store.useLock('pin', '1234')
    store.lock()
    for (let left = 4; left >= 1; left--) {
      expect(await store.unlock({ pin: '0000' })).toBe(false)
      expect(store.pinTries).toBe(left)
    }
    expect((await started()).pinTries).toBe(1)
    expect(await store.unlock({ pin: '0000' })).toBe(false)
    expect(store.pinTries).toBe(0)
    expect(store.settings.lock).toBe('password')
    expect(await store.unlock({ pin: '1234' })).toBe(false)
    expect(await store.unlock({ password: PASSWORD })).toBe(true)
  })
  test('the right PIN after wrong ones starts the count again', async () => {
    const { store } = await fresh()
    await store.useLock('pin', '1234')
    store.lock()
    await store.unlock({ pin: '9999' })
    await store.unlock({ pin: '9999' })
    expect(store.pinTries).toBe(3)
    expect(await store.unlock({ pin: '1234' })).toBe(true)
    expect(store.pinTries).toBe(5)
  })
  test('wrong PINs typed at once count once each, in one window or in two', async () => {
    const { store } = await fresh()
    await store.useLock('pin', '1234')
    store.lock()
    const other = await started()
    const tried = await Promise.all([
      store.unlock({ pin: '0000' }),
      store.unlock({ pin: '1111' }),
      other.unlock({ pin: '2222' }),
      other.unlock({ pin: '3333' }),
    ])
    expect(tried).toEqual([false, false, false, false])
    expect((await started()).pinTries).toBe(1)
    await Promise.all([store.unlock({ pin: '4444' }), other.unlock({ pin: '5555' })])
    const after = await started()
    expect(after.settings.lock).toBe('password')
    expect(after.pinTries).toBe(5)
    expect(await after.unlock({ pin: '1234' })).toBe(false)
    expect(await after.unlock({ password: PASSWORD })).toBe(true)
  })
  test('going back to the password forgets this device’s seal', async () => {
    const { store } = await fresh()
    await store.useLock('pin', '1234')
    expect(await store.useLock('password')).toBe(true)
    expect(store.settings.lock).toBe('password')
    store.lock()
    expect(await store.unlock({ pin: '1234' })).toBe(false)
  })
  test('the browser build offers the password only', async () => {
    fake.guarded = false
    const { store } = await fresh()
    expect(store.canPin).toBe(false)
    expect(store.canDevice).toBe(false)
    expect(await store.useLock('pin', '1234')).toBe(false)
    expect(await store.useLock('device')).toBe(false)
    expect(store.settings.lock).toBe('password')
  })
})
describe('the device', () => {
  test('opens Pass when the system says yes, and not when it says no', async () => {
    const { store } = await fresh()
    expect(store.canDevice).toBe(true)
    expect(await store.useLock('device')).toBe(true)
    expect(store.settings.lock).toBe('device')
    store.lock()
    fake.yes = false
    expect(await store.unlock({ device: true })).toBe(false)
    expect(store.state).toBe('locked')
    fake.yes = true
    expect(await store.unlock({ device: true })).toBe(true)
    expect(fake.asked).toContain('Unlock Pass')
  })
  test('cannot be chosen where the system cannot ask', async () => {
    fake.can = false
    const { store } = await fresh()
    expect(store.canDevice).toBe(false)
    expect(await store.useLock('device')).toBe(false)
  })
})
describe('items', () => {
  test('go to the trash, come back, and go for good', async () => {
    const { store } = await fresh()
    const vault = personal(store)
    const a = await store.create(vault, login('A'))
    const b = await store.create(vault, login('B'))
    const c = await store.create(vault, login('C'))
    await store.trash([a.id, b.id])
    expect(store.items.filter((item) => item.trashed !== null)).toHaveLength(2)
    await store.restore([b.id])
    expect(store.items.find((item) => item.id === b.id)?.trashed).toBeNull()
    await store.remove([c.id])
    expect(store.items.map((item) => item.id).sort()).toEqual([a.id, b.id].sort())
    await store.emptyTrash()
    expect(store.items.map((item) => item.id)).toEqual([b.id])
    expect((await reopened()).items.map((item) => item.id)).toEqual([b.id])
  })
  test('saved again under its id after it moved to another vault keeps the place it has there', async () => {
    const { store } = await fresh()
    const work = await store.createVault({ name: 'Work' })
    const made = await store.create(personal(store), login('Bank'), 'home')
    await store.move([made.id], work.id, 'office')
    const again = await store.create(personal(store), login('Bank 2'), 'home', made.id)
    expect(again).toMatchObject({ vault: work.id, folder: 'office', content: { title: 'Bank 2' } })
    expect(store.items).toHaveLength(1)
  })
  test('move to another vault, with their history', async () => {
    const { store } = await fresh()
    const home = personal(store)
    const work = await store.createVault({ name: 'Work', color: 'blue', icon: 'work' })
    const made = await store.create(home, login('Wiki'))
    await store.update(made.id, () => login('Wiki 2'))
    await store.move([made.id], work.id)
    expect(store.items).toHaveLength(1)
    expect(store.items[0]?.vault).toBe(work.id)
    expect((await store.history(made.id)).map((item) => item.content.title)).toEqual(['Wiki'])
    await store.update(made.id, () => login('Wiki 3'))
    const again = await reopened()
    expect(again.items).toHaveLength(1)
    expect(again.items[0]).toMatchObject({ vault: work.id, content: { title: 'Wiki 3' } })
    expect((await again.history(made.id)).map((item) => item.content.title)).toEqual(['Wiki 2', 'Wiki'])
  })
  test('move all from one vault, and a deleted vault takes its items', async () => {
    const { store } = await fresh()
    const home = personal(store)
    const work = await store.createVault({ name: 'Work' })
    await store.create(home, login('A'))
    await store.create(home, login('B'))
    await store.moveAll(home, work.id)
    expect(store.items.every((item) => item.vault === work.id)).toBe(true)
    await store.deleteVault(work.id)
    expect(store.vaults.map((vault) => vault.id)).toEqual([home])
    expect(store.items).toEqual([])
    await expect(store.deleteVault(home)).rejects.toThrow(/last vault/)
    expect((await reopened()).vaults.map((vault) => vault.name)).toEqual(['Personal'])
  })
  test('a vault is renamed and its folders kept', async () => {
    const { store } = await fresh()
    const home = personal(store)
    const banks = { id: 'f1', name: 'Banks', parent: null }
    const shops = { id: 'f2', name: 'Shops', parent: null }
    await Promise.all([
      store.changeFolders(home, (folders) => [...folders, banks]),
      store.changeFolders(home, (folders) => [...folders, shops]),
      store.updateVault(home, { name: 'Home' }),
    ])
    const again = await reopened()
    expect(again.vaults[0]).toMatchObject({ name: 'Home', color: 'purple', rev: 4 })
    expect(again.vaults[0]?.folders).toEqual([banks, shops])
  })
  test('duplicate makes a copy with its own id', async () => {
    const { store } = await fresh()
    const made = await store.create(personal(store), login('Mail', { password: 'p' }))
    const copy = await store.duplicate(made.id)
    expect(copy.id).not.toBe(made.id)
    expect(copy.content).toMatchObject({ title: 'Copy of Mail', password: 'p' })
    expect(store.items).toHaveLength(2)
  })
  test('pin, monitor and used change the flags and leave no history', async () => {
    const { store } = await fresh()
    const made = await store.create(personal(store), login('Mail'))
    await store.pin(made.id, true)
    await store.monitor(made.id, false)
    store.used(made.id)
    await store.catchUp()
    const item = store.items[0]
    expect(item).toMatchObject({ pinned: true, monitored: false })
    expect(item?.used).toBeTypeOf('number')
    expect(await store.history(made.id)).toEqual([])
    const again = await reopened()
    expect(again.items[0]).toMatchObject({ pinned: true, monitored: false })
  })
  test('history keeps older versions, newest first, and one comes back', async () => {
    const { store } = await fresh()
    const made = await store.create(personal(store), login('One'))
    await store.update(made.id, () => login('Two'))
    await store.update(made.id, () => login('Three'))
    const versions = await store.history(made.id)
    expect(versions.map((item) => [item.rev, item.content.title])).toEqual([
      [2, 'Two'],
      [1, 'One'],
    ])
    const back = await store.restoreVersion(versions[1]!)
    expect(back.content.title).toBe('One')
    expect(back.rev).toBe(4)
    expect((await store.history(made.id)).map((item) => item.content.title)).toEqual(['Three', 'Two', 'One'])
    await store.clearHistory(made.id)
    expect(await store.history(made.id)).toEqual([])
  })
  test('history keeps at most thirty versions', async () => {
    const { store } = await fresh()
    const made = await store.create(personal(store), login('v0'))
    for (let at = 1; at <= 33; at++) await store.update(made.id, () => login(`v${String(at)}`))
    const versions = await store.history(made.id)
    expect(versions).toHaveLength(30)
    expect(versions[0]?.content.title).toBe('v32')
    expect(versions.at(-1)?.content.title).toBe('v3')
  })
})
test('what names no vault goes into one that nobody else reads, made where there is none', async () => {
  const { store } = await fresh()
  const family = personal(store)
  const [row] = await deviceRows.vaults()
  await inPassTurn(() => Promise.resolve({ answer: null, change: { vaults: [{ ...row!, members: 2 }] } }))
  const again = await reopened()
  const saved = await again.create(again.vaultForNew(), login('Bank'))
  expect(saved.vault).not.toBe(family)
  expect(again.vaults.find((one) => one.id === saved.vault)).toMatchObject({ name: 'Private', shared: false })
  expect(again.vaultForNew()).toBe(saved.vault)
})
describe('matching a page', () => {
  test('is the active logins whose websites match, best rule first, then most used', async () => {
    const { store } = await fresh()
    const vault = personal(store)
    const domain = await store.create(vault, login('Domain', { websites: [site('example.com')] }))
    const recent = await store.create(vault, login('Recent', { websites: [site('example.com')] }))
    const host = await store.create(vault, login('Host', { websites: [site('https://login.example.com', 'host')] }))
    const exact = await store.create(
      vault,
      login('Exact', { websites: [site('https://login.example.com/signin', 'exact')] }),
    )
    await store.create(vault, login('Other', { websites: [site('other.com')] }))
    const trashed = await store.create(vault, login('Trashed', { websites: [site('example.com')] }))
    await store.create(vault, { ...blank('note'), title: 'example.com' })
    await store.trash([trashed.id])
    store.used(domain.id)
    await new Promise((resolve) => setTimeout(resolve, 5))
    store.used(recent.id)
    await store.catchUp()
    const found = store.matching('https://login.example.com/signin')
    expect(found.map((item) => item.id)).toEqual([exact.id, host.id, recent.id, domain.id])
    expect(store.matching('https://nothing.org')).toEqual([])
  })
})
describe('import and export', () => {
  test('what is exported comes back in', async () => {
    const { store } = await fresh()
    const home = personal(store)
    await store.changeFolders(home, () => [{ id: 'f1', name: 'Banks', parent: null }])
    await store.create(home, login('Bank', { password: SECRET }), 'f1')
    const card = await store.create(home, { ...blank('card'), title: 'Visa', number: '4111' })
    await store.pin(card.id, true)
    expect(await store.exportAll('wrong', 'json')).toBeNull()
    const exported = await store.exportAll(PASSWORD, 'json')
    expect(exported?.name).toMatch(/^orden-pass-\d{4}-\d{2}-\d{2}\.json$/)
    const { added } = await store.importItems(parseOrden(exported?.text ?? ''), 'new')
    expect(added).toBe(2)
    expect(store.vaults.map((vault) => vault.name)).toEqual(['Personal', 'Personal'])
    const into = store.vaults[1]
    const imported = store.items.filter((item) => item.vault === into?.id)
    expect(imported.map((item) => item.content.title).sort()).toEqual(['Bank', 'Visa'])
    expect(imported.find((item) => item.content.title === 'Visa')?.pinned).toBe(true)
    const bank = imported.find((item) => item.content.title === 'Bank')
    expect(bank?.content).toMatchObject({ password: SECRET })
    expect(into?.folders.find((folder) => folder.id === bank?.folder)?.name).toBe('Banks')
  })
  test('a vault more than the account holds is not made, nor imported, and one made elsewhere is told', async () => {
    const { store } = await fresh()
    for (let at = 1; at < MOST_VAULTS; at++) await store.createVault({ name: `Vault ${String(at)}` })
    const item = { content: login('In'), created: 5, modified: 6, pinned: false, trashed: false, folder: null }
    const more = { vaults: [{ name: 'Elsewhere', items: [item] }], skipped: [] }
    await expect(store.createVault({ name: 'More' })).rejects.toThrow(TOO_MANY_VAULTS)
    await expect(store.importItems(more, 'new')).rejects.toThrow(TOO_MANY_VAULTS)
    expect([store.vaults.length, store.items.length]).toEqual([MOST_VAULTS, 0])
    expect(store.overLimit).toBeNull()
    await store.exclusive(async (held) => {
      if (!held) throw new Error('locked')
      return { change: { vaults: [await newVaultRow(held.opened, { name: 'Elsewhere' })] }, answer: undefined }
    })
    expect(syncWord('unsent', store)).toBe(`Not uploaded, ${TOO_MANY_VAULTS}`)
    await store.deleteVault(personal(store))
    expect(syncWord('unsent', store)).toBe('Not uploaded yet')
  })
  test('an item longer than the account takes is not kept, and what it was stays', async () => {
    const { store } = await fresh()
    const home = personal(store)
    const note = 'a'.repeat(MOST_ITEM_BYTES)
    await expect(store.create(home, login('Long', { note }))).rejects.toThrow(ITEM_TOO_LONG)
    const { id } = await store.create(home, login('Bank', { note: 'short' }))
    await expect(store.update(id, (now) => ({ ...now, note }))).rejects.toThrow(ITEM_TOO_LONG)
    expect(store.items.map((one) => (one.content as Login).note)).toEqual(['short'])
    const items = ['One', 'Long', 'Two'].map((title) => {
      const content = login(title, { note: title === 'Long' ? note : '' })
      return { content, created: 5, modified: 6, pinned: false, trashed: false, folder: null }
    })
    const before = { reason: 'Unknown', title: 'Before' }
    const brought = await store.importItems({ vaults: [{ name: 'Elsewhere', items }], skipped: [before] }, home)
    expect(brought).toEqual({ added: 2, skipped: [before, { reason: ITEM_TOO_LONG, title: 'Long' }] })
    expect(store.items.map((one) => one.content.title).sort()).toEqual(['Bank', 'One', 'Two'])
    await store.whole(async (held) => {
      if (!held) throw new Error('locked')
      const put = { vault: home, id: newId(), envelope: newEnvelope(login('Before', { note }), 1) }
      return { change: (await sealPuts(deviceRows, held, [put])).change, answer: undefined }
    })
    expect(syncWord('unsent', store)).toBe(`Not uploaded, ${ITEM_TOO_LONG}`)
    await store.trash(store.items.map((one) => one.id))
    await store.emptyTrash()
    expect([store.items, store.overLimit]).toEqual([[], null])
  })
  test('an import into a vault adds to it', async () => {
    const { store } = await fresh()
    const home = personal(store)
    const { added } = await store.importItems(
      {
        vaults: [
          {
            name: 'Elsewhere',
            items: [
              {
                content: login('In'),
                created: 5,
                modified: 6,
                pinned: false,
                trashed: true,
                folder: 'Work/Old',
              },
            ],
          },
        ],
        skipped: [],
      },
      home,
    )
    expect(added).toBe(1)
    expect(store.vaults).toHaveLength(1)
    const item = store.items[0]
    expect(item).toMatchObject({ vault: home, created: 5, modified: 6 })
    expect(item?.trashed).toBeTypeOf('number')
    const folders = store.vaults[0]?.folders ?? []
    const old = folders.find((folder) => folder.id === item?.folder)
    expect(old?.name).toBe('Old')
    expect(folders.find((folder) => folder.id === old?.parent)?.name).toBe('Work')
  })
  test('sealed and CSV exports', async () => {
    const { store } = await fresh()
    await store.create(personal(store), login('Bank', { password: SECRET }))
    const sealed = await store.exportAll(PASSWORD, 'sealed', 'a passphrase')
    expect(sealed?.text).not.toContain(SECRET)
    const opened = JSON.parse(await openExport(sealed?.text ?? '', 'a passphrase')) as {
      format: string
    }
    expect(opened.format).toBe('orden-pass')
    const csv = await store.exportAll(PASSWORD, 'csv')
    expect(csv?.name).toMatch(/\.csv$/)
    expect(csv?.text.split('\n')[0]).toContain('password')
    expect(csv?.text).toContain(SECRET)
  })
})
describe('two windows over one device', () => {
  test('a password changed in one stays when the other records a use of the item', async () => {
    const { store: first } = await fresh()
    const made = await first.create(personal(first), login('Mail', { password: 'old' }))
    const second = await reopened()
    await first.update(made.id, (now) => ({ ...now, password: 'new' }))
    second.used(made.id)
    await second.catchUp()
    const [kept] = (await reopened()).items
    expect(kept?.content).toMatchObject({ password: 'new' })
    expect(kept?.used).not.toBeNull()
  })
  test('a Pass password changed in one stays when the other makes a new recovery code', async () => {
    const { store: first } = await fresh()
    const second = await reopened()
    await first.changePassword(PASSWORD, 'a new password')
    expect(await second.newRecovery('a new password')).not.toBeNull()
    first.lock()
    expect(await first.unlock({ password: 'a new password' })).toBe(true)
  })
  test('each change gives the device another version, by which the other sees it has to read', async () => {
    const { store } = await fresh()
    const versions = [await passVersion()]
    for (const title of ['Mail', 'Bank']) {
      await store.create(personal(store), login(title))
      versions.push(await passVersion())
    }
    expect(new Set(versions).size).toBe(3)
  })
  test('locking one locks the other, before it hears of it and for the eye once it does', async () => {
    const { store: first } = await fresh()
    const second = await reopened()
    await first.create(personal(first), login('Mail'))
    first.lock()
    expect(() => second.sealer()).toThrow(/locked/)
    expect(await second.exclusive((held) => Promise.resolve({ answer: held }))).toBeNull()
    const line = new BroadcastChannel('orden:windows')
    line.postMessage({ kind: 'locks', from: 'another' })
    await vi.waitFor(() => expect(second.state).toBe('locked'))
    expect(second.items).toEqual([])
    line.close()
  })
})
describe('what this device keeps', () => {
  test('holds no secret and no title in the clear', async () => {
    const { store } = await fresh()
    const vault = personal(store)
    await store.updateVault(vault, { name: 'Hidden Vault Name' })
    const made = await store.create(vault, login(TITLE, { password: SECRET }))
    await store.update(made.id, () => login(TITLE, { password: `${SECRET}!` }))
    await store.setHibpKey('hibp-key-value')
    await store.useLock('pin', '424242')
    const kept = await everythingKept()
    for (const plain of [PASSWORD, SECRET, TITLE, 'Hidden Vault Name', 'hibp-key-value', '424242'])
      expect(kept).not.toContain(plain)
    expect(kept).toContain('"pending":true')
  })
  test('the HIBP key is kept sealed and read back after a restart', async () => {
    const { store } = await fresh()
    expect(await store.hibpKey()).toBe('')
    await store.setHibpKey('  abc  ')
    expect(await (await reopened()).hibpKey()).toBe('abc')
    await store.setHibpKey('')
    expect(await store.hibpKey()).toBe('')
  })
})
