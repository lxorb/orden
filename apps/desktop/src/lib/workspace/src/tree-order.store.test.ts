import { describe, expect, test, vi } from 'vitest'
import { disk, machine } from '../../../../test/machine'
import { memoryStorage } from '../../../../test/disk'

const held = vi.hoisted(() => ({
  slow: null as string | null,
  release: (): void => undefined,
}))
vi.mock('../../platform/src/tauri', (original) =>
  machine(original, {
    invoke: async (command: string, args?: Record<string, unknown>) => {
      if (command === 'read_tree' && args?.root === held.slow) {
        held.slow = null
        await new Promise<void>((go) => (held.release = go))
      }
      return disk.invoke(command, args)
    },
  }),
)
disk.folders.add('/spaces/One')
disk.folders.add('/spaces/Two')
disk.files.set('/spaces/One/one.md', 'one\n')
disk.files.set('/spaces/Two/two.md', 'two\n')
vi.stubGlobal('localStorage', memoryStorage())
vi.stubGlobal('navigator', { userAgent: '' })
vi.stubGlobal('requestAnimationFrame', (run: () => void) => setTimeout(run, 0))
const { workspace } = await import('./workspace.svelte')
describe('a tree that comes back after the space changed', () => {
  test('never replaces the tree of the space now shown', async () => {
    await workspace.loadSpaces()
    const [one, two] = workspace.spaces
    workspace.activeSpaceId = one!.id
    held.slow = one!.root
    const late = workspace.loadTree()
    await vi.waitFor(() => expect(held.slow).toBe(null))
    workspace.activeSpaceId = two!.id
    await workspace.loadTree()
    expect(workspace.tree?.path).toBe(two!.root)
    held.release()
    await late
    expect(workspace.tree?.path).toBe(two!.root)
    expect(workspace.files.map((file) => file.path)).toEqual(['/spaces/Two/two.md'])
  })
})
