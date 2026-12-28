import { isUntouchedAgents } from '../../agents-seed/src/api'
import { isUntouchedWelcome } from '@orden/contracts'
import { invoke, look, removeTaking, quietly } from '../../platform/src/api'

export interface Listed {
  path: string
  is_dir: boolean
  children: Listed[]
  evicted?: boolean
  unlisted?: boolean
}
export interface Reading {
  tree(root: string): Promise<Listed | null>
  note(path: string): Promise<string | null>
}
export interface Holding {
  documentAt(path: string): { text: string } | null
  holdingWrites<T>(path: string, run: () => Promise<T>, stalled: () => Promise<T>): Promise<T>
  fileGone(path: string, kind: 'file'): Promise<void>
}
const isSeed = (path: string, words: string) => isUntouchedWelcome(path, words) || isUntouchedAgents(path, words)
async function holdsOnlySeeds(
  tree: Listed,
  read: (path: string) => Promise<string | null | undefined>,
): Promise<boolean> {
  for (const child of tree.children) {
    if (child.is_dir || child.evicted || child.unlisted) return false
    const words = await read(child.path)
    if (typeof words !== 'string' || !isSeed(child.path, words)) return false
  }
  return true
}
export async function untouchedSeedSpace(
  seeded: string | null,
  roots: readonly string[],
  read: Reading,
): Promise<string | null> {
  if (seeded === null || !roots.includes(seeded)) return null
  const tree = await read.tree(seeded).catch(quietly)
  if (!tree || tree.unlisted) return null
  return (await holdsOnlySeeds(tree, (path) => read.note(path).catch(quietly))) ? seeded : null
}
export async function seedsGone(root: string, held: Holding): Promise<void> {
  const tree = await invoke('read_tree', { root }).catch(quietly)
  for (const { path, is_dir } of tree?.children ?? []) {
    if (is_dir) continue
    const gone = async () => {
      const read = await look(path)
      if (read.kind !== 'text' || !isSeed(path, held.documentAt(path)?.text ?? read.text)) return
      if (isSeed(path, read.text)) await removeTaking(path, read).then(() => held.fileGone(path, 'file'))
    }
    await held.holdingWrites(path, gone, () => Promise.resolve()).catch(quietly)
  }
}
