import { flushSync } from 'svelte'
import { expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'
import { account } from '../../accounts/src/api'
import { leaveSpaces, leftGone } from '../../left-spaces/src/api'
import { Disk } from '../../../../test/disk'
import { workspace } from './api'

const NOTES = { name: 'Notes', path: '/w/Notes' }
const ALICE = { name: 'Alice private', path: '/w/Alice' }
type Who = NonNullable<typeof account.user>
const as = (id: string) => ({ id, email: `${id}@example.com` }) as unknown as Who
test('the spaces follow the account that signs in, in place, without a reload', async () => {
  providePort('backend.web', {
    invoke: <T>(command: string) =>
      command === 'list_spaces' ? Promise.resolve([NOTES, ALICE] as T) : Promise.reject(new Error(command)),
  })
  account.user = as('alice')
  workspace.restored = true
  flushSync()
  await workspace.loadSpaces()
  expect(workspace.spaces.map((one) => one.root)).toEqual([NOTES.path, ALICE.path])
  leaveSpaces('alice', [ALICE.path])
  account.user = as('bob')
  expect(workspace.spaces.map((one) => one.root)).toEqual([NOTES.path])
  flushSync()
  await workspace.loadSpaces()
  expect(workspace.spaces.map((one) => one.root)).toEqual([NOTES.path])
  account.user = as('alice')
  flushSync()
  await vi.waitFor(() => expect(workspace.spaces.map((one) => one.root)).toEqual([NOTES.path, ALICE.path]))
})
test('spaces go out of the next account’s sight with the sign-out itself, and are anybody’s again once their account is deleted', async () => {
  providePort('backend.web', {
    invoke: <T>(command: string) =>
      command === 'list_spaces' ? Promise.resolve([NOTES] as T) : Promise.reject(new Error(command)),
  })
  const seenBy = async (id: string) => {
    account.user = as(id)
    flushSync()
    await workspace.loadSpaces()
    return workspace.spaces.map((one) => one.root)
  }
  expect(await seenBy('carol')).toEqual([NOTES.path])
  await account.signOut()
  expect(await seenBy('bob')).toEqual([])
  await account.signOut()
  expect(await seenBy('carol')).toEqual([NOTES.path])
  await account.signOut('deleted')
  expect(await seenBy('bob')).toEqual([NOTES.path])
  await account.signOut()
  leftGone(NOTES.path)
})
test('the next account sees nothing of the spaces, the files and the open and closed notes of the last one, from the moment it is in', async () => {
  const disk = new Disk()
  disk.folders.add(NOTES.path)
  disk.folders.add(ALICE.path)
  disk.files.set(`${ALICE.path}/day.md`, 'words of alice')
  disk.files.set(`${ALICE.path}/night.md`, 'more words of alice')
  providePort('backend.web', {
    invoke: async <T>(command: string, args?: Record<string, unknown>) =>
      (command === 'list_spaces' ? [ALICE] : await disk.invoke(command, args)) as T,
  })
  account.user = as('alice')
  flushSync()
  await workspace.loadSpaces()
  await workspace.showSpace(workspace.spaces[0]?.id ?? '')
  for (const name of ['night', 'day']) await workspace.open(`${ALICE.path}/${name}.md`)
  workspace.close(workspace.tabs.find((one) => one.path?.endsWith('night.md'))?.id ?? '')
  expect(workspace.tabs.map((one) => one.path)).toEqual([`${ALICE.path}/day.md`])
  leaveSpaces('alice', [ALICE.path])
  account.user = as('bob')
  flushSync()
  const seen = () => ({
    spaces: workspace.spaces,
    files: workspace.files,
    tabs: workspace.tabs.filter((one) => one.path !== null),
    closed: workspace.closed.stack.filter((one) => one.draft.path !== null),
  })
  expect(seen()).toEqual({ spaces: [], files: [], tabs: [], closed: [] })
  await workspace.loadSpaces()
  expect(seen()).toEqual({ spaces: [], files: [], tabs: [], closed: [] })
  expect(workspace.tree).toBeNull()
  leftGone(ALICE.path)
  expect(workspace.tree).toBeNull()
})
test('a note written and closed before anyone signed in becomes the first account’s, and is not shown to the next', async () => {
  account.user = null
  flushSync()
  const words = () => workspace.closed.stack.map((one) => one.draft.doc)
  workspace.closed.restore([])
  workspace.close(workspace.openUnsaved('note', 'plan of nobody').id)
  account.user = as('alice')
  flushSync()
  expect(words()).toEqual(['plan of nobody'])
  await account.signOut()
  account.user = as('bob')
  flushSync()
  expect(words()).toEqual([])
  await account.signOut()
  account.user = as('alice')
  flushSync()
  await vi.waitFor(() => expect(words()).toEqual(['plan of nobody']))
  workspace.closed.restore([])
})
test('a note nobody saved yet, open, closed or left on the disk, is only seen by the account that wrote it, and nothing here needs syncing to have started', async () => {
  const disk = new Disk()
  disk.folders.add(NOTES.path)
  providePort('backend.web', {
    invoke: async <T>(command: string, args?: Record<string, unknown>) =>
      (command === 'list_spaces' ? [NOTES] : await disk.invoke(command, args)) as T,
  })
  const words = () =>
    [...workspace.tabs.map((one) => one.doc), ...workspace.closed.stack.map((one) => one.draft.doc)].filter(Boolean)
  account.user = as('alice')
  flushSync()
  await workspace.loadSpaces()
  workspace.openUnsaved('note', 'open plan of alice')
  workspace.close(workspace.openUnsaved('note', 'closed plan of alice').id)
  const mine = ['open plan of alice', 'closed plan of alice']
  expect(words()).toEqual(mine)
  await account.signOut()
  account.user = as('bob')
  flushSync()
  expect([words(), workspace.spaces]).toEqual([[], []])
  await account.signOut()
  account.user = as('alice')
  flushSync()
  await vi.waitFor(() => expect(words().sort()).toEqual([...mine].sort()))
  expect(workspace.spaces.map((one) => one.root)).toEqual([NOTES.path])
})
test('a saved note left open is nobody’s, so what the next account writes in it stays in its sight when the file goes', async () => {
  const disk = new Disk()
  disk.folders.add(NOTES.path)
  disk.files.set(`${NOTES.path}/plan.md`, 'plan')
  providePort('backend.web', {
    invoke: async <T>(command: string, args?: Record<string, unknown>) =>
      (command === 'list_spaces' ? [NOTES] : await disk.invoke(command, args)) as T,
  })
  account.user = as('alice')
  flushSync()
  await workspace.loadSpaces()
  await workspace.showSpace(workspace.spaces[0]?.id ?? '')
  await workspace.open(`${NOTES.path}/plan.md`)
  const note = workspace.tabs.find((one) => one.path !== null)?.note
  await account.signOut()
  leftGone(NOTES.path)
  account.user = as('bob')
  flushSync()
  note?.edited([{ from: 4, to: 4, insert: ' of bob' }], 'plan of bob')
  if (note) workspace.keepAsDraft(note)
  expect(note?.of).toBe('bob')
})
test('a space with the name of one that another account had here is a new one, and the same one again for the account that had it', async () => {
  let listed = [NOTES]
  providePort('backend.web', {
    invoke: <T>(command: string) =>
      command === 'list_spaces' ? Promise.resolve(listed as T) : Promise.reject(new Error(command)),
  })
  const idFor = async (who: string) => {
    account.user = as(who)
    listed = [NOTES]
    await workspace.loadSpaces()
    const id = workspace.spaces.find((one) => one.root === NOTES.path)?.id
    leaveSpaces(who, [NOTES.path])
    listed = []
    workspace.changeSpaces((all) => all.filter((one) => one.root !== NOTES.path))
    leftGone(NOTES.path)
    return id
  }
  const [alice, bob] = [await idFor('alice'), await idFor('bob')]
  expect(new Set([undefined, alice, bob]).size).toBe(3)
  expect([await idFor('alice'), await idFor('bob')]).toEqual([alice, bob])
})
