import type { SharedTree, SharedTreeNote } from '../../accounts/src/api'
import { rowName } from '../../platform/src/api'

export interface SharedRow {
  key: string
  id: string | null
  name: string
  depth: number
  mark: string
  note: SharedTreeNote | null
  nests: boolean
}
interface Node {
  name: string
  path: string
  note: SharedTreeNote | null
  children: Node[]
}
const READING = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const LISTED = /\.(md|markdown|mdown|mkd|canvas|pages|base|url|webloc|term|pdf)$/i
const HEADS = /^_?index\.md$/i
function shown(note: SharedTreeNote, paths: ReadonlySet<string>): boolean {
  const parts = note.path.split('/')
  if (parts.some((part) => part.startsWith('.')) || !LISTED.test(note.path)) return false
  return !/\.pages\.pdf$/i.test(note.path) || !paths.has(note.path.slice(0, -'.pdf'.length))
}
function ownNote(node: Node): Node | null {
  if (!node.path) return null
  const notes = node.children.filter((child) => child.note && /\.md$/i.test(child.name))
  return (
    notes.find((child) => child.name.slice(0, -'.md'.length) === node.name) ??
    notes.find((child) => HEADS.test(child.name)) ??
    null
  )
}
function sorted(children: Node[], listed: readonly string[]): Node[] {
  const at = (one: Node) => {
    const place = listed.indexOf(one.name)
    return place < 0 ? Infinity : place
  }
  const folder = (one: Node) => (one.note ? 1 : 0)
  return [...children].sort(
    (one, other) => at(one) - at(other) || folder(one) - folder(other) || READING.compare(one.name, other.name),
  )
}
export function sharedRows(tree: SharedTree, open: (key: string) => boolean): SharedRow[] {
  const cut = tree.root.path.lastIndexOf('/') + 1
  const base = tree.root.path.slice(0, cut)
  const paths = new Set(tree.notes.map((one) => one.path))
  const top: Node = { name: '', path: '', note: null, children: [] }
  const folders = new Map<string, Node>([['', top]])
  const folderAt = (path: string): Node => {
    const held = folders.get(path)
    if (held) return held
    const slash = path.lastIndexOf('/')
    const node: Node = { name: path.slice(slash + 1), path, note: null, children: [] }
    folders.set(path, node)
    folderAt(slash < 0 ? '' : path.slice(0, slash)).children.push(node)
    return node
  }
  for (const note of tree.notes) {
    if (note.id === tree.root.id || !note.path.startsWith(base)) continue
    if (!shown(note, paths)) continue
    const path = note.path.slice(base.length)
    const slash = path.lastIndexOf('/')
    folderAt(slash < 0 ? '' : path.slice(0, slash)).children.push({
      name: path.slice(slash + 1),
      path,
      note,
      children: [],
    })
  }
  const rows: SharedRow[] = []
  const walk = (node: Node, depth: number) => {
    const own = node === top ? null : ownNote(node)
    const children = sorted(
      node.children.filter((child) => child !== own),
      tree.arranged?.[node.path] ?? [],
    )
    for (const child of children) {
      const nested = child.note ? null : ownNote(child)
      const note = child.note ?? nested?.note ?? null
      const nests = !child.note && child.children.some((one) => one !== nested)
      rows.push({
        key: child.path,
        id: note?.id ?? null,
        name: rowName(child.name, !child.note),
        depth,
        mark: note?.path ?? '',
        note,
        nests,
      })
      if (nests && open(child.path)) walk(child, depth + 1)
    }
  }
  walk(top, 1)
  return rows
}
export function holding(tree: SharedTree, id: string): string[] {
  const note = tree.notes.find((one) => one.id === id)
  const base = tree.root.path.slice(0, tree.root.path.lastIndexOf('/') + 1)
  if (!note?.path.startsWith(base)) return []
  const parts = note.path.slice(base.length).split('/').slice(0, -1)
  return parts.map((_, at) => parts.slice(0, at + 1).join('/'))
}
