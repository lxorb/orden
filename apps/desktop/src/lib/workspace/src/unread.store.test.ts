import { beforeEach, expect, test, vi } from 'vitest'

const disk = vi.hoisted(() => ({ native: false, files: new Set<string>() }))
vi.mock('../../platform/src/tauri', async (original) => ({
  ...(await original<typeof import('../../platform/src/tauri')>()),
  get isNative() {
    return disk.native
  },
  invoke: (command: string, args: { path?: string } = {}) => {
    const there = args.path !== undefined && disk.files.has(args.path)
    if (command === 'file_stamp') return Promise.resolve(disk.native && there ? { modified: 1, len: 4 } : null)
    if (command === 'path_exists' || command === 'file_there') return Promise.resolve(there)
    if (command === 'read_tree') return Promise.reject(new Error('no folder'))
    return Promise.resolve(null)
  },
}))
const { notice } = await import('../../ui-kit/src/api')
const { unread } = await import('./notices.svelte')
beforeEach(() => {
  notice.only()
  disk.files = new Set(['/space/Broken.pdf'])
})
test('a file that is there and would not read is said so in the browser too', async () => {
  disk.native = false
  expect(await unread.there('/space/Broken.pdf')).toBe(true)
  expect(notice.now).toBe('That file could not be read')
})
test('and in the app', async () => {
  disk.native = true
  expect(await unread.there('/space/Broken.pdf')).toBe(true)
  expect(notice.now).toBe('That file could not be read')
})
test('a file that is not there at all is not said to be unreadable', async () => {
  disk.native = false
  expect(await unread.there('/space/Gone.pdf')).toBe(false)
  expect(notice.now).toBeNull()
})
