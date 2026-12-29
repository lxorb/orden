import { beforeEach, expect, test, vi } from 'vitest'

const heard = new Map<string, () => void>()
const did: string[] = []
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  invoke: async (name: string) => {
    if (name !== 'window_guarded') throw new Error(name)
    did.push(name)
  },
  currentWindow: () =>
    Promise.resolve({
      destroy: async () => void did.push('destroyed'),
    }),
}))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    listen: async (name: string, run: (event: { payload: null }) => void) =>
      void heard.set(name, () => run({ payload: null })),
  }),
}))
const { closing } = await import('../src/api')
const { GIVE_UP, keepsWords, keptInTray, leave, owes, writing } = await import('../../parting/src/api')
vi.stubGlobal('document', new EventTarget())
vi.stubGlobal('addEventListener', (name: string, run: () => void) => void heard.set(name, run))
vi.stubGlobal('reportError', (error: Error) => did.push(error.message))
await (await closing()).guardClose(() => Promise.reject(new Error('not asked for')))
for (const turn of ['words', 'work', 'last', 'end', 'gone'] as const) {
  owes(turn, () => {
    throw new Error(`${turn} failed`)
  })
  owes(turn, () => did.push(turn))
}
const guarded = [...did]
const close = () => heard.get('orden://close')?.()
const quit = () => heard.get('orden://quit')?.()
const WRITTEN = ['words failed', 'words', 'work failed', 'work', 'last failed', 'last']
const ENDED = [...WRITTEN, 'end failed', 'end']
const GONE = ['gone failed', 'gone']
beforeEach(() => {
  did.length = 0
  leave(false)
  keptInTray(null)
})
test('a window guards itself once it hears a close and a quit, and a write that throws stops no other and not the window', async () => {
  expect(guarded).toEqual(['window_guarded'])
  close()
  await vi.waitFor(() => expect(did).toEqual([...WRITTEN, ...ENDED, ...WRITTEN, ...GONE, 'destroyed']))
})
test('a quit gives up on a file that never lands, and ends the window only once the session has said where the words are', async () => {
  vi.useFakeTimers()
  let land: () => void = () => undefined
  let answer: (kept: boolean) => void = () => undefined
  writing(new Promise<void>((resolve) => (land = resolve)))
  keepsWords(new Promise((resolve) => (answer = resolve)))
  try {
    quit()
    await vi.advanceTimersByTimeAsync(GIVE_UP - 1)
    expect(did).toEqual(ENDED)
    await vi.advanceTimersByTimeAsync(GIVE_UP)
    expect(did).toEqual([...ENDED, ...WRITTEN])
    answer(true)
    await vi.advanceTimersByTimeAsync(0)
    expect(did).toEqual([...ENDED, ...WRITTEN, ...GONE, 'destroyed'])
  } finally {
    land()
    vi.useRealTimers()
  }
})
test('a window left for another asks every surface for its words, and a page that ends says goodbye too (lxorb/orden-issues#2122)', () => {
  heard.get('blur')?.()
  heard.get('pagehide')?.()
  expect(did).toEqual([...WRITTEN, ...ENDED, ...GONE])
})
test('a close into the tray writes what is owed and leaves the window', async () => {
  keptInTray(async () => {
    did.push('hidden')
    return true
  })
  close()
  await vi.waitFor(() => expect(did).toEqual([...WRITTEN, 'hidden']))
})
