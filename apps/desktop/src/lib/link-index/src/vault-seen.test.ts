import { beforeEach, expect, test, vi } from 'vitest'

const marks = new Set<string>()
let answers: (() => void)[] | null = null
vi.mock('../../platform/src/api', async (original) => ({
  ...(await original<typeof import('../../platform/src/api')>()),
  isVault: async (root: string) => {
    const is = marks.has(root)
    if (answers) await new Promise<void>((go) => answers?.push(go))
    return is
  },
  invoke: (command: string) =>
    command === 'scan_links'
      ? Promise.resolve({ notes: [], files: [] })
      : Promise.reject(new Error(`no ${command} here`)),
}))
const { spaceLinks } = await import('./api')
const { startup } = await import('../../launch/src/api')
void startup.shown()
const links = spaceLinks()
const readsAt = (path: string) => links.index(path).dueReads
beforeEach(() => {
  marks.clear()
  answers = null
})
test('a space marked as a vault after it was opened reads its due dates as deadlines, until the mark goes', async () => {
  await links.build('/Brain')
  expect(readsAt('/Brain/Plan.md')).toBeUndefined()
  marks.add('/Brain')
  await links.seeVault('/Brain')
  expect(readsAt('/Brain/Plan.md')).toBe('deadline')
  const { version } = links
  await links.seeVault('/Brain')
  expect(links.version).toBe(version)
  marks.clear()
  await links.seeVault('/Brain')
  expect(readsAt('/Brain/Plan.md')).toBeUndefined()
})
test('a look begun before the mark came does not undo the look after it', async () => {
  await links.build('/Late')
  answers = []
  const before = links.seeVault('/Late')
  marks.add('/Late')
  const after = links.seeVault('/Late')
  answers[1]?.()
  await after
  answers[0]?.()
  await before
  expect(readsAt('/Late/Plan.md')).toBe('deadline')
})
test('a note shared from another account reads its due dates as its own space does, whatever space is open here', async () => {
  marks.add('/Brain')
  await links.build('/Brain')
  await links.seeVault('/Brain')
  expect(links.index(null).dueReads).toBe('deadline')
  expect(links.index(null, true).dueReads).toBeUndefined()
  expect(links.index(null, 'vault').dueReads).toBe('deadline')
})
test('a note open from another space reads its due dates as that space does', async () => {
  marks.add('/Other')
  links.spaceOf = (path) => (path.startsWith('/Other/') ? '/Other' : null)
  await links.build('/Plain')
  readsAt('/Other/Plan.md')
  await vi.waitFor(() => expect(readsAt('/Other/Plan.md')).toBe('deadline'))
  expect(readsAt('/Plain/Plan.md')).toBeUndefined()
})
