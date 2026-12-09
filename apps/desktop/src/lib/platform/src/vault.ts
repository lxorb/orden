import { VAULT_MARK } from './on-disk'
import { insideItsSpace } from './space-paths'
import { isRecord } from './stored'
import { invoke, isNative, joinPath } from './tauri'

const MARKS = [VAULT_MARK, '.obsidian/app.json', '.obsidian/workspace.json', '.obsidian/core-plugins.json']
export async function isVault(root: string): Promise<boolean> {
  const there = (name: string) =>
    invoke<unknown>(isNative ? 'file_stamp' : 'path_exists', { path: joinPath(root, name) }).then(Boolean, () => false)
  return (await Promise.all(MARKS.map(there))).includes(true)
}
export async function vaultTemplates(root: string): Promise<string> {
  const read = (name: string) => invoke<string>('read_note', { path: joinPath(root, name) })
  const said: unknown = await read(VAULT_MARK)
    .catch(() => read('.obsidian/templates.json'))
    .then(JSON.parse)
    .catch(() => null)
  const named = isRecord(said) && typeof said.folder === 'string' ? said.folder : ''
  const folder = named.trim().replace(/^\/+|\/+$/g, '')
  return insideItsSpace(folder) ? folder : ''
}
