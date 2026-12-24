import { newKey } from '@orden/pass/crypto'
import { vaultMetaIn } from '@orden/pass/envelope'
import { type Opened, ownKey, sealVault, wrapVaultKey } from '@orden/pass/keys'
import { acceptedOf, keyProofOf } from '@orden/pass/trust'
import type { VaultMeta } from '@orden/pass/types'
import type { VaultRow } from './local'
import { metaOf, newId, type Held, type HeldVault } from './rows'

const FIRST_KEY_VERSION = 1
function vaultMeta(given: Partial<VaultMeta>): VaultMeta {
  const meta = vaultMetaIn({ ...given, v: 1 })
  if (!meta) throw new Error('pass: unreadable vault')
  return meta
}
export async function newVaultRow(opened: Opened, given: Partial<VaultMeta>, id = newId()): Promise<VaultRow> {
  const { signer } = opened
  const { pub } = ownKey(opened)
  const key = newKey()
  return {
    id,
    rev: 1,
    meta: await sealVault(key, id, vaultMeta({ ...given, people: {} })),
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
export async function changedVaultRow({ key, row, vault }: HeldVault, given: Partial<VaultMeta>): Promise<VaultRow> {
  const meta = await sealVault(key, row.id, vaultMeta({ ...metaOf(vault), ...given }))
  return { ...row, rev: row.rev + 1, meta, pending: true }
}
export function ownVaultRow(held: Held): Promise<VaultRow> {
  const taken = [...held.vaults.values()].some((one) => one.vault.name === 'Personal')
  return newVaultRow(held.opened, { name: taken ? 'Private' : 'Personal', color: 'purple', icon: 'home' })
}
