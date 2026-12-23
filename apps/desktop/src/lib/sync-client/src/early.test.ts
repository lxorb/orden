import { expect, test } from 'vitest'
import { judged } from './early'

const key = (path: string) => path.toLowerCase()
const note = (id: string, path: string, parent: string | null = null) => ({ id, path, parent, folder: false })

test('only the one note a delete was of is deleted, only while its file is gone, and only with the words the person had', () => {
  for (const [at, other] of [
    ['x', 'y'],
    ['y', 'x'],
  ] as const) {
    const account = [note(at, 'Plan.md'), note(other, 'Old.md')]
    for (const id of ['x', 'y', 'gone', null]) {
      for (const now of [undefined, 'had', 'new', '']) {
        for (const x of ['had', 'theirs', undefined]) {
          for (const y of ['had', 'theirs', undefined]) {
            const words = new Map(Object.entries({ x, y }).flatMap(([one, is]) => (is ? [[one, is]] : [])))
            const early = new Map([['plan.md', { hash: 'had', id }]])
            const standing = new Map(now === undefined ? [] : [['plan.md', now]])
            const of = id === 'x' || id === 'y' ? id : at
            const goes = now === undefined || now === 'new'
            expect([...judged(early, account, key, standing, words)]).toEqual(
              goes ? [[of, words.get(of) === 'had']] : [],
            )
          }
        }
      }
    }
  }
})
test('a folder goes only while it is gone from the disk, and with nothing left in it', () => {
  const account = [note('a', 'Trips/A.md', 't'), note('b', 'Trips/B.md', 't')]
  const trips = { id: 't', path: 'Trips', parent: null, folder: true }
  for (const has of [true, false]) {
    for (const knows of [true, false]) {
      for (const stands of [true, false]) {
        const names = ['Trips', 'Trips/A.md', ...(knows ? ['Trips/B.md'] : [])]
        const early = new Map(names.map((path) => [path, { hash: 'had', id: null }]))
        const words = new Map([
          ['a', 'had'],
          ['b', has ? 'had' : 'theirs'],
        ])
        const out = judged(early, [...account, trips], key, new Map(stands ? [['trips', '']] : []), words)
        expect(out.get('t') ?? false).toBe(has && knows && !stands)
      }
    }
  }
})
