import { flushSync } from 'svelte'
import { describe, expect, test, vi } from 'vitest'

const held = vi.hoisted(() => ({ disk: null as import('../../../../test/disk').Disk | null }))
vi.mock('../../platform/src/tauri', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/tauri')>()),
  isDesktop: true,
  isNative: true,
  invoke: async (command: string, args?: Record<string, unknown>) => {
    if (command === 'list_spaces') return [{ name: 'Work', path: '/spaces/Work' }]
    return held.disk?.invoke(command, args)
  },
}))
const { Disk, memoryStorage } = await import('../../../../test/disk')
held.disk = new Disk()
vi.stubGlobal('localStorage', memoryStorage())
const { workspace } = await import('./workspace.svelte')
const { SORT_KEY } = await import('../../tree/src/api')
const ROOT = '/spaces/Work'
const at = (name: string) => `${ROOT}/${name}`
const shown = () => workspace.shownTree?.children.map((one) => one.name)
async function opened(mode: string) {
  const disk = held.disk!
  disk.reset()
  disk.folders.add(ROOT).add(at('Box'))
  for (const name of ['Alpha', 'Bravo', 'Charlie', 'Delta']) disk.files.set(at(`${name}.md`), `# ${name}\n`)
  localStorage.clear()
  localStorage.setItem(SORT_KEY, JSON.stringify({ [ROOT]: { mode, account: null, sent: true } }))
  window.dispatchEvent(new StorageEvent('storage', { key: SORT_KEY }))
  workspace.arranged.forget(ROOT)
  workspace.changeSpaces(() => [{ id: 'work', name: 'Work', root: ROOT }])
  workspace.activeSpaceId = 'work'
  await workspace.loadTree()
  flushSync()
}
describe('a space that was sorted another way before the tree was always arranged by hand (#2634)', () => {
  test('keeps the order it was shown in, as its hand-made order, and is sorted that way no more', async () => {
    await opened('name-desc')
    await vi.waitFor(() => expect(workspace.sorting.formerOf(ROOT)).toBe('manual'))
    flushSync()
    expect(shown()).toEqual(['Box', 'Delta.md', 'Charlie.md', 'Bravo.md', 'Alpha.md'])
    expect(workspace.arranged.listOf(ROOT)).toEqual(['Box', 'Delta.md', 'Charlie.md', 'Bravo.md', 'Alpha.md'])
    expect(workspace.sorting.formerOf(ROOT)).toBe('manual')
  })
  test('by name, the order nobody arranged, needs no list at all', async () => {
    await opened('name')
    expect(shown()).toEqual(['Box', 'Alpha.md', 'Bravo.md', 'Charlie.md', 'Delta.md'])
    expect(workspace.arranged.listOf(ROOT)).toEqual([])
  })
  test('already arranged by hand, is left as it was', async () => {
    await opened('manual')
    workspace.arranged.set(ROOT, ['Charlie.md', 'Box'])
    await workspace.loadTree()
    flushSync()
    expect(shown()).toEqual(['Charlie.md', 'Box', 'Alpha.md', 'Bravo.md', 'Delta.md'])
  })
})
