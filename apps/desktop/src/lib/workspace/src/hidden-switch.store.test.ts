import { beforeAll, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  disk: null as import('../../../../test/disk').Disk | null,
  pauses: [] as [unknown, unknown][],
  asked: 0,
  answer: (_said: string): void => undefined,
}))
vi.mock('../../platform/src/api', () => ({
  isDesktop: true,
  isNative: true,
  invoke: (command: string, args: Record<string, unknown> = {}) => {
    if (command === 'web_pause') {
      world.pauses.push([args.tab, args.paused])
      return Promise.resolve(true)
    }
    if (!world.disk) throw new Error('no disk')
    if (command === 'list_spaces')
      return Promise.resolve([
        { name: 'Work', path: '/spaces/Work' },
        { name: 'Food', path: '/spaces/Food' },
      ])
    return world.disk.invoke(command, args).catch(() => undefined)
  },
}))
vi.mock('../../ui-kit/src/api', () => ({
  prompt: {
    choose: () => {
      world.asked += 1
      return new Promise<string>((done) => (world.answer = done))
    },
  },
}))
const { Disk } = await import('../../../../test/disk')
const { settle } = await import('../../../../test/effects/settle')
world.disk = new Disk()
world.disk.folders.add('/spaces/Work').add('/spaces/Food')
const { workspace } = await import('./api')
const { hiddenTabs } = await import('./late')
const { pages } = await import('../../web-tab/src/api')
const up = (id: string) => {
  pages.of(id).become({ to: 'open', url: null })
  pages.of(id).become({ to: 'opened', store: null, surface: null })
}
let working: string | null = null
let eating: string | null = null
beforeAll(async () => {
  workspace.changeSpaces(() => [
    { id: 'work', name: 'Work', root: '/spaces/Work' },
    { id: 'food', name: 'Food', root: '/spaces/Food' },
  ])
  workspace.activeSpaceId = 'work'
  hiddenTabs.set('run')
  await workspace.showSpace('work')
  workspace.openWebsite()
  working = workspace.activeTabId
  await workspace.showSpace('food')
  workspace.openWebsite()
  eating = workspace.activeTabId
  await workspace.showSpace('work')
  await settle()
  for (const id of [working, eating]) if (id) up(id)
})
const last = (tab: string | null) => world.pauses.filter(([one]) => one === tab).at(-1)?.[1] ?? false

test('a switch away and straight back while the question is open pauses only what is out of sight once it is answered', async () => {
  hiddenTabs.set('ask')
  world.pauses.length = 0
  await Promise.all([workspace.showSpace('food'), workspace.showSpace('work')])
  await vi.waitFor(() => expect(world.asked).toBe(1))
  world.answer('pause')
  await settle()
  expect([workspace.activeSpaceId, last(working), last(eating)]).toEqual(['work', false, true])
})
test('two switches in a row with pausing chosen leave paused only the set out of sight', async () => {
  hiddenTabs.set('pause')
  await Promise.all([workspace.showSpace('food'), workspace.showSpace('work')])
  await settle()
  expect([workspace.activeSpaceId, last(working), last(eating)]).toEqual(['work', false, true])
  await Promise.all([workspace.showSpace('food'), workspace.showSpace('work'), workspace.showSpace('food')])
  await settle()
  expect([workspace.activeSpaceId, last(working), last(eating)]).toEqual(['food', true, false])
})
