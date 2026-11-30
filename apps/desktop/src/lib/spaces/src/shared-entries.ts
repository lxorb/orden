import type { Entry } from '@orden/contracts'
import type { SharedItem, SharedTree, SharedTreeNote } from '../../accounts/src/api'
import { folderNote, nestedIn, orderedTree, type TreeLook } from '../../tree/src/api'

const LISTED = /\.(md|markdown|mdown|mkd|canvas|pages|base|url|webloc|term|pdf)$/i
interface Made {
  name: string
  path: string
  is_dir: boolean
  modified: number
  created: number
  children: Made[]
  paper?: boolean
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
function listed(path: string, paths: ReadonlySet<string>): boolean {
  if (path.split('/').some((part) => part.startsWith('.')) || !LISTED.test(path)) return false
  return !/\.pages\.pdf$/i.test(path) || !paths.has(path.slice(0, -'.pdf'.length))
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
  const kept = new Set(inside.map((one) => one.path.slice(base.length)))
  const below = inside.filter((one) => one.id !== tree.root.id && listed(one.path.slice(base.length), kept))
  const top = made('', `shared:${item.id}`, true)
  const rootName = lastOf(tree.root.path)
  const folderName = lastOf(item.path.slice(0, Math.max(0, item.path.lastIndexOf('/')))) || rootName
  const shared = below.length ? `${top.path}/${folderName}` : null
  const holder = shared === null ? top : made(folderName, shared, true)
  if (shared !== null) top.children.push(holder)
  const folders = new Map<string, Made>([[holder.path, holder]])
  const folderAt = (path: string): Made => {
    const held = folders.get(path)
    if (held) return held
    const cut = path.lastIndexOf('/')
    const one = made(path.slice(cut + 1), path, true)
    folders.set(path, one)
    folderAt(path.slice(0, cut)).children.push(one)
    return one
  }
  const rootNote = inside.find((one) => one.id === tree.root.id)
  for (const note of rootNote ? [rootNote, ...below] : below) {
    const path = `${holder.path}/${note.path.slice(base.length)}`
    const one = made(lastOf(path), path, false, note.updatedAt)
    if (/\.pages$/i.test(path) && kept.has(`${note.path.slice(base.length)}.pdf`)) one.paper = true
    folderAt(path.slice(0, path.lastIndexOf('/'))).children.push(one)
  }
  const arranged = tree.arranged ?? {}
  const ordered = orderedTree(top, (folder) =>
    folder === holder.path ? (arranged[''] ?? []) : (arranged[folder.slice(holder.path.length + 1)] ?? []),
  )
  const notes = new Map<string, SharedTreeNote>()
  const paths = new Map<string, string>()
  const byPath = new Map(inside.map((one) => [`${holder.path}/${one.path.slice(base.length)}`, one]))
  const dirs = new Map<string, Entry>()
  const looks = new Map<string, TreeLook>()
  const said = tree.folders ?? {}
  const walk = (entry: Entry) => {
    if (entry.is_dir) dirs.set(entry.path, entry)
    const note = byPath.get(entry.path)
    if (note) {
      notes.set(entry.path, note)
      paths.set(note.id, entry.path)
      looks.set(entry.path, note)
    }
    const look = entry.is_dir ? said[entry.path.slice(holder.path.length + 1)] : undefined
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
