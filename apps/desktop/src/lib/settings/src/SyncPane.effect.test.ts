import { flushSync, mount, unmount } from 'svelte'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  engine: null as object | null,
  held: [] as { id: string; name: string; theirs: { at: number } }[],
  clashes: [] as { path: string; at: number }[],
}))
vi.mock('../../accounts/src/api', async (original) => ({
  ...(await original<typeof import('../../accounts/src/api')>()),
  account: {
    accountToken: 'token',
    forgetWithSession: () => undefined,
    holdsNoAccount: () => undefined,
  },
}))
vi.mock('../../sync-store/src/api', () => ({
  sync: { remoteIdFor: () => 'space-a', nudge: () => undefined },
}))
vi.mock('../../sync-client/src/api', () => ({
  asking: {
    get engine() {
      return world.engine
    },
    get held() {
      return world.held
    },
  },
  scan: () => undefined,
}))
vi.mock('../../foreign/src/api', () => ({
  syncedCopies: () => ({ count: 0, remove: () => Promise.resolve() }),
}))
vi.mock('../../sync-mirror/src/api', async (original) => ({
  ...(await original<typeof import('../../sync-mirror/src/api')>()),
  record: {
    passes: [],
    get clashes() {
      return world.clashes
    },
    settle: () => Promise.resolve(),
  },
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: { activeSpace: { root: '/space' }, spaces: [] },
}))
const SyncPane = (await import('./SyncPane.svelte')).default
let target: HTMLElement
let close: (() => void) | undefined
beforeEach(() => {
  world.engine = null
  world.held = []
  world.clashes = []
  target = document.createElement('div')
  document.body.append(target)
})
afterEach(() => {
  close?.()
  target.remove()
})
describe('a note waiting for you', () => {
  test("is named without Orden's own ending, and with its folder where the sync gave its path", () => {
    world.clashes = [{ path: '/s/Plans/Notes/Board.canvas', at: 1 }]
    let made = mount(SyncPane, { target })
    flushSync()
    expect(target.querySelector('.clash .name')?.textContent).toBe('Notes/Board')
    void unmount(made)
    world.engine = { on: () => () => undefined, store: { read: () => Promise.resolve([[], []]) } }
    world.held = [{ id: 'n1', name: 'Plan.md', theirs: { at: 1 } }]
    made = mount(SyncPane, { target })
    close = () => void unmount(made)
    flushSync()
    expect(target.querySelector('.held .name')?.textContent).toBe('Plan')
  })
})
