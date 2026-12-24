import { beforeEach, expect, test, vi } from 'vitest'
import { changesIn } from '../../../../test/changes'
import type { RemoteSpace } from '../../accounts/src/api'

const disk = new Map<string, string>()
const held: { vault: string | null | undefined; told: number; down: boolean } = { vault: null, told: 0, down: false }
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  isVault: async (root: string) => disk.has(`${root}/.vault.json`) || disk.has(`${root}/.obsidian/app.json`),
  vaultTemplates: async (root: string) => {
    const text = disk.get(`${root}/.vault.json`) ?? disk.get(`${root}/.obsidian/templates.json`) ?? '{}'
    return (JSON.parse(text) as { folder?: string }).folder ?? ''
  },
}))
vi.mock('../../file-writes/src/api', () => changesIn(disk))
const seen = vi.fn(async () => undefined)
vi.mock('../../link-index/src/api', () => ({ links: { seeVault: seen } }))
vi.mock('../../workspace/src/api', () => ({ workspace: { spaces: [{ root: '/a' }, { root: '/b' }] } }))
vi.mock('../../accounts/src/api', () => ({
  account: { signIn: 'token' },
  api: {
    saveSpacePart: async (_token: string, id: string, part: string, { vault }: { vault: string }) => {
      expect([id, part]).toEqual(['s', 'vault'])
      held.told += 1
      if (held.down) throw new Error('offline')
      if (!held.vault?.length) held.vault = vault
      return { vault: held.vault }
    },
  },
}))
const { adoptVault } = await import('./vault')
const listing = (role = 'owner') => ({ id: 's', role, ...(held.vault === undefined ? {} : { vault: held.vault }) })
const passes = (root: string, role?: string) => adoptVault(root, listing(role) as RemoteSpace)
const mark = (root: string) => disk.get(`${root}/.vault.json`)
beforeEach(() => {
  disk.clear()
  seen.mockClear()
  Object.assign(held, { vault: null, told: 0, down: false })
})
test('the device that imported a vault tells the account, and the next device marks its own copy', async () => {
  disk.set('/a/.vault.json', '{"folder":"Vorlagen"}')
  await passes('/b')
  expect(mark('/b')).toBeUndefined()
  await passes('/a')
  await passes('/b')
  expect(mark('/b')).toBe('{"folder":"Vorlagen"}')
  expect(seen).toHaveBeenLastCalledWith('/b')
  await passes('/a')
  await passes('/b')
  expect(held.told).toBe(1)
})
test('a space imported long ago, with only .obsidian on one device, is told too', async () => {
  disk.set('/a/.obsidian/app.json', '{}')
  await passes('/a')
  await passes('/b')
  expect(held.vault).toBe('')
  expect(mark('/b')).toBe('{}')
  expect(mark('/a')).toBeUndefined()
})
test('two devices that say different things at once end on the same one', async () => {
  disk.set('/a/.vault.json', '{"folder":"Vorlagen"}')
  disk.set('/b/.obsidian/app.json', '{}')
  disk.set('/b/.obsidian/templates.json', '{"folder":"Templates"}')
  const before = listing() as RemoteSpace
  await adoptVault('/a', before)
  await adoptVault('/b', before)
  expect(held.vault).toBe('Vorlagen')
  expect(mark('/b')).toBe('{"folder":"Vorlagen"}')
})
test('a device that knows the templates folder adds it to an account that knows none', async () => {
  held.vault = ''
  disk.set('/a/.vault.json', '{"folder":"Vorlagen"}')
  await passes('/a')
  expect(held.vault).toBe('Vorlagen')
})
test('a member who may only read takes what the account says and tells nothing', async () => {
  disk.set('/b/.vault.json', '{"folder":"Mine"}')
  await passes('/b', 'read')
  expect(held.told).toBe(0)
  held.vault = ''
  await passes('/b', 'read')
  expect(held.told).toBe(0)
  expect(mark('/b')).toBe('{}')
})
test('an account that does not keep this yet is told nothing, and the device stays as it is', async () => {
  held.vault = undefined
  disk.set('/a/.vault.json', '{}')
  await passes('/a')
  await passes('/b')
  expect(held.told).toBe(0)
  expect(mark('/b')).toBeUndefined()
})
test('a telling that fails changes nothing here and is tried again', async () => {
  held.down = true
  disk.set('/a/.vault.json', '{"folder":"Vorlagen"}')
  await passes('/a')
  held.down = false
  await passes('/a')
  expect(held.vault).toBe('Vorlagen')
  expect(mark('/a')).toBe('{"folder":"Vorlagen"}')
})
test('a space that left this device meanwhile gets no file', async () => {
  held.vault = 'Vorlagen'
  await passes('/gone')
  expect(disk.size).toBe(0)
})
