import { Kept, movedTo, stringList, within } from '../../platform/src/api'

const carried = new Kept<readonly string[]>('orden:words-carried', (saved) => stringList(saved) ?? [])
const holds = (folder: string, path: string) => within(folder, path) !== null
export const isCarried = (path: string): boolean => carried.value.some((one) => holds(one, path))
export const carriedIn = (root: string): boolean => carried.value.some((one) => holds(root, one))
export function carryTo(from: string, to: string, theirs: readonly string[] = [], leaves = false): void {
  carried.change((held) => {
    const rest = leaves ? held.filter((one) => !holds(from, one)) : held
    const known = held.some((one) => holds(one, from)) ? [from] : held
    const landed = [...known, ...theirs].flatMap((one) => movedTo(one, from, to) ?? (holds(to, one) ? one : []))
    const fresh = landed.filter((one) => !rest.some((other) => holds(other, one)))
    return fresh.length || rest.length < held.length ? [...rest, ...new Set(fresh)] : held
  })
}
export function dropCarried(path: string, known: readonly string[] = carried.now): void {
  carried.change((held) => held.filter((one) => !known.includes(one) || !holds(path, one)))
}
export const carriedNow = (): readonly string[] => carried.now
