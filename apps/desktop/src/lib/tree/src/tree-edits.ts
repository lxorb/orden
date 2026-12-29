import type { Entry } from '@orden/contracts'
import { folderOf, nameOf, samePath, within } from '../../platform/src/api'

function holding(tree: Entry, folder: Entry, children: Entry[]): Entry {
  if (tree === folder) return { ...tree, children }
  if (!folder.path.startsWith(tree.path)) return tree
  return {
    ...tree,
    children: tree.children.map((child) => (child.is_dir ? holding(child, folder, children) : child)),
  }
}
export const filesIn = (entry: Entry | null): number =>
  entry?.is_dir ? entry.children.reduce((sum, child) => sum + filesIn(child), 0) : 1
export function withEntry(tree: Entry, entry: Entry): Entry {
  const asked = folderOf(entry.path)
  const folder = entryAt(tree, asked)
  if (!folder) return tree
  const row = folder.path === asked ? entry : rebased(entry, asked, folder.path.replace(/[\\/]+$/, ''))
  const there = entryAt(folder, row.path)
  return holding(tree, folder, [...folder.children.filter((child) => child !== there), row])
}
export function withoutEntry(tree: Entry, path: string): Entry {
  const folder = entryAt(tree, folderOf(path))
  const there = entryAt(folder, path)
  return folder
    ? holding(
        tree,
        folder,
        folder.children.filter((child) => child !== there),
      )
    : tree
}
export const entryAt = (tree: Entry | null, path: string): Entry | null =>
  spelledAs(tree, path) ?? (tree ? spelledOtherwise(tree, path) : null)
function spelledAs(tree: Entry | null, path: string): Entry | null {
  if (!tree) return null
  if (tree.path === path) return tree
  if (!path.startsWith(tree.path)) return null
  for (const child of tree.children) {
    const found = spelledAs(child, path)
    if (found) return found
  }
  return null
}
function spelledOtherwise(tree: Entry, path: string): Entry | null {
  const rest = within(tree.path, path)
  if (!rest) return rest === '' ? tree : null
  let at: Entry = tree
  for (const step of rest.split('/')) {
    const next = at.children.find((child) => samePath(child.name, step, tree.path))
    if (!next) return null
    at = next
  }
  return at
}
function rebased(entry: Entry, from: string, to: string): Entry {
  const path = to + entry.path.slice(from.length)
  return {
    ...entry,
    path,
    name: nameOf(path),
    children: entry.children.map((child) => rebased(child, from, to)),
  }
}
export function withMove(tree: Entry, from: string, to: string): Entry {
  const entry = entryAt(tree, from)
  if (!entry || from === to) return tree
  return withEntry(withoutEntry(tree, entry.path), rebased(entry, entry.path, to))
}
export interface Crossing {
  from: string
  to: string
}
export function caughtUp(tree: Entry, { from, to }: Crossing): Entry {
  if (entryAt(tree, to)?.path === to || !entryAt(tree, folderOf(to))?.is_dir) return tree
  return withMove(tree, from, to)
}
export function pathsIn(tree: Entry | null): ReadonlySet<string> {
  const out = new Set<string>()
  const add = (entry: Entry) => {
    out.add(entry.path)
    entry.children.forEach(add)
  }
  if (tree) add(tree)
  return out
}
export const ASSETS = 'assets'
export const withoutPictureFolders = (tree: Entry): Entry =>
  withoutRows(tree, (one) => one.is_dir && one.name === ASSETS && !one.unlisted && !one.children.length)
export function withoutRows(tree: Entry, leaving: (entry: Entry) => boolean): Entry {
  const kept = pruned(tree.children, leaving)
  return kept === tree.children ? tree : { ...tree, children: kept }
}
function pruned(children: readonly Entry[], leaving: (entry: Entry) => boolean): readonly Entry[] {
  let touched = false
  const out: Entry[] = []
  for (const child of children) {
    if (leaving(child)) {
      touched = true
      continue
    }
    const inside = child.children.length ? pruned(child.children, leaving) : child.children
    if (inside !== child.children) touched = true
    out.push(inside === child.children ? child : { ...child, children: inside })
  }
  return touched ? out : children
}
