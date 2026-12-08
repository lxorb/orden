import { invoke, isNative, joinPath } from './tauri'

export async function onDisk(path: string): Promise<boolean> {
  if (isNative) {
    if (await invoke<unknown>('file_stamp', { path }).catch(() => null)) return true
    return invoke<{ is_dir?: boolean } | null>('read_tree', { root: path }).then(
      (tree) => tree?.is_dir === true,
      () => false,
    )
  }
  return (await invoke<unknown>('path_exists', { path }).catch(() => false)) === true
}
export const VAULT_MARK = '.vault.json'
const MARKS = [VAULT_MARK, '.obsidian/app.json', '.obsidian/workspace.json', '.obsidian/core-plugins.json']
export async function isVault(root: string): Promise<boolean> {
  const there = (name: string) =>
    invoke<unknown>(isNative ? 'file_stamp' : 'path_exists', { path: joinPath(root, name) }).then(Boolean, () => false)
  return (await Promise.all(MARKS.map(there))).includes(true)
}
