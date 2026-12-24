import { newKey } from '@orden/pass/crypto'
import { vaultMetaIn } from '@orden/pass/envelope'
import { sealVault, wrapVaultKey, type Opened } from '@orden/pass/keys'
import { acceptedOf, keyProofOf } from '@orden/pass/trust'
import type { Vault, VaultMeta } from '@orden/pass/types'
import { MOST_VAULTS, TOO_MANY_VAULTS } from '@orden/pass/wire'
import type { VaultRow } from './local'
import { metaOf, newId, type Held, type HeldVault } from './rows'

const FIRST_KEY_VERSION = 1
function vaultMeta(given: Partial<VaultMeta>): VaultMeta {
  const meta = vaultMetaIn({ ...given, v: 1 })
  if (!meta) throw new Error('pass: unreadable vault')
  return meta
}
export async function newVaultRow(
  { signer, pair: { pub } }: Opened,
  given: Partial<VaultMeta>,
  id = newId(),
): Promise<VaultRow> {
  const key = newKey()
  return {
    id,
    rev: 1,
    meta: await sealVault(key, id, vaultMeta(given)),
    key: await wrapVaultKey(key, pub, id),
    keyVersion: FIRST_KEY_VERSION,
    role: 'owner',
    owner: pub,
    members: 1,
    pending: true,
    deleted: false,
    proof: signer ? await keyProofOf(signer, id, FIRST_KEY_VERSION, key, null) : null,
    accepted: signer ? await acceptedOf(signer, id, signer.pub) : null,
    handovers: [],
  }
}
export function areTooMany(vaults: Iterable<Pick<Vault, 'role'>>, more = 0): boolean {
  return [...vaults].filter((one) => one.role === 'owner').length + more > MOST_VAULTS
}
export type AskedVault = Partial<VaultMeta> & { id?: string }
export async function askedVaults({ opened, vaults }: Held, asked: readonly AskedVault[]): Promise<VaultRow[]> {
  const now = [...vaults.values()].map((one) => one.vault)
  if (areTooMany(now, asked.length)) throw new Error(TOO_MANY_VAULTS)
  return await Promise.all(asked.map(({ id, ...meta }) => newVaultRow(opened, meta, id)))
}
export async function changedVaultRow({ key, row, vault }: HeldVault, given: Partial<VaultMeta>): Promise<VaultRow> {
  const meta = await sealVault(key, row.id, vaultMeta({ ...metaOf(vault), ...given }))
  return { ...row, rev: row.rev + 1, meta, pending: true }
}
