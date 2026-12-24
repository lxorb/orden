import { expect, test } from 'vitest'
import { changesBetween, type InternalEntry, parentsOf } from './difference'

const NAMES = ['A', 'B', 'a', 'A/B', 'A/C', 'B/A', 'A/x', 'B/x', 'x', 'X', 'A/B/x', 'x/A']
const named = (all: ReadonlyMap<string, InternalEntry>) => [...all].map(([path, entry]) => ({ path, entry }))
const seen = ({ key, modified, size }: InternalEntry) => (key ? `${key} ${modified} ${size}` : 'folder')
const shownOf = (all: ReadonlyMap<string, InternalEntry>) => new Map([...all].map(([path, one]) => [path, seen(one)]))
let state = 5
const below = (most: number) => (state = (state * 48_271) % 2_147_483_647) % most
function some(): Map<string, InternalEntry> {
  const all = new Map<string, InternalEntry>()
  const folder = () => ({ key: null, made: below(4), modified: 1, size: 0 })
  const free = new Set(['k1', 'k2', 'k3', 'k4', 'k5'])
  for (let left = below(9); left > 0; left -= 1) {
    const path = NAMES[below(NAMES.length)]!
    if (all.has(path) || parentsOf(path).some((one) => all.get(one)?.key)) continue
    for (const one of parentsOf(path)) if (!all.has(one)) all.set(one, folder())
    const key = `k${1 + below(5)}`
    const file = below(3) > 0 && free.delete(key)
    all.set(path, file ? { key, made: 1, modified: below(3), size: below(2) } : folder())
  }
  return all
}
test('what is told between two states of a folder leads from the one to the other, each step onto a free name in a folder that is there', () => {
  for (let round = 0; round < 20_000; round += 1) {
    const [before, after] = [some(), some()]
    const shown = shownOf(before)
    const under = (path: string) => [...shown].filter(([one]) => one === path || one.startsWith(`${path}/`))
    for (const one of changesBetween(named(before), named(after))) {
      const going = one.kind === 'renamed' ? under(one.from) : one.kind === 'removed' ? under(one.path) : []
      expect(going.length > 0 || one.kind === 'created' || one.kind === 'modified').toBe(true)
      for (const [path] of going) shown.delete(path)
      if (one.kind === 'removed') continue
      expect([shown.has(one.path), ...parentsOf(one.path).map((up) => shown.get(up))]).toEqual([
        one.kind === 'modified',
        ...parentsOf(one.path).map(() => 'folder'),
      ])
      if (one.kind === 'renamed') for (const [path, is] of going) shown.set(one.path + path.slice(one.from.length), is)
      shown.set(one.path, one.dir ? 'folder' : `${one.id} ${one.mtime} ${one.size}`)
    }
    expect(shown, `round ${round}`).toEqual(shownOf(after))
  }
})
