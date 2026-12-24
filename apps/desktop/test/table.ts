import { IDBFactory } from 'fake-indexeddb'
import { beforeEach, vi } from 'vitest'

const given = new WeakSet()
function give() {
  const kept = new IDBFactory()
  const one = {
    open(name: string, version?: number) {
      if (name === 'orden-kept') return kept.open(name, version)
      throw new DOMException('A test that needs a database brings its own.', 'InvalidStateError')
    },
    databases: () => kept.databases(),
    deleteDatabase: (name: string) => kept.deleteDatabase(name),
  }
  given.add(one)
  Object.defineProperty(globalThis, 'indexedDB', { value: one, configurable: true, writable: true })
}
give()
beforeEach(() => {
  if (given.has(globalThis.indexedDB)) give()
})
const { setImmediate, clearImmediate } = globalThis
const useFakeTimers = vi.useFakeTimers.bind(vi)
vi.useFakeTimers = (options) => {
  useFakeTimers(options)
  Object.assign(globalThis, { setImmediate, clearImmediate })
  return vi
}
