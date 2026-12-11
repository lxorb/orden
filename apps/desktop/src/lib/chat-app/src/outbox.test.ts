import 'fake-indexeddb/auto'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  user: null as { id: string } | null,
  forget: [] as ((kept: boolean, accountGone: boolean) => void)[],
}))
vi.stubGlobal('window', { addEventListener: () => undefined, removeEventListener: () => undefined })
vi.mock('../../accounts/src/api', () => ({
  account: {
    get user() {
      return world.user
    },
    forgetWithSession: (clear: (kept: boolean, accountGone: boolean) => void) => void world.forget.push(clear),
  },
}))
const { leave, outbox } = await import('./outbox')
interface Draft {
  body: string
  message?: string
  files?: { name: string }[]
}
function carrier() {
  const held = { online: true, up: true, posted: [] as { chat: string; draft: Draft }[], gone: 0 }
  const box = outbox(
    {
      get ready() {
        return held.up
      },
      post: (chat, draft) => {
        if (!held.online) return Promise.reject(new Error('offline'))
        held.posted.push({ chat, draft })
        return Promise.resolve()
      },
      refOf: async (file) => {
        if (!held.online) throw new Error('the file did not go up')
        return { hash: await file.text(), name: file.name, size: file.size, type: file.type }
      },
    },
    () => held.gone++,
  )
  return { held, box }
}
const FILE = { name: 'a.png', type: 'image/png', bytes: new TextEncoder().encode('png') }
beforeEach(() => {
  world.user = { id: 'ada' }
})
afterEach(() => {
  vi.useRealTimers()
  for (const one of world.forget) one(false, true)
})
test('words and files left with no network go out once, in order, when it is back', async () => {
  const { held, box } = carrier()
  held.online = false
  await leave([
    { chat: 'c1', body: 'Look', files: [FILE] },
    { chat: 'c1', body: '', files: [FILE] },
  ])
  expect(await box.flush()).toBe(false)
  expect(held.posted).toEqual([])
  held.online = true
  expect(await Promise.all([box.flush(), box.flush()])).toEqual([true, true])
  expect(held.posted.map((one) => [one.chat, one.draft.body, one.draft.files?.map((file) => file.name)])).toEqual([
    ['c1', 'Look', ['a.png']],
    ['c1', '', ['a.png']],
  ])
  expect(new Set(held.posted.map((one) => one.draft.message)).size).toBe(2)
})
test('a share of one account is never sent by another, outlives a sign-out, and is sent when the same account is back (lxorb/orden-issues#2158)', async () => {
  const { held, box } = carrier()
  held.up = false
  await leave([{ chat: 'c1', body: 'Mine', files: [] }])
  expect(await box.flush()).toBe(false)
  held.up = true
  world.user = { id: 'lucile' }
  expect(await box.flush()).toBe(true)
  expect(held.posted).toEqual([])
  const stop = box.watch()
  for (const one of world.forget) one(false, false)
  world.user = { id: 'ada' }
  await vi.waitFor(async () => expect(await box.flush()).toBe(true))
  expect(held.posted.map((one) => one.draft.body)).toEqual(['Mine'])
  stop()
})
test('a share goes with its account when the account is deleted (lxorb/orden-issues#2158)', async () => {
  const { held, box } = carrier()
  held.up = false
  await leave([{ chat: 'c1', body: 'Mine', files: [] }])
  const stop = box.watch()
  for (const one of world.forget) one(true, true)
  held.up = true
  await vi.waitFor(async () => expect(await box.flush()).toBe(true))
  expect(held.posted).toEqual([])
  stop()
})
test('a share that could not go for three days is given up, and said so', async () => {
  const { held, box } = carrier()
  held.online = false
  await leave([{ chat: 'c1', body: 'Old', files: [] }])
  expect(await box.flush()).toBe(false)
  expect(held.gone).toBe(0)
  vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 4 * 24 * 60 * 60 * 1000)
  expect(await box.flush()).toBe(true)
  expect(held.gone).toBe(1)
  vi.restoreAllMocks()
})
test('nobody signed in leaves nothing', async () => {
  world.user = null
  await expect(leave([{ chat: 'c1', body: 'x', files: [] }])).rejects.toThrow()
})
