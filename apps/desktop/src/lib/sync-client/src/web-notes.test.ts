import { describe, expect, test } from 'vitest'
import { Clock, ReferenceAccount, type Route, SEEDED } from '@orden/sync-core/sim'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import { firstPass } from './migrate'

const SITE = '[InternetShortcut]\nURL=https://example.com/\n'
const full = (device: FreshDevice, path: string) => `${device.space().row.root}/${path}`
const held = (device: FreshDevice) =>
  [...device.disk.files.keys()].map((path) => path.slice(full(device, '').length)).sort()
async function passes(...devices: FreshDevice[]) {
  for (let round = 0; round < 4; round += 1) for (const one of devices) await one.engine.pass('sim')
}
async function write(device: FreshDevice, path: string, words: string) {
  await device.disk.typed(full(device, path), words)
  await device.engine.created(full(device, path), false, words)
}
async function bin(device: FreshDevice, path: string) {
  await device.engine.removing(full(device, path), async () => {
    await device.disk.remove(full(device, path))
    return path
  })
}
async function shared(people: boolean, files: Record<string, string> = {}) {
  const person = (device: string) => device.split('.')[0] ?? device
  let apart = people
  const account = new ReferenceAccount(new Clock(), SEEDED, null, (device) => (apart ? person(device) : 'one'))
  const routes: Route[] = []
  const heard = {
    handle: (device: string, route: string, body: Uint8Array) => {
      routes.push(route as Route)
      return account.handle(device, route as Route, body)
    },
  }
  const join = async (id: string, has: Record<string, string> = {}) => {
    const device = await freshDevice(heard, id, has)
    expect(await firstPass(device.engine.core, device.space(), null)).toBe(true)
    return device
  }
  const ann = await join('ann.1')
  const bob = await join('bob.1', files)
  await passes(ann, bob)
  return {
    account,
    ann,
    bob,
    join,
    part: () => {
      apart = true
    },
  }
}
describe('a web note in a folder another member deletes', () => {
  test('moves to the folder around it, without passing through the trash', async () => {
    const { ann, bob } = await shared(true)
    await write(ann, 'Work/Sub/Bank.url', SITE)
    await write(ann, 'Work/Plain.md', 'plain\n')
    await passes(ann, bob)
    expect(held(bob)).toEqual(['Ideas.md', 'Plan.md', 'Work/Plain.md'])
    const removed: string[] = []
    const remove = ann.disk.remove.bind(ann.disk)
    ann.disk.remove = (path) => {
      for (const file of ann.disk.files.keys()) if (file.startsWith(path)) removed.push(file)
      return remove(path)
    }
    await bin(bob, 'Work')
    await passes(bob, ann)
    expect(held(ann)).toEqual(['Bank.url', 'Ideas.md', 'Plan.md'])
    expect(ann.disk.files.get(full(ann, 'Bank.url'))).toBe(SITE)
    expect(removed.filter((path) => path.endsWith('.url'))).toEqual([])
    expect(held(bob)).toEqual(['Ideas.md', 'Plan.md'])
    expect([...bob.disk.folders]).not.toContain(full(bob, 'Work'))
  })
  test('keeps words written offline', async () => {
    const { ann, bob } = await shared(true)
    await write(ann, 'Work/Bank.url', SITE)
    await passes(ann, bob)
    const second = `${SITE}Title=Bank\n`
    await ann.disk.typed(full(ann, 'Work/Bank.url'), second)
    await ann.engine.foreign(full(ann, 'Work/Bank.url'))
    await bin(bob, 'Work')
    await passes(bob, ann)
    expect(ann.disk.files.get(full(ann, 'Bank.url'))).toBe(second)
  })
})
describe('a copy of another member’s web note from when they were shared', () => {
  async function stale() {
    const all = await shared(false)
    await write(all.ann, 'Work/Bank.url', SITE)
    await write(all.bob, 'Work/Mine.url', `${SITE}Title=Mine\n`)
    await passes(all.ann, all.bob)
    expect(held(all.bob)).toContain('Work/Bank.url')
    all.part()
    const retell = (id: string) => {
      const entry = all.account.tree.entries.get(id)
      if (!entry) throw new Error(`no ${id}`)
      all.account.tree.cursor += 1
      entry.seq = all.account.tree.cursor
    }
    const idOf = (name: string) =>
      [...all.account.tree.entries.values()].find((one) => !one.deleted && one.name === name)?.id ?? ''
    return { ...all, retell, idOf }
  }
  test('goes to Recently deleted once the account tells it, and one’s own stays', async () => {
    const { ann, bob, retell, idOf } = await stale()
    retell(idOf('Bank.url'))
    retell(idOf('Mine.url'))
    await passes(ann, bob)
    expect(held(bob)).toEqual(['Ideas.md', 'Plan.md', 'Work/Mine.url'])
    expect(bob.disk.trashed).toEqual([{ path: full(bob, 'Work/Bank.url'), text: SITE }])
    expect(held(ann)).toContain('Work/Bank.url')
  })
  test('stays while the account says nothing', async () => {
    const { ann, bob } = await stale()
    await passes(ann, bob)
    expect(held(bob)).toContain('Work/Bank.url')
  })
  test('becomes one’s own when it holds words that never synced', async () => {
    const { ann, bob, retell, idOf } = await stale()
    await bob.disk.typed(full(bob, 'Work/Bank.url'), `${SITE}Title=Bob\n`)
    await bob.engine.foreign(full(bob, 'Work/Bank.url'))
    retell(idOf('Bank.url'))
    await passes(bob, ann)
    expect(held(bob)).toEqual(['Ideas.md', 'Plan.md', 'Work/Bank 2.url', 'Work/Mine.url'])
    expect(bob.disk.files.get(full(bob, 'Work/Bank 2.url'))).toBe(`${SITE}Title=Bob\n`)
    expect(ann.disk.files.get(full(ann, 'Work/Bank.url'))).toBe(SITE)
    expect(bob.space().knownAt('Work/Bank 2.url')?.seq).toBeGreaterThan(0)
    expect(bob.space().outbox).toEqual([])
  })
  test('put back from Recently deleted, is a web note of one’s own', async () => {
    const { ann, bob, retell, idOf, account } = await stale()
    const theirs = idOf('Bank.url')
    retell(theirs)
    await passes(bob)
    await bob.disk.typed(full(bob, 'Work/Bank.url'), SITE)
    if (!(await bob.engine.restored(full(bob, 'Work/Bank.url'), theirs))) {
      await bob.engine.created(full(bob, 'Work/Bank.url'), false, SITE)
    }
    await passes(bob, ann)
    const sites = [...account.tree.entries.values()].filter((one) => one.name.startsWith('Bank') && !one.deleted)
    expect(sites).toHaveLength(2)
    expect(held(bob).filter((path) => path.includes('Bank'))).toHaveLength(1)
    expect(held(ann).filter((path) => path.includes('Bank'))).toEqual(['Work/Bank.url'])
  })
  test('deleting it leaves the other member’s alone', async () => {
    const { ann, bob } = await stale()
    await bin(bob, 'Work/Bank.url')
    await passes(bob, ann, bob)
    expect(held(bob)).not.toContain('Work/Bank.url')
    expect(held(ann)).toContain('Work/Bank.url')
  })
})
test('web notes on the disk of a member who joins anew, as after another sign-in or an import, stay and become theirs', async () => {
  const { ann, bob, join } = await shared(true)
  await write(ann, 'Work/Bank.url', SITE)
  await passes(ann, bob)
  const again = await join('bob.2', { 'Work/Bank.url': SITE })
  await passes(again, ann, bob)
  expect(held(again).filter((path) => path.endsWith('.url'))).toHaveLength(1)
  expect(held(bob).filter((path) => path.endsWith('.url'))).toHaveLength(1)
  expect(held(ann).filter((path) => path.endsWith('.url'))).toEqual(['Work/Bank.url'])
  expect(again.disk.trashed).toEqual([])
})
test('two members keep the same site in one folder, each their own', async () => {
  const { account, ann, bob } = await shared(true)
  await write(ann, 'Docs.url', SITE)
  await passes(ann)
  await write(bob, 'Docs.url', SITE)
  await passes(bob, ann)
  expect([...account.tree.entries.values()].filter((one) => one.kind === 'url' && !one.deleted)).toHaveLength(2)
  expect(bob.space().outbox).toEqual([])
})
