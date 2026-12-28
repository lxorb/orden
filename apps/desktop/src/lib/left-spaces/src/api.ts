import { samePath, isRecord, isString, Kept, recordOf } from '../../platform/src/api'

const MOST = 500
const APART = ''
interface Home {
  by: string
  space?: string
  asked?: string | undefined
}
const isHome = (value: unknown): value is Home =>
  isRecord(value) && isString(value.by) && [value.space, value.asked].every((one) => one === undefined || isString(one))
const homes = new Kept('orden:space-homes', (saved) => recordOf(saved, isHome))
const left = new Kept('orden:left-spaces', (saved) => recordOf(saved, isString))
const newest = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).slice(-MOST))
function others<T>(marks: Record<string, T>, root: string): Record<string, T> {
  return Object.fromEntries(Object.entries(marks).filter(([one]) => !samePath(one, root)))
}
const markOf = (marks: Record<string, string>, root: string): string | null =>
  Object.entries(marks).find(([one]) => samePath(one, root))?.[1] ?? null
export function leftBy(root: string): string | null {
  return markOf(left.value, root)
}
export function leftByAnother(root: string, accountId: string | null): boolean {
  const by = leftBy(root)
  return by !== null && by !== accountId
}
export function leaveSpaces(accountId: string, roots: readonly string[]) {
  left.change((marks) =>
    newest(
      roots
        .filter((root) => (markOf(marks, root) ?? accountId) === accountId)
        .reduce((all, root) => ({ ...others(all, root), [root]: accountId }), marks),
    ),
  )
}
export function keepHomes(accountId: string, pairs: readonly { readonly root: string; readonly spaceId: string }[]) {
  homes.change((held) => {
    let next = held
    for (const { root, spaceId } of pairs) {
      if (leftByAnother(root, accountId)) continue
      next = Object.fromEntries(
        Object.entries(others(next, root)).filter(([, home]) => home.by !== accountId || home.space !== spaceId),
      )
      next[root] = { by: accountId, space: spaceId }
    }
    return newest(next)
  })
}
export function keepApart(accountId: string, roots: readonly string[]) {
  const apart = { by: accountId, space: APART }
  homes.change((held) =>
    newest(
      roots
        .filter((root) => !leftByAnother(root, accountId))
        .reduce((all, root) => ({ ...others(all, root), [root]: apart }), held),
    ),
  )
}
const entryIn = (all: Record<string, Home>, root: string, accountId: string | null): Home | undefined =>
  Object.entries(all).find(([one, { by }]) => by === accountId && samePath(one, root))?.[1]
export function keepAsked(accountId: string, root: string, asked: string | undefined) {
  homes.change((held) =>
    newest({ ...others(held, root), [root]: { ...entryIn(held, root, accountId), by: accountId, asked } }),
  )
}
export const askedOf = (root: string, accountId: string | null) => entryIn(homes.now, root, accountId)?.asked
export const meetsByName = (root: string, accountId: string | null) =>
  !leftByAnother(root, accountId) && entryIn(homes.now, root, accountId)?.space !== APART
const homeIn = (all: Record<string, Home>, root: string, accountId: string | null): string | null => {
  const space = entryIn(all, root, accountId)?.space
  return space === undefined || space === APART ? null : space
}
export const homeOf = (root: string, accountId: string | null) => homeIn(homes.now, root, accountId)
export const homeFollowed = (root: string, accountId: string | null) => homeIn(homes.value, root, accountId)
export function forgetHome(root: string) {
  homes.change((all) => others(all, root))
}
export function forgetAccount(accountId: string) {
  left.change((marks) => Object.fromEntries(Object.entries(marks).filter(([, by]) => by !== accountId)))
}
export function leftGone(root: string) {
  left.change((marks) => others(marks, root))
  forgetHome(root)
}
export function leftMoved(from: string, to: string) {
  const moved = <T>(all: Record<string, T>) => {
    const held = Object.entries(all).find(([one]) => samePath(one, from))
    return held ? { ...others(all, from), [to]: held[1] } : all
  }
  homes.change(moved)
  left.change(moved)
}
