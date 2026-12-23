import { VAULT_MARK } from './on-disk'
import { readText } from './note-files'
import { insideItsSpace } from './space-paths'
import { isRecord, parsed } from './stored'
import { invoke, isNative, joinPath } from './tauri'

const LOOKED_AT = [VAULT_MARK, '.obsidian/app.json', '.obsidian/core-plugins.json', '.obsidian/workspace.json']
export async function isVault(root: string): Promise<boolean> {
  const there = (name: string) =>
    invoke<unknown>(isNative ? 'file_stamp' : 'path_exists', { path: joinPath(root, name) }).then(Boolean, () => false)
  const [marked, app, plugins, openedInObsidian] = await Promise.all(LOOKED_AT.map(there))
  return !!marked || ((!!app || !!plugins) && !openedInObsidian)
}
export async function vaultTemplates(root: string): Promise<string> {
  const read = (name: string) => readText(joinPath(root, name))
  const said = parsed((await read(VAULT_MARK)) ?? (await read('.obsidian/templates.json')))
  const named = isRecord(said) && typeof said.folder === 'string' ? said.folder : ''
  const folder = named.trim().replace(/^\/+|\/+$/g, '')
  return insideItsSpace(folder) ? folder : ''
}
