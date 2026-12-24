import { afterEach, describe, expect, test, vi } from 'vitest'
import { Positions } from './positions'

afterEach(() => {
  vi.restoreAllMocks()
})
function ticking() {
  let at = 1_000
  vi.spyOn(Date, 'now').mockImplementation(() => ++at)
}
describe('where a note was last looked at', () => {
  test('comes back for the note it was recorded against', () => {
    const places = new Positions()
    places.remember('/a.md', 12, 340, 5)
    expect(places.of('/a.md')).toEqual({ cursor: 12, scroll: 340, anchor: 5 })
  })
  test('remembers what was folded there, and hands it back', () => {
    const places = new Positions()
    places.remember('/a.md', 12, 340, 5, [
      [1, 8],
      [10, 14],
    ])
    expect(places.of('/a.md').folds).toEqual([
      [1, 8],
      [10, 14],
    ])
  })
})
describe('a note that moves', () => {
  const moved = (from: string, to: string, kind: 'file' | 'folder' = 'file') =>
    ({ op: 'moved', from, to, kind, root: '/' }) as const
  test('takes its place along and leaves none behind', () => {
    const places = new Positions()
    places.remember('/a.md', 3, 4)
    places.follow(moved('/a.md', '/f/a.md'))
    expect(places.of('/f/a.md')).toMatchObject({ cursor: 3, scroll: 4 })
    expect(places.of('/a.md')).toEqual({})
  })
  test('and every note in a folder that moves takes its own, and no note beside it', () => {
    const places = new Positions()
    places.remember('/Work/a.md', 1, 1)
    places.remember('/Work/deep/b.md', 2, 2)
    places.remember('/Workshop.md', 3, 3)
    places.follow(moved('/Work', '/Play', 'folder'))
    expect(Object.keys(places.all).sort()).toEqual(['/Play/a.md', '/Play/deep/b.md', '/Workshop.md'])
  })
})
describe('the record as a whole', () => {
  test('stops growing, keeping the notes looked at most recently', () => {
    ticking()
    const places = new Positions()
    for (let index = 0; index < 340; index++) places.remember(`/${index}.md`, index, index)
    const kept = Object.keys(places.all)
    expect(kept).toHaveLength(300)
    expect(kept).toContain('/339.md')
    expect(kept).not.toContain('/0.md')
  })
})
