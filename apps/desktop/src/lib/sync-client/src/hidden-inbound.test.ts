import { expect, test } from 'vitest'
import { hash32, frame } from '@orden/sync-core'
import { Clock, ReferenceAccount, SEEDED } from '@orden/sync-core/sim'
import { Engine } from './engine'
import { MemoryDisk } from './memory-disk'
import { noteRows, seededStore } from '../test/sim-device'
import { testWorld, through } from '../test/test-world'

const ROOT = '/device/space'
const SPACE = 'sim'
async function here(account: ReferenceAccount) {
  const store = await seededStore(
    'd0',
    noteRows(SPACE, ROOT, SEEDED, (note) => hash32('d0', note)),
  )
  const disk = new MemoryDisk()
  disk.folders.add(ROOT)
  for (const { name, text } of SEEDED) disk.files.set(`${ROOT}/${name}`, text)
  const world = testWorld(disk, { account: through(account, 'd0') })
  return { disk, engine: await Engine.start(world, store.open()) }
}
test('a hidden name from another device is never made here, and never takes or removes a hidden folder of this one', async () => {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const { disk, engine } = await here(account)
  disk.folders.add(`${ROOT}/.localonly`)
  disk.files.set(`${ROOT}/.localonly/private.md`, 'never synced')
  await account.handle(
    'dX',
    'ops',
    frame({
      ops: [
        { op: 'o1', t: 'mkdir', id: 'evil1', parent: null, name: '.localonly', seen: 0 },
        { op: 'o2', t: 'mkdir', id: 'evil2', parent: null, name: '.planted', seen: 0 },
      ],
    }),
  )
  await engine.pass(SPACE)
  const space = engine.core.spaces.get(SPACE)
  expect(space?.entries.get('evil1')?.local_path ?? '').toBe('')
  expect(disk.folders.has(`${ROOT}/.planted`)).toBe(false)
  await account.handle(
    'dX',
    'ops',
    frame({ ops: [{ op: 'o3', t: 'delete', id: 'evil1', seen: Number.MAX_SAFE_INTEGER }] }),
  )
  await engine.pass(SPACE)
  expect(disk.files.has(`${ROOT}/.localonly/private.md`)).toBe(true)
})
test('a folder another device deletes keeps what this one holds in it that never synced', async () => {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const { disk, engine } = await here(account)
  await account.handle(
    'dX',
    'ops',
    frame({
      ops: [
        { op: 'o1', t: 'mkdir', id: 'code1', parent: null, name: 'Code', seen: 0 },
        { op: 'o2', t: 'mkdir', id: 'sub1', parent: 'code1', name: 'Sub', seen: 0 },
        { op: 'o3', t: 'mkdir', id: 'gone1', parent: null, name: 'Gone', seen: 0 },
      ],
    }),
  )
  await engine.pass(SPACE)
  expect(disk.folders.has(`${ROOT}/Code/Sub`)).toBe(true)
  disk.files.set(`${ROOT}/Code/.git/HEAD`, 'ref: refs/heads/main')
  await account.handle(
    'dX',
    'ops',
    frame({
      ops: [
        { op: 'o4', t: 'delete', id: 'code1', seen: Number.MAX_SAFE_INTEGER },
        { op: 'o5', t: 'delete', id: 'gone1', seen: Number.MAX_SAFE_INTEGER },
      ],
    }),
  )
  await engine.pass(SPACE)
  expect(disk.files.get(`${ROOT}/Code/.git/HEAD`)).toBe('ref: refs/heads/main')
  expect(disk.folders.has(`${ROOT}/Code/Sub`)).toBe(false)
  expect(disk.folders.has(`${ROOT}/Gone`)).toBe(false)
})
test('a note made, copied or put back under a hidden name here is never sent, as one placed there by hand is not', async () => {
  const account = new ReferenceAccount(new Clock(), SEEDED)
  const { disk, engine } = await here(account)
  disk.files.set(`${ROOT}/.private/Diary.md`, 'only mine')
  await engine.created(`${ROOT}/.private`, true)
  await engine.created(`${ROOT}/.private/Diary.md`, false, 'only mine')
  await engine.pass(SPACE)
  const view = await account.view()
  expect(view.entries.map((one) => one.name)).not.toContain('.private')
  expect(view.entries.map((one) => one.name)).not.toContain('Diary.md')
  expect(Object.values(view.texts)).not.toContain('only mine')
})
