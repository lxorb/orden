import { invoke, isDesktop, quietly } from '../../platform/src/api'
import { lazily, type Source } from './sources'

export interface Vault {
  name: string
  path: string
}
export async function vaults(): Promise<Vault[]> {
  if (!isDesktop) return []
  return (await invoke('obsidian_vaults').catch(quietly)) ?? []
}
export async function vaultSources(vault: Vault): Promise<Source[]> {
  const files = await invoke('obsidian_vault_files', { vault: vault.path })
  return files.map((file) =>
    lazily(
      file.path,
      () =>
        invoke('read_obsidian_file', { vault: vault.path, path: file.path }).then(
          (bytes) => new Uint8Array(bytes),
          (error: unknown) => {
            const why = String(error).split(': ').pop()
            throw new Error(`${file.path} could not be read${why ? `: ${why}` : '.'}`)
          },
        ),
      file.modified ? { modified: file.modified, ...(file.created ? { created: file.created } : {}) } : undefined,
    ),
  )
}
