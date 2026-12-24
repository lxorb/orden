import { insideSpace, invoke, isString, Kept, readEach, recordOf, within, withNewest } from '../../platform/src/api'
import { syncStore } from '@orden/contracts'
import { landed } from '../../file-ops/src/api'
import { fitted, inSpace, protectedMap, type Way, type Ways } from './ways'

const MOST_BURIED = 1000
const HISTORY_AWAY = '/.orden-locked-history'
function waysIn(saved: unknown): Ways | null {
  const ways = protectedMap(saved)
  return Object.keys(ways).length ? ways : null
}
const buried = new Kept('orden:protected-buried', (saved) => readEach(saved, waysIn))
const histories = new Kept('orden:protected-buried-history', (saved) => recordOf(saved, isString))
function placeOf(root: string, at: string): string {
  return `${root}\n${at}`
}
function folderIn(name: string, root: string): string | null {
  if (!name.startsWith(`${root}\n`)) return null
  const rest = name.slice(root.length + 1)
  const end = rest.lastIndexOf('\n')
  return end < 0 ? null : rest.slice(0, end)
}
const pathOf = (root: string, at: string) => (at ? insideSpace(root, at) : root)
const rehome = (from: string, to: string) =>
  invoke<number>('rehome_snapshots', { from, to }).then(
    () => true,
    () => false,
  )
const aliases = new Map<string, string>()
export function alsoCalled(back: string, id: string): void {
  aliases.set(back, id)
}
export async function bury(root: string, at: string, back: string | undefined, held: Ways): Promise<void> {
  const ways: Ways = {}
  for (const [key, way] of Object.entries(held)) {
    const rest = at ? (key ? within(at, key, root) : null) : key
    if (rest !== null) ways[rest] = way
  }
  if (!Object.keys(ways).length) return
  const id = crypto.randomUUID()
  const away = `${HISTORY_AWAY}/${id}`
  const sync = syncStore()
  const account = (back && aliases.get(back)) ?? (at ? sync?.idOf(pathOf(root, at)) : sync?.remoteIdFor(root))
  if (back) aliases.delete(back)
  for (const name of [`${placeOf(root, at)}\n${id}`, back ?? null, account ?? null]) {
    if (name === null) continue
    buried.change((all) => withNewest(all, name, ways, MOST_BURIED))
    histories.change((all) => withNewest(all, name, away, MOST_BURIED))
  }
  await rehome(pathOf(root, at), away)
}
interface Dug {
  came: Ways
  versions: [string, string][]
}
const landing = (at: string, ways: readonly (readonly [string, Way])[]): Ways =>
  Object.fromEntries(ways.map(([rest, way]) => [fitted(landed(at, rest)), way] as const).filter(([to]) => inSpace(to)))
function under(root: string, was: string, at: string): Dug {
  const dug: Dug = { came: {}, versions: [] }
  const there = pathOf(root, was)
  for (const [name, ways] of Object.entries(buried.now)) {
    const folder = folderIn(name, root)
    if (folder === null || folder === was || within(folder, was, root) === null) continue
    for (const [rest, way] of Object.entries(ways)) {
      const key = landed(folder, rest)
      const inside = within(was, key, root)
      if (inside !== null) Object.assign(dug.came, landing(at, [[inside, way]]))
      else if (within(key, was, root) !== null) Object.assign(dug.came, landing('', [[key, way]]))
    }
    const away = histories.now[name]
    if (away !== undefined) dug.versions.push([`${away}${there.slice(pathOf(root, folder).length)}`, pathOf(root, at)])
  }
  return dug
}
function dugOut(named: string, away: string | undefined): void {
  const known = histories.now
  const twin = (name: string) => known[name] === away && (away !== undefined || name === named)
  const others = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([name]) => !twin(name)))
  buried.change(others)
  histories.change(others)
}
export async function unburied(
  back: string | null,
  root: string,
  at: string,
  was: string,
  only: boolean,
  lock: (came: Ways) => void,
): Promise<void> {
  if (!inSpace(fitted(at)) || !inSpace(fitted(was))) return
  const names = Object.keys(buried.now)
  const known = histories.now
  const alone = (name: string) => back === null || names.every((one) => one === name || known[one] !== known[name])
  const place = names.filter((name) => folderIn(name, root) === was && alone(name)).at(-1) ?? null
  const named = back !== null && names.includes(back) ? back : only ? null : place
  const near = under(root, was, at)
  const ways = named === null ? {} : (buried.now[named] ?? {})
  const away = named === null ? undefined : known[named]
  lock({ ...near.came, ...landing(at, Object.entries(ways)) })
  for (const [from, to] of near.versions) await rehome(from, to)
  const home = away === undefined || (await rehome(away, pathOf(root, at)))
  if (named !== null && !only && home) dugOut(named, away)
}
export function moveSpace(from: string, to: string): void {
  const moved = <T>(record: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(record).map(([name, one]) => [
        name.startsWith(`${from}\n`) ? `${to}${name.slice(from.length)}` : name,
        one,
      ]),
    )
  buried.change(moved)
  histories.change(moved)
}
export function waits(back: string | null, root: string | null, at: string): boolean {
  return Object.keys(buried.now).some((name) => {
    if (back === null || name === back) return true
    const folder = root === null ? null : folderIn(name, root)
    return folder !== null && within(folder, at, root ?? undefined) !== null
  })
}
export function buriedWithin(root: string, at: string): boolean {
  return Object.keys(buried.now).some((name) => {
    const gone = folderIn(name, root)
    return gone !== null && (at === '' || within(at, gone, root) !== null)
  })
}
