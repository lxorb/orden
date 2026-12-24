import { afterEach, beforeEach, expect } from 'vitest'
import app from '../src'
import { call, signIn, type TestEnv, testEnv } from './harness'
import { type Live, live } from './sync2'

export interface Core {
  spaces: Map<string, { outbox: unknown[]; entries: Map<string, { name: string }> }>
  held: Map<string, unknown>
  addSpace(id: string, root: string, role: string): void
  commit(): Promise<void>
}
export interface Device {
  root: string
  store: { open(): unknown }
  disk: {
    bytes: Map<string, Uint8Array>
    files: Map<string, string>
    kept: unknown[]
    read(path: string): Promise<string | null>
    look(path: string): Promise<{ kind: 'text'; text: string } | { kind: 'gone' } | { kind: 'unread' }>
    exists(path: string): Promise<boolean>
    readBytes(path: string): Promise<Uint8Array | null>
    writeBytes(path: string, bytes: Uint8Array): Promise<void>
    write(path: string, text: string, was: { kind: string }): Promise<void>
    typed(path: string, text: string): Promise<void>
    remove(path: string): Promise<void>
    mkdir(path: string): Promise<void>
    move(from: string, to: string): Promise<void>
  }
  engine: {
    core: Core & { world: { account: { ask(route: string, ...asked: unknown[]): Promise<unknown> } } }
    pass(space: string): Promise<{ finished: boolean; full: boolean; pulled: number } | null>
    quit(): Promise<void>
    created(path: string, dir: boolean, text?: string): Promise<string | null>
    foreign(path: string): Promise<void>
    removed(path: string): Promise<void>
    moved(from: string, to: string): Promise<void>
    waiting(space: string): boolean
    stamped(path: string, mtime: number, size: number): Promise<void>
    stop(): void
    on(type: 'unsynced', listener: (event: { name: string }) => void): () => void
    on(type: 'said', listener: (event: { words: string }) => void): () => void
    held: {
      notes: readonly { id: string }[]
      answer(id: string, answer: string): Promise<string | undefined>
    }
  }
}
export interface Kit {
  testDevice(making: {
    fetch: (request: Request) => Promise<Response>
    token: string
    name?: string
    files?: Record<string, string | Uint8Array>
  }): Promise<Device>
  firstPass(core: Core, space: unknown, v1: unknown): Promise<boolean>
  mirrorsFrom(core: Core, listings: null): Promise<Record<string, { notes: Record<string, unknown> }>>
  mirrorsAsSent(core: Core): Promise<Record<string, { notes: Record<string, unknown> }>>
  Engine: { start(world: unknown, store: unknown): Promise<Device['engine']> }
}
export async function fromApp<Parts>(...files: string[]): Promise<Parts> {
  const at = (file: string) => new URL(`../../../apps/desktop/src/lib/${file}`, import.meta.url).href
  const parts = await Promise.all(files.map((file) => import(/* @vite-ignore */ at(file)) as Promise<object>))
  return Object.assign({}, ...parts) as Parts
}
export async function kit(): Promise<Kit> {
  return await fromApp<Kit>(
    'sync-client/test/test-device.ts',
    'sync-client/src/migrate.ts',
    'sync-client/src/engine.ts',
  )
}
export function engineSpace() {
  const at = {} as { env: TestEnv; rooms: Live; token: string; space: string }
  beforeEach(async () => {
    at.env = testEnv()
    at.rooms = live(at.env)
    at.token = await signIn(at.env, 'pictures@example.com')
    at.space = (await call(at.env, '/v1/spaces', { token: at.token, body: { name: 'Pictures' } })).json.space.id
  })
  afterEach(() => at.env.close())
  async function device(
    name: string,
    files: Record<string, string | Uint8Array> = {},
    as = { token: at.token, role: 'owner' },
  ): Promise<Device> {
    const made = await (
      await kit()
    ).testDevice({
      fetch: async (request) => await app.fetch(request, at.env),
      token: as.token,
      name,
      files,
    })
    const core = made.engine.core
    core.addSpace(at.space, made.root, as.role)
    await core.commit()
    expect(await (await kit()).firstPass(core, core.spaces.get(at.space), null)).toBe(true)
    await at.rooms.settle()
    return made
  }
  async function passed(...devices: Device[]) {
    for (let round = 0; round < 2; round += 1) {
      for (const one of devices) {
        await one.engine.pass(at.space)
        await at.rooms.settle()
      }
    }
  }
  return { at, device, passed }
}
