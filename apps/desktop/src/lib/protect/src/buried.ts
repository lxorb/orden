import {
  insideSpace,
  invoke,
  isRecord,
  isString,
  Kept,
  readEach,
  recordOf,
  within,
  withNewest,
} from '../../platform/src/api'
import { syncStore } from '@orden/contracts'
import { fitted, lockable, type Way } from './protection.svelte'

const MOST_BURIED = 1000
const HISTORY_AWAY = '/.orden-locked-history'
const isWay = (value: unknown): value is Way => value === 'password' || value === 'device'
const inSpace = (at: string) => at === '' || lockable(fitted(at))
function waysIn(saved: unknown): Record<string, Way> | null {
  const ways = Object.entries(isRecord(saved) ? saved : {})
    .map(([rest, way]) => [fitted(rest), way] as const)
    .filter((one): one is [string, Way] => inSpace(one[0]) && isWay(one[1]))
  return ways.length ? Object.fromEntries(ways) : null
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
const rehome = (from: string, to: string) => invoke<number>('rehome_snapshots', { from, to }).catch(() => 0)
const aliases = new Map<string, string>()
export function alsoCalled(back: string, id: string): void {
  aliases.set(back, id)
}
export async function bury(
  root: string,
  at: string,
  back: string | undefined,
  held: Record<string, Way>,
): Promise<void> {
  const ways: Record<string, Way> = {}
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
function landedAt(at: string, rest: string): string {
  return at && rest ? `${at}/${rest}` : at || rest
}
async function exactly(
  named: string,
  root: string,
  at: string,
  held: Record<string, Way>,
  kept: boolean,
): Promise<Record<string, Way> | null> {
  const known = histories.now
  const away = known[named]
  const twins = (name: string) => !kept && (name === named || (away !== undefined && known[name] === away))
  const others = <T>(all: Record<string, T>) => Object.fromEntries(Object.entries(all).filter(([name]) => !twins(name)))
  histories.change(others)
  if (away !== undefined) await rehome(away, pathOf(root, at))
  const ways = buried.now[named]
  buried.change(others)
  const came: Record<string, Way> = {}
  for (const [rest, way] of Object.entries(ways ?? {})) {
    const landed = fitted(landedAt(at, rest))
    if (inSpace(landed) && !(landed in held)) came[landed] = way
  }
  return came
}
async function under(root: string, was: string, at: string, held: Record<string, Way>): Promise<Record<string, Way>> {
  const came: Record<string, Way> = {}
  const known = histories.now
  const there = pathOf(root, was)
  for (const [name, ways] of Object.entries(buried.now)) {
    const folder = folderIn(name, root)
    if (folder === null || folder === was || within(folder, was, root) === null) continue
    for (const [rest, way] of Object.entries(ways)) {
      const key = landedAt(folder, rest)
      const inside = within(was, key, root)
      const landed = fitted(inside === null ? key : landedAt(at, inside))
      const near = inside !== null || within(key, was, root) !== null
      if (near && inSpace(landed) && !(landed in held)) came[landed] = way
    }
    const away = known[name]
    const from = `${away}${there.slice(pathOf(root, folder).length)}`
    if (away !== undefined) await rehome(from, pathOf(root, at))
  }
  return came
}
export async function unburied(
  back: string | null,
  root: string,
  at: string,
  held: Record<string, Way>,
  was = at,
  only = false,
): Promise<Record<string, Way> | null> {
  if (!inSpace(at) || !inSpace(was)) return null
  const names = Object.keys(buried.now)
  const known = histories.now
  const alone = (name: string) => back === null || names.every((one) => one === name || known[one] !== known[name])
  const place = names.filter((name) => folderIn(name, root) === was && alone(name)).at(-1) ?? null
  const named = back !== null && names.includes(back) ? back : only ? null : place
  const came = {
    ...(await under(root, was, at, held)),
    ...(named === null ? {} : await exactly(named, root, at, held, only)),
  }
  return Object.keys(came).length ? came : null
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
