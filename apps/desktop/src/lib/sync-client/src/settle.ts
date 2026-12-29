import { ASIDE, type Read } from '@orden/contracts'
import { Layout, nextStep, type Place, type Step, type Stuck } from '@orden/sync-core'
import { log } from '../../platform/src/api'
import { folderOf, hiddenName, joined, nameOf, type SpaceState } from './places'
import type { Doing } from './records'
import type { RootDisk } from './root-disk'
import type { EntryRow } from './store'
import { UNREAD } from './world'

export interface Settling {
  keeps: (id: string) => boolean
  judged: (entry: EntryRow | string) => Promise<Read | null>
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
}
export async function settle(space: SpaceState, how: Settling): Promise<EntryRow[]> {
  const { disk, entries } = space
  const moved = new Set<EntryRow>()
  const refused = new Map<string, string>()
  const strangers = new Map<string, Place>()
  const key = (path: string) => space.key(path)
  let layout = new Layout(key)
  let paths = new Map<string, string>()
  let moves = -1
  const busy = (id: string) => how.busy?.(id) === true || space.settling.has(id)
  const asLooked = () => space.paths() === paths && space.moves === moves
  const isHome = ({ id, kind, local_path }: EntryRow) =>
    local_path ? paths.get(id) === local_path : kind !== 'folder' || !paths.has(id)
  const isDeleted = (entry: EntryRow) => (space.shown().entries.get(entry.id) ?? entry).deleted
  const gone = (one: EntryRow) => {
    space.put(one, { local_path: '' })
    layout.lies(one.id)
    moved.add(one)
    if (one.kind !== 'folder' && isDeleted(one) && !how.keeps(one.id)) how.forget(one.id)
  }
  const goesUntouched = (entry: EntryRow) => {
    const { id, kind, local_path } = entry
    if (!local_path || !isDeleted(entry) || busy(id) || (kind !== 'folder' && how.keeps(id))) return false
    if (entry.mark === ASIDE) return true
    if (space.leavesOut(local_path) || ownHidden(local_path)) return true
    return space.allHeldAt(local_path).some((one) => one !== entry && !isDeleted(one))
  }
  const pathOf = (id: string | null): string => {
    const one = id === null ? undefined : layout.on.get(id)
    return one ? joined(pathOf(one.in), one.name) : ''
  }
  const adopts = (entry: EntryRow, path: string) => {
    if (entry.local_path) {
      const left = `?${key(entry.local_path)}`
      space.emptied.set(entry.local_path, true)
      layout.becomes(entry.id, left)
      layout.wants(left, 'bin')
    }
    space.put(entry, { local_path: path })
    moved.add(entry)
  }
  const goneWithAll = (path: string) => {
    for (const one of space.inside(path)) gone(one)
    space.strays(path)
  }
  const adoptsAny = async () => {
    const missing = new Map<string, string>()
    let any = false
    for (const id of [...layout.away()]) {
      const [entry, to] = [entries.get(id), layout.wanted.get(id)]
      if (entry?.kind !== 'folder' || typeof to !== 'object') continue
      const there = layout.at(to.in, to.name).find((one) => layout.on.get(one)?.folder && !entries.has(one))
      if (there === undefined) continue
      const path = pathOf(there)
      const stands = await disk.folder(space.full(path))
      const isGone = !stands && (await disk.gone(space.full(path)))
      if (!asLooked() || busy(id)) {
        moves = -1
        return false
      }
      if (!stands) {
        if (isGone && !space.inside(path).some((one) => busy(one.id))) missing.set(there, path)
        continue
      }
      adopts(entry, path)
      space.emptied.delete(path)
      layout.wants(there)
      layout.becomes(there, id)
      moves = space.moves
      any = true
    }
    if (!missing.size) return any
    for (const [there, path] of missing) {
      strangers.delete(there)
      goneWithAll(path)
    }
    moves = -1
    return false
  }
  const looks = () => {
    paths = space.paths()
    for (const entry of entries.values()) if (goesUntouched(entry)) gone(entry)
    layout = new Layout(key)
    const { on, wanted } = layout
    const rooms = new Map<string, string | null>([['', null]])
    const folderAt = (path: string): string | null => {
      const known = rooms.get(path)
      if (known !== undefined) return known
      const row = space.heldAt(path)
      const id = row?.kind === 'folder' ? row.id : `?${key(path)}`
      rooms.set(path, id)
      if (id === row?.id) return id
      if (!on.has(id)) layout.lies(id, { in: folderAt(folderOf(path)), name: nameOf(path), folder: true })
      layout.wants(id, 'bin')
      space.emptied.set(path, true)
      return id
    }
    for (const { id, kind, local_path: path } of entries.values())
      if (path) layout.lies(id, { in: folderAt(folderOf(path)), name: nameOf(path), folder: kind === 'folder' })
    for (const path of [...space.emptied.keys()]) {
      if (space.heldAt(path)) space.emptied.delete(path)
      else folderAt(path)
    }
    for (const path of space.keeping.going.keys()) {
      const row = space.knownAt(path)
      if (row && (row.local_path || busy(row.id))) continue
      layout.lies(`?${key(path)}`, { in: folderAt(folderOf(path)), name: nameOf(path), folder: false })
      layout.wants(`?${key(path)}`, 'bin')
    }
    for (const [id, one] of strangers) if (one.in === null || on.has(one.in)) layout.lies(id, one)
    const shown = space.shown().entries
    for (const entry of entries.values()) {
      const { id, kind, local_path } = entry
      const folder = kind === 'folder'
      const path = paths.get(id)
      if (path !== undefined && (local_path || folder))
        layout.wants(id, { in: shown.get(id)?.parent ?? null, name: nameOf(path), folder })
      else if (local_path && isDeleted(entry) && (folder || !how.keeps(id))) layout.wants(id, 'bin')
    }
    for (const id of [...wanted.keys()]) if (busy(id) && !on.has(id)) layout.wants(id)
    for (const id of on.keys()) if (busy(id)) for (const up of layout.above(id)) layout.wants(up)
    for (const id of refused.keys()) layout.wants(id)
    moves = space.moves
  }
  const holdsOthers = async (folder: string) => {
    const slashed = (path: string) => key(path.replace(/\\/g, '/'))
    const near = [...space.inside(folder).map((one) => one.local_path), ...space.emptied.keys()].map(
      (path) => `${slashed(space.full(path))}/`,
    )
    const there = await disk.holds(space.full(folder))
    return !there?.every((one) => near.some((path) => path.startsWith(`${slashed(one)}/`)))
  }
  const tries = async (step: Step, entry: EntryRow | undefined, from: string, to: string) => {
    const [path, into] = [space.full(from), space.full(to)]
    const folder = layout.on.get(step.id)?.folder ?? true
    const was =
      step.do !== 'bin' || folder ? null : entry && madeByAnother(entry) ? UNREAD : await how.judged(entry ?? from)
    if (step.do === 'bin' && !folder && (!was || (entry && how.keeps(entry.id)))) return 'not read, or not sent yet'
    if (step.do === 'carry' && layout.wanted.get(step.id) === 'bin' && (await holdsOthers(from)))
      return 'holds files that are not known here'
    const doing = async (hands: RootDisk) => {
      if (step.do === 'make') await hands.mkdir(into)
      else if (step.do === 'carry') await hands.move(path, into, folder ? 'folder' : 'file')
      else if (was) await hands.remove(path, was)
      else await hands.rmdir(path)
      const known = asLooked()
      if (step.do === 'bin') {
        if (entry) gone(entry)
        else layout.lies(step.id)
        space.strays(from)
      } else {
        if (step.do === 'carry') carry(space, from, to, moved, entry)
        else if (entry) adopts(entry, to)
        layout.lies(step.id, { in: step.in, name: step.name, folder })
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
    if (step.do !== 'bin' && key(to) !== key(from) && (await disk.lies(space.full(to)))) {
      const folder = await disk.folder(space.full(to))
      if (!asLooked()) return
      if (folder && entry?.kind === 'folder') {
        adopts(entry, to)
        layout.lies(entry.id, { in: step.in, name: step.name, folder })
        moves = space.moves
        return
      }
      const stranger = { in: step.in, name: step.name, folder }
      strangers.set(`?${key(to)}`, stranger)
      layout.lies(`?${key(to)}`, stranger)
    } else {
      const why = await tries(step, entry, from, to)
      if (why === null) return
      refused.set(step.id, why)
      layout.wants(step.id)
    }
    if (!from || !(await disk.gone(space.full(from))) || !asLooked() || busy(step.id)) return
    refused.delete(step.id)
    if (entry) gone(entry)
    goneWithAll(from)
    moves = entry && entry.kind !== 'folder' ? space.moves : -1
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
  if (!space.emptied.size && !space.keeping.going.size && [...entries.values()].every(isHome)) return []
  for (;;) {
    if (!asLooked()) {
      looks()
      while (await adoptsAny());
      continue
    }
    const step = nextStep(layout)
    if (step.do !== 'rest') await does(step)
    else {
      tells(step.stuck)
      break
    }
  }
  for (const entry of entries.values()) {
    const path = paths.get(entry.id)
    if (!path || entry.local_path === path || key(entry.local_path) !== key(path) || busy(entry.id)) continue
    if (layout.wanted.has(entry.id) && layout.on.get(entry.id)?.name === nameOf(path))
      carry(space, entry.local_path, path, moved, entry)
  }
  return [...moved]
}
