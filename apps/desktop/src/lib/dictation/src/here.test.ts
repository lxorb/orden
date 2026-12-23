import { beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  ready: true,
  calls: [] as { command: string; body: unknown }[],
  opened: 0,
  fetched: 0,
}))
vi.mock('./local.svelte', () => ({
  local: {
    get ready() {
      return world.ready
    },
    open: () => {
      world.opened++
      return Promise.resolve()
    },
    fetch: () => {
      world.fetched++
      return Promise.resolve()
    },
  },
}))
vi.mock('../../crate/src/native', () => ({
  invoke: (command: string, body: unknown) => {
    world.calls.push({ command, body })
    return Promise.resolve('Hallo Jürgen')
  },
}))
const { hearsHere } = await import('./listening')
beforeEach(() => {
  Object.assign(world, { ready: true, opened: 0, fetched: 0 })
  world.calls.length = 0
})
describe('a stretch heard on this computer', () => {
  test('goes as the names, then the samples, once the model is open, and without the names while it is live', async () => {
    const hears = await hearsHere(['Jürgen Weißmüller', 'Tauri'])
    expect(world.opened).toBe(1)
    const samples = new Float32Array([9, 0.5, -0.25, 0, 9]).subarray(1, 4)
    expect(await hears(samples, 'a prompt', true)).toBe('Hallo Jürgen')
    const [call] = world.calls
    expect(call?.command).toBe('dictation_local_hear')
    const body = call?.body as Uint8Array
    const view = new DataView(body.buffer, body.byteOffset, body.byteLength)
    const length = view.getUint32(0, true)
    expect(new TextDecoder().decode(body.subarray(4, 4 + length))).toBe('Jürgen Weißmüller\nTauri')
    const sound = body.slice(4 + length)
    expect([...new Float32Array(sound.buffer)]).toEqual([0.5, -0.25, 0])
    await hears(samples, '', false)
    expect((world.calls[1]?.body as Uint8Array).byteLength).toBe(4 + 12)
  })
  test('is not sent while the model is downloading, which it starts', async () => {
    world.ready = false
    await expect(hearsHere([])).rejects.toThrow('The speech model is still downloading.')
    expect(world.fetched).toBe(1)
    expect(world.opened).toBe(0)
    expect(world.calls).toEqual([])
  })
})
