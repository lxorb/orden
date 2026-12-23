import { folderOf, nameOf, pathKey, pathKeys, within } from '../../platform/src/api'

export interface Went {
  from: string
  to: string | null
}
export type Now = (path: string) => string | null
type Follower = (all: readonly Went[], now: Now) => void
const followers = new Set<Follower>()
export const onWent = (follower: Follower) => void followers.add(follower)
export function went(all: readonly Went[]): void {
  if (!all.length) return
  const now = whereNow(all)
  for (const follower of followers) follower(all, now)
}
export function whereNow(all: readonly Went[]): Now {
  const steps = new Map<string, number[]>()
  for (const [at, { from }] of all.entries()) {
    const same = steps.get(pathKey(from))
    if (same) same.push(at)
    else steps.set(pathKey(from), [at])
  }
  const nextOf = (path: string, after: number) => {
    let next: { step: number; from: string } | null = null
    for (let from = path; from; from = folderOf(from)) {
      const step = steps.get(pathKey(from))?.find((one) => one > after)
      if (step !== undefined && step < (next?.step ?? Infinity)) next = { step, from }
    }
    return next
  }
  return (path) => {
    let now = path
    for (let next = nextOf(now, -1); next; next = nextOf(now, next.step)) {
      const to = all[next.step]?.to ?? null
      if (to === null) return null
      now = to + now.slice(next.from.length)
    }
    return now
  }
}
export function leftOf(paths: readonly string[], taken: readonly string[]): string[] {
  const keys = pathKeys(taken)
  return paths.filter((one) => !keys.has(pathKey(one)))
}
export function under(folder: string, name: string): string {
  const separator = folder.includes('\\') && !folder.includes('/') ? '\\' : '/'
  return `${folder}${/[\\/]$/.test(folder) ? '' : separator}${name.replaceAll('/', separator)}`
}
export function renamesIn(root: string, all: readonly Went[], now: Now, deep: boolean): Now {
  const here = now(root) ?? root
  const touched = new Set(all.map(({ from }) => nameOf(from)))
  return (name) => {
    if (!deep && !touched.has(name)) return name
    const path = now(under(root, name))
    const left = path === null ? null : within(here, path)
    return left && (deep || !left.includes('/')) ? left : null
  }
}
export function renamed<Row extends { name: string }>(rows: readonly Row[], rename: Now): Row[] {
  const out = new Map<string, Row>()
  for (const row of rows) {
    const name = rename(row.name)
    if (name !== null) out.set(name, name === row.name ? row : { ...row, name })
  }
  return [...out.values()]
}
