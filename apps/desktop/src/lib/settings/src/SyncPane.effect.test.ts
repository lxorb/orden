import { flushSync, mount, unmount } from 'svelte'
import { expect, test, vi } from 'vitest'

vi.mock('../../sync-client/src/api', () => ({
  asking: { engine: {}, held: [{ id: 'n1', name: 'Plan.md', theirs: { at: 1 } }] },
}))
vi.mock('../../foreign/src/api', () => ({
  syncedCopies: () => ({ count: 0, remove: () => Promise.resolve() }),
}))
const SyncPane = (await import('./SyncPane.svelte')).default
test("a note waiting for you is named without Orden's own ending", () => {
  const target = document.body.appendChild(document.createElement('div'))
  const made = mount(SyncPane, { target })
  flushSync()
  expect(target.querySelector('.held .name')?.textContent).toBe('Plan')
  void unmount(made)
  target.remove()
})
