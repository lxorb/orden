import { describe, expect, test } from 'vitest'
import { hash32 } from '@orden/sync-core'
import { Clock, ReferenceAccount } from '@orden/sync-core/sim'
import { Engine } from './engine'
import type { Blobs } from './files'
import type { MemoryDisk } from './memory-disk'
import { freshDevice } from '../test/sim-device'

interface Server {
  stored: Map<string, number>
  puts: string[]
  up: (hash: string, bytes: Uint8Array) => boolean | 'full' | null
  ops: () => boolean
  feed: () => boolean
}
const hashed = (bytes: Uint8Array) => {
  const text = new TextDecoder().decode(bytes)
  return `${String(hash32('a', text))}.${String(hash32('b', text))}`
}
async function importing(size: number, bytesOf = (at: number) => `bytes ${String(at)}`) {
  const account = new ReferenceAccount(new Clock(), [])
  const server: Server = { stored: new Map(), puts: [], up: () => true, ops: () => true, feed: () => true }
  const blobs = (disk: MemoryDisk): Blobs => ({
    read: (path) => disk.readBytes(path),
    write: (path, bytes) => disk.writeBytes(path, bytes),
    hash: (bytes) => Promise.resolve(hashed(bytes)),
    up: (hash, bytes) => {
      server.puts.push(hash)
      const answer = server.up(hash, bytes)
      if (answer === true) server.stored.set(hash, bytes.byteLength)
      return Promise.resolve(answer)
    },
    down: () => Promise.resolve(null),
    replace: () => Promise.resolve(null),
    have: (_space, hashes) => Promise.resolve(new Set(hashes.filter((hash) => server.stored.has(hash)))),
  })
  const answers = (route: string) => {
    if (route === 'ops' && !server.ops()) return null
    return route === 'feed' && !server.feed() ? null : undefined
  }
  const device = await freshDevice(account, 'a', {}, answers, blobs)
  const root = device.space().row.root
  for (let at = 0; at < size; at++) {
    const path = `${root}/Photo ${String(at)}.png`
    await device.disk.writeBytes(path, new TextEncoder().encode(bytesOf(at)))
    await device.engine.created(path, false)
  }
  const id = device.space().id
  const landed = async () => (await account.view()).entries.length
  const restarted = async () => {
    device.engine.stop()
    return await Engine.start(device.engine.core.world, device.store.open(), { freshens: false })
  }
  return { device, server, id, root, account, landed, restarted }
}
const hashAt = (at: number) => hashed(new TextEncoder().encode(`bytes ${String(at)}`))
describe('thousands of new files', () => {
  test('a batch the account fails and a restart in the middle send no bytes twice', async () => {
    const size = 5000
    const { device, server, id, landed, restarted } = await importing(size)
    let batches = 0
    server.ops = () => {
      batches += 1
      return batches !== 8
    }
    expect((await device.engine.pass(id))?.finished).toBe(false)
    expect(await landed()).toBe(1400)
    const beforeRestart = server.puts.length
    const again = await restarted()
    server.up = () => (server.puts.length === beforeRestart + 1300 ? null : true)
    expect((await again.pass(id))?.finished).toBe(false)
    expect((await again.pass(id))?.finished).toBe(true)
    expect(await landed()).toBe(size)
    expect(server.puts.length).toBe(size + 1)
    expect(new Set(server.puts).size).toBe(size)
  }, 300_000)
  test('bytes that went up before the app stopped are not sent again', async () => {
    const { server, id, landed, restarted } = await importing(150)
    for (let at = 0; at < 120; at++) server.stored.set(hashAt(at), 1)
    const again = await restarted()
    expect((await again.pass(id))?.finished).toBe(true)
    expect(server.puts).toHaveLength(30)
    expect(await landed()).toBe(150)
  })
  test('renamed, deleted, changed and added while a batch waits, all of it lands once', async () => {
    const { device, server, id, root, account, restarted } = await importing(450)
    const { disk } = device
    let batches = 0
    server.ops = () => (batches += 1) !== 2
    expect((await device.engine.pass(id))?.finished).toBe(false)
    const again = await restarted()
    const at = (one: number) => `${root}/Photo ${String(one)}.png`
    for (const one of [10, 210, 440]) {
      await again.moving(at(one), `${root}/Moved ${String(one)}.png`, () =>
        disk.move(at(one), `${root}/Moved ${String(one)}.png`),
      )
    }
    for (const one of [11, 211, 441]) {
      await again.removing(at(one), async () => {
        await disk.remove(at(one))
        return null
      })
    }
    await disk.writeBytes(at(442), new TextEncoder().encode('changed'))
    await again.foreign(at(442))
    await disk.writeBytes(`${root}/New.png`, new TextEncoder().encode('new'))
    await again.created(`${root}/New.png`, false)
    expect((await again.pass(id))?.finished).toBe(true)
    const names = (await account.view()).entries.map((one) => one.name).sort()
    const wanted = Array.from({ length: 450 }, (_, one) => one)
      .filter((one) => ![11, 211, 441].includes(one))
      .map((one) => `${[10, 210, 440].includes(one) ? 'Moved' : 'Photo'} ${String(one)}.png`)
    expect(names).toEqual([...wanted, 'New.png'].sort())
    expect(new Set(server.puts).size).toBe(server.puts.length)
    expect(server.stored.has(hashed(new TextEncoder().encode('changed')))).toBe(true)
    expect(server.puts).not.toContain(hashAt(441))
  })
  test('many copies of one file send its bytes once', async () => {
    const { device, server, id, landed } = await importing(50, () => 'the same')
    expect((await device.engine.pass(id))?.finished).toBe(true)
    expect(await landed()).toBe(50)
    expect(server.puts).toHaveLength(1)
  })
  test('with no room for any of them, one is tried and not all', async () => {
    const { device, server, id } = await importing(300, (at) => `bytes ${String(1000 + at)}`)
    server.up = () => 'full'
    const passed = await device.engine.pass(id)
    expect(passed?.finished).toBe(true)
    expect(passed?.full).toBe(true)
    expect(server.puts).toHaveLength(1)
  })
  test('with no room for the large ones, the small ones still go', async () => {
    const { device, server, id, landed } = await importing(10, (at) => `${String(at)}${'x'.repeat(at % 2 ? 100 : 10)}`)
    server.up = (_hash, bytes) => (bytes.byteLength > 50 ? 'full' : true)
    await device.engine.pass(id)
    expect(await landed()).toBe(5)
    expect(server.puts).toHaveLength(6)
  })
})
describe('a new file whose upload never gets an answer', () => {
  test('does not hold back the others, waits longer each time, and is said', async () => {
    const { device, server, id, landed } = await importing(20)
    const { core } = device.engine
    let now = 1000
    core.world.now = () => now
    const told: string[] = []
    device.engine.on('unsynced', (event) => told.push(event.name))
    const bad = hashAt(3)
    server.up = (hash) => (hash === bad ? null : true)
    const tries = () => server.puts.filter((hash) => hash === bad).length
    expect((await device.engine.pass(id))?.finished).toBe(false)
    expect(await landed()).toBe(19)
    await device.engine.pass(id)
    expect(tries()).toBe(2)
    expect(told).toHaveLength(1)
    for (let round = 0; round < 20; round++) expect((await device.engine.pass(id))?.finished).toBe(true)
    expect(tries()).toBe(2)
    for (let hour = 0; hour < 24 * 60; hour++) {
      now += 60_000
      await device.engine.pass(id)
    }
    expect(tries()).toBeGreaterThan(20)
    expect(tries()).toBeLessThan(45)
    expect(told).toHaveLength(1)
    server.up = () => true
    device.engine.retryFiles()
    expect((await device.engine.pass(id))?.finished).toBe(true)
    expect(await landed()).toBe(20)
  })
  test('is not blamed when the account answers nothing at all', async () => {
    const { device, server, id, landed } = await importing(20)
    server.up = () => null
    server.feed = () => false
    for (let round = 0; round < 5; round++) expect((await device.engine.pass(id))?.finished).toBe(false)
    expect(server.puts).toHaveLength(10)
    expect(device.engine.core.refusedBytes.size).toBe(0)
    server.up = () => true
    server.feed = () => true
    expect((await device.engine.pass(id))?.finished).toBe(true)
    expect(await landed()).toBe(20)
  })
})
