import type { Read } from '@orden/contracts'
import { nextStep, type Place, type Step, type Stuck } from '@orden/sync-core'
import { log } from '../../platform/src/api'
import { folderOf, hiddenName, joined, nameOf, type SpaceState } from './places'
import type { Doing } from './records'
import type { RootDisk } from './root-disk'
import type { EntryRow } from './store'
import { UNREAD } from './world'

export interface Settling {
  keeps: (id: string) => boolean
  judged: (entry: EntryRow) => Promise<Read | null>
  forget: (id: string) => void
  busy?: (id: string) => boolean
}
export const FORMER_ASIDE = /^\.(?:orden|nib)-moving-(?=.)(?:([0-9a-z]+)(?:-(?=.)|$))?(.*)$/
const ownHidden = (path: string) => path.split(/[\\/]/).some((name) => hiddenName(name) && !FORMER_ASIDE.test(name))
const madeByAnother = (entry: EntryRow) => entry.kind === 'url' && entry.deleted && entry.name === entry.id
const told = new WeakMap<EntryRow, string>()

export function carry(space: SpaceState, from: string, to: string, moved: Set<EntryRow>, entry?: EntryRow) {
  const rows = new Set([...(entry && entry.kind !== 'folder' ? [] : space.inside(from)), ...(entry ? [entry] : [])])
  space.carries([...rows], from, to)
  for (const one of rows) moved.add(one)
  for (const path of [...space.emptied]) {
    if (!space.key(`${path}/`).startsWith(space.key(`${from}/`))) continue
    space.emptied.delete(path)
    space.emptied.add(`${to}${path.slice(from.length)}`)
  }
}
export async function settle(space: SpaceState, how: Settling): Promise<EntryRow[]> {
  const { disk, entries } = space
  const moved = new Set<EntryRow>()
  const refused = new Map<string, string>()
  const strangers = new Map<string, Place>()
  let on = new Map<string, Place>()
  let wanted = new Map<string, Place | 'bin'>()
  let paths = new Map<string, string>()
  let moves = -1
  const key = (path: string) => space.key(path)
  const busy = (id: string) => how.busy?.(id) === true || space.settling.has(id)
  const spot = (one: Place) => JSON.stringify([one.in, key(one.name)])
  const asLooked = () => space.paths() === paths && space.moves === moves
  const isHome = ({ id, kind, local_path }: EntryRow) =>
    local_path ? paths.get(id) === local_path : kind !== 'folder' || !paths.has(id)
  const isDeleted = (entry: EntryRow) => (space.shown().entries.get(entry.id) ?? entry).deleted
  const gone = (one: EntryRow) => {
    space.put(one, { local_path: '' })
    moved.add(one)
    if (one.kind !== 'folder' && isDeleted(one) && !how.keeps(one.id)) how.forget(one.id)
  }
  const goesUntouched = (entry: EntryRow) => {
    const { id, kind, local_path } = entry
    if (!local_path || !isDeleted(entry) || busy(id) || (kind !== 'folder' && how.keeps(id))) return false
    if (space.leavesOut(local_path) || ownHidden(local_path)) return true
    return space.allHeldAt(local_path).some((one) => one !== entry && !isDeleted(one))
  }
  const pathOf = (id: string | null): string => {
    const one = id === null ? undefined : on.get(id)
    return one ? joined(pathOf(one.in), one.name) : ''
  }
  const adopts = (entry: EntryRow, path: string) => {
    if (entry.local_path) space.emptied.add(entry.local_path)
    space.put(entry, { local_path: path })
    moved.add(entry)
  }
  const adoptsAny = () => {
    const free = new Map([...on].flatMap(([id, one]) => (one.folder && !entries.has(id) ? [[spot(one), id]] : [])))
    for (const [id, to] of free.size ? wanted : []) {
      const [entry, there] = [entries.get(id), to === 'bin' ? undefined : free.get(spot(to))]
      if (!entry || there === undefined || entry.kind !== 'folder') continue
      adopts(entry, pathOf(there))
      return true
    }
    return false
  }
  const looks = () => {
    paths = space.paths()
    for (const entry of entries.values()) if (goesUntouched(entry)) gone(entry)
    on = new Map()
    wanted = new Map()
    const folderAt = (path: string): string | null => {
      if (!path) return null
      const row = space.heldAt(path)
      if (row?.kind === 'folder') return row.id
      const id = `?${key(path)}`
      if (!on.has(id)) on.set(id, { in: folderAt(folderOf(path)), name: nameOf(path), folder: true })
      wanted.set(id, 'bin')
      space.emptied.add(path)
      return id
    }
    for (const { id, kind, local_path: path } of entries.values())
      if (path) on.set(id, { in: folderAt(folderOf(path)), name: nameOf(path), folder: kind === 'folder' })
    for (const path of [...space.emptied]) {
      if (space.heldAt(path)) space.emptied.delete(path)
      else folderAt(path)
    }
    for (const [id, one] of strangers) if (one.in === null || on.has(one.in)) on.set(id, one)
    const shown = space.shown().entries
    for (const entry of entries.values()) {
      const { id, kind, local_path } = entry
      const folder = kind === 'folder'
      const path = paths.get(id)
      if (path !== undefined && (local_path || folder))
        wanted.set(id, { in: shown.get(id)?.parent ?? null, name: nameOf(path), folder })
      else if (local_path && isDeleted(entry) && (folder || !how.keeps(id))) wanted.set(id, 'bin')
    }
    for (const id of wanted.keys()) if (busy(id) && !on.has(id)) wanted.delete(id)
    for (const id of on.keys())
      if (busy(id)) for (let up: string | null = id; up !== null; up = on.get(up)?.in ?? null) wanted.delete(up)
    for (const id of refused.keys()) wanted.delete(id)
    if (adoptsAny()) looks()
    else moves = space.moves
  }
  const holdsOthers = async (folder: string) => {
    const slashed = (path: string) => key(path.replace(/\\/g, '/'))
    const near = [...space.inside(folder).map((one) => one.local_path), ...space.emptied].map(
      (path) => `${slashed(space.full(path))}/`,
    )
    const there = await disk.holds(space.full(folder))
    return !there?.every((one) => near.some((path) => path.startsWith(`${slashed(one)}/`)))
  }
  const tries = async (step: Step, entry: EntryRow | undefined, from: string, to: string) => {
    const [path, into] = [space.full(from), space.full(to)]
    const folder = entry?.kind === 'folder' || !entry
    const was = step.do !== 'bin' || folder ? null : madeByAnother(entry) ? UNREAD : await how.judged(entry)
    if (step.do === 'bin' && !folder && (!was || how.keeps(entry.id))) return 'not read, or not sent yet'
    if (step.do === 'carry' && wanted.get(step.id) === 'bin' && (await holdsOthers(from)))
      return 'holds files that are not known here'
    const doing = async (hands: RootDisk) => {
      if (step.do === 'make') await hands.mkdir(into)
      else if (step.do === 'carry') await hands.move(path, into, folder ? 'folder' : 'file')
      else if (was) await hands.remove(path, was)
      else await hands.rmdir(path)
      const known = asLooked()
      if (step.do === 'bin') {
        if (entry) gone(entry)
        space.emptied.delete(from)
        on.delete(step.id)
      } else {
        if (step.do === 'carry') carry(space, from, to, moved, entry)
        else if (entry) adopts(entry, to)
        on.set(step.id, { in: step.in, name: step.name, folder })
      }
      if (known) moves = space.moves
    }
    const what: Doing =
      step.do === 'make' ? { t: 'make', to } : step.do === 'carry' ? { t: 'move', from, to } : { t: 'remove', from }
    const ids = [step.id, ...(from && folder ? space.inside(from).map((one) => one.id) : [])]
    return space
      .placing(ids, async (act) => {
        if (ids.some((id) => how.busy?.(id))) moves = -1
        if (asLooked()) await act(step.do === 'make' ? `:${to}` : step.id, what, doing)
        return null
      })
      .catch(String)
  }
  const does = async (step: Step) => {
    const entry = entries.get(step.id)
    const from = entry?.local_path ?? pathOf(step.id)
    const to = step.do === 'bin' ? '' : joined(pathOf(step.in), step.name)
    if (step.do !== 'bin' && key(to) !== key(from) && (await disk.exists(space.full(to)))) {
      const folder = await disk.folder(space.full(to))
      if (!asLooked()) return
      if (folder && entry?.kind === 'folder') {
        adopts(entry, to)
        return
      }
      const stranger = { in: step.in, name: step.name, folder }
      strangers.set(`?${key(to)}`, stranger)
      on.set(`?${key(to)}`, stranger)
    } else {
      const why = await tries(step, entry, from, to)
      if (why === null) return
      refused.set(step.id, why)
      wanted.delete(step.id)
    }
    if (!from || (await disk.exists(space.full(from))) || !asLooked() || busy(step.id)) return
    refused.delete(step.id)
    for (const one of [...(entry ? [entry] : []), ...space.inside(from)]) gone(one)
    space.emptied.delete(from)
    moves = -1
  }
  const tells = (stuck: ReadonlyMap<string, Stuck>) => {
    const whys = [...stuck].map(([id, { why, by }]) => [id, `${why}: ${pathOf(by) || by}`] as const)
    for (const [id, why] of [...whys, ...refused]) {
      const entry = entries.get(id)
      const line = `sync: ${pathOf(id) || (paths.get(id) ?? id)} stays where it is - ${why}`
      if (!entry || told.get(entry) === line) continue
      told.set(entry, line)
      log('info', line)
    }
  }
  paths = space.paths()
  if (!space.emptied.size && [...entries.values()].every(isHome)) return []
  for (;;) {
    if (!asLooked()) looks()
    const step = nextStep(on, wanted, key)
    if (step.do !== 'rest') await does(step)
    else {
      tells(step.stuck)
      break
    }
  }
  for (const entry of entries.values()) {
    const path = paths.get(entry.id)
    if (!path || entry.local_path === path || key(entry.local_path) !== key(path) || busy(entry.id)) continue
    if (wanted.has(entry.id) && on.get(entry.id)?.name === nameOf(path))
      carry(space, entry.local_path, path, moved, entry)
  }
  return [...moved]
}
