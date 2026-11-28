import { afterEach, expect, test, vi } from 'vitest'

const { workspace } = await import('../../workspace/src/api')
const { templateWords } = await import('./templates')
afterEach(() => {
  vi.restoreAllMocks()
})
test('a template that starts with the title as a heading gives a note without it, since its title is its name', async () => {
  vi.spyOn(workspace, 'noteText').mockResolvedValue('---\ntags: [book]\n---\n# {{title}}\n\nRead soon\n')
  expect(await templateWords('/space/Templates/Book.md', 'Emma')).toBe('---\ntags: [book]\n---\nRead soon\n')
  vi.spyOn(workspace, 'noteText').mockResolvedValue('# About {{title}}\n')
  expect(await templateWords('/space/Templates/Book.md', 'Emma')).toBe('# About Emma\n')
})
