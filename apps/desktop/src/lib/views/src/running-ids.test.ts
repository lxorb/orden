import { expect, test, vi } from 'vitest'

vi.mock('../../workspace/src/api', () => ({
  workspace: { spaces: [{ id: 'notes', name: 'Notes', root: '/s/Notes' }] },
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
const { baseSays } = await import('./running')
const BUGS = `filters:
  and:
    - file.inFolder("Bugs")
orden:
  id: { property: id, prefix: BUG }
`
const READING = `filters:
  and:
    - file.inFolder("Lit")
orden:
  id: { property: id, prefix: "" }
`
const { withoutIds } = await import('./copied')
test("a copy is written without the ids its space's bases number by, and nothing else", () => {
  baseSays('/s/Notes/Bugs.base', BUGS)
  expect(withoutIds('/s/Notes/Bugs/2025/A.md', '---\nid: BUG-2\nstatus: Doing\n---\nText\n')).toBe(
    '---\nstatus: Doing\n---\nText\n',
  )
  expect(withoutIds('/s/Notes/A.md', '---\nid: TASK-2\n---\n')).toBeNull()
  expect(withoutIds('/s/Notes/A.md', '---\nstatus: Doing\n---\n')).toBeNull()
  expect(withoutIds('/s/Other/A.md', '---\nid: BUG-2\n---\n')).toBeNull()
})
test('a copy that lands outside every base keeps its id', () => {
  baseSays('/s/Notes/Bugs.base', BUGS)
  baseSays('/s/Notes/Reading.base', READING)
  expect(withoutIds('/s/Notes/Archive/A.md', '---\nid: BUG-2\n---\n')).toBeNull()
  expect(withoutIds('/s/Notes/Papers/Smith.md', '---\nid: 2019\n---\n')).toBeNull()
  expect(withoutIds('/s/Notes/Lit/Smith.md', '---\nid: 2019\ntitle: S\n---\n')).toBe('---\ntitle: S\n---\n')
})
