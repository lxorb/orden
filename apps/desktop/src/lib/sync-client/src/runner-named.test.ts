import '../../sync-ports'
import { afterEach, describe, expect, test, vi } from 'vitest'

const { memoryStorage } = await import('../../../../test/disk')
vi.stubGlobal('localStorage', memoryStorage())
const sent = vi.hoisted(() => [] as [string, string][])
const line = vi.hoisted(() => ({ up: true }))
vi.mock('../../accounts/src/client', async (importOriginal) => {
  const original = await importOriginal<typeof import('../../accounts/src/client')>()
  return {
    ...original,
    api: new Proxy(original.api, {
      get: (target, key): unknown =>
        key === 'renameSpace'
          ? (_token: string, id: string, name: string) => {
              if (!line.up) return Promise.reject(new TypeError('Failed to fetch'))
              sent.push([id, name])
              return Promise.resolve({ space: { id, name } })
            }
          : Reflect.get(target, key),
    }),
  }
})
const { runner } = await import('./runner.svelte')
const { account } = await import('../../accounts/src/account.svelte')
const { workspace } = await import('../../workspace/src/api')
const { settleNames } = await import('../../space-owed/src/api')
function engineWith(root: string) {
  const space = { id: 's1', row: { root, role: 'owner' } }
  return {
    waiting: () => false,
    core: {
      spaces: new Map([['s1', space]]),
      rootMoved: (_id: string, to: string) => {
        space.row = { ...space.row, root: to }
        return []
      },
      commit: () => Promise.resolve(),
      store: { close: () => Promise.resolve() },
    },
    quit: () => Promise.resolve(),
    stop: () => undefined,
  } as never
}
async function renamed(role: string, shown = true, admin = false) {
  sent.length = 0
  vi.spyOn(account, 'loadSpaces').mockResolvedValue(undefined)
  account.token = 'session'
  account.user = { id: 'u1' } as never
  account.spaces = [{ id: 's1', name: 'Work', role, ...(admin ? { admin } : {}) }] as never
  workspace.changeSpaces(() => (shown ? [{ id: 'local', name: 'Job', root: '/spaces/Job' }] : []))
  runner.runs(engineWith('/spaces/Work'))
  await runner.follow({
    op: 'moved',
    kind: 'space',
    from: '/spaces/Work',
    to: '/spaces/Job',
    root: null,
  })
  await vi.dynamicImportSettled()
  for (let turn = 0; turn < 10; turn++) await Promise.resolve()
  return sent
}
afterEach(async () => {
  line.up = true
  localStorage.clear()
  await runner.stop()
  vi.restoreAllMocks()
})
describe('a space renamed on this device', () => {
  test('takes its new name to the account', async () => {
    expect(await renamed('owner')).toEqual([['s1', 'Job']])
  })
  test('even where this window has not heard of the new folder yet', async () => {
    expect(await renamed('owner', false)).toEqual([['s1', 'Job']])
  })
  test('as one an admin of it manages, though somebody else owns it (#2325)', async () => {
    expect(await renamed('write', true, true)).toEqual([['s1', 'Job']])
  })
  test('but not one somebody else owns and this account only writes in', async () => {
    expect(await renamed('write')).toEqual([])
    expect(await renamed('read')).toEqual([])
  })
})
test('a space renamed while the account is away sends its name once it answers', async () => {
  line.up = false
  expect(await renamed('owner')).toEqual([])
  line.up = true
  await settleNames('session', 'u1')
  expect(sent).toEqual([['s1', 'Job']])
  sent.length = 0
  await settleNames('session', 'u1')
  expect(sent).toEqual([])
})
