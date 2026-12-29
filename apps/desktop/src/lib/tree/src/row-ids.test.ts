import { describe, expect, test } from 'vitest'
import { RowIds } from './row-ids'

describe('a row id', () => {
  test('is the same for a path asked twice and another for another path', () => {
    const ids = new RowIds()
    expect(ids.idOf('/s/a.md')).toBe(ids.idOf('/s/a.md'))
    expect(ids.idOf('/s/a.md')).not.toBe(ids.idOf('/s/b.md'))
  })
  test('follows a rename, and a folder moved takes the rows inside it along', () => {
    const ids = new RowIds()
    const note = ids.idOf('/s/f/a.md')
    const folder = ids.idOf('/s/f')
    const other = ids.idOf('/s/f2/b.md')
    ids.moved('/s/f/a.md', '/s/f/z.md')
    ids.moved('/s/f', '/s/g/f')
    expect(ids.idOf('/s/g/f/z.md')).toBe(note)
    expect(ids.idOf('/s/g/f')).toBe(folder)
    expect(ids.idOf('/s/f2/b.md')).toBe(other)
    expect(ids.peek('/s/f/a.md')).toBeUndefined()
    expect(ids.peek('/s/f')).toBeUndefined()
  })
  test('takes the place of a row the new path had', () => {
    const ids = new RowIds()
    const moving = ids.idOf('/s/a.md')
    const there = ids.idOf('/s/b.md')
    ids.moved('/s/a.md', '/s/b.md')
    expect(ids.peek('/s/b.md')).toBe(moving)
    expect([ids.pathOf(moving), ids.pathOf(there)]).toEqual(['/s/b.md', undefined])
  })
  test('goes with a delete, and the path comes back as another row', () => {
    const ids = new RowIds()
    const was = ids.idOf('/s/f/a.md')
    ids.gone('/s/f')
    expect(ids.peek('/s/f/a.md')).toBeUndefined()
    expect(ids.idOf('/s/f/a.md')).not.toBe(was)
  })
})
test('a row keeps its id through any moves, as a look at every row would have it (lxorb/orden-issues#3244)', () => {
  let seed = 5
  const pick = <T>(all: readonly T[]) => all[(seed = (seed * 48271) % 2147483647) % all.length] as T
  const every = ['A', 'B', 'A/In', 'B/In', 'A/a.md', 'A/In/a.md', 'B/a.md', 'B/In/b.md', 'Ab', 'Ab/a.md'].map(
    (one) => `/s/${one}`,
  )
  const ids = new RowIds()
  let looked = new Map<string, string>()
  for (let turn = 0; turn < 2000; turn++) {
    const [from, to] = [pick(every), pick(every)]
    const lies = (path: string) => path === from || path.startsWith(`${from}/`)
    const rows = [...looked]
    if (turn % 3 === 0) looked.set(from, ids.idOf(from))
    else if (turn % 7 === 0) {
      ids.gone(from)
      looked = new Map(rows.filter(([path]) => !lies(path)))
    } else {
      ids.moved(from, to)
      const landed = rows
        .filter(([path]) => lies(path))
        .map(([path, id]) => [to + path.slice(from.length), id] as const)
      looked = new Map([...rows.filter(([path]) => !lies(path)), ...landed])
    }
    const known = every.map((path) => ids.peek(path))
    expect([turn, known]).toEqual([turn, every.map((path) => looked.get(path))])
  }
})
