import { asSpelled, foldName } from './links'

interface Named {
  path: string
  aliases: readonly string[]
}
const OWN = /\.(md|markdown|mdown|mkd|url|webloc)$/i
const comparable = (path: string): string => foldName(path.replace(/\\/g, '/').replace(OWN, ''))
export function folderOf(path: string): string {
  const at = path.replace(/\\/g, '/').lastIndexOf('/')
  return at === -1 ? '' : path.slice(0, at)
}
interface Lookup<T> {
  size: number
  paths: Map<string, T[]>
  ends: Map<string, T[]>
  aliases: Map<string, T[]>
}
interface Order<T> {
  top: T | null
  byFolder: Map<string, T>
}
const lookups = new WeakMap<readonly Named[], Lookup<Named>>()
const orders = new WeakMap<readonly Named[], Order<Named>>()
function filed<T>(map: Map<string, T[]>, key: string, note: T) {
  const held = map.get(key)
  if (!held) map.set(key, [note])
  else if (held.at(-1) !== note) held.push(note)
}
function lookupOf<T extends Named>(notes: readonly T[]): Lookup<T> {
  const kept = lookups.get(notes) as Lookup<T> | undefined
  if (kept?.size === notes.length) return kept
  const made: Lookup<T> = { size: notes.length, paths: new Map(), ends: new Map(), aliases: new Map() }
  for (const note of notes) {
    const path = comparable(note.path)
    filed(made.paths, path, note)
    filed(made.ends, path, note)
    for (let at = path.indexOf('/'); at !== -1; at = path.indexOf('/', at + 1))
      filed(made.ends, path.slice(at + 1), note)
    for (const alias of note.aliases) filed(made.aliases, comparable(alias), note)
  }
  lookups.set(notes, made)
  return made
}
function orderOf<T extends Named>(candidates: readonly T[]): Order<T> {
  const kept = orders.get(candidates) as Order<T> | undefined
  if (kept) return kept
  const depth = (path: string) => path.split('/').length
  const sorted = [...candidates].sort(
    (one, other) => depth(one.path) - depth(other.path) || (one.path < other.path ? -1 : 1),
  )
  const byFolder = new Map<string, T>()
  for (const note of sorted) {
    const folder = folderOf(note.path)
    if (!byFolder.has(folder)) byFolder.set(folder, note)
  }
  const made: Order<T> = { top: sorted[0] ?? null, byFolder }
  orders.set(candidates, made)
  return made
}
function nearest<T extends Named>(candidates: readonly T[], from: string | null): T | null {
  const order = orderOf(candidates)
  const beside = from === null ? undefined : order.byFolder.get(folderOf(from))
  return beside ?? order.top
}
export function noteNamed<T extends Named>(notes: readonly T[], from: string | null, target: string): T | null {
  const folded = comparable(target.trim())
  const anchored = folded.startsWith('/')
  const wanted = anchored ? folded.slice(1) : folded
  if (!wanted) return null
  const lookup = lookupOf(notes)
  const found = (anchored ? lookup.paths : lookup.ends).get(wanted)
  if (found) {
    const best = nearest(found, from)
    return best && asSpelled(best, lookup.paths.get(comparable(best.path)), target)
  }
  if (anchored) return null
  const named = lookup.aliases.get(wanted)
  return named ? nearest(named, from) : null
}
const freelyWritten = (target: string): boolean =>
  !/^\.{1,2}(?:[/\\]|$)/.test(target.trim()) && !/^[/\\]/.test(target.trim())
export function partsFrom(from: string | null, target: string): string[] {
  const written = target.replace(/\\/g, '/')
  const parts = from === null || written.startsWith('/') ? [] : folderOf(from).split('/').filter(Boolean)
  for (const part of written.split('/')) {
    if (part === '' || part === '.') continue
    if (part === '..') parts.pop()
    else parts.push(part)
  }
  return parts
}
export function noteAt<T extends Named>(notes: readonly T[], from: string | null, target: string): T | null {
  const parts = partsFrom(from, target)
  if (!parts.length) return null
  const whole = noteNamed(notes, from, `/${parts.join('/')}`)
  if (whole || !freelyWritten(target)) return whole
  return noteNamed(notes, from, `/${target}`) ?? noteNamed(notes, from, target)
}
