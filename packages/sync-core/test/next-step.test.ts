import { expect, test } from 'vitest'
import { nextStep, type Place } from '../src/api'

const key = (name: string) => name.toLowerCase()
const FOLDERS = ['f', 'g']
const IDS = [...FOLDERS, 'x']
type Tree = Map<string, Place>
type Wanted = Map<string, Place | 'bin'>

function every(others: readonly (string | undefined)[], names: readonly string[]): Wanted[] {
  let all: Wanted[] = [new Map()]
  for (const id of IDS) {
    const rooms = [null, ...FOLDERS.filter((one) => one !== id)]
    const places = rooms.flatMap((room) => names.map((name) => ({ in: room, name, folder: id !== 'x' })))
    all = all.flatMap((one) =>
      [...others, ...places].map((to) => (to === undefined ? one : new Map([...one, [id, to as Place | 'bin']]))),
    )
  }
  return all
}
const place = (all: Wanted, id: string | null) => {
  const one = id === null ? undefined : all.get(id)
  return typeof one === 'object' ? one : undefined
}
function isTree(all: Wanted, knows: (id: string) => boolean): boolean {
  const spots = [...all.values()].flatMap((one) => (one === 'bin' ? [] : [`${String(one.in)}/${key(one.name)}`]))
  const rooted = (id: string | null, left = 3): boolean =>
    id === null ||
    (!!left && (all.has(id) ? !!place(all, id) && rooted(place(all, id)?.in ?? null, left - 1) : knows(id)))
  return new Set(spots).size === spots.length && [...all].every(([id, to]) => to === 'bin' || rooted(id))
}
const isIn = (disk: Tree, id: string, room: string | null): boolean =>
  room !== null && (room === id || isIn(disk, id, disk.get(room)?.in ?? null))
const isHome = (disk: Tree, id: string, to: Place | 'bin') => {
  const here = disk.get(id)
  if (to === 'bin') return !here
  return here ? here.in === to.in && here.name === to.name : !to.folder
}
function heldUp(disk: Tree, wanted: Wanted): Set<string> {
  const out = new Set([...disk.keys(), ...[...wanted.keys()].flatMap((id) => place(wanted, id)?.in ?? [])])
  for (const id of wanted.keys()) out.delete(id)
  const blocks = (one: string, id: string, to: Place | 'bin') => {
    const other = disk.get(one)
    if (to === 'bin') return other?.in === id
    if (!other) return one === to.in
    if (other.in === to.in && key(other.name) === key(to.name)) return true
    return isIn(disk, id, to.in) && isIn(disk, one, to.in)
  }
  for (let before = -1; before !== out.size;) {
    before = out.size
    for (const [id, to] of wanted) if (!isHome(disk, id, to) && [...out].some((one) => blocks(one, id, to))) out.add(id)
  }
  return out
}
test('brings every small disk to every tree wanted of it, or says who is held up and by whom', () => {
  const disks = every([undefined], ['a', 'b', 'A']).filter((one) => isTree(one, () => false)) as Tree[]
  let walked = 0
  for (const wanted of every([undefined, 'bin'], ['a', 'b'])) {
    for (const from of disks) {
      if (!isTree(wanted, (id) => from.has(id)) || IDS.some((id) => !wanted.has(id) && !from.has(id))) continue
      const disk: Tree = new Map(from)
      let left = 1.5 * [...wanted].filter(([id, to]) => !isHome(disk, id, to)).length
      for (let step = nextStep(disk, wanted, key); ; step = nextStep(disk, wanted, key)) {
        if (step.do === 'rest') {
          const held = heldUp(disk, wanted)
          for (const [id, to] of wanted) {
            expect(step.stuck.has(id)).toBe(!isHome(disk, id, to))
            const by = step.stuck.get(id)?.by
            if (by !== undefined) expect([held.has(id), held.has(by)]).toEqual([true, true])
          }
          break
        }
        const { id } = step
        const free = step.do === 'bin' || !isIn(disk, id, step.in)
        expect([wanted.has(id), free, (left -= 1) >= 0]).toEqual([true, true, true])
        if (step.do === 'bin') {
          expect([wanted.get(id), [...disk.values()].some((one) => one.in === id)]).toEqual(['bin', false])
          disk.delete(id)
        } else disk.set(id, { in: step.in, name: step.name, folder: id !== 'x' })
        expect(isTree(disk, () => false)).toBe(true)
      }
      walked += 1
    }
  }
  expect(walked).toBeGreaterThan(10_000)
})
