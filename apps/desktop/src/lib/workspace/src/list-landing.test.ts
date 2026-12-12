import { expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'

const ops = vi.hoisted(() => ({
  followers: [] as ((op: unknown) => void)[],
  tree: new Map<string, { path: string; name: string; is_dir: boolean }>(),
  carried: new Map<string, unknown>(),
  did: [] as string[],
  left: [] as string[],
}))
vi.mock('./workspace.svelte', () => ({
  workspace: {
    fileOps: { follow: (one: (op: unknown) => void) => void ops.followers.push(one) },
    spaces: [{ root: '/A' }, { root: '/B' }],
    entryAt: (path: string) => ops.tree.get(path) ?? ops.carried.get(path) ?? null,
    carrying: async (entries: { path: string }[], run: () => Promise<unknown>) => {
      for (const one of entries) ops.carried.set(one.path, one)
      try {
        return await run()
      } finally {
        ops.carried.clear()
      }
    },
    copyMany: async (paths: string[], into: string) => {
      ops.did.push(
        `copy ${paths.join(',')} -> ${into} (${paths.every((one) => ops.carried.has(one) || ops.tree.has(one))})`,
      )
    },
    moveLeaving: (paths: string[], into: string) => {
      ops.did.push(
        `move ${paths.join(',')} -> ${into} (${paths.every((one) => ops.carried.has(one) || ops.tree.has(one))})`,
      )
      return Promise.resolve({ left: ops.left, copied: false })
    },
    moveMany: (paths: string[], into: string) => {
      ops.did.push(
        `move ${paths.join(',')} -> ${into} (${paths.every((one) => ops.carried.has(one) || ops.tree.has(one))})`,
      )
      return Promise.resolve(true)
    },
  },
}))
const { fileClipboard } = await import('./list-landing.svelte')
const tell = (op: unknown) => {
  for (const one of ops.followers) one(op)
}
test('a cut note renamed before it is pasted is pasted under its new name', () => {
  fileClipboard.hold(['/s/a.md', '/s/f/b.md'], true)
  tell({ op: 'moved', kind: 'file', from: '/s/a.md', to: '/s/c.md', root: '/s' })
  tell({ op: 'moved', kind: 'folder', from: '/s/f', to: '/s/g', root: '/s' })
  expect(fileClipboard.paths).toEqual(['/s/c.md', '/s/g/b.md'])
  expect(fileClipboard.isCut('/s/g/b.md')).toBe(true)
})
test('a held note deleted before it is pasted is let go', () => {
  fileClipboard.hold(['/s/a.md', '/s/f/b.md'], false)
  tell({ op: 'removed', kind: 'folder', path: '/s/f', root: '/s' })
  expect(fileClipboard.paths).toEqual(['/s/a.md'])
})
test('rows copied or cut in one space are pasted into another', async () => {
  ops.tree = new Map([['/A/plan.md', { path: '/A/plan.md', name: 'plan.md', is_dir: false }]])
  fileClipboard.hold(['/A/plan.md'], false)
  ops.tree = new Map()
  await fileClipboard.paste('/B')
  ops.tree = new Map([['/A/f', { path: '/A/f', name: 'f', is_dir: true }]])
  fileClipboard.hold(['/A/f'], true)
  ops.tree = new Map()
  await fileClipboard.paste('/B/in')
  expect(ops.did).toEqual(['copy /A/plan.md -> /B (true)', 'move /A/f -> /B/in (true)'])
  expect(fileClipboard.paths).toEqual([])
})
test('a cut pasted through the explorer stays cut for what did not go, and only that', async () => {
  const left = ['/home/me/Downloads/b.txt']
  providePort('explorer.carry', { carry: () => Promise.resolve(left) })
  fileClipboard.hold(['/home/me/Downloads/a.txt', ...left], true)
  await fileClipboard.paste('/A')
  expect([fileClipboard.paths, fileClipboard.cut]).toEqual([left, true])
})
test('a cut moved within the spaces that did not all go stays cut for what did not go, and only that', async () => {
  ops.tree = new Map(['/A/a.md', '/A/b.md'].map((path) => [path, { path, name: path.slice(3), is_dir: false }]))
  ops.left = ['/A/b.md']
  fileClipboard.hold(['/A/a.md', '/A/b.md'], true)
  await fileClipboard.paste('/B')
  expect([fileClipboard.paths, fileClipboard.cut]).toEqual([['/A/b.md'], true])
  ops.left = []
})
test('a cut from a space not in front whose move is not wanted stays cut whole, though the list in front no longer holds it', async () => {
  const cut = ['/A/a.md', '/A/b.md']
  ops.tree = new Map(cut.map((path) => [path, { path, name: path.slice(3), is_dir: false }]))
  fileClipboard.hold(cut, true)
  ops.tree = new Map()
  ops.left = [...cut]
  await fileClipboard.paste('/B')
  expect([fileClipboard.paths, fileClipboard.cut]).toEqual([cut, true])
  ops.left = []
})
