import { beforeEach, expect, test, vi } from 'vitest'
import { memoryStorage } from '../../../../test/disk'
import { withLook } from '../../../../test/look'

vi.stubGlobal('localStorage', memoryStorage())
const files = new Map<string, string>()
const cleared: unknown[] = []
const asked: string[] = []
let meanwhile = () => undefined as unknown
let reads = 0
let rows: { label: string; run: () => void }[] = []
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  invoke: withLook((command: string, args: Record<string, unknown>) => {
    if (command === 'read_note') {
      reads += 1
      const text = files.get(String(args.path))
      return text === undefined ? Promise.reject(new Error('missing')) : Promise.resolve(text)
    }
    if (command === 'file_there') return Promise.resolve(String(args.path) === '/s/Locked.url')
    if (command === 'write_note') files.set(String(args.path), String(args.content))
    if (command === 'web_drop') return Promise.resolve(cleared.push(args.store) > 1)
    return Promise.resolve(undefined)
  }),
}))
vi.mock('../../ui-kit/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../ui-kit/src/api')>()),
  menu: { replace: (next: typeof rows) => (rows = next) },
  prompt: {
    confirm: (said: { title: string }) => {
      asked.push(said.title)
      meanwhile()
      return Promise.resolve(true)
    },
  },
}))
vi.mock('../../sharing/src/api', () => ({ canWriteAt: () => true }))
vi.mock('./keep', () => ({ keepNow: () => undefined }))
vi.mock('./clearing', () => ({ sitesSince: () => [] }))
let moving = Promise.resolve()
vi.mock('./pages.svelte', () => ({ pages: { rehouse: () => moving } }))
const copying = new Set<string>()
vi.mock('./web-data.svelte', () => ({
  isCopying: (own: string) => copying.has(own),
  freshOwn: () => 'fedcba9876543210',
  ownStore: (own: string | null) => (own ? `note_${own}` : null),
  webData: { history: () => 'orden:web-visits' },
}))
const tabs: { kind: string; path: string | null; apart: string | null; id: string }[] = []
const listed: { path: string; name: string }[] = []
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    documentAt: () => null,
    takesWritesAt: () => Promise.resolve(true),
    get tabs() {
      return tabs
    },
    get files() {
      return listed
    },
  },
}))
const { showWebData } = await import('./own-data')
const { sweep } = await import('./dropped')
const SEPARATE = '[InternetShortcut]\r\nURL=https://mail.example/\r\nTitle=Mail\r\nOrden-Data=0123456789abcdef\r\n'
async function setGlobal(path: string, until = () => expect(files.get(path)).not.toContain('Orden-Data')) {
  await showWebData(path)
  rows.find((one) => one.label === 'Global')!.run()
  await vi.waitFor(until)
  await new Promise((done) => setTimeout(done, 0))
}
beforeEach(() => {
  files.clear()
  reads = 0
  cleared.length = 0
  asked.length = 0
  tabs.length = 0
  listed.length = 0
  copying.clear()
  meanwhile = () => undefined
  moving = Promise.resolve()
  localStorage.clear()
})
test('a note set back to Global keeps what was written in it while the question was open', async () => {
  files.set('/s/A.url', SEPARATE)
  meanwhile = () => files.set('/s/A.url', SEPARATE.replace('Title=Mail', 'Title=Renamed'))
  await setGlobal('/s/A.url')
  expect(files.get('/s/A.url')).toContain('Title=Renamed\r\n')
})
test('a note given other web data while the question was open keeps that data, and nothing is cleared', async () => {
  const other = SEPARATE.replace('0123456789abcdef', 'aaaaaaaaaaaaaaaa')
  files.set('/s/A.url', SEPARATE)
  meanwhile = () => files.set('/s/A.url', other)
  await setGlobal('/s/A.url', () => expect(reads).toBe(3))
  expect(files.get('/s/A.url')).toBe(other)
  expect(cleared).toEqual([])
})
test('a note set back to Global clears the store only it named', async () => {
  files.set('/s/A.url', SEPARATE)
  listed.push({ path: '/s/A.url', name: 'A.url' })
  await setGlobal('/s/A.url')
  expect(asked).toHaveLength(1)
  expect(cleared).toEqual(['note_0123456789abcdef'])
})
test('the store a note gave up is written down before its pages move, so an app ended meanwhile still clears it', async () => {
  files.set('/s/A.url', SEPARATE)
  tabs.push({ kind: 'web', path: '/s/A.url', apart: null, id: 't' })
  moving = new Promise(() => undefined)
  await setGlobal('/s/A.url')
  expect(cleared).toEqual([])
  expect(localStorage.getItem('orden:web-data-dropped')).toContain('0123456789abcdef')
})
test('data a note gave up and names again is kept, though no tab of it is open', async () => {
  const dropped = () => localStorage.getItem('orden:web-data-dropped')
  files.set('/s/A.url', SEPARATE)
  await setGlobal('/s/A.url')
  expect(cleared).toHaveLength(1)
  listed.push({ path: '/s/Locked.url', name: 'Locked.url' })
  await sweep()
  expect(cleared).toHaveLength(1)
  expect(dropped()).toContain('/s/A.url')
  files.set('/s/A.url', SEPARATE)
  await sweep()
  expect(cleared).toHaveLength(1)
  expect(dropped()).toBe('{}')
  listed.length = 0
  await setGlobal('/s/A.url')
  expect(cleared).toHaveLength(2)
  expect(dropped()).toBe('{}')
})
test('data a note gave up waits for a tab that still names it, and is cleared once that tab is gone', async () => {
  files.set('/s/A.url', SEPARATE)
  await setGlobal('/s/A.url')
  tabs.push({ kind: 'web', path: null, apart: '0123456789abcdef', id: 'moved here' })
  await sweep()
  expect(cleared).toHaveLength(1)
  tabs.length = 0
  await sweep()
  expect(cleared).toHaveLength(2)
  expect(localStorage.getItem('orden:web-data-dropped')).toBe('{}')
})
test('a note set back to Global leaves a store another listed note still names', async () => {
  files.set('/s/A.url', SEPARATE)
  files.set('/s/B.url', SEPARATE.replace('Mail', 'Mail 2'))
  listed.push({ path: '/s/A.url', name: 'A.url' }, { path: '/s/B.url', name: 'B.url' })
  await setGlobal('/s/B.url')
  expect(cleared).toEqual([])
  expect(asked).toEqual([])
})
test('a note set back to Global leaves a store that a note which cannot be read may name', async () => {
  files.set('/s/A.url', SEPARATE)
  listed.push({ path: '/s/A.url', name: 'A.url' }, { path: '/s/Locked.url', name: 'Locked.url' })
  await setGlobal('/s/A.url')
  expect(cleared).toEqual([])
})
test('a note set back to Global leaves a store a note open in a tab still names', async () => {
  files.set('/s/A.url', SEPARATE)
  files.set('/other/B.url', SEPARATE.replace('Mail', 'Mail 2'))
  tabs.push({ kind: 'web', path: '/other/B.url', apart: null, id: 't' })
  listed.push({ path: '/s/A.url', name: 'A.url' })
  await setGlobal('/s/A.url')
  expect(cleared).toEqual([])
})
test('a note set back to Global leaves a store a tab saved out of it is being copied from', async () => {
  files.set('/s/A.url', SEPARATE)
  listed.push({ path: '/s/A.url', name: 'A.url' })
  copying.add('0123456789abcdef')
  await setGlobal('/s/A.url')
  expect(cleared).toEqual([])
})
