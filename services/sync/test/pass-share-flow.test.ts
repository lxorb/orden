import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import type { Item, Login, Role } from '@orden/pass/types'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { call, type TestEnv, testEnv } from './harness'
import { content, type Device, FAST, Flow, kit, type Kit, login, names, ORIGIN, PASSWORD } from './pass-flow'
import { anId, pass, passCall, type Person, person } from './pass-fakes'

const HOUR = 3600e3
let env: TestEnv
let k: Kit
let ada: Person
let bob: Person
let cy: Person
let flow: Flow
beforeEach(async () => {
  env = testEnv()
  k = await kit()
  ada = await person(env, 'ada@example.com')
  bob = await person(env, 'bob@example.com')
  cy = await person(env, 'cy@example.com')
  flow = new Flow(env, k, ada)
})
afterEach(() => vi.useRealTimers())
const apiOf = (who: Person) => flow.apiOf(who)
const synced = (device: Device, who: Person) => flow.synced(device, who)
const sharing = (device: Device, who: Person) => flow.sharing(device, who)
const deviceOf = (who: Person) => flow.deviceOf(who)
const family = () => flow.family()
const checked = (device: Device, who: Person, email: string) => flow.checked(device, who, email)
const invited = (a: Device, vault: string, email: string, role: Role) => flow.invited(a, vault, email, role)
const accepted = (device: Device, who: Person, vault: string) => flow.accepted(device, who, vault)
const joined = (a: Device, vault: string, who: Person, role: Role) => flow.joined(a, vault, who, role)
async function historyOf(device: Device, vault: string, id: string): Promise<string[]> {
  const box = device.held!.vaults.get(vault)!
  const passwords: string[] = []
  for (const version of device.rows.versionRows.filter((one) => one.vault === vault && one.id === id)) {
    const opened = await k.openVersion(box.key, vault, id, version.rev, version.key, version.body)
    passwords.push((opened.envelope.content as Login).password)
  }
  return passwords.sort()
}
describe('sharing a vault', () => {
  test('with somebody who has Pass: invited, accepted, and the items open for them', async () => {
    const { a, vault, id } = await family()
    const b = await deviceOf(bob)
    expect(await invited(a, vault, 'Bob@Example.com', 'editor')).toBe('pending')
    expect(await synced(b, bob)).toBe('synced')
    const [invite] = await k.invitesOf(b.rows)
    expect(invite).toMatchObject({ vault, from: ada.email, role: 'editor' })
    expect((await k.invitedMeta(b.held!, invite!))?.name).toBe('Family')
    const bobsKey = { pub: b.held!.opened.pair.pub, signPub: b.held!.opened.signer!.pub }
    expect((await k.personFor(sharing(a, ada), bob.email)).code).toBe(await k.codeOf(bobsKey))
    expect(names(b)).not.toContain('Family')
    await accepted(b, bob, vault)
    expect(names(b)).toContain('Family')
    expect(content(b, id)).toMatchObject({ title: 'Bank', password: 'one' })
    expect(await k.invitesOf(b.rows)).toEqual([])
    const members = await apiOf(ada).members(vault)
    expect(members.map((one) => [one.email, one.role, one.state])).toEqual([
      [ada.email, 'owner', 'active'],
      [bob.email, 'editor', 'active'],
    ])
  })
  test('with somebody who has no Pass yet: pending, confirmed once they make one, then accepted', async () => {
    const { a, vault, id } = await family()
    expect(await invited(a, vault, cy.email, 'viewer')).toBe('pending')
    const waiting = async () => (await apiOf(ada).members(vault)).find((one) => one.email === cy.email)
    expect(await waiting()).toMatchObject({ state: 'pending', pub: null })
    const nobody = await k.personFor(sharing(a, ada), cy.email)
    await expect(k.confirmedMember(sharing(a, ada), vault, nobody, 'viewer')).rejects.toThrow()
    const c = await deviceOf(cy)
    expect(await waiting()).toMatchObject({ state: 'confirm', pub: c.held!.opened.pair.pub })
    expect((await k.invitesOf(c.rows))[0]?.key).toBe(null)
    const unchecked = await k.personFor(sharing(a, ada), cy.email)
    await expect(k.confirmedMember(sharing(a, ada), vault, unchecked, 'viewer')).rejects.toThrow()
    await k.confirmedMember(sharing(a, ada), vault, await checked(a, ada, cy.email), 'viewer')
    expect(await synced(c, cy)).toBe('synced')
    const [invite] = await k.invitesOf(c.rows)
    expect(invite?.key).not.toBe(null)
    expect((await k.invitedMeta(c.held!, invite!))?.name).toBe('Family')
    await accepted(c, cy, vault)
    expect(content(c, id).title).toBe('Bank')
    expect(c.vaults.find((one) => one.name === 'Family')?.role).toBe('viewer')
  })
  test('declined, it goes away', async () => {
    const { a, vault } = await family()
    const b = await deviceOf(bob)
    await invited(a, vault, bob.email, 'editor')
    await apiOf(bob).decline(vault)
    expect(await synced(b, bob)).toBe('synced')
    expect(await k.invitesOf(b.rows)).toEqual([])
    expect((await apiOf(ada).members(vault)).map((one) => one.email)).toEqual([ada.email])
  })
  test('made a viewer, gives back what the account refuses, keeps it as a version and reads on', async () => {
    const { a, vault, id } = await family()
    const kept = await a.create(vault, login('Kept'))
    expect(await synced(a, ada)).toBe('synced')
    const b = await joined(a, vault, bob, 'editor')
    await apiOf(ada).setRole(vault, bob.email, 'viewer')
    const saying = (password: string) => (one: Item) => ({ ...one, content: { ...one.content, password } as Login })
    await b.change(id, saying('mine'))
    await b.remove(kept)
    const made = await b.create(vault, login('Made'))
    await a.change(id, saying('two'))
    expect(await synced(a, ada)).toBe('synced')
    expect(await synced(b, bob)).toBe('synced')
    expect(b.pending()).toEqual([])
    expect(content(b, id).password).toBe('two')
    expect(b.items.map((one) => one.id).sort()).toEqual([id, kept, made].sort())
    expect(b.vaults.find((one) => one.id === b.item(made).vault)).toMatchObject({ role: 'owner', shared: false })
    expect((await apiOf(ada).allVaultItems(vault)).some((one) => one.id === made)).toBe(false)
    for (const password of ['three', 'four']) {
      await a.change(id, saying(password))
      expect(await synced(a, ada)).toBe('synced')
      expect(await synced(b, bob)).toBe('synced')
    }
    const { key } = b.held!.vaults.get(vault)!
    const said = b.rows.versionRows
      .filter((one) => one.id === id)
      .map(async (one) => (await k.openVersion(key, vault, id, one.rev, one.key, one.body)).envelope.content)
    expect((await Promise.all(said)).map((one) => (one as Login).password)).toContain('mine')
    await expect(b.create(vault, login('More'))).rejects.toThrow()
  })
  test('an item moved out of it is not changed by a member, nor is an unsent edit moved into it (lxorb/orden-issues#2689)', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    const saying = (password: string) => (one: Item) => ({ ...one, content: { ...one.content, password } as Login })
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await a.move(id, own)
    await b.change(id, saying('of the member'))
    for (const [device, who] of [
      [a, ada],
      [b, bob],
      [a, ada],
      [again, ada],
    ] as const)
      await synced(device, who)
    const [lasted] = b.items
    expect(lasted?.id).not.toBe(id)
    expect(lasted?.content).toMatchObject({ password: 'of the member' })
    for (const one of [a, again]) expect(one.item(id)).toMatchObject({ vault: own, content: { password: 'one' } })
    const work = await a.makeVault('Work')
    await a.move(id, work)
    for (const device of [a, again]) expect(await synced(device, ada)).toBe('synced')
    for (const one of [a, again]) expect(one.item(id)).toMatchObject({ vault: work, content: { password: 'one' } })
    await b.remove(lasted?.id ?? '')
    await synced(b, bob)
    await synced(a, ada)
    await synced(again, ada)
    await again.move(id, vault)
    await a.change(id, saying('unsent'))
    for (const [device, who] of [
      [again, ada],
      [a, ada],
      [b, bob],
    ] as const)
      expect(await synced(device, who)).toBe('synced')
    expect(b.items.map((one) => (one.content as Login).password)).toEqual(['one'])
    expect(a.items.map((one) => [one.vault === vault, (one.content as Login).password]).sort()).toEqual([
      [false, 'unsent'],
      [true, 'one'],
    ])
    const unsent = a.items.find((one) => one.vault !== vault)!
    expect(await historyOf(a, unsent.vault, unsent.id)).toEqual(['one'])
  })
  test('an item moved back while a member learns that it was moved out is there for the member', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    await a.move(id, own)
    expect(await synced(a, ada)).toBe('synced')
    const { rev } = (await a.rows.item(own, id))!
    await a.move(id, vault)
    const { key, body, keyVersion } = (await a.rows.item(vault, id))!
    await b.change(id, (one) => ({ ...one, content: { ...one.content, password: 'of the member' } as Login }))
    flow.tamper = async ({ method, url }, answer) => {
      if (method !== 'PUT' || !url.includes(id)) return answer
      flow.tamper = null
      await apiOf(ada).moveItem(own, id, { to: vault, rev, key, body, keyVersion, trashed: false })
      return answer
    }
    expect(await synced(b, bob)).toBe('synced')
    expect(b.items.map((one) => one.id)).toContain(id)
  })
  test('an attachment stays when its item is moved to where the account has the item already', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    const file = { id: crypto.randomUUID(), name: 'scan.pdf', type: 'application/pdf', size: 1, key: '' }
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    await again.move(id, own)
    const { key, body, keyVersion } = (await again.rows.item(own, id))!
    expect(await apiOf(ada).putItem(own, id, { rev: 0, key, body, keyVersion })).toMatchObject({ ok: true })
    await b.change(id, (one) => ({ ...one, attachments: [file] }))
    expect(await synced(b, bob)).toBe('synced')
    await a.move(id, own)
    await synced(a, ada)
    expect(await synced(a, ada)).toBe('synced')
    expect((await apiOf(ada).allVaultItems(vault)).map((one) => one.deleted)).toEqual([false])
    await expect(a.move(id, vault)).rejects.toMatchObject({ cause: 'pass: the item is in that vault already' })
    await synced(b, bob)
    expect(b.item(id).attachments.map((one) => one.id)).toEqual([file.id])
  })
  test('a password others replace while this device has something unsent stays in its history', async () => {
    const { a, id, vault } = await family()
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    const next = { password: 'two' } as Login
    await a.change(id, (one) => ({ ...one, content: { ...one.content, ...next }, modified: one.modified + 1 }))
    await synced(a, ada)
    await again.change(id, (one) => ({ ...one, pinned: true }))
    expect(await synced(again, ada)).toBe('synced')
    expect(again.item(id)).toMatchObject({ pinned: true, content: { password: 'two' } })
    expect(again.rows.versionRows.filter((one) => one.vault === vault && one.id === id)).toHaveLength(1)
  })
  test('an item whose sending was never answered is still shown to somebody who became a viewer since', async () => {
    const { a, vault } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const made = await b.create(vault, login('Router'))
    flow.tamper = ({ method, url }, answer) =>
      method === 'PUT' && url.endsWith(made) ? Response.json({ error: 'not now' }, { status: 400 }) : answer
    expect(await synced(b, bob)).toBe('unsent')
    flow.tamper = null
    await apiOf(ada).setRole(vault, bob.email, 'viewer')
    await synced(b, bob)
    await synced(a, ada)
    expect(a.item(made).vault).toBe(vault)
    expect(b.item(made).vault).toBe(vault)
  })
  test('an item the account has where this device threw away its own unsent one is shown there again', async () => {
    const { a, id } = await family()
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    await a.move(id, own)
    await synced(a, ada)
    await again.move(id, own)
    again.rows.keyringRow!.pending = true
    flow.tamper = ({ method, url }, answer) =>
      method === 'PUT' && url.endsWith('/keyring') ? Response.json({ error: 'not now' }, { status: 400 }) : answer
    expect(await synced(again, ada)).toBe('unsent')
    flow.tamper = null
    await again.remove(id)
    expect(await synced(again, ada)).toBe('synced')
    expect(await apiOf(ada).allVaultItems(own)).toHaveLength(1)
    expect(again.item(id).vault).toBe(own)
  })
  test('an item deleted while its move into a vault is refused stays deleted', async () => {
    const { a, vault } = await family()
    const member = await joined(a, vault, bob, 'editor')
    const own = member.vaults.find((one) => one.name === 'Personal')!.id
    const id = await member.create(own, login('Mine'))
    await synced(member, bob)
    await k.roleGiven(sharing(a, ada), vault, bob.email, 'viewer')
    await member.move(id, vault)
    flow.tamper = async ({ url }, answer) => {
      if (url.endsWith('/move')) await member.remove(id)
      return answer
    }
    expect(await synced(member, bob)).toBe('synced')
    expect(member.items.map((one) => one.id)).not.toContain(id)
    expect(await apiOf(bob).allVaultItems(own)).toEqual([])
  })
  test('an item deleted after a change whose answer never came stays deleted, unless somebody else changed it', async () => {
    const { a, vault, id } = await family()
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    const lostChange = async (note: string) => {
      await a.change(id, (now) => ({ ...now, content: { ...now.content, note } }))
      flow.tamper = ({ method }, answer) => {
        if (method === 'PUT') throw new TypeError('the answer was lost')
        return answer
      }
      await expect(synced(a, ada)).rejects.toThrow('lost')
      flow.tamper = null
    }
    await lostChange('mine')
    await synced(again, ada)
    await again.change(id, (now) => ({ ...now, content: { ...now.content, note: 'theirs' } }))
    await synced(again, ada)
    await a.remove(id)
    expect(await synced(a, ada)).toBe('synced')
    expect(a.item(id).content.note).toBe('theirs')
    await lostChange('mine again')
    await a.remove(id)
    expect(await synced(a, ada)).toBe('synced')
    expect((await apiOf(ada).allVaultItems(vault)).some((one) => one.id === id && !one.deleted)).toBe(false)
  })
  test.each([
    ['stays deleted', 'this device', false],
    ['stays deleted', 'another device', false],
    ['comes back with what somebody else wrote', 'another device', true],
  ])(
    'an item deleted after a change whose answer never came %s when %s renewed the key first (lxorb/orden-issues#3099)',
    async (_, who, isBack) => {
      const { a, vault, id } = await family()
      await joined(a, vault, bob, 'editor')
      const again = new k.TestDevice(FAST)
      await synced(again, ada)
      expect(await again.unlock(PASSWORD)).toBe(true)
      await synced(again, ada)
      const noted = (note: string) => (now: Item) => ({ ...now, content: { ...now.content, note } })
      await a.change(id, noted('mine'))
      flow.tamper = ({ method }, answer) => {
        if (method === 'PUT') throw new TypeError('the answer was lost')
        return answer
      }
      await expect(synced(a, ada)).rejects.toThrow('lost')
      flow.tamper = null
      await a.remove(id)
      await synced(again, ada)
      if (isBack) {
        await again.change(id, noted('theirs'))
        await synced(again, ada)
      }
      await k.removedMember(sharing(who === 'this device' ? a : again, ada), vault, bob.email)
      a.lock()
      await synced(a, ada)
      expect((await apiOf(ada).allVaultItems(vault)).map((one) => one.id)).toContain(id)
      expect(await a.unlock(PASSWORD)).toBe(true)
      expect(await synced(a, ada)).toBe('synced')
      expect(await synced(again, ada)).toBe('synced')
      for (const one of [a, again]) expect(one.items.some((item) => item.id === id)).toBe(isBack)
      expect((await apiOf(ada).allVaultItems(vault)).some((one) => one.id === id)).toBe(isBack)
    },
  )
  test('an item pinned by another device stays when this one put it in the trash, heard no answer and deleted it', async () => {
    const { a, vault, id } = await family()
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    await again.change(id, (now) => ({ ...now, pinned: true }))
    expect(await synced(again, ada)).toBe('synced')
    await a.change(id, (now) => ({ ...now, trashed: 5 }))
    flow.tamper = ({ method }, answer) => {
      if (method === 'PUT') throw new TypeError('the answer was lost')
      return answer
    }
    await expect(synced(a, ada)).rejects.toThrow('lost')
    flow.tamper = null
    await a.remove(id)
    for (const one of [a, again, a]) expect(await synced(one, ada)).toBe('synced')
    for (const one of [a, again]) expect(one.items.find((item) => item.id === id)).toMatchObject({ pinned: true })
    expect((await apiOf(ada).allVaultItems(vault)).map((one) => one.id)).toContain(id)
  })
  test('an item moved, changed and moved back while the account does not answer is the same on all devices', async () => {
    const { a, id, vault } = await family()
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    flow.tamper = ({ method }, answer) => {
      if (method === 'POST') throw new TypeError('Failed to fetch')
      return answer
    }
    await a.move(id, own)
    await expect(synced(a, ada)).rejects.toThrow(TypeError)
    flow.tamper = ({ method }, answer) => {
      if (method === 'PUT') throw new TypeError('Failed to fetch')
      return answer
    }
    const next = { password: 'two' } as Login
    await a.change(id, (one) => ({ ...one, content: { ...one.content, ...next }, modified: one.modified + 1 }))
    await expect(synced(a, ada)).rejects.toThrow(TypeError)
    await a.move(id, vault)
    flow.tamper = null
    await synced(a, ada)
    expect(await synced(a, ada)).toBe('synced')
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    for (const one of [a, again]) {
      expect(one.items.map((it) => (it.content as Login).password)).toEqual(['two'])
    }
    expect(a.items.map((one) => [one.vault, one.id])).toEqual(again.items.map((one) => [one.vault, one.id]))
    const live = env.db.prepare('select id from pass_items where deleted_at is null').all()
    expect(live).toHaveLength(1)
  })
  test('a file still to be sent goes to its item where another device moved it, though an edit is kept apart', async () => {
    const { a, vault } = await family()
    await joined(a, vault, bob, 'editor')
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    const file = { id: crypto.randomUUID(), name: 'scan.pdf', type: 'application/pdf', size: 1, key: '' }
    const id = await a.create(own, login('Deed'))
    await synced(a, ada)
    await a.change(id, (one) => ({ ...one, attachments: [file] }))
    await synced(a, ada)
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    const waiting = { item: id, file: file.id, parts: 1, gone: null }
    again.rows.meta.set('files-waiting', [waiting])
    await again.change(id, (one) => ({ ...one, content: { ...one.content, password: 'unsent' } as Login }))
    await a.move(id, vault)
    expect(await synced(a, ada)).toBe('synced')
    await synced(again, ada)
    expect(again.item(id)).toMatchObject({ vault, attachments: [{ id: file.id }] })
    expect(again.items.map((one) => (one.content as Login).password)).toContain('unsent')
    expect(again.rows.meta.get('files-waiting')).toEqual([waiting])
  })
  test('an unsent item outlasts its vault though the account has it where it goes', async () => {
    const { a, id } = await family()
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    const trip = await a.makeVault('Trip')
    expect(await synced(a, ada)).toBe('synced')
    const again = new k.TestDevice(FAST)
    await synced(again, ada)
    expect(await again.unlock(PASSWORD)).toBe(true)
    await synced(again, ada)
    await again.move(id, trip)
    await again.change(id, (one) => ({ ...one, content: { ...one.content, username: 'unsent' } as Login }))
    await a.removeVault(trip)
    await a.move(id, own)
    expect(await synced(a, ada)).toBe('synced')
    await synced(again, ada)
    for (const device of [again, a]) expect(await synced(device, ada)).toBe('synced')
    for (const one of [a, again]) {
      const said = one.items.map((it) => (it.content as Login).username)
      const { key } = one.held!.vaults.get(own)!
      for (const it of one.rows.versionRows.filter((row) => row.vault === own)) {
        const { envelope } = await k.openVersion(key, own, it.id, it.rev, it.key, it.body)
        said.push((envelope.content as Login).username)
      }
      expect(said).toContain('unsent')
    }
  })
  test.each<[string, (b: Device, id: string) => Promise<void>]>([
    ['deleted', (b, id) => b.remove(id)],
    ['moved out', async (b, id) => b.move(id, await b.makeVault('Mine'))],
  ])('an item is gone for the others when it was %s before the account answered that it has it', async (_how, act) => {
    const { a, vault } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const id = await b.create(vault, login('Made'))
    flow.tamper = ({ method, url }, answer) => {
      if (method === 'PUT' && url.includes(id)) throw new TypeError('Failed to fetch')
      return answer
    }
    await expect(synced(b, bob)).rejects.toThrow(TypeError)
    flow.tamper = null
    expect(await synced(a, ada)).toBe('synced')
    await act(b, id)
    expect(await synced(b, bob)).toBe('synced')
    expect(await synced(a, ada)).toBe('synced')
    expect(a.items.some((one) => one.id === id)).toBe(false)
    const live = env.db.prepare('select vault_id from pass_items where id = ? and deleted_at is null').all(id)
    expect(live).toEqual(b.items.filter((one) => one.id === id).map((one) => ({ vault_id: one.vault })))
  })
  test('a vault deleted before the account answered that it has it is gone there', async () => {
    const b = await deviceOf(bob)
    const trip = await b.makeVault('Trip')
    flow.tamper = ({ method }, answer) => {
      if (method === 'PUT') throw new TypeError('Failed to fetch')
      return answer
    }
    await expect(synced(b, bob)).rejects.toThrow(TypeError)
    flow.tamper = null
    await b.removeVault(trip)
    expect(await synced(b, bob)).toBe('synced')
    expect(names(b)).not.toContain('Trip')
    const live = env.db.prepare('select id from pass_vaults where id = ? and deleted_at is null').all(trip)
    expect(live).toEqual([])
  })
  test('roles change, and the change reaches the member', async () => {
    const { a, vault } = await family()
    const b = await joined(a, vault, bob, 'editor')
    await apiOf(ada).setRole(vault, bob.email, 'viewer')
    expect(await synced(b, bob)).toBe('synced')
    expect(b.vaults.find((one) => one.name === 'Family')?.role).toBe('viewer')
    await expect(apiOf(bob).setRole(vault, ada.email, 'viewer')).rejects.toThrow()
  })
})
describe('removing a member', () => {
  type Rotate = (vault: string, sent: { members: Record<string, string> }) => Promise<unknown>
  const rotating = ({ api }: ReturnType<typeof sharing>) => api as typeof api & { rotate: Rotate }
  test.each([
    [409, 'a new key covers every member and every item'],
    [413, 'too large'],
    [503, 'busy'],
  ])(
    'is done at once, also where the new key is answered %i, and the next manager makes one',
    async (status, error) => {
      const { a, vault, id } = await family()
      const b = await joined(a, vault, bob, 'editor')
      const c = await joined(a, vault, cy, 'manager')
      const real = sharing(a, ada)
      const rotate = () => Promise.reject(new k.Refused(status, error, { error }))
      const api = Object.assign(Object.create(real.api) as typeof real.api, { rotate })
      const done = k.removedMember({ ...real, api }, vault, bob.email)
      await (status === 413 ? expect(done).rejects.toThrow() : done)
      await expect(apiOf(bob).allVaultItems(vault)).rejects.toThrow()
      const old = b.held!.vaults.get(vault)!.key
      expect(await synced(c, cy)).toBe('synced')
      expect(await k.keysRenewed(sharing(c, cy))).toBe(true)
      expect(await synced(c, cy)).toBe('synced')
      expect(await k.keysRenewed(sharing(c, cy))).toBe(false)
      const [row] = await apiOf(ada).allVaultItems(vault)
      expect(row?.keyVersion).toBe(2)
      await expect(k.openItem(old, vault, id, row!.key, row!.body, 2)).rejects.toThrow()
      expect(await synced(a, ada)).toBe('synced')
      expect(content(a, id).title).toBe('Bank')
    },
  )
  test('is done at once, also where an item does not open, and the key is new once that item is gone', async () => {
    const { a, vault } = await family()
    await joined(a, vault, bob, 'editor')
    const shut = anId()
    expect((await pass(env).item(bob, vault, shut)).status).toBe(200)
    await expect(k.removedMember(sharing(a, ada), vault, bob.email)).rejects.toThrow('could not be opened')
    await expect(apiOf(bob).allVaultItems(vault)).rejects.toThrow()
    expect(await synced(a, ada)).toBe('synced')
    expect(await k.keysRenewed(sharing(a, ada))).toBe(false)
    expect(await synced(a, ada)).toBe('synced')
    flow.seen.length = 0
    expect(await k.keysRenewed(sharing(a, ada))).toBe(false)
    expect(flow.seen).toEqual([])
    expect((await passCall(env, ada, 'DELETE', `/items/${vault}/${shut}?rev=1`)).status).toBe(200)
    expect(await synced(a, ada)).toBe('synced')
    expect(await k.keysRenewed(sharing(a, ada))).toBe(true)
  })
  test.each([
    [503, 2],
    [413, 1],
  ])('asks for the new key after two syncs, both answered %i, %i times', async (status, times) => {
    const { a, vault } = await family()
    await joined(a, vault, bob, 'editor')
    await apiOf(bob).removeMember(vault, bob.email)
    const rotate = vi.fn(() => Promise.reject(new k.Refused(status, 'no', { error: 'no' })))
    for (let round = 0; round < 2; round++) {
      expect(await synced(a, ada)).toBe('synced')
      const real = sharing(a, ada)
      const api = Object.assign(Object.create(real.api) as typeof real.api, { rotate })
      expect(await k.keysRenewed({ ...real, api })).toBe(false)
    }
    expect(rotate).toHaveBeenCalledTimes(times)
  })
  test('renews the vault key, so what is written after cannot be opened with the old one', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const c = await joined(a, vault, cy, 'editor')
    const old = b.held!.vaults.get(vault)!.key
    await a.change(id, (one) => ({
      ...one,
      content: { ...one.content, password: 'two' } as Login,
      modified: Date.now(),
    }))
    expect(await synced(a, ada)).toBe('synced')
    await a.change(id, (one) => ({
      ...one,
      content: { ...one.content, note: 'unsent' },
      modified: Date.now(),
    }))
    expect(a.rows.versionRows.length).toBeGreaterThan(0)
    await k.removedMember(sharing(a, ada), vault, bob.email)
    expect(await synced(a, ada)).toBe('synced')
    const box = a.held!.vaults.get(vault)!
    expect(box.row.keyVersion).toBe(2)
    for (const version of a.rows.versionRows.filter((one) => one.vault === vault)) {
      const { id: at, rev, key, body } = version
      const opened = await k.openVersion(box.key, vault, at, rev, key, body)
      expect(opened.envelope.content.title).toBe('Bank')
    }
    const fresh = await a.create(vault, login('After', { password: 'new' }))
    expect(await synced(a, ada)).toBe('synced')
    expect(a.pending()).toEqual([])
    const rows = await apiOf(ada).allVaultItems(vault)
    expect(rows.every((one) => one.keyVersion === 2)).toBe(true)
    const after = rows.find((one) => one.id === fresh)!
    await expect(k.openItem(old, vault, fresh, after.key, after.body, after.keyVersion)).rejects.toThrow()
    expect(await synced(b, bob)).toBe('synced')
    expect(names(b)).not.toContain('Family')
    expect(b.items.map((one) => one.id)).not.toContain(id)
    await expect(apiOf(bob).allVaultItems(vault)).rejects.toThrow()
    expect(await synced(c, cy)).toBe('synced')
    expect(content(c, fresh).password).toBe('new')
    expect(content(c, id)).toMatchObject({ password: 'two', note: 'unsent' })
    const again = new k.TestDevice(FAST)
    expect(await synced(again, ada)).toBe('synced')
    expect(await again.unlock(PASSWORD)).toBe(true)
    expect(await synced(again, ada)).toBe('synced')
    expect(content(again, fresh).title).toBe('After')
    expect(content(again, id).note).toBe('unsent')
  })
  test('leaves them what they had not sent yet, with its history, in a vault of their own, and nothing else', async () => {
    const { a, vault, id } = await family()
    const kept = await a.create(vault, login('Kept'))
    expect(await synced(a, ada)).toBe('synced')
    const b = await joined(a, vault, bob, 'editor')
    await b.change(id, (one) => ({ ...one, content: { ...one.content, password: 'mine' } as Login }))
    await b.create(vault, login('Made'))
    await b.remove(kept)
    b.lock()
    await k.removedMember(sharing(a, ada), vault, bob.email)
    await synced(b, bob)
    expect(await b.unlock(PASSWORD)).toBe(true)
    await synced(b, bob)
    expect(await synced(b, bob)).toBe('synced')
    expect(b.pending()).toEqual([])
    expect(names(b)).toEqual(['Personal'])
    expect(b.items.map((one) => one.content.title).sort()).toEqual(['Bank', 'Made'])
    expect(b.items.map((one) => one.id)).not.toContain(kept)
    const mine = b.items.find((one) => one.content.title === 'Bank')!
    expect(mine.content).toMatchObject({ password: 'mine' })
    expect(await historyOf(b, mine.vault, mine.id)).toEqual(['one'])
    expect((await apiOf(ada).allVaultItems(vault)).map((one) => one.id).sort()).toEqual([id, kept].sort())
  })
  test('words refused to a viewer outlast an item others delete (lxorb/orden-issues#3281)', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    await apiOf(ada).setRole(vault, bob.email, 'viewer')
    await b.change(id, (one) => ({ ...one, content: { ...one.content, password: 'mine' } as Login }))
    await synced(b, bob)
    expect(content(b, id).password).toBe('one')
    await a.remove(id)
    await synced(a, ada)
    await synced(b, bob)
    expect(b.items.map((one) => (one.content as Login).password)).toEqual(['mine'])
  })
  test('gives back what they had moved in, whole, and what was refused, but not what others wrote since', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const own = b.vaults.find((one) => one.name === 'Personal')!.id
    const saying = (password: string) => (one: Item) => ({ ...one, content: { ...one.content, password } as Login })
    const file = { id: crypto.randomUUID(), name: 'scan.pdf', type: 'application/pdf', size: 1, key: '' }
    const moved = await b.create(own, login('Moved', { password: 'one' }))
    await synced(b, bob)
    await b.change(moved, (one) => ({ ...saying('two')(one), attachments: [file] }))
    await b.change(id, (one) => ({ ...saying('mine')(one), attachments: [{ ...file, id: 'refused' }] }))
    b.rows.meta.set('files-waiting', [{ item: id, file: 'refused', parts: 1, gone: null }])
    await apiOf(ada).setRole(vault, bob.email, 'viewer')
    await synced(b, bob)
    await a.change(id, saying('theirs'))
    await synced(a, ada)
    await synced(b, bob)
    expect(content(b, id).password).toBe('theirs')
    await apiOf(ada).setRole(vault, bob.email, 'editor')
    await synced(b, bob)
    await k.removedMember(sharing(a, ada), vault, bob.email)
    await b.move(moved, vault)
    await synced(b, bob)
    expect(await synced(b, bob)).toBe('synced')
    expect(b.item(moved)).toMatchObject({ vault: own, attachments: [{ id: file.id }] })
    expect(b.rows.versionRows.some((one) => one.vault === own && one.id === moved)).toBe(true)
    expect(b.items.map((one) => (one.content as Login).password).sort()).toEqual(['mine', 'two'])
    expect((await apiOf(bob).allVaultItems(own)).filter((one) => !one.deleted)).toHaveLength(2)
  })
  test('an item that left keeps its earlier words, also when its vault is shared anew (lxorb/orden-issues#3281)', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const said = async () => (await b.history(id)).map((one) => (one.content as Login).password)
    await b.change(id, (one) => ({ ...one, content: { ...one.content, password: 'two' } as Login }))
    await b.move(id, b.vaults.find((one) => one.name === 'Personal')!.id)
    await synced(b, bob)
    await k.removedMember(sharing(a, ada), vault, bob.email)
    await synced(b, bob)
    expect(names(b)).toEqual(['Personal'])
    expect(await said()).toEqual(['one'])
    await synced(a, ada)
    await invited(a, vault, bob.email, 'editor')
    await accepted(b, bob, vault)
    expect(names(b)).toContain('Family')
    expect(await said()).toEqual(['one'])
  })
  test('an item that left does not tell what its vault hid from its viewers (lxorb/orden-issues#3281)', async () => {
    const { a, vault, id } = await family()
    const hiding = { hidePasswordsFromViewers: true }
    a.rows.write({ vaults: [await k.changedVaultRow(a.held!.vaults.get(vault), hiding)] })
    const open = await a.makeVault('Open')
    await synced(a, ada)
    const b = await joined(a, vault, bob, 'viewer')
    await invited(a, open, bob.email, 'editor')
    await accepted(b, bob, open)
    await a.change(id, (one) => ({ ...one, content: { ...one.content, password: 'two' } as Login }))
    await synced(a, ada)
    await synced(b, bob)
    expect(await b.history(id)).toHaveLength(1)
    await a.move(id, open)
    await synced(a, ada)
    await synced(b, bob)
    expect(b.item(id).vault).toBe(open)
    expect([await a.history(id), await b.history(id)].map((one) => one.length)).toEqual([1, 0])
  })
  test('never puts it in a vault another device shared meanwhile', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const own = b.vaults.find((one) => one.name === 'Personal')!.id
    const other = new k.TestDevice(FAST)
    await synced(other, bob)
    expect(await other.unlock(PASSWORD)).toBe(true)
    await synced(other, bob)
    const c = await deviceOf(cy)
    await flow.invited(other, own, cy.email, 'viewer', bob)
    await accepted(c, cy, own)
    await b.change(id, (one) => ({ ...one, content: { ...one.content, password: 'mine' } as Login }))
    await k.removedMember(sharing(a, ada), vault, bob.email)
    await synced(b, bob)
    expect(await synced(b, bob)).toBe('synced')
    const [kept] = b.items
    expect(content(b, kept!.id).password).toBe('mine')
    expect(b.vaults.find((one) => one.id === kept!.vault)).toMatchObject({ name: 'Private', shared: false })
    await synced(c, cy)
    expect(c.items).toEqual([])
  })
  test('wraps the new key to nobody it took out, however long the account keeps listing them', async () => {
    const { a, vault } = await family()
    await joined(a, vault, bob, 'editor')
    await joined(a, vault, cy, 'editor')
    const real = sharing(a, ada)
    const before = await real.api.members(vault)
    const sentTo: string[][] = []
    const held = rotating(real)
    const rotate = held.rotate.bind(held)
    const members = held.members.bind(held)
    const api = Object.assign(Object.create(held) as typeof held, {
      members: async (asked: string) => {
        const now = await members(asked)
        const kept = before.filter((one) => !now.some((there) => there.email === one.email))
        return [...now, ...kept]
      },
      rotate: async (asked: string, sent: { members: Record<string, string> }) => {
        sentTo.push(Object.keys(sent.members))
        return await rotate(asked, sent)
      },
    })
    await k.removedMember({ ...real, api }, vault, bob.email)
    expect(sentTo.length).toBeGreaterThan(0)
    for (const one of sentTo) {
      expect(one).not.toContain(bob.email)
      expect(one).toContain(cy.email)
    }
  })
  test('ends well for two managers who take the same person out at once', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'manager')
    await joined(a, vault, cy, 'editor')
    expect(await synced(b, bob)).toBe('synced')
    await k.removedMember(sharing(a, ada), vault, cy.email)
    await k.removedMember(sharing(b, bob), vault, cy.email)
    expect(await synced(b, bob)).toBe('synced')
    expect(b.held!.vaults.get(vault)!.row.keyVersion).toBe(2)
    expect(content(b, id).password).toBe('one')
  })
  test('also renews the key of an invitation still waiting, which keeps working', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const c = await deviceOf(cy)
    await invited(a, vault, cy.email, 'viewer')
    await k.removedMember(sharing(a, ada), vault, bob.email)
    expect(await synced(b, bob)).toBe('synced')
    expect(await synced(c, cy)).toBe('synced')
    const [invite] = await k.invitesOf(c.rows)
    expect((await k.invitedMeta(c.held!, invite!))?.name).toBe('Family')
    await accepted(c, cy, vault)
    expect(content(c, id).title).toBe('Bank')
  })
})
describe('a member’s history after the key is renewed', () => {
  async function edited(a: Device, id: string, password: string) {
    await a.change(id, (one) => ({
      ...one,
      content: { ...one.content, password } as Login,
      modified: Date.now(),
    }))
    expect(await synced(a, ada)).toBe('synced')
  }
  async function renewed() {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    await joined(a, vault, cy, 'editor')
    await edited(a, id, 'two')
    expect(await synced(b, bob)).toBe('synced')
    expect(await historyOf(b, vault, id)).toEqual(['one'])
    await edited(a, id, 'three')
    return { a, b, vault, id }
  }
  test('still opens on another member’s device under the new key', async () => {
    const { a, b, vault, id } = await renewed()
    await k.removedMember(sharing(a, ada), vault, cy.email)
    expect(await synced(b, bob)).toBe('synced')
    expect(b.held!.vaults.get(vault)!.row.keyVersion).toBe(2)
    expect(content(b, id).password).toBe('three')
    expect(await historyOf(b, vault, id)).toEqual(['one', 'two'])
  })
  test('still ends with the last copy of an item deleted under the new key', async () => {
    const { a, b, vault, id } = await renewed()
    await k.removedMember(sharing(a, ada), vault, cy.email)
    expect(await synced(a, ada)).toBe('synced')
    await a.remove(id)
    expect(await synced(a, ada)).toBe('synced')
    expect(await synced(b, bob)).toBe('synced')
    expect(b.items.map((one) => one.id)).not.toContain(id)
    expect(await historyOf(b, vault, id)).toEqual(['one', 'two'])
  })
  test('does not bring back an item deleted on a device that did not know of the new key yet', async () => {
    const { a, b, vault, id } = await renewed()
    expect(await synced(b, bob)).toBe('synced')
    await b.remove(id)
    await k.removedMember(sharing(a, ada), vault, cy.email)
    expect(await synced(b, bob)).toBe('synced')
    expect(await apiOf(ada).allVaultItems(vault)).toEqual([])
    expect(b.items.map((one) => one.id)).not.toContain(id)
  })
  test('keeps the last copy of an item deleted before', async () => {
    const { a, b, vault, id } = await renewed()
    await a.remove(id)
    expect(await synced(a, ada)).toBe('synced')
    expect(await synced(b, bob)).toBe('synced')
    const before = await historyOf(b, vault, id)
    expect(before).toEqual(['one', 'two'])
    await k.removedMember(sharing(a, ada), vault, cy.email)
    expect(await synced(b, bob)).toBe('synced')
    expect(b.held!.vaults.get(vault)!.row.keyVersion).toBe(2)
    expect(await historyOf(b, vault, id)).toEqual(before)
  })
  test('is met by an item edited and moved out before it, which takes the newest password along', async () => {
    const { a, b, vault, id } = await renewed()
    expect(await synced(b, bob)).toBe('synced')
    await edited(a, id, 'four')
    const own = b.vaults.find((one) => one.name === 'Personal')!.id
    await b.change(id, (one) => ({
      ...one,
      content: { ...one.content, note: 'of the member' },
      modified: Date.now() + HOUR,
    }))
    await b.move(id, own)
    await k.removedMember(sharing(a, ada), vault, cy.email)
    expect(await synced(b, bob)).toBe('synced')
    expect(b.item(id)).toMatchObject({ vault: own, content: { password: 'four', note: 'of the member' } })
  })
  test('does not keep an item moved out from coming along when the vault was deleted here before', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'manager')
    await joined(a, vault, cy, 'editor')
    expect(await synced(a, ada)).toBe('synced')
    const own = a.vaults.find((one) => one.name === 'Personal')!.id
    await a.move(id, own)
    await a.removeVault(vault)
    await k.removedMember(sharing(b, bob), vault, cy.email)
    expect(await synced(b, bob)).toBe('synced')
    await b.change(id, (one) => ({ ...one, content: { ...one.content, password: 'four' } as Login }))
    expect(await synced(b, bob)).toBe('synced')
    expect(await synced(a, ada)).toBe('synced')
    expect(names(a)).not.toContain('Family')
    expect(a.item(id)).toMatchObject({ vault: own, content: { password: 'four' } })
  })
  test('waits while that device is locked, and opens once it is unlocked', async () => {
    const { a, b, vault, id } = await renewed()
    b.lock()
    await k.removedMember(sharing(a, ada), vault, cy.email)
    expect(await synced(b, bob)).toBe('synced')
    expect(await b.unlock(PASSWORD)).toBe(true)
    expect(await historyOf(b, vault, id)).toEqual(['one'])
    expect(await synced(b, bob)).toBe('synced')
    expect(b.held!.vaults.get(vault)!.row.keyVersion).toBe(2)
    expect(await historyOf(b, vault, id)).toEqual(['one', 'two'])
  })
})
describe('handing a vault on and leaving it', () => {
  test('the new owner owns it, the old one manages it and may leave', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    await expect(apiOf(ada).removeMember(vault, ada.email)).rejects.toThrow()
    await k.handedOn(sharing(a, ada), vault, bob.email)
    expect(await synced(a, ada)).toBe('synced')
    expect(await synced(b, bob)).toBe('synced')
    expect(a.vaults.find((one) => one.name === 'Family')?.role).toBe('manager')
    expect(b.vaults.find((one) => one.name === 'Family')?.role).toBe('owner')
    await expect(apiOf(bob).removeMember(vault, bob.email)).rejects.toThrow()
    await apiOf(ada).removeMember(vault, ada.email)
    expect(await synced(a, ada)).toBe('synced')
    expect(names(a)).not.toContain('Family')
    expect(a.items.map((one) => one.id)).not.toContain(id)
    expect((await apiOf(bob).members(vault)).map((one) => one.email)).toEqual([bob.email])
  })
  test('deleted on a device that did not know it was handed on, it comes back whole', async () => {
    const { a, vault, id } = await family()
    const b = await joined(a, vault, bob, 'editor')
    const other = new k.TestDevice(FAST)
    expect(await synced(other, ada)).toBe('synced')
    expect(await other.unlock(PASSWORD)).toBe(true)
    expect(await synced(other, ada)).toBe('synced')
    await k.handedOn(sharing(a, ada), vault, bob.email)
    await other.removeVault(vault)
    expect(names(other)).not.toContain('Family')
    expect(await synced(other, ada)).toBe('synced')
    expect(other.vaults.find((one) => one.name === 'Family')?.role).toBe('manager')
    expect(content(other, id).password).toBe('one')
    expect(await synced(b, bob)).toBe('synced')
    expect(content(b, id).password).toBe('one')
  })
})
describe('a secure link', () => {
  async function linked(views: number | null, expires = HOUR) {
    const a = new k.TestDevice(FAST)
    const personal = await a.setup(PASSWORD)
    const id = await a.create(
      personal,
      login('Wifi box', {
        password: 'hunter2',
        passkeys: [
          {
            id: 'pk1',
            rpId: 'example.com',
            rpName: 'Example',
            userName: 'ada',
            userDisplayName: 'Ada',
            userHandle: 'aGFuZGxl',
            credentialId: 'Y3JlZA',
            privateKey: 'PRIVATE-PASSKEY-SECRET',
            algorithm: -7,
            counter: 0,
            created: 1,
            note: '',
          },
        ],
      }),
    )
    expect(await synced(a, ada)).toBe('synced')
    flow.seen.length = 0
    const made = await k.madeLink(apiOf(ada), ORIGIN, a.item(id), { expires, views })
    return { a, id, made }
  }
  const opened = (id: string) =>
    call<{ body?: string; expires?: number; left?: number | null; error?: string }>(env, `/v1/pass-link/${id}`)
  test('opens to anybody with the whole address, without its passkeys’ private keys', async () => {
    const { a, id, made } = await linked(null)
    const url = new URL(made.url)
    expect(url.origin).toBe(ORIGIN)
    expect(url.pathname).toBe(`/pass-link/${made.link.id}`)
    expect(made.link.id).toMatch(/^[A-Za-z0-9_-]{22}$/)
    expect(url.hash).toMatch(/^#[A-Za-z0-9_-]{43}$/)
    const secret = url.hash.slice(1)
    for (const request of flow.seen) {
      expect(request.url).not.toContain('#')
      const text = await request.text()
      expect(text).not.toContain(secret)
      expect(text).not.toContain('hunter2')
      expect(text).not.toContain('PRIVATE-PASSKEY-SECRET')
    }
    const answer = await opened(made.link.id)
    expect(answer.status).toBe(200)
    expect(answer.json.left).toBe(null)
    const key = k.linkKeyIn(url.hash)!
    const shown = (await k.openedLink(key, made.link.id, answer.json.body!)) as Login
    expect(shown).toEqual(k.sharedContent(a.item(id).content))
    expect(shown.password).toBe('hunter2')
    expect(shown.passkeys[0]?.privateKey).toBe('')
    expect(JSON.stringify(shown)).not.toContain('PRIVATE-PASSKEY-SECRET')
    const wrong = new Uint8Array(32)
    expect(await k.openedLink(wrong, made.link.id, answer.json.body!)).toBe(null)
  })
  test('stops opening once its views are used up', async () => {
    const { made } = await linked(2)
    expect((await opened(made.link.id)).json.left).toBe(1)
    expect((await opened(made.link.id)).json.left).toBe(0)
    expect((await opened(made.link.id)).status).toBe(410)
    const [listed] = await apiOf(ada).links()
    expect(listed).toMatchObject({ id: made.link.id, views: 2, seen: 2 })
  })
  test('stops opening once it expires, and is swept with the others', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    const { made } = await linked(null, HOUR)
    expect((await opened(made.link.id)).status).toBe(200)
    vi.setSystemTime(Date.now() + 2 * HOUR)
    expect((await opened(made.link.id)).status).toBe(410)
    expect(await apiOf(ada).removeExpired()).toBe(1)
    expect(await apiOf(ada).links()).toEqual([])
    expect((await opened(made.link.id)).status).toBe(404)
  })
  test('goes along to another vault, but not with an item in the trash (lxorb/orden-issues#3292)', async () => {
    const { a, id, made } = await linked(null)
    await a.move(id, await a.makeVault('Work'))
    await synced(a, ada)
    expect((await opened(made.link.id)).status).toBe(200)
    await a.change(id, (envelope) => ({ ...envelope, trashed: Date.now() }))
    await a.move(id, await a.makeVault('Old'))
    await synced(a, ada)
    expect((await opened(made.link.id)).status).toBe(404)
  })
  test('rests while its item is in the trash, and opens again once the item is restored', async () => {
    const { a, id, made } = await linked(null)
    await a.change(id, (envelope) => ({ ...envelope, trashed: Date.now() }))
    expect(await synced(a, ada)).toBe('synced')
    expect((await opened(made.link.id)).status).toBe(410)
    await a.change(id, (envelope) => ({ ...envelope, trashed: null }))
    expect(await synced(a, ada)).toBe('synced')
    expect((await opened(made.link.id)).status).toBe(200)
  })
  test('deleted, is gone', async () => {
    const { made } = await linked(5)
    await apiOf(ada).removeLink(made.link.id)
    expect(await apiOf(ada).links()).toEqual([])
    expect((await opened(made.link.id)).status).toBe(404)
  })
})
describe('the page a secure link opens', () => {
  test('is served at /pass-link/<id>, framed by nobody, kept and told on nowhere', async () => {
    const page = testEnv({
      ASSETS: {
        fetch: (request: Request) =>
          Promise.resolve(
            new Response(new URL(request.url).pathname, {
              headers: { 'content-type': 'text/html' },
            }),
          ),
      },
    })
    const answer = await call(page, '/pass-link/AAAAAAAAAAAAAAAAAAAAAA', { host: 'app.orden.so' })
    expect(answer.text).toBe('/pass-link.html')
    expect(answer.headers.get('content-security-policy')).toBe("frame-ancestors 'none'")
    expect(answer.headers.get('x-frame-options')).toBe('DENY')
    expect(answer.headers.get('referrer-policy')).toBe('no-referrer')
    expect(answer.headers.get('cache-control')).toBe('no-store')
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff')
  })
  test('is served on the app’s own hosts only, never on a blog’s', async () => {
    const page = testEnv({
      ASSETS: {
        fetch: (request: Request) =>
          Promise.resolve(
            new Response(new URL(request.url).pathname, {
              headers: { 'content-type': 'text/html' },
            }),
          ),
      },
    })
    const path = '/pass-link/AAAAAAAAAAAAAAAAAAAAAA'
    expect((await call(page, path, { host: 'app.orden.so' })).text).toBe('/pass-link.html')
    expect((await call(page, path, { host: 'orden.so' })).headers.get('location')).toBe(
      'https://app.orden.so/pass-link/AAAAAAAAAAAAAAAAAAAAAA',
    )
    for (const host of ['ada.orden.so', 'blog.example.com']) {
      const elsewhere = await call(page, path, { host })
      expect(elsewhere.text, host).not.toBe('/pass-link.html')
      expect(elsewhere.headers.get('content-security-policy') ?? '', host).not.toContain("default-src 'none'")
    }
  })
  test.each(['stable', 'unstable'])(
    'of the %s release runs its own scripts and no other, whatever release the server is of',
    async (channel) => {
      const page = readFileSync(fileURLToPath(new URL('../../../apps/desktop/pass-link.html', import.meta.url)), 'utf8')
      const hash = /'sha256-[^']+'/.exec(page)?.[0] ?? ''
      const older = `'sha256-${'A'.repeat(43)}='`
      const pages: Record<string, string> = {
        '/pass-link.html': page.replace(hash, older),
        '/_unstable/pass-link.html': page,
      }
      const fetch = (request: Request) =>
        Promise.resolve(
          new Response(pages[new URL(request.url).pathname], { headers: { 'content-type': 'text/html' } }),
        )
      const answer = await call(testEnv({ ASSETS: { fetch } }), '/pass-link/AAAAAAAAAAAAAAAAAAAAAA', {
        host: 'app.orden.so',
        headers: { cookie: `__Host-orden-channel=${channel}` },
      })
      const own = /http-equiv="Content-Security-Policy"\s*content="([^"]*)"/.exec(answer.text)?.[1] ?? ''
      const scripts = [own, answer.headers.get('content-security-policy') ?? ''].flatMap((policy) => {
        const said = new Map(policy.split('; ').map((one) => [one.split(' ')[0], one.split(' ').slice(1)]))
        return [said.get('script-src') ?? said.get('default-src') ?? []].filter((one) => one.length)
      })
      const runs = (source: string) => scripts.every((one) => one.includes(source))
      const [its, other] = channel === 'stable' ? [older, hash] : [hash, older]
      expect([its, "'self'"].map(runs)).toEqual([true, true])
      expect([other, "'unsafe-inline'", "'unsafe-eval'", 'https:', 'https://evil.example', '*'].filter(runs)).toEqual(
        [],
      )
    },
  )
})
