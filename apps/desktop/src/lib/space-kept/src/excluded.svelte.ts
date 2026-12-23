import { insideItsSpace, isString, listTurned, movedTo, relativeTo, samePath, within } from '../../platform/src/api'
import { carried, moving } from '../../file-ops/src/api'
import type { Calls, Said } from './pushing'
import { SharedBySpace } from './shared'

const STORAGE_KEY = 'orden:excluded'
export const MOST_EXCLUDED = 200
export function excludedPaths(value: unknown): string[] {
  if (!Array.isArray(value)) return []
  const out: string[] = []
  for (const one of value) {
    if (out.length >= MOST_EXCLUDED) break
    if (isString(one) && insideItsSpace(one) && !out.includes(one)) out.push(one)
  }
  return out
}
interface Paths {
  paths: string[]
}
function under(path: string, excluded: string, root?: string): boolean {
  return !!excluded && within(excluded, path, root) !== null
}
function leftOut(paths: string[], more: readonly string[], root: string): string[] {
  let held = paths
  for (const at of more) {
    if (held.length >= MOST_EXCLUDED) break
    if (held.some((one) => under(at, one, root))) continue
    held = [...held.filter((one) => !under(one, at, root)), at]
  }
  return held
}
export class Excluded extends SharedBySpace<Paths> {
  constructor(private readonly root: () => string | null) {
    super(
      STORAGE_KEY,
      (one) => ({ paths: excludedPaths(one.paths) }),
      { paths: [] },
      {
        fold: (theirs, mine, _, base) => ({
          paths: excludedPaths(listTurned(mine.paths, base?.paths ?? [], theirs.paths, JSON.stringify)),
        }),
        same: (one, other) =>
          one.paths.length === other.paths.length && one.paths.every((path, at) => path === other.paths[at]),
      },
    )
  }
  of(root: string): string[] {
    return this.held(root).paths
  }
  get here(): string[] {
    const root = this.root()
    return root === null ? [] : this.of(root)
  }
  has(path: string): boolean {
    const root = this.root()
    if (root === null) return false
    const held = this.of(root)
    if (!held.length) return false
    const at = relativeTo(root, path)
    return held.some((one) => under(at, one))
  }
  names(path: string): boolean {
    const root = this.root()
    if (root === null) return false
    const at = relativeTo(root, path)
    return this.of(root).some((one) => samePath(one, at, root))
  }
  toggle(path: string) {
    const root = this.root()
    if (root === null) return
    const at = relativeTo(root, path)
    if (!insideItsSpace(at)) return
    const back = this.names(path)
    this.mine(root, ({ paths }) => ({
      paths: back ? paths.filter((one) => !samePath(one, at, root)) : leftOut(paths, [at], root),
    }))
  }
  moved(from: string, to: string, root = this.root(), into: string | null = root) {
    if (root === null || from === to) return
    const move = moving(from, to, root, into)
    const { was, now } = move
    if (!was) return
    if (!move.across) {
      this.mine(root, ({ paths }) => ({ paths: paths.map((one) => movedTo(one, was, now ?? '', root) ?? one) }))
      return
    }
    let gone: string[] = []
    this.mine(root, ({ paths }) => {
      const { left, went } = carried(
        paths,
        move,
        (one) => one,
        (_, path) => path,
      )
      gone = went
      return { paths: left }
    })
    this.mine(move.there, ({ paths }) => ({ paths: leftOut(paths, gone, move.there) }))
  }
  gone(path: string, root = this.root()) {
    if (root === null) return
    const at = relativeTo(root, path)
    this.mine(root, ({ paths }) => ({ paths: paths.filter((one) => !under(one, at, root)) }))
  }
  adopt(root: string, theirs: unknown, accountId: string, readOnly = false) {
    void this.meets(root, { excluded: theirs }, accountId, readOnly)
  }
  protected heard(_root: string, { excluded }: Said) {
    return { paths: excludedPaths(excluded) }
  }
  protected send(calls: Calls, token: string, spaceId: string, { paths }: Paths, was: Said) {
    return calls.saveExcluded(token, spaceId, paths, was)
  }
}
