import { expect, test, vi } from 'vitest'

vi.mock('../../workspace/src/api', () => ({
  workspace: { spaces: [{ id: 'notes', name: 'Notes', root: '/s/Notes' }] },
}))
vi.mock('../../platform/src/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../platform/src/api')>()),
  readText: async (path: string) =>
    path.endsWith('Bugs.base')
      ? `filters:
  and:
    - file.inFolder("Bugs")
orden:
  id: { property: id, prefix: BUG }
`
      : `filters:
  and:
    - file.inFolder("Lit")
orden:
  id: { property: id, prefix: "" }
`,
}))
vi.mock('../../rows/src/rows.svelte', () => ({
  rows: {
    get shown() {
      return this.of
    },
    ready: true,
    of: () => [],
  },
}))
vi.mock('../reminders/platform', () => ({ show: () => undefined }))
const { basesAre, idsLeftOut } = await import('./running')
basesAre(['/s/Notes/Bugs.base', '/s/Notes/Reading.base'])
const copied = async (path: string, text: string) => (await idsLeftOut(path))?.(path, text) ?? null
test("a copy is written without the ids its space's bases number by, and nothing else", async () => {
  expect(await copied('/s/Notes/Bugs/2025/A.md', '---\nid: BUG-2\nstatus: Doing\n---\nText\n')).toBe(
    '---\nstatus: Doing\n---\nText\n',
  )
  expect(await copied('/s/Notes/A.md', '---\nid: TASK-2\n---\n')).toBeNull()
  expect(await copied('/s/Notes/A.md', '---\nstatus: Doing\n---\n')).toBeNull()
  expect(await copied('/s/Other/A.md', '---\nid: BUG-2\n---\n')).toBeNull()
})
test('a copy that lands outside every base keeps its id', async () => {
  expect(await copied('/s/Notes/Archive/A.md', '---\nid: BUG-2\n---\n')).toBeNull()
  expect(await copied('/s/Notes/Papers/Smith.md', '---\nid: 2019\n---\n')).toBeNull()
  expect(await copied('/s/Notes/Lit/Smith.md', '---\nid: 2019\ntitle: S\n---\n')).toBe('---\ntitle: S\n---\n')
})
