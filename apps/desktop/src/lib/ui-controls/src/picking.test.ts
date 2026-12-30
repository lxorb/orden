import { expect, test, vi } from 'vitest'

const FOLDERS: Record<string, { files: string[]; whole: boolean }> = {
  '/a/Trip': { files: ['Plan.md', 'deep/map.png'], whole: true },
  '/b/Trip': { files: ['Plan.md'], whole: true },
  '/a/Shut': { files: ['Open.md'], whole: false },
}
vi.mock('../../platform/src/api', () => ({
  invoke: (_: string, { path }: { path: string }) =>
    path === '/own/key' ? Promise.reject(new Error('refused')) : Promise.resolve(FOLDERS[path] ?? null),
  fileBytes: (path: string) => Promise.resolve(new TextEncoder().encode(path)),
}))
const { filesAtPaths } = await import('./api')

test('files and folders dropped by their paths come with all they hold, two of one name apart', async () => {
  const { files, whole } = await filesAtPaths(['/a/Trip', '/b/Trip', '/a/Idea.md'])
  expect(whole).toBe(true)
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
test.each(['/own/key', '/a/Shut'])('what %s keeps back is told and holds nothing else up', async (path) => {
  const { files, whole } = await filesAtPaths([path, '/a/Idea.md'])
  expect(files.at(-1)?.name).toBe('Idea.md')
  expect(whole).toBe(false)
})
