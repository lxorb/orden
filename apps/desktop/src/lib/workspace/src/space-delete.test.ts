import { beforeEach, describe, expect, test, vi } from 'vitest'
import { serveSyncStore } from '../../../../test/sync-store'

const sent: string[] = []
let trees = new Map<string, unknown>()
vi.mock('../../platform/src/tauri', () => ({
  isNative: false,
  invoke: (command: string, args?: Record<string, unknown>) => {
    sent.push(command)
    if (command === 'read_tree') return Promise.resolve(trees.get(String(args?.root)) ?? null)
    if (command === 'trash_item') return Promise.resolve({ id: 't1' })
    return Promise.resolve('')
  },
}))
const account = vi.hoisted(() => ({
  signedIn: true,
  spaces: [] as { id: string; role: string }[],
  deletedSpaces: [] as string[],
  forgetWithSession: () => undefined,
}))
vi.mock('../../accounts/src/account.svelte', () => ({ account }))
const remote = new Map<string, string>()
let unpushed = new Set<string>()
const synced = vi.hoisted(() => ({
  remoteIdFor: (root: string) => remote.get(root) ?? null,
  holds: (path: string) => Promise.resolve(!unpushed.has(path)),
  ending: () => Promise.resolve({ owe: () => undefined, tell: () => Promise.resolve() }),
}))
vi.mock('../../sharing/src/api', () => ({ roleAsked: () => Promise.resolve('owner') }))
vi.mock('../../sync-store/src/api', () => ({ sync: synced }))
serveSyncStore(synced)
const { deleteSpace } = await import('./space-changes')
type HoldsSpaces = import('./spaces').HoldsSpaces
const at = (path: string, children: unknown[] = []) => ({
  name: path.split('/').pop(),
  path,
  is_dir: children.length > 0,
  modified: 0,
  created: 0,
  children,
})
function store() {
  return {
    spaces: [{ id: 'w', name: 'Work', root: '/s/Work' }],
    changeSpaces: () => undefined,
    activeSpaceId: 'h',
    tabs: [],
    tree: null,
    archivedSpaces: { has: () => false, set: () => false },
    fileGone: () => Promise.resolve(),
    persist: () => undefined,
  } as unknown as HoldsSpaces
}
beforeEach(() => {
  sent.length = 0
  trees = new Map([['/s/Work', at('/s/Work', [at('/s/Work/a.md')])]])
  remote.clear()
  remote.set('/s/Work', 'r1')
  unpushed = new Set()
  account.signedIn = true
  account.spaces = [{ id: 'r1', role: 'owner' }]
  account.deletedSpaces = []
})
describe('a space of your own deleted signed in', () => {
  test('that the account holds whole is left to the account', async () => {
    await deleteSpace(store(), 'w')
    expect(sent).toContain('delete_space')
    expect(sent).not.toContain('trash_item')
  })
  test('with a note not pushed yet goes to this device’s trash', async () => {
    unpushed.add('/s/Work/a.md')
    await deleteSpace(store(), 'w')
    expect(sent).toContain('trash_item')
    expect(sent).not.toContain('delete_space')
  })
  test('with a dotfile in it goes to this device’s trash', async () => {
    trees.set('/s/Work', at('/s/Work', [at('/s/Work/a.md'), at('/s/Work/.git', [at('/s/Work/.git/HEAD')])]))
    await deleteSpace(store(), 'w')
    expect(sent).toContain('trash_item')
    expect(sent).not.toContain('delete_space')
  })
  test('never pushed, so the account has no id for it, goes to this device’s trash', async () => {
    remote.clear()
    await deleteSpace(store(), 'w')
    expect(sent).toContain('trash_item')
    expect(sent).not.toContain('delete_space')
  })
})
test('a space somebody else owns goes to this device’s trash', async () => {
  account.spaces = [{ id: 'r1', role: 'writer' }]
  await deleteSpace(store(), 'w')
  expect(sent).toContain('trash_item')
  expect(sent).not.toContain('delete_space')
})
describe('a space deleted to keep, as another device does when the account deleted it', () => {
  test('that the account has in its Recently deleted and holds whole leaves no second copy here', async () => {
    account.spaces = []
    account.deletedSpaces = ['r1']
    await deleteSpace(store(), 'w', true)
    expect(sent).toContain('delete_space')
    expect(sent).not.toContain('trash_item')
  })
  test('with a note not pushed yet goes to this device’s trash, so nothing is lost', async () => {
    account.spaces = []
    account.deletedSpaces = ['r1']
    unpushed = new Set(['/s/Work/a.md'])
    await deleteSpace(store(), 'w', true)
    expect(sent).toContain('trash_item')
    expect(sent).not.toContain('delete_space')
  })
  test('that the account still holds goes to this device’s trash as before', async () => {
    await deleteSpace(store(), 'w', true)
    expect(sent).toContain('trash_item')
    expect(sent).not.toContain('delete_space')
  })
})
