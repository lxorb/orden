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
const asked = new Map<string, Promise<boolean>>()
export function isVault(root: string): Promise<boolean> {
  let found = asked.get(root)
  if (!found) {
    const there = (name: string) =>
      invoke<unknown>(isNative ? 'file_stamp' : 'path_exists', { path: joinPath(root, name) }).then(
        Boolean,
        () => false,
      )
    found = Promise.all(MARKS.map(there)).then((all) => all.includes(true))
    asked.set(root, found)
  }
  return found
}
