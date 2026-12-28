import { describe, expect, test, vi } from 'vitest'
import { Engine } from './engine'
import { localFirst, localSpaceId } from './local'
import { MemoryDisk } from './memory-disk'
import { MemoryStore } from './memory-store'
import { bytesOf, testWorld } from '../test/test-world'

const ROOT = '/device/space'
async function here(listed: () => { path: string; dir: boolean }[] = () => []) {
  const disk = new MemoryDisk()
  disk.folders.add(ROOT)
  const world = testWorld(disk, {
    list: () => Promise.resolve(listed()),
    blobs: bytesOf(disk),
  })
  const engine = await Engine.start(world, new MemoryStore('here').open())
  const space = localSpaceId(Math.random)
  engine.core.addSpace(space, ROOT, 'owner')
  const state = engine.core.spaces.get(space)
  if (!state) throw new Error('no space')
  expect(await localFirst(engine.core, state, new Map())).toBe(true)
  engine.core.firstDone(space)
  await engine.core.commit()
  return { disk, engine, state }
}
describe('a file made once and heard twice', () => {
  test('is one entry at its own name, never a second one numbered beside it (#1904)', async () => {
    const { disk, engine, state } = await here()
    const path = `${ROOT}/GIMP.application`
    const text = '{"v":1,"host":"d","run":{"kind":"installed","id":"gimp","name":"GIMP"}}\n'
    await disk.writeBytes(path, new TextEncoder().encode(text))
    await Promise.all([engine.created(path, false), engine.created(path, false)])
    const files = [...state.entries.values()].filter((one) => one.kind === 'file')
    expect(files.map((one) => [one.name, one.local_path])).toEqual([['GIMP.application', 'GIMP.application']])
    expect(new TextDecoder().decode((await disk.readBytes(path)) ?? new Uint8Array())).toBe(text)
  })
  test('a folder heard twice is one folder', async () => {
    const { disk, engine, state } = await here()
    disk.folders.add(`${ROOT}/Apps`)
    await Promise.all([engine.created(`${ROOT}/Apps`, true), engine.created(`${ROOT}/Apps`, true)])
    expect([...state.entries.values()].filter((one) => one.name === 'Apps')).toHaveLength(1)
  })
})
describe('a space read for the first time while a file lands in it', () => {
  test('has that file once, at its own name (an import landing in a new space)', async () => {
    let landed = false
    const { disk, engine, state } = await here(() => (landed ? [{ path: 'Plan.md', dir: false }] : []))
    const path = `${ROOT}/Plan.md`
    await disk.typed(path, '# Plan\n')
    let created: Promise<unknown> | undefined
    const oneAt = vi.spyOn(engine.core, 'oneAt')
    const look = vi.spyOn(disk, 'look').mockImplementationOnce(async (at) => {
      created = engine.created(path, false)
      await vi.waitUntil(() => oneAt.mock.calls.length === 2, { interval: 1 })
      if (look.mock.calls.length > 1) await created
      return disk.look(at)
    })
    landed = true
    await localFirst(engine.core, state, new Map())
    expect(created).toBeDefined()
    await created
    const notes = [...state.entries.values()].filter((one) => one.kind === 'note')
    expect(notes.map((one) => [one.name, one.local_path])).toEqual([['Plan.md', 'Plan.md']])
  })
})
