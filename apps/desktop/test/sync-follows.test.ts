import { expect, test, vi } from 'vitest'

test('the sync store follows the file ops of a workspace that was loaded first, but none it only heard of', async () => {
  const { workspace } = await import('../src/lib/workspace/src/workspace.svelte')
  const { sync } = await import('../src/lib/sync-store/src/api')
  const synced = vi.spyOn(sync, 'follow').mockReturnValue(undefined)
  const op = { op: 'moved', from: '/s/A.md', to: '/s/B.md', kind: 'file', root: '/s' } as const
  await workspace.fileOps.tell(op)
  await workspace.fileOps.tell({ ...op, heard: true })
  expect(synced.mock.calls).toEqual([[op]])
})
