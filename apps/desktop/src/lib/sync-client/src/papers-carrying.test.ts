import { writeCanvas } from '@orden/markdown/canvas'
import { pagesFromPdf } from '@orden/markdown/pages'
import { beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  account: { signIn: { stands: (): boolean => true }, user: { id: 'u1' } },
  puts: 0,
  happened: [] as string[],
  answer: (): Promise<unknown> => Promise.resolve({}),
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  fileBytes: () => Promise.resolve(new Uint8Array(3)),
  sha256: () => Promise.resolve('hash'),
  isNative: true,
  joinPath: (root: string, path: string) => `${root}/${path}`,
  readDisk: (_command: string, { path }: { path: string }) =>
    Promise.resolve({
      kind: path.startsWith('/s/New') && path.endsWith('.pdf') ? 'gone' : 'there',
      value: { modified: 1, len: 3 },
    }),
  readText: () => Promise.resolve(writeCanvas(pagesFromPdf('New.pages.pdf', [{ width: 595, height: 842 }]))),
  writeBytesOver: (_send: unknown, path: string) => Promise.resolve(world.happened.push(path)),
}))
vi.mock('../../accounts/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../accounts/src/api')>()),
  account: world.account,
  api: {
    putBlob: () => {
      world.puts += 1
      return world.answer()
    },
    holdPaper: () => Promise.resolve({}),
    notePaper: () => Promise.resolve(new Uint8Array(3)),
  },
}))
vi.mock('./ports', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./ports')>()),
  workspace: () => ({ loadTree: () => Promise.resolve(world.happened.push('list read')) }),
}))
const { ApiError } = await import('../../accounts/src/api')
const { carryNow } = await import('./papers-carrying')
const NOTES = () => [{ path: '/s/Lecture.pages', id: 'n1', writes: true, space: 'Work' }]
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }))
test('a new sign-in carries at once what the old session was refused or failed at', async () => {
  world.answer = () => Promise.reject(new ApiError(401, 'signed out'))
  await carryNow(NOTES)
  expect(world.puts).toBe(1)
  vi.setSystemTime(Date.now() + 3_001)
  await carryNow(NOTES)
  expect(world.puts).toBe(1)
  world.account.signIn.stands = () => false
  world.account.signIn = { stands: () => true }
  world.answer = () => Promise.resolve({})
  vi.setSystemTime(Date.now() + 3_001)
  await carryNow(NOTES)
  expect(world.puts).toBe(2)
})
test('papers that came down are in the file list, which is read once for all of them', async () => {
  vi.setSystemTime(Date.now() + 60_000)
  const note = { writes: true, space: 'Work' }
  await carryNow(() => [
    { path: '/s/New.pages', id: 'n2', ...note },
    { path: '/s/New 2.pages', id: 'n3', ...note },
  ])
  await vi.waitFor(() => expect(world.happened).toEqual(['/s/New.pages.pdf', '/s/New 2.pages.pdf', 'list read']))
})
