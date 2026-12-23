import type { MemoryStore } from './memory-store'
import type { SyncStore } from './store'

type Store = typeof import('./store')
export const crate = {
  held: null as null | { account: string; session: SyncStore },
  mems: new Map<string, MemoryStore>(),
  log: [] as string[],
  opening: (): Promise<unknown> => Promise.resolve(),
  reset() {
    crate.held = null
    crate.mems.clear()
    crate.log.length = 0
  },
}
export const deviceOfStore = (id: string) =>
  Array.from(new TextEncoder().encode(id), (byte) => byte.toString(16))
    .join('')
    .padEnd(32, '0')
export async function crateStore(original: () => Promise<Store>): Promise<Store> {
  const real = await original()
  return {
    ...real,
    openSyncStore: async (id, _leads, made) => {
      const { MemoryStore } = await import('./memory-store')
      await crate.opening()
      crate.log.push(`open ${id}`)
      if (crate.held?.account !== id) {
        if (crate.held) await crate.held.session.close()
        const mem = crate.mems.get(id) ?? new MemoryStore(made ?? deviceOfStore(id))
        crate.mems.set(id, mem)
        crate.held = { account: id, session: mem.open() }
      }
      const now = () => {
        if (!crate.held) throw new real.StoreError('no sync store is open')
        if (crate.held.account !== id) crate.log.push(`WRONG ${id}-engine on ${crate.held.account}`)
        return crate.held.session
      }
      return {
        opened: crate.held.session.opened,
        read: (asked) => now().read(asked),
        write: (changes) => now().write(changes),
        cleanExit: (clean) => now().cleanExit(clean),
        close: async () => {
          if (crate.held && crate.held.account !== id) {
            crate.log.push(`WRONG close by ${id}-engine of ${crate.held.account}`)
          }
          crate.log.push(`close ${id}`)
          await crate.held?.session.close()
          crate.held = null
        },
      }
    },
    deviceOfSyncStore: (id) => {
      crate.log.push(`look ${id}`)
      return Promise.resolve(crate.mems.get(id)?.device ?? null)
    },
    forgetSyncStore: (id) => {
      crate.log.push(`forget ${id}`)
      if (crate.held?.account === id) crate.held = null
      crate.mems.delete(id)
      return Promise.resolve()
    },
  }
}
