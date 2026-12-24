import { expect, test, vi } from 'vitest'

const { DeviceView } = await import('../src/lib/workspace/src/device.svelte')
const { frecency } = await import('../src/lib/matching/src/api')
const { ClosedTabs, Positions } = await import('../src/lib/session/src/api')

test('a space that is gone for good takes the names of its notes along, and one that can come back does not', async () => {
  const [mine, theirs, untold] = ['/Mine/a.md', '/Uni/b.md', '/Uni/c.md']
  const device = new DeviceView()
  const closed = new ClosedTabs()
  const places = new Positions()
  for (const path of [mine, theirs, untold]) {
    device.remember(path)
    places.remember(path, 1, 1)
    const draft = { kind: 'note' as const, path, name: path, doc: '', dirty: path === untold, cursor: 0, scroll: 0 }
    closed.record({ draft, paneId: 'p', at: 0 })
  }
  const known = () => [
    device.recent,
    frecency.latest('note:', 9),
    closed.stack.map((one) => one.draft.path),
    Object.keys(places.all),
  ]
  await vi.waitFor(() => expect(known()[1]).toHaveLength(3))
  const goes = (back?: string) => {
    const op = { op: 'removed' as const, path: '/Uni', kind: 'space' as const, root: null, ...(back ? { back } : {}) }
    for (const one of [device, closed, places]) one.follow(op)
  }
  goes('trash-1')
  expect(known().flat()).toEqual(expect.arrayContaining([theirs, `note:${theirs}`]))
  goes()
  await vi.waitFor(() => expect(known()).toEqual([[mine], [`note:${mine}`], [mine, null], [mine]]))
})
