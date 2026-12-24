import { insideItsSpace, isString, listTurned, relativeTo, samePath, stringList, within } from '../../platform/src/api'
import { landed } from '../../file-ops/src/api'
import type { By, Calls, Said } from './pushing'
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
export class Excluded extends SharedBySpace<Paths, string[]> {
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
      {
        read: stringList,
        cut: ({ paths }, at, root) => {
          const went = paths.flatMap((path) => within(at, path, root) ?? [])
          return went.length ? { left: { paths: paths.filter((path) => !under(path, at, root)) }, went } : null
        },
        lay: ({ paths }, at, went) => ({
          paths: excludedPaths([...paths, ...went.map((rest) => landed(at, rest))]),
        }),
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
    this.mine(root, ({ paths }) => {
      if (back) return { paths: paths.filter((one) => !samePath(one, at, root)) }
      if (paths.length >= MOST_EXCLUDED || paths.some((one) => under(at, one, root))) return {}
      return { paths: [...paths.filter((one) => !under(one, at, root)), at] }
    })
  }
  adopt(root: string, theirs: unknown, accountId: string, readOnly = false) {
    void this.meets(root, { excluded: theirs }, accountId, readOnly)
  }
  protected heard(_root: string, { excluded }: Said) {
    return { paths: excludedPaths(excluded) }
  }
  protected send(calls: Calls, by: By, spaceId: string, { paths }: Paths, was: Said) {
    return calls.saveExcluded(by, spaceId, paths, was)
  }
}
