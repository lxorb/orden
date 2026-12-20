import { providePort, type SyncStorePort } from '@orden/contracts'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'
import { settleUp } from '../../parting/src/api'
import { memoryStorage } from '../../../../test/disk'

const sent = vi.hoisted(() => ({ icons: 0, archive: 0, graph: 0 }))
vi.mock('../../accounts/src/api', () => ({
  account: { token: 'token', spaces: [], loadSpaces: () => Promise.resolve() },
  api: {
    saveFolderIcons: (_token: string, _id: string, icons: unknown, tints: unknown) => {
      sent.icons++
      return Promise.resolve({ icons, tints })
    },
    saveArchived: () => {
      sent.archive++
      return Promise.resolve({})
    },
    saveGraphSettings: (_token: string, _id: string, graph: unknown) => {
      sent.graph++
      return Promise.resolve({ graph })
    },
  },
}))
vi.stubGlobal('localStorage', memoryStorage())
const { Archive, FolderIcons, SpaceGraphSettings } = await import('./api')
const ROOT = '/space'
let gone: () => void = () => undefined
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  gone = providePort('sync.store', { remoteIdFor: () => 'remote' } as unknown as SyncStorePort)
})
afterEach(() => {
  gone()
  vi.useRealTimers()
})
const stores: Record<keyof typeof sent, () => { met: () => unknown; change: () => unknown }> = {
  icons: () => {
    const icons = new FolderIcons(() => ROOT)
    return {
      met: () => icons.adopt(ROOT, {}, {}, 'me'),
      change: () => icons.set(`${ROOT}/Work`, 'rocket'),
    }
  },
  archive: () => {
    const archive = new Archive(() => ROOT)
    return {
      met: () => archive.adopt(ROOT, {}, 'me'),
      change: () => archive.change(ROOT, ['Plan.md'], []),
    }
  },
  graph: () => {
    const graph = new SpaceGraphSettings(() => ROOT)
    return {
      met: () => graph.adopt(ROOT, {}, 'me'),
      change: () => graph.set({ filter: 'mine' }),
    }
  },
}
test.each(Object.entries(stores))(
  '%s is not sent as the app goes, and what was not sent goes at the next start',
  async (name, open) => {
    const key = name as keyof typeof sent
    const here = open()
    await here.met()
    await here.change()
    const before = sent[key]
    settleUp()
    await vi.dynamicImportSettled()
    expect(sent[key]).toBe(before)
    vi.clearAllTimers()
    await open().met()
    await vi.waitFor(() => expect(sent[key]).toBe(before + 1))
  },
)
