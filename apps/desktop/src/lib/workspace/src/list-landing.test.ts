import { expect, test, vi } from 'vitest'
import { providePort } from '@orden/contracts'

const ops = vi.hoisted(() => ({
  followers: [] as ((op: unknown) => void)[],
  did: [] as string[],
  left: [] as string[],
}))
vi.mock('./workspace.svelte', () => ({
  workspace: {
    fileOps: { follow: (one: (op: unknown) => void) => void ops.followers.push(one) },
    spaces: [{ root: '/A' }, { root: '/B' }],
    copyMany: (paths: string[], into: string) => {
      ops.did.push(`copy ${paths.join(',')} -> ${into}`)
      return Promise.resolve([])
    },
    moveLeaving: (paths: string[], into: string) => {
      ops.did.push(`move ${paths.join(',')} -> ${into}`)
      return Promise.resolve({ left: ops.left, copied: false })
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
  fileClipboard.hold(['/A/plan.md'], false)
  await fileClipboard.paste('/B')
  fileClipboard.hold(['/A/f'], true)
  await fileClipboard.paste('/B/in')
  expect(ops.did).toEqual(['copy /A/plan.md -> /B', 'move /A/f -> /B/in'])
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
  ops.left = ['/A/b.md']
  fileClipboard.hold(['/A/a.md', '/A/b.md'], true)
  await fileClipboard.paste('/B')
  expect([fileClipboard.paths, fileClipboard.cut]).toEqual([['/A/b.md'], true])
  ops.left = []
})
