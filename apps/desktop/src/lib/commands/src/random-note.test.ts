import { beforeEach, expect, test, vi } from 'vitest'

const at = (name: string) => `/spaces/Work/${name}`
const space = vi.hoisted(() => ({
  notes: [] as { path: string }[],
  active: null as { path: string } | null,
  excluded: new Set<string>(),
  archive: new Set<string>(),
  open: (_path: string) => Promise.resolve(),
}))
vi.mock('../../workspace/src/api', () => ({ workspace: space }))
const { openRandomNote, randomChoices } = await import('./random-note')
const opened = vi.spyOn(space, 'open')
beforeEach(() => {
  opened.mockClear()
  space.notes = ['Plan.md', 'Ideas.md', 'Old.md', 'Hidden.md', 'Paper.pdf', 'Board.canvas'].map((name) => ({
    path: at(name),
  }))
  space.active = { path: at('Plan.md') }
  space.excluded = new Set([at('Hidden.md')])
  space.archive = new Set([at('Old.md')])
})
test('a random note is never the open one, a file that is not a note, or one left out', () => {
  expect(randomChoices()).toEqual([at('Ideas.md')])
  space.active = null
  expect(randomChoices()).toEqual([at('Plan.md'), at('Ideas.md')])
})
test('it is drawn from the whole of what there is, and nothing opens where there is nothing', () => {
  space.excluded = new Set()
  space.archive = new Set()
  for (const roll of [0, 0.34, 0.999999]) openRandomNote(roll)
  expect(opened.mock.calls).toEqual([[at('Ideas.md')], [at('Old.md')], [at('Hidden.md')]])
  opened.mockClear()
  space.notes = []
  openRandomNote(0.5)
  expect(opened).not.toHaveBeenCalled()
})
