import { needPort, providePort, WriteRefused } from '@orden/contracts'
import { expect, test, vi } from 'vitest'

const WITH_PAPER = JSON.stringify({
  nodes: [
    { id: 'p1', type: 'file', file: 'Lecture.pages.pdf', subpath: '#page=1', x: 0, y: 0, width: 595, height: 842 },
  ],
  edges: [],
  orden: { pages: [{ id: 'p1', paper: 'a4', pattern: 'blank' }] },
})
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  account: {
    signIn: { stands: () => true },
    user: { id: 'u1' },
    forgetWithSession: () => undefined,
    askBeforeLeaving: () => undefined,
  },
  api: { notePaper: () => Promise.resolve(new Uint8Array([1, 2, 3])) },
}))
const { carryNow } = await (await import('./api')).papersCarrying()
const { invoke } = await import('../../platform/src/api')
test('a notebook’s paper in a space shared to read still comes down from the account', async () => {
  const disk = new Map<string, unknown>([['/Shared/Lecture.pages', WITH_PAPER]])
  const backend = needPort('backend.web')
  providePort('backend.web', {
    invoke: <T>(command: string, args?: Record<string, unknown>) => {
      const path = typeof args?.path === 'string' ? args.path : ''
      if (command === 'look_note') return Promise.resolve({ kind: 'text', text: disk.get(path) } as T)
      if (command === 'read_asset')
        return disk.has(path) ? Promise.resolve(disk.get(path) as T) : Promise.reject(new Error(`nothing at ${path}`))
      if (command === 'write_bytes') return Promise.resolve(void disk.set(path, args?.bytes) as T)
      return Promise.resolve(undefined as T)
    },
  })
  const gate = providePort('writes.gate', {
    refuses: (path) => (path.startsWith('/Shared/') ? 'read' : null),
    holdsSpaceAt: () => false,
  })
  try {
    await carryNow(() => [{ path: '/Shared/Lecture.pages', id: 'n1', writes: false, space: 'Shared' }])
    expect(disk.get('/Shared/Lecture.pages.pdf')).toEqual(new Uint8Array([1, 2, 3]))
    await expect(
      invoke('write_bytes', { path: '/Shared/Other.pdf', bytes: new Uint8Array([1]) }),
    ).rejects.toBeInstanceOf(WriteRefused)
  } finally {
    gate()
    providePort('writes.gate', { refuses: () => null, holdsSpaceAt: () => false })
    providePort('backend.web', backend)
  }
})
