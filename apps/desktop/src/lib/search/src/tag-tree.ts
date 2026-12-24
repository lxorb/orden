import type { SpaceTag } from '@orden/editor'

export interface TagNode {
  name: string
  path: string
  notes: number
  children: TagNode[]
}
const segmentsOf = (tag: string): string[] =>
  tag
    .replace(/^#/, '')
    .split('/')
    .map((one) => one.trim())
    .filter(Boolean)
export function tagTree(tags: readonly SpaceTag[]): TagNode[] {
  const root: TagNode = { name: '', path: '', notes: 0, children: [] }
  const byPath = new Map<string, TagNode>()
  for (const { tag, notes } of tags) {
    let node = root
    for (const name of segmentsOf(tag)) {
      const path = [node.path, name.toLowerCase()].filter(Boolean).join('/')
      let next = byPath.get(path)
      if (!next) {
        next = { name, path, notes: 0, children: [] }
        byPath.set(path, next)
        node.children.push(next)
      }
      node = next
    }
    node.notes += notes
  }
  for (const { children } of [root, ...byPath.values()]) children.sort((a, b) => a.name.localeCompare(b.name))
  return root.children
}
export const nodesIn = (nodes: readonly TagNode[]): TagNode[] =>
  nodes.flatMap((node) => [node, ...nodesIn(node.children)])
export const liftedFrom = (path: string): string | null => path.split('/').slice(0, -1).join('/') || null
export function renamedTo(path: string, name: string): string | null {
  const wanted = segmentsOf(name).join('/').toLowerCase()
  const moved = [liftedFrom(path), wanted].filter(Boolean).join('/')
  return wanted && moved !== path ? moved : null
}
