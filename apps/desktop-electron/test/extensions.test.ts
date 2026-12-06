import type { Session } from 'electron'
import { describe, expect, it, vi } from 'vitest'

class Store {
  held = new Map<string, string>()
  constructor(readonly persistent = true) {}
  isPersistent = () => this.persistent
  extensions = {
    getExtension: (id: string) => ([...this.held.values()].includes(id) ? { id } : null),
    loadExtension: (path: string) => {
      if (path.includes('broken')) return Promise.reject(new Error('Manifest file is missing or unreadable'))
      const id = `id-of-${path.split('/').at(-2) ?? ''}`
      this.held.set(path, id)
      return Promise.resolve({ id })
    },
    removeExtension: (id: string) => {
      for (const [path, one] of this.held) if (one === id) this.held.delete(path)
    },
  }
}
const web = new Store()
vi.mock('electron', () => ({ session: { fromPartition: () => web } }))
const { extensionsCall, extensionsIn } = await import('../src/extensions')
describe("the core's extension calls, made on the web stores", () => {
  it('loads a folder into every store, also one opened later, but not a private one', async () => {
    expect(await extensionsCall('Extensions.loadUnpacked', { path: '/x/pageonly/1.0' })).toEqual({
      value: { id: 'id-of-pageonly' },
    })
    expect(web.held.size).toBe(1)
    const later = new Store()
    const hidden = new Store(false)
    extensionsIn(later as unknown as Session)
    extensionsIn(hidden as unknown as Session)
    await Promise.resolve()
    expect([...later.held.values()]).toEqual(['id-of-pageonly'])
    expect(hidden.held.size).toBe(0)
    expect(await extensionsCall('Extensions.uninstall', { id: 'id-of-pageonly' })).toEqual({ value: {} })
    expect(web.held.size + later.held.size).toBe(0)
  })
  it('answers a folder Electron cannot load, or a call it does not know, with the reason', async () => {
    expect(await extensionsCall('Extensions.loadUnpacked', { path: '/x/broken/1.0' })).toEqual({
      error: 'Manifest file is missing or unreadable',
    })
    expect(await extensionsCall('Extensions.loadUnpacked', {})).toEqual({ error: 'the call names no path' })
    expect(await extensionsCall('Extensions.getAll', {})).toEqual({ error: 'the shell does no Extensions.getAll' })
  })
})
