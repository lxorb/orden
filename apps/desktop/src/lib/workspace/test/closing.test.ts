import { beforeEach, expect, test, vi } from 'vitest'

const heard = new Map<string, () => void>()
const did: string[] = []
let settled: () => Promise<void>
let closeAsked: (event: { preventDefault(): void }) => void
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  isDesktop: true,
  currentWindow: () =>
    Promise.resolve({
      onCloseRequested: async (handler: typeof closeAsked) => {
        closeAsked = handler
      },
      destroy: async () => void did.push('destroyed'),
    }),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({ listen: async (name: string, run: () => void) => void heard.set(name, run) }),
}))
const { closing, workspace } = await import('../src/api')
const { keptInTray, leave, owes } = await import('../../parting/src/api')
vi.spyOn(workspace, 'writesSettled').mockImplementation(() => settled())
vi.stubGlobal('document', new EventTarget())
vi.stubGlobal('addEventListener', (name: string, run: () => void) => void heard.set(name, run))
vi.stubGlobal('reportError', (error: Error) => did.push(error.message))
await (await closing()).guardClose(() => Promise.reject(new Error('not asked for')))
for (const turn of ['words', 'work', 'last', 'end'] as const) {
  owes(turn, () => {
    throw new Error(`${turn} failed`)
  })
  owes(turn, () => did.push(turn))
}
const close = () => closeAsked({ preventDefault: () => did.push('held') })
const quit = () => heard.get('orden://quit')?.()
const WRITTEN = ['words failed', 'words', 'work failed', 'work', 'last failed', 'last']
const ENDED = [...WRITTEN, 'end failed', 'end']
beforeEach(() => {
  did.length = 0
  leave(false)
  keptInTray(null)
  settled = async () => void did.push('settled')
})
test('a close is held before anything runs, and a write that throws stops no other and not the wait for the notes', async () => {
  close()
  await vi.waitFor(() => expect(did).toEqual(['held', ...WRITTEN, ...ENDED, 'settled', 'destroyed']))
})
test('a quit runs every write past one that throws, waits for the notes and ends the window', async () => {
  quit()
  await vi.waitFor(() => expect(did).toEqual([...ENDED, 'settled', 'destroyed']))
})
test('a window whose notes cannot be waited for still ends', async () => {
  settled = () => Promise.reject(new Error('no disk'))
  const theirs = process.listeners('unhandledRejection')
  process.removeAllListeners('unhandledRejection')
  const said = new Promise((told) => process.once('unhandledRejection', told))
  quit()
  expect(await said).toEqual(new Error('no disk'))
  for (const one of theirs) process.on('unhandledRejection', one)
  expect(did).toEqual([...ENDED, 'destroyed'])
})
test('a window left for another asks every surface for its words, and a page that ends says goodbye too (lxorb/orden-issues#2122)', () => {
  heard.get('blur')?.()
  heard.get('pagehide')?.()
  expect(did).toEqual([...WRITTEN, ...ENDED])
})
test('a close into the tray writes what is owed and leaves the window', async () => {
  keptInTray(async () => {
    did.push('hidden')
    return true
  })
  close()
  await vi.waitFor(() => expect(did).toEqual(['held', ...WRITTEN, 'hidden']))
})
