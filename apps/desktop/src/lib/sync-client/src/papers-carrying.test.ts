import { beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  account: { signIn: { stands: (): boolean => true }, user: { id: 'u1' } },
  puts: 0,
  answer: (): Promise<unknown> => Promise.resolve({}),
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  fileBytes: () => Promise.resolve(new Uint8Array(3)),
  sha256: () => Promise.resolve('hash'),
  isNative: true,
  joinPath: (root: string, path: string) => `${root}/${path}`,
  readDisk: () => Promise.resolve({ kind: 'there', value: { modified: 1, len: 3 } }),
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
  },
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
