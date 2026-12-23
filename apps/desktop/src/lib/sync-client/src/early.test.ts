import { expect, test } from 'vitest'
import { after, type Early, judged } from './early'

const key = (path: string) => path.toLowerCase()
const note = (id: string, path: string, parent: string | null = null) => ({ id, path, parent, folder: false })

test('the record says where each note the person had is now, after any four acts', () => {
  const PLACES = ['A.md', 'B.md', 'C.md']
  type Disk = ReadonlyMap<string, string>
  const step = (disk: Disk, early: Early, left: number, trail: string) => {
    for (const had of ['A.md', 'B.md']) {
      const now = [...disk].find(([, words]) => words === `of ${had}`)?.[0] ?? null
      const row = early[had]
      expect(row ? row.at : had, trail).toBe(now)
    }
    if (!left) return
    for (const from of PLACES) {
      const words = disk.get(from)
      const rest = [...disk].filter(([path]) => path !== from)
      if (words === undefined) {
        step(new Map([...disk, [from, `new ${trail}`]]), early, left - 1, `${trail} make ${from}`)
        continue
      }
      for (const to of [null, ...PLACES.filter((path) => !disk.has(path))]) {
        const next = after(early, { from, to, had: { [from]: { hash: words, id: null } } }, key)
        step(new Map(to === null ? rest : [...rest, [to, words]]), next, left - 1, `${trail} ${from} to ${String(to)}`)
      }
    }
  }
  step(new Map(['A.md', 'B.md'].map((path) => [path, `of ${path}`])), {}, 4, '')
})
test('an act is of the one note it was of, holds only as the disk now has it, and only with the words the person had', () => {
  for (const [at, other] of [
    ['x', 'y'],
    ['y', 'x'],
  ] as const) {
    const account = [note(at, 'Plan.md'), note(other, 'Old.md')]
    for (const id of ['x', 'y', 'gone', null]) {
      for (const to of [null, 'Later.md']) {
        for (const there of [true, false]) {
          for (const now of [undefined, 'had', 'new', '']) {
            for (const x of ['had', 'theirs', undefined]) {
              for (const y of ['had', 'theirs', undefined]) {
                const words = new Map(Object.entries({ x, y }).flatMap(([one, is]) => (is ? [[one, is]] : [])))
                const early = { 'plan.md': { hash: 'had', id, at: to } }
                const standing = new Map(now === undefined ? [] : [['plan.md', now]])
                if (there) standing.set('later.md', 'typed')
                const of = id === 'x' || id === 'y' ? id : at
                const holds = (now === undefined || now === 'new') && (to === null || there)
                expect([...judged(early, account, key, standing, words)]).toEqual(
                  holds ? [[of, { to, base: words.get(of) === 'had' ? 'had' : null }]] : [],
                )
              }
            }
          }
        }
      }
    }
  }
})
test('a folder is deleted only while it is gone from the disk, and with nothing left in it', () => {
  const account = [note('a', 'Trips/A.md', 't'), note('b', 'Trips/B.md', 't')]
  const trips = { id: 't', path: 'Trips', parent: null, folder: true }
  for (const has of [true, false]) {
    for (const knows of [true, false]) {
      for (const stands of [true, false]) {
        const names = ['Trips', 'Trips/A.md', ...(knows ? ['Trips/B.md'] : [])]
        const early = Object.fromEntries(names.map((path) => [path, { hash: 'had', id: null, at: null }]))
        const words = new Map([
          ['a', 'had'],
          ['b', has ? 'had' : 'theirs'],
        ])
        const out = judged(early, [...account, trips], key, new Map(stands ? [['trips', '']] : []), words)
        expect(out.has('t')).toBe(has && knows && !stands)
      }
    }
  }
})
