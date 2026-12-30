import { expect, test, vi } from 'vitest'

const FOLDERS: Record<string, string[]> = { '/a/Trip': ['Plan.md', 'deep/map.png'], '/b/Trip': ['Plan.md'] }
vi.mock('../../platform/src/api', () => ({
  invoke: (_: string, { path }: { path: string }) => Promise.resolve(FOLDERS[path] ?? null),
  fileBytes: (path: string) => Promise.resolve(new TextEncoder().encode(path)),
}))
const { filesAtPaths } = await import('./api')

test('files and folders dropped by their paths come with all they hold, two of one name apart', async () => {
  const files = await filesAtPaths(['/a/Trip', '/b/Trip', '/a/Idea.md'])
  const read = files.map(async (one) => [
    one.webkitRelativePath ?? one.name,
    new TextDecoder().decode(await one.arrayBuffer()),
  ])
  expect(await Promise.all(read)).toEqual([
    ['Trip/Plan.md', '/a/Trip/Plan.md'],
    ['Trip/deep/map.png', '/a/Trip/deep/map.png'],
    ['Trip 2/Plan.md', '/b/Trip/Plan.md'],
    ['Idea.md', '/a/Idea.md'],
  ])
})
