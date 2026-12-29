import type { Role } from '@orden/pass/types'
import type { ItemRow, KeyringRow, VaultRow } from '@orden/pass/wire'
import { acceptedIn, handoversIn, keyProofIn } from '@orden/pass/wire'
import { keyringIn } from '@orden/pass/keyring'
import { listIn, objectIn } from '../../sync-server/src/api'

export type ItemDb = Omit<ItemRow, 'deleted'> & { deleted: number }
export interface VaultDb {
  id: string
  rev: number
  meta: string
  key_version: number
  deleted_at: number | null
  owner_id: string
  role: Role
  state: 'pending' | 'confirm' | 'active' | 'removed'
  key: string | null
  members: number
  key_proof: string | null
  handovers: string
  accepted: string | null
  renew: number
}
export const ITEM_COLUMNS =
  'vault_id as vault, id, rev, key, body, key_version as keyVersion, at, deleted_at is not null as deleted'
export const ITEM = 'select 1 from pass_items where vault_id = ? and id = ?'
export const LIVE_ITEM = `${ITEM} and deleted_at is null`
export const VAULT_SELECT = `select v.id, v.rev, v.meta, v.key_version, v.deleted_at, v.owner_id,
       m.role, m.state, m.key, v.key_proof, v.handovers, m.accepted,
       (select count(*) from pass_members o where o.vault_id = v.id and o.state <> 'removed')
         as members,
       exists (select 1 from pass_members o
                where o.vault_id = v.id and o.key is null and o.key_version >= v.key_version) as renew
  from pass_members m join pass_vaults v on v.id = m.vault_id`
export const FILE_OBJECT = `'pass/files/' || item_id || '/' || file_id || '/' || part`
export function itemRowOf(row: ItemDb): ItemRow {
  return { ...row, deleted: row.deleted === 1 }
}
export function vaultRowOf(row: VaultDb, user: string): VaultRow {
  const gone = row.deleted_at !== null || row.state !== 'active'
  return {
    id: row.id,
    rev: row.rev,
    meta: gone ? '' : row.meta,
    key: gone ? null : row.key,
    keyVersion: row.key_version,
    role: row.role,
    owner: row.owner_id === user,
    members: gone ? 0 : row.members,
    deleted: gone,
    proof: gone ? null : keyProofIn(objectIn(row.key_proof)),
    handovers: gone ? [] : (handoversIn(listIn(row.handovers)) ?? []),
    accepted: gone ? null : acceptedIn(objectIn(row.accepted)),
    ...(!gone && row.renew ? { renew: true } : {}),
  }
}
export function keyringRowOf(row: { keyring: string; rev: number }): KeyringRow | null {
  const keyring = keyringIn(objectIn(row.keyring))
  return keyring === null ? null : { keyring, rev: row.rev }
}
