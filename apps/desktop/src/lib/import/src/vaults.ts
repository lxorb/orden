import { invoke, isDesktop } from '../../platform/src/api'
import { bytesFrom, lazily, type Source } from './sources'

export interface Vault {
  name: string
  path: string
}
interface VaultFile {
  path: string
  modified: number
  created: number
}
export async function vaults(): Promise<Vault[]> {
  if (!isDesktop) return []
  try {
    return await invoke<Vault[]>('obsidian_vaults')
  } catch {
    return []
  }
}
export async function vaultSources(vault: Vault): Promise<Source[]> {
  const files = await invoke<VaultFile[]>('obsidian_vault_files', { vault: vault.path })
  return files.map((file) =>
    lazily(
      file.path,
      () =>
        bytesFrom('read_obsidian_file', { vault: vault.path, path: file.path }).catch((error: unknown) => {
          const why = String(error).split(': ').pop()
          throw new Error(`${file.path} could not be read${why ? `: ${why}` : '.'}`)
        }),
      file.modified ? { modified: file.modified, ...(file.created ? { created: file.created } : {}) } : undefined,
    ),
  )
}
