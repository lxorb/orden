import { beforeEach, expect, test, vi } from 'vitest'
import type { Dropped } from '../../workspace/src/api'

const world = vi.hoisted(() => ({
  placed: [] as unknown[],
  kept: [] as [string, number][],
  to: null as { at: number; after: boolean } | null,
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
}))
vi.mock('../../workspace/src/late', () => ({
  landedBeside: () => world.to,
  place: (marks: unknown[], at: number) => world.placed.push([marks, at]),
  keepable: (tab: { fresh: boolean }) => tab.fresh,
  keepUnsaved: (tab: { id: string }, at: number) => world.kept.push([tab.id, at]),
}))
const { droppedOnBookmarks } = await import('./bookmark-drop')
const ON_GRID = { kept: { beside: null, after: false, inGrid: true } } as Dropped
beforeEach(() => {
  world.placed.length = 0
  world.kept.length = 0
  world.to = null
})

test('a saved tab dropped on the Essentials is kept where it lands', () => {
  world.to = { at: 1, after: true }
  expect(droppedOnBookmarks('saved', ON_GRID)).toBe(true)
  expect(world.placed).toEqual([[[{ kind: 'note', path: 'Plan.md', text: '' }], 2]])
})
test('a tab with no file is saved and kept there by itself', () => {
  world.to = { at: 0, after: false }
  expect(droppedOnBookmarks('draft', ON_GRID)).toBe(true)
  expect(world.kept).toEqual([['draft', 0]])
})
test('a tab that cannot be kept is left alone', () => {
  world.to = { at: 0, after: false }
  expect(droppedOnBookmarks('private', ON_GRID)).toBe(false)
  expect(world.kept).toEqual([])
})
