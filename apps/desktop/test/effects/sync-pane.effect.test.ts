import '../../src/lib/sync-ports'
import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, expect, test, vi } from 'vitest'

vi.mock('../../src/lib/platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/lib/platform/src/tauri')>()),
  invoke: () => Promise.resolve(undefined),
}))
Element.prototype.animate = () =>
  ({
    cancel: () => undefined,
    finished: Promise.resolve(),
    effect: { getComputedTiming: () => ({ delay: 0, duration: 0 }) },
  }) as unknown as Animation
const { workspace } = await import('../../src/lib/workspace/src/api')
const { account } = await import('../../src/lib/accounts/src/api')
const { syncPane } = await import('../../src/lib/settings/src/sync-pane')
const { sync } = await import('../../src/lib/sync-store/src/api')
const { syncTrouble } = await import('../../src/lib/sync-client/src/api')
const { connectFake } = await import('../../src/lib/sync-client/test/fake-engine.svelte')
const SyncPane = (await import('../../src/lib/settings/src/SyncPane.svelte')).default
const PLAN = {
  id: 'Plan',
  path: '/space/Plan.md',
  name: 'Plan',
  mine: { device: 'Laptop', at: 1_000, excerpt: { text: 'noon', marks: [] } },
  theirs: { device: 'iPhone', at: 2_000, excerpt: { text: 'one', marks: [] } },
}
let target: HTMLElement
let shown: ReturnType<typeof mount>
let stop: (() => void) | undefined
beforeEach(() => {
  target = document.createElement('div')
  document.body.append(target)
  shown = mount(SyncPane, { target })
  flushSync()
})
const titles = () => syncPane().groups.map((group) => group.title)
afterEach(() => {
  account.user = null
  syncTrouble.forget()
  stop?.()
  stop = undefined
  void unmount(shown)
  target.remove()
  vi.restoreAllMocks()
})
test('v1 keeps its rule for a note written on two devices', () => {
  account.user = { id: 'me', email: 'me@example.com', name: null }
  expect(titles()).toEqual(['', 'When a note changed on two devices', 'Version history'])
})
test('v2 has no rule, and lists the notes it holds', () => {
  const fake = connectFake([PLAN])
  stop = fake.stop
  account.user = { id: 'me', email: 'me@example.com', name: null }
  flushSync()
  expect(titles()).toEqual(['', 'Version history'])
  expect(target.textContent).toContain('Waiting for you')
  expect(target.querySelector('.held')?.textContent).toContain('Plan')
})
test('a press on a held note opens it in a tab of its own', async () => {
  const opened = vi.spyOn(workspace, 'open').mockResolvedValue(undefined)
  const fake = connectFake([PLAN])
  stop = fake.stop
  flushSync()
  target.querySelector<HTMLButtonElement>('.held')?.click()
  await vi.waitFor(() => expect(opened).toHaveBeenCalledWith('/space/Plan.md'))
})
test('signed out, the pane has nothing to search or show', () => {
  expect(syncPane().groups).toEqual([])
})
test('says the last thing that went wrong under Last synced, beside a Sync now button', () => {
  account.user = { id: 'me', email: 'me@example.com', name: null }
  sync.status = 'idle'
  const [status] = syncPane().groups
  const row = status?.fields[0]
  expect(row?.kind === 'value' && row.button && row.does).toBe('Sync now')
  expect(status?.caption?.text).toMatch(/sync to your account|syncs to your account/)
  syncTrouble.show('No room on the account for photo.png')
  expect(syncPane().groups[0]?.caption?.text).toBe('No room on the account for photo.png.')
  sync.status = 'offline'
  expect(syncPane().groups[0]?.caption?.text).toMatch(/^Offline/)
  sync.status = 'off'
})
