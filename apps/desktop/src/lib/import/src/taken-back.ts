import type { Entry } from '@orden/contracts'
import { folderOf, invoke, quietly, spaceHolding, VAULT_MARK, within, withinSpace } from '../../platform/src/api'
import { workspace } from '../../workspace/src/api'
import type { Imported, Landed } from './apply'

export function handedOn(mine: Imported, landed: readonly Landed[]): string[] {
  const standing = new Set(landed.map((one) => one.path))
  const paths = mine.paths.filter((path) => standing.has(path))
  mine.paths = mine.paths.filter((path) => !standing.has(path))
  return paths
}
export async function isEmpty(root: string): Promise<boolean> {
  await workspace.savedUnder([root])
  const options = { papers: true, every: true, showHidden: true }
  const bare = ({ path, is_dir, unlisted, children }: Entry): boolean =>
    within(root, path) === VAULT_MARK || (is_dir && !unlisted && children.every(bare))
  const tree = await invoke<Entry>('read_tree', { root, options }).catch(quietly)
  return tree !== undefined && bare(tree)
}
export async function takenBack(mine: Imported, under: string): Promise<void> {
  const folders = new Set<string>()
  for (const path of mine.paths) {
    const top = withinSpace(under, path) ? under : (spaceHolding(workspace.spaces, path)?.root ?? '')
    for (let folder = folderOf(path); withinSpace(top, folder); folder = folderOf(folder)) folders.add(folder)
  }
  await workspace.takeBack(mine)
  const deepestFirst = [...folders].sort((one, two) => two.length - one.length)
  for (const folder of deepestFirst) await invoke('remove_empty_folder', { path: folder }).catch(quietly)
  await workspace.loadTree()
}
