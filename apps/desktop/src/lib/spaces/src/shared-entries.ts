import type { Entry } from '@orden/contracts'
import type { SharedItem, SharedTree, SharedTreeNote } from '../../accounts/src/api'
import { folderNote, nestedIn, orderedTree, type TreeLook } from '../../tree/src/api'

const LISTED = /\.(md|markdown|mdown|mkd|canvas|pages|base|url|webloc|term|pdf)$/i
interface Made extends Omit<Entry, 'children'> {
  children: Made[]
}
export interface SharedEntries {
  top: Entry
  inside: Entry | null
  shared: string | null
  notes: ReadonlyMap<string, SharedTreeNote>
  paths: ReadonlyMap<string, string>
  folders: ReadonlyMap<string, Entry>
  looks: ReadonlyMap<string, TreeLook>
}
function listed(path: string, held: ReadonlyMap<string, unknown>): boolean {
  if (path.split('/').some((part) => part.startsWith('.')) || !LISTED.test(path)) return false
  return !/\.pages\.pdf$/i.test(path) || !held.has(path.slice(0, -'.pdf'.length))
}
const lastOf = (path: string) => path.slice(path.lastIndexOf('/') + 1)
const made = (name: string, path: string, is_dir: boolean, modified = 0): Made => ({
  name,
  path,
  is_dir,
  modified,
  created: 0,
  children: [],
})
export function sharedEntries(item: SharedItem, tree: SharedTree): SharedEntries {
  const base = tree.root.path.slice(0, tree.root.path.lastIndexOf('/') + 1)
  const inside = tree.notes.filter((one) => one.path.startsWith(base))
  const held = new Map(inside.map((one) => [one.path.slice(base.length), one]))
  const drawn = [...held].filter(([path, one]) => one.id === tree.root.id || listed(path, held))
  const top = made('', `shared:${item.id}`, true)
  const rootName = lastOf(tree.root.path)
  const folderName = lastOf(item.path.slice(0, Math.max(0, item.path.lastIndexOf('/')))) || rootName
  const shared = drawn.some(([, one]) => one.id !== tree.root.id) ? `${top.path}/${folderName}` : null
  const holder = shared === null ? top : made(folderName, shared, true)
  if (shared !== null) top.children.push(holder)
  const folders = new Map<string, Made>([[holder.path, holder]])
  const folderAt = (path: string): Made => {
    const there = folders.get(path)
    if (there) return there
    const cut = path.lastIndexOf('/')
    const one = made(path.slice(cut + 1), path, true)
    folders.set(path, one)
    folderAt(path.slice(0, cut)).children.push(one)
    return one
  }
  for (const [at, note] of drawn) {
    const path = `${holder.path}/${at}`
    const one = made(lastOf(path), path, false, note.updatedAt)
    const paper = /\.pages$/i.test(path) && held.has(`${at}.pdf`)
    folderAt(path.slice(0, path.lastIndexOf('/'))).children.push(paper ? { ...one, paper } : one)
  }
  const under = (path: string) => path.slice(holder.path.length + 1)
  const ordered = orderedTree(top, (folder) => tree.arranged?.[under(folder)] ?? [])
  const notes = new Map<string, SharedTreeNote>()
  const paths = new Map<string, string>()
  const dirs = new Map<string, Entry>()
  const looks = new Map<string, TreeLook>()
  const walk = (entry: Entry) => {
    if (entry.is_dir) dirs.set(entry.path, entry)
    const note = held.get(under(entry.path))
    if (note) {
      notes.set(entry.path, note)
      paths.set(note.id, entry.path)
      looks.set(entry.path, note)
    }
    const look = entry.is_dir ? tree.folders?.[under(entry.path)] : undefined
    if (look) looks.set(entry.path, look)
    entry.children.forEach(walk)
  }
  walk(ordered)
  const folder = shared === null ? null : (dirs.get(shared) ?? null)
  return {
    top: ordered,
    inside: folder && { ...folder, children: nestedIn(folder) },
    shared,
    notes,
    paths,
    folders: dirs,
    looks,
  }
}
export function noteAt(entries: SharedEntries, path: string): SharedTreeNote | null {
  const folder = entries.folders.get(path)
  const own = folder ? folderNote(folder) : null
  return entries.notes.get(own?.path ?? path) ?? null
}
