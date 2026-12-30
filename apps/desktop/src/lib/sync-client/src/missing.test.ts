import { expect, test } from 'vitest'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { type FreshDevice, freshDevice } from '../test/sim-device'
import { bytesOf, through } from '../test/test-world'

test('a device lacks what the account says it holds, then what the feed lists, and nothing once every note is a file here (lxorb/orden-issues#3409)', async () => {
  const asked = new Map<string, unknown>()
  const now = (listed?: number) => here.engine.lacking([here.space()], () => listed)
  const here: FreshDevice = await freshDevice(new ReferenceAccount(new Clock(), SEEDED), 'lacking', {}, (route) => {
    if (!asked.has(route)) asked.set(route, now())
  })
  expect(now()).toEqual({ left: 0, stuck: 0, whole: false })
  expect(now(7)).toEqual({ left: 7, stuck: 0, whole: true })
  await here.engine.pass('sim')
  expect(asked.get('feed')).toEqual({ left: 0, stuck: 0, whole: false })
  expect(asked.get('pull')).toEqual({ left: SEEDED.length, stuck: 0, whole: true })
  expect(here.disk.files.size).toBe(SEEDED.length)
  expect(now()).toEqual({ left: 0, stuck: 0, whole: true })
  asked.clear()
  here.space().newsCame()
  expect(now()).toEqual({ left: 0, stuck: 0, whole: false })
  await here.engine.pass('sim')
  expect(asked.get('feed')).toEqual({ left: 0, stuck: 0, whole: false })
  const [note] = here.space().entries.values()
  here.space().put(note!, { local_path: '' })
  expect(now()).toEqual({ left: 1, stuck: 0, whole: true })
})

test('a note the account is mute about is stuck, alone in its pass too, and is on its way while the account answers for nothing (lxorb/orden-issues#3409)', async () => {
  let silent = (_id: string) => true
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const here = await freshDevice(account, 'mute', {}, (route, body) => {
    if (route !== 'pull') return undefined
    const { docs } = body as { docs: { id: string }[] }
    return through(account, 'mute').ask('pull', { docs: docs.filter(({ id }) => !silent(id)), part: true }, 'sim')
  })
  const now = () => here.engine.lacking([here.space()], () => undefined)
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: SEEDED.length, stuck: 0, whole: true })
  silent = (id) => id === SEEDED[0]?.id
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: 1, whole: true })
  here.engine.core.stuck.clear()
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: 1, whole: true })
  silent = () => false
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: 0, whole: true })
  expect(here.engine.core.stuck.size).toBe(0)
})
test('nothing is on its way once every note is here, also while the account leaves an own change unanswered (lxorb/orden-issues#3429)', async () => {
  const here = await freshDevice(new ReferenceAccount(new Clock(), SEEDED), 'unsaid', {}, (route) =>
    route === 'ops' ? { results: [], cursor: 0 } : undefined,
  )
  await here.engine.pass('sim')
  const [note] = here.space().entries.values()
  await here.engine.removed(here.space().full(note!.local_path))
  expect(await here.engine.pass('sim')).toMatchObject({ reached: true, finished: false })
  expect(here.engine.lacking([here.space()], () => undefined)).toEqual({ left: 0, stuck: 0, whole: true })
})
test('a list is not whole when the account has news while it is read (lxorb/orden-issues#3429)', async () => {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  let news = true
  const here: FreshDevice = await freshDevice(account, 'late', {}, async (route, body) => {
    if (route !== 'feed') return undefined
    const answer = await through(account, 'late').ask('feed', body as { since: number }, 'sim')
    if (news) here.space().newsCame()
    return answer
  })
  const now = () => here.engine.lacking([here.space()], () => undefined)
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: 0, whole: false })
  news = false
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: 0, whole: true })
})
test('what cannot come is told apart from what is on its way: bytes that are gone, a disk that takes nothing (lxorb/orden-issues#3409)', async () => {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const files = ['lost.png', 'full.png'].map((name, at) => ({
    ...{ id: `file${String(at)}`.padEnd(16, '0'), kind: 'file', parent: null, name, deleted: false },
    ...{ seq: 90 + at, hash: '', size: 3, by: 'u', at: 1 },
  }))
  const bytes = new TextEncoder().encode('png')
  let heard = false
  let lost: 'gone' | null | undefined = 'gone'
  const here = await freshDevice(
    account,
    'stuck',
    {},
    (route) => {
      if (route !== 'feed' || !heard) return undefined
      return { items: files, cursor: 99, more: false }
    },
    (disk) => ({
      ...bytesOf(disk),
      down: (_space, id) => Promise.resolve(id === files[0]?.id && lost !== undefined ? lost : bytes),
    }),
  )
  const now = () => here.engine.lacking([here.space()], () => undefined)
  const { disk } = here
  const [write, writeBytes] = [disk.write.bind(disk), disk.writeBytes.bind(disk)]
  disk.write = () => Promise.reject(new Error('the disk is full'))
  disk.writeBytes = () => Promise.reject(new Error('the disk is full'))
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: SEEDED.length, whole: true })
  heard = true
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: SEEDED.length + 2, whole: true })
  Object.assign(disk, { write, writeBytes })
  await here.engine.pass('sim')
  expect(now()).toEqual({ left: 0, stuck: 1, whole: true })
  for (let round = 0; round < 8; round += 1) await here.engine.pass('sim')
  lost = null
  await here.engine.pass('sim')
  lost = undefined
  await here.engine.pass('sim')
  expect(disk.bytes.has('/fresh/stuck/lost.png')).toBe(true)
  expect(now()).toEqual({ left: 0, stuck: 0, whole: true })
  const [file] = [...here.space().entries.values()].filter(({ kind }) => kind === 'file')
  here.space().put(file!, { file_key: 'another' })
  expect(now()).toEqual({ left: 1, stuck: 0, whole: true })
  here.engine.core.refusedBytes.set(file!.id, { why: 'unanswered', at: 1000, hash: 'another', times: 3, wait: 9 })
  expect(now()).toEqual({ left: 0, stuck: 1, whole: true })
})
