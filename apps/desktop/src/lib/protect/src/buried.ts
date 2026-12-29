import { fitted } from '@orden/markdown/paths'
import {
  insideSpace,
  inTurn,
  invoke,
  isRecord,
  isString,
  Kept,
  movedTo,
  onDisk,
  readDisk,
  readEach,
  recorded,
  type Recorded,
  recordOf,
  relativeTo,
  samePath,
  within,
  withNewest,
  without,
  withOrWithout,
  Unanswered,
} from '../../platform/src/api'
import { syncStore } from '@orden/contracts'
import { landed, parted } from '../../file-ops/src/api'
import { LOCKED_VERSIONS } from '../../held-database/src/api'
import { inSpace, protectedMap, SPACE, type Way, type Ways } from './ways'

const MOST_BURIED = 1000
export const LOCKS_STAY = 'no lock is laid for this'
function waysIn(saved: unknown): Ways | null {
  const ways = protectedMap(saved)
  return Object.keys(ways).length ? ways : null
}
const buried = new Kept('orden:protected-buried', (saved) => readEach(saved, waysIn))
const histories = new Kept(LOCKED_VERSIONS.named, (saved) => recordOf(saved, isString))
interface Crossing {
  root: string
  at: string
  ways: Ways
  versions: Record<string, string>
  named: string[]
  going?: true
  unless?: string
}
function crossingIn(saved: unknown): Crossing | null {
  if (!isRecord(saved) || !isString(saved.root) || !isString(saved.at)) return null
  return {
    root: saved.root,
    at: saved.at,
    ways: protectedMap(saved.ways),
    versions: recordOf(saved.versions, isString),
    named: Array.isArray(saved.named) ? saved.named.filter(isString) : [],
    ...(saved.going === true ? { going: true } : {}),
    ...(isString(saved.unless) ? { unless: saved.unless } : {}),
  }
}
const crossings = new Kept(LOCKED_VERSIONS.crossing, (saved) => readEach(saved, crossingIn))
export interface Locks {
  held: (root: string) => Ways
  lay: (root: string, ways: Ways) => void
  lift: (root: string, goes: ((key: string) => boolean) | null) => void
}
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
let last = Promise.resolve(true)
const rehomed = (_told: Recorded, from: string, to: string) => invoke('rehome_snapshots', { moves: [{ from, to }] })
function rehome(from: string, to: string): Promise<boolean> {
  last = last
    .then(async () => rehomed(await recorded(), from, to))
    .then(
      () => true,
      () => false,
    )
  return last
}
const oneWindow = <T>(run: () => Promise<T>) => inTurn(() => LOCKED_VERSIONS.crossing, run)
const aliases = new Map<string, string>()
export function alsoCalled(back: string, id: string): void {
  aliases.set(back, id)
}
export async function bury(
  root: string,
  at: string,
  back: string | undefined,
  held: Ways,
  locks: Locks,
): Promise<void> {
  const ways = parted(held, at, root).went
  if (!Object.keys(ways).length) {
    if (at === SPACE) locks.lift(root, null)
    return
  }
  const id = crypto.randomUUID()
  const away = `${LOCKED_VERSIONS.folder}/${id}`
  const sync = syncStore()
  const account = (back && aliases.get(back)) ?? (at ? sync?.idOf(pathOf(root, at)) : sync?.remoteIdFor(root))
  if (back) aliases.delete(back)
  const named = [`${placeOf(root, at)}\n${id}`, back, account].filter(isString)
  follow(pathOf(root, at), away)
  const versions = { [pathOf(root, at)]: away }
  await leave(id, noted(id, { root, at, ways, versions, named, going: true }), locks)
}
const unexpected = (all: Record<string, Crossing>, back: string | null) =>
  back === null || all[back]?.unless === undefined ? all : without(all, back)
