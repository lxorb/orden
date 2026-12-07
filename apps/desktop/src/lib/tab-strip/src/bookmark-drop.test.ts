import { beforeEach, expect, test, vi } from 'vitest'

const world = vi.hoisted(() => ({
  placed: [] as unknown[],
  kept: [] as [string, number][],
  landing: { at: null as number | null, after: false, clear: () => (world.landing.at = null) },
}))
vi.mock('../../workspace/src/api', () => ({
  workspace: {
    tabs: [
      { id: 'saved', path: '/space/Plan.md', fresh: false },
      { id: 'draft', path: null, fresh: true },
      { id: 'private', path: null, fresh: false },
    ],
    bookmarks: { forEntry: ({ path }: { path: string }) => ({ kind: 'note', path: path.slice(7), text: '' }) },
  },
  essentials: () =>
    Promise.resolve({
      landing: world.landing,
      place: (marks: unknown[], at: number) => world.placed.push([marks, at]),
      keepable: (tab: { fresh: boolean }) => tab.fresh,
      keepUnsaved: (tab: { id: string }, at: number) => world.kept.push([tab.id, at]),
    }),
}))
const { droppedOnBookmarks } = await import('./bookmark-drop')
await new Promise((done) => setTimeout(done))
beforeEach(() => {
  world.placed.length = 0
  world.kept.length = 0
  world.landing.at = null
  world.landing.after = false
})

test('a saved tab dropped on the Essentials is kept where it lands', () => {
  world.landing.at = 1
  world.landing.after = true
  expect(droppedOnBookmarks('saved')).toBe(true)
  expect(world.placed).toEqual([[[{ kind: 'note', path: 'Plan.md', text: '' }], 2]])
})
test('a tab with no file is saved and kept there by itself', () => {
  world.landing.at = 0
  world.landing.after = false
  expect(droppedOnBookmarks('draft')).toBe(true)
  expect(world.kept).toEqual([['draft', 0]])
})
test('a tab that cannot be kept is left alone', () => {
  world.landing.at = 0
  expect(droppedOnBookmarks('private')).toBe(false)
  expect(world.kept).toEqual([])
})
