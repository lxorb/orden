import { expect, test, vi } from 'vitest'

const chat = (letter: string) => `c_${letter.repeat(32)}`
const linkTo = new Map([['/s/Work/Lunch.chat', '/s/Home/Lunch.chat']])
const disk = new Map([
  ['/s/Home/Lunch.chat', `{"v":1,"chat":"${chat('a')}"}\n`],
  ['/s/Work/Own.chat', `{"v":1,"chat":"${chat('b')}"}\n`],
])
const pointer = (path: string) => ({ name: path.slice(path.lastIndexOf('/') + 1), path, is_dir: false, children: [] })
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  invoke: (command: string, args: { root?: string } = {}) =>
    Promise.resolve(
      command === 'read_tree' && {
        name: '',
        path: args.root,
        is_dir: true,
        children: args.root === '/s/Work' ? [pointer('/s/Work/Lunch.chat'), pointer('/s/Work/Own.chat')] : [],
      },
    ),
  readText: (path: string) => Promise.resolve(disk.get(linkTo.get(path) ?? path) ?? null),
  staysInItsSpace: (path: string) => Promise.resolve(!linkTo.has(path)),
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    spaces: [
      { id: 'work', name: 'Work', root: '/s/Work' },
      { id: 'home', name: 'Home', root: '/s/Home' },
    ],
    tree: null,
    fileOps: { follow: () => undefined },
  },
}))
vi.mock('../../sync-store/src/api', () => ({ sync: { remoteIdFor: () => null, tracked: () => null } }))
const places = await (await import('./api')).chatPlaces()
test('a chat pointer that is a link into another space places no chat where it is written (#2259)', async () => {
  const found = await places.find(
    () => 0,
    () => undefined,
  )
  expect(found.get(chat('a'))).toBeUndefined()
  expect(found.get(chat('b'))).toEqual({ root: '/s/Work', path: '/s/Work/Own.chat' })
  expect(await places.read('/s/Work/Lunch.chat')).toBeNull()
  expect(await places.read('/s/Work/Own.chat')).toBe(chat('b'))
  expect(await places.under('/s/Work', () => undefined)).toEqual([chat('b')])
})
