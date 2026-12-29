import { beforeEach, expect, onTestFinished, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'

const held = vi.hoisted(() => ({
  listing: [] as { name: string; path: string }[],
  refuse: false,
  asked: 0,
  gate: null as Promise<void> | null,
  making: null as Promise<void> | null,
}))
vi.mock('../../platform/src/tauri', () =>
  machine({
    invoke: async (command: string, args?: Record<string, unknown>) => {
      if (command === 'list_spaces') {
        held.asked += 1
        if (held.refuse) throw new Error('the folder would not list')
        const listed = [...held.listing]
        if (held.gate) await held.gate
        return listed
      }
      if (command === 'create_space') {
        const made = { name: String(args?.name), path: `/spaces/${String(args?.name)}` }
        disk.folders.add(made.path)
        held.listing.push(made)
        if (held.making) await held.making
        return made
      }
      return disk.invoke(command, args)
    },
  }),
)
const { workspace } = await import('./workspace.svelte')
const ONE = { name: 'One', path: '/spaces/One' }
beforeEach(async () => {
  held.refuse = false
  held.gate = null
  held.making = null
  disk.reset()
  disk.folders.add(ONE.path)
  held.listing = [ONE]
  workspace.tabs = []
  workspace.changeSpaces(() => [{ id: 'one', name: 'One', root: ONE.path }])
  workspace.activeSpaceId = 'one'
  await workspace.loadTree()
})
test('a listing that failed keeps the spaces there are, and the one that is open', async () => {
  held.refuse = true
  await workspace.loadSpaces()
  expect(workspace.spaces.map((one) => one.name)).toEqual(['One'])
  expect(workspace.activeSpaceId).toBe('one')
})
test('a listing read before a space was made here leaves it, and it stays the open one', async () => {
  let go: () => void = () => undefined
  held.gate = new Promise((open) => (go = open))
  const listing = workspace.loadSpaces()
  await new Promise((later) => setTimeout(later))
  held.gate = null
  const made = await workspace.addSpace('Second')
  go()
  await listing
  expect(workspace.spaces.map((one) => one.name)).toEqual(['One', 'Second'])
  expect(workspace.activeSpaceId).toBe(made?.id)
})
test('a listing that sees a space being made first is the one space, with one id', async () => {
  let go: () => void = () => undefined
  held.making = new Promise((open) => (go = open))
  const making = workspace.addSpace('Third')
  await vi.waitFor(() => expect(held.listing).toHaveLength(2))
  await workspace.loadSpaces()
  go()
  const made = await making
  expect(workspace.spaces.filter((one) => one.name === 'Third')).toHaveLength(1)
  expect(workspace.activeSpaceId).toBe(made?.id)
})
test.each([
  ['the list as it is', [ONE], ['One'], 0],
  ['a space another window has made since', [], ['One'], 1],
  ['a space another window has deleted since', [ONE, { name: 'Two', path: '/spaces/Two' }], ['One'], 1],
])('what was read ahead can confirm the list and never change it: %s', async (_, spaces, names, asked) => {
  vi.resetModules()
  const kept = { folders: [], retired: { kind: 'gone' } }
  const ordenEarly = Promise.resolve({ plan: { root: null, options: {}, notes: [] }, spaces, kept })
  vi.stubGlobal('window', Object.assign(new EventTarget(), { ordenEarly }))
  onTestFinished(() => void vi.unstubAllGlobals())
  const { workspace: again } = await import('./api')
  again.changeSpaces(() => [{ id: 'one', name: 'One', root: ONE.path }])
  held.asked = 0
  await again.loadSpaces()
  expect(again.spaces.map((one) => one.name)).toEqual(names)
  expect(held.asked).toBe(asked)
})
