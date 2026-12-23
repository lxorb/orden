import { describe, expect, test, vi } from 'vitest'
import { Clock, Random, ReferenceAccount } from '@orden/sync-core/sim'
import { calls } from '../../../../../../scripts/growth'
import { Engine } from './engine'
import { localFirst, localSpaceId } from './local'
import { MemoryDisk } from './memory-disk'
import { MemoryStore } from './memory-store'
import { EngineDevice } from '../test/sim-device'
import { bytesOf, testWorld } from '../test/test-world'
import type { Change } from './store'

const ROOT = '/device/space'
async function heard(size: number, note: boolean): Promise<number> {
  const disk = new MemoryDisk()
  disk.folders.add(ROOT)
  const world = testWorld(disk, { list: () => Promise.resolve([]), blobs: bytesOf(disk) })
  const engine = await Engine.start(world, new MemoryStore('here').open())
  const id = localSpaceId(Math.random)
  engine.core.addSpace(id, ROOT, 'owner')
  await engine.core.commit()
  const space = engine.core.spaces.get(id)
  if (!space) throw new Error('no space')
  await localFirst(engine.core, space, new Map())
  const paths: string[] = []
  for (let at = 0; at < size; at++) {
    const path = `${ROOT}/Dropped/${note ? `Note ${String(at)}.md` : `Photo ${String(at)}.png`}`
    if (note) await disk.typed(path, `words ${String(at)}`)
    else await disk.writeBytes(path, new TextEncoder().encode(`bytes ${String(at)}`))
    paths.push(path)
  }
  const made = await calls(async () => {
    if (!engine.ownWork(`${ROOT}/Dropped`)) await engine.created(`${ROOT}/Dropped`, true)
    for (const path of paths) {
      if (engine.ownWork(path) || engine.entryAt(path)) continue
      await engine.created(path, false, note ? ((await disk.read(path)) ?? '') : undefined)
    }
  })
  expect(space.entries.size).toBe(size + 1)
  expect(new Set([...space.paths().values()]).size).toBe(size + 1)
  return made
}
describe('a folder of many dropped into a space', () => {
  test.each([
    ['notes', true],
    ['files', false],
  ])(
    'takes its %s with work that grows with them, not with their square',
    async (_said, note) => {
      await heard(300, note)
      const few = await heard(300, note)
      expect(await heard(1200, note)).toBeLessThan(few * 6)
    },
    120_000,
  )
})
describe('a pass sending thousands of new notes', () => {
  test('writes each op down a few times, not once a round for every op still waiting', async () => {
    const clock = new Clock()
    const account = new ReferenceAccount(clock, [])
    const writes: (readonly Change[])[] = []
    const device = new EngineDevice('a', clock, new Random(1), [])
    const open = device.store.open.bind(device.store)
    vi.spyOn(device.store, 'open').mockImplementation(() => {
      const store = open()
      return {
        ...store,
        write: (changes) => {
          writes.push(changes)
          return store.write(changes)
        },
      }
    })
    const size = 2000
    for (let at = 0; at < size; at++) {
      await device.act({ t: 'create', folder: null, name: `Note ${String(at)}.md`, words: 'w' })
    }
    expect(writes.length).toBeGreaterThan(0)
    const from = writes.length
    for (let round = 0; round < 3; round++) {
      await device.pass((route, body) => account.handle('a', route, body))
    }
    const puts = writes
      .slice(from)
      .flat()
      .filter((change) => change.t === 'put' && change.table === 'outbox').length
    expect((await account.view()).entries).toHaveLength(size)
    expect(puts).toBeLessThan(size * 2)
  }, 120_000)
})