function noted(id: string, one: Crossing, back: string | null = null): Crossing {
  crossings.change((all) => ({ ...unexpected(all, back), [id]: one }))
  return one
}
const layAll = (locks: Locks, { root, at, ways }: Crossing) => locks.lay(root, landing(at, Object.entries(ways)))
async function leave(id: string, one: Crossing, locks: Locks): Promise<void> {
  const { root, at, ways, versions, named } = one
  for (const [from, away] of Object.entries(versions)) {
    histories.change((all) => named.reduce((made, name) => withNewest(made, name, away, MOST_BURIED), all))
    buried.change((all) => named.reduce((made, name) => withNewest(made, name, ways, MOST_BURIED), all))
    locks.lift(root, at === SPACE ? null : (key) => within(at, key, root) !== null)
    if (!(await rehome(from, away))) layAll(locks, one)
  }
  crossings.change((all) => without(all, id))
}
const landing = (at: string, ways: readonly (readonly [string, Way])[]): Ways =>
  Object.fromEntries(ways.map(([rest, way]) => [fitted(landed(at, rest)), way] as const).filter(([to]) => inSpace(to)))
function under(root: string, was: string, at: string): Crossing {
  const dug: Crossing = { root, at: SPACE, ways: {}, versions: {}, named: [] }
  const there = pathOf(root, was)
  for (const [name, ways] of Object.entries(buried.now)) {
    const folder = folderIn(name, root)
    if (folder === null || folder === was || within(folder, was, root) === null) continue
    for (const [rest, way] of Object.entries(ways)) {
      const key = landed(folder, rest)
      const inside = within(was, key, root)
      if (inside !== null) Object.assign(dug.ways, landing(at, [[inside, way]]))
      else if (within(key, was, root) !== null) Object.assign(dug.ways, landing('', [[key, way]]))
    }
    const away = histories.now[name]
    if (away !== undefined) dug.versions[`${away}${there.slice(pathOf(root, folder).length)}`] = pathOf(root, at)
  }
  return dug
}
function comingBack(back: string | null, root: string, at: string, was: string, only: boolean): Crossing | null {
  if (!inSpace(fitted(at)) || !inSpace(fitted(was))) return null
  const names = Object.keys(buried.now)
  const known = histories.now
  const alone = (name: string) => back === null || names.every((one) => one === name || known[one] !== known[name])
  const place = names.filter((name) => folderIn(name, root) === was && alone(name)).at(-1) ?? null
  const name = back !== null && names.includes(back) ? back : only ? null : place
  const one = under(root, was, at)
  if (name !== null) {
    const away = known[name]
    Object.assign(one.ways, landing(at, Object.entries(buried.now[name] ?? {})))
    if (away !== undefined) one.versions[away] = pathOf(root, at)
    if (!only) one.named = names.filter((other) => other === name || (away !== undefined && known[other] === away))
  }
  return Object.keys({ ...one.ways, ...one.versions }).length ? one : null
}
async function brought(id: string, from: string): Promise<boolean> {
  const target = () => crossings.now[id]?.versions[from]
  let at = from
  for (let to = target(); to !== undefined && to !== at; to = target()) {
    if (!(await rehome(at, to))) return false
    at = to
  }
  return true
}
async function arrive(id: string, one: Crossing, locks: Locks): Promise<void> {
  layAll(locks, one)
  const others = <T>(all: Record<string, T>) => one.named.reduce<Record<string, T>>(without, all)
  buried.change(others)
  histories.change(others)
  noted(id, { ...one, ways: {}, named: [] })
  for (const [from, to] of Object.entries(one.versions)) follow(from, to)
  const there: string[] = []
  for (const from of Object.keys(one.versions)) if (await brought(id, from)) there.push(from)
  crossings.change((all) => {
    const left = Object.entries(all[id]?.versions ?? {}).filter(([from]) => !there.includes(from))
    return withOrWithout(all, id, all[id] && left.length ? { ...all[id], versions: Object.fromEntries(left) } : null)
  })
}
export async function unburied(
  back: string | null,
  root: string,
  at: string,
  was: string,
  only: boolean,
  locks: Locks,
): Promise<void> {
  const one = comingBack(back, root, at, was, only)
  if (!one) return
  const id = crypto.randomUUID()
  await arrive(id, noted(id, one, back), locks)
}
async function inTrash(): Promise<string[] | null> {
  const read = await readDisk('list_trash')
  return read.kind === 'there' ? read.value.map((entry) => entry.id) : null
}
async function landsAt(path: string, kind: 'file' | 'folder'): Promise<string> {
  const dot = kind === 'file' ? path.lastIndexOf('.') : -1
  const end = dot > path.lastIndexOf('/') + 1 ? dot : path.length
  let to = path
  for (let count = 2; (await onDisk(to)) === 'there'; count++) to = `${path.slice(0, end)} ${count}${path.slice(end)}`
  return to
}
export async function returning(
  back: string,
  from: string,
  path: string,
  kind: 'file' | 'folder',
  land: (to: string, told: Recorded | typeof LOCKS_STAY) => Promise<string | null>,
  locks: Locks,
): Promise<string | null> {
  const space = samePath(path, from)
  const was = space ? SPACE : relativeTo(from, path)
  if (!waits(back, from, was)) return land(path, LOCKS_STAY)
  return oneWindow(async () => {
    const trash = await inTrash()
    const tried = crossings.now[back]
    if (tried && !trash) return land(path, LOCKS_STAY)
    if (tried) await finish(back, tried, trash, locks)
    const away = trash?.includes(back) === false
    const to = await landsAt(path, kind)
    const [root, at] = space ? [to, SPACE] : [from, relativeTo(from, to)]
    const one = comingBack(back, root, at, was, false)
    if (!one) return land(path, LOCKS_STAY)
    const held = locks.held(root)
    const ways = Object.fromEntries(Object.entries(one.ways).filter(([key]) => !(key in held)))
    if (!away) noted(back, { ...one, ways, unless: back })
    locks.lay(root, ways)
    let place: string | null
    try {
      place = await land(to, await recorded())
    } catch (error) {
      if (away && !(error instanceof Unanswered)) locks.lift(root, (key) => key in ways)
      throw error
    }
    if (place === null) locks.lift(root, (key) => key in ways)
    else if (!samePath(place, to)) locks.lift(root, (key) => key in ways && within(at, key, root) !== null)
    crossings.change((all) => unexpected(all, back))
    return place
  })
}
async function finish(id: string, one: Crossing, trash: string[] | null, locks: Locks): Promise<void> {
  if (one.unless !== undefined && !trash) return
  if (one.unless !== undefined && trash?.includes(one.unless)) {
    locks.lift(one.root, (key) => key in one.ways)
    crossings.change((all) => without(all, id))
  } else await (one.going ? leave : arrive)(id, one, locks)
}
export async function finishLeft(locks: Locks): Promise<void> {
  if (!Object.keys(crossings.now).length) return
  await oneWindow(async () => {
    const left = Object.entries(crossings.now)
    const trash = await inTrash()
    for (const [id, one] of left) await finish(id, one, trash, locks)
  })
}
export function follow(from: string, to: string): void {
  const now = (path: string) => movedTo(path, from, to) ?? path
  const followed = (one: Crossing): Crossing => ({
    ...one,
    root: now(one.root),
    versions: Object.fromEntries(Object.entries(one.versions).map(([away, path]) => [away, now(path)])),
  })
  crossings.change((all) => Object.fromEntries(Object.entries(all).map(([id, one]) => [id, followed(one)])))
}
export function moveSpace(from: string, to: string): void {
  const moved = <T>(record: Record<string, T>) =>
    Object.fromEntries(
      Object.entries(record).map(([name, one]) => [
        name.startsWith(`${from}\n`) ? `${to}${name.slice(from.length)}` : name,
        one,
      ]),
    )
  follow(from, to)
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
export const buriedIn = (root: string): boolean => Object.keys(buried.now).some((name) => folderIn(name, root) !== null)
