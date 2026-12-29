import { filesGone } from './files'
import { SEQ } from './seq'

const OWNED = 'select id from pass_vaults where owner_id = ?1'
type Step = readonly [table: string, sql: string]
export function vaultsGone(vaults: string, at: string): Step[] {
  const theirs = `vault_id in (${vaults})`
  return [
    ...filesGone(theirs, at).map((sql) => ['pass_file_parts', sql] as const),
    ['pass_links', `delete from pass_links where ${theirs}`],
    ['pass_versions', `delete from pass_versions where ${theirs}`],
    ['pass_items', `delete from pass_items where ${theirs}`],
    ['pass_members', `delete from pass_members where ${theirs} and user_id is null`],
    ['pass_members', `update pass_members set key = null where ${theirs}`],
    [
      'pass_vaults',
      `update pass_vaults set meta = '', rev = rev + 1, deleted_at = ${at}, seq = ${SEQ} where id in (${vaults})`,
    ],
  ]
}
export const PASS_ERASED: readonly Step[] = [
  ['pass_seq', 'update pass_seq set seq = seq + 1 where id = 1'],
  ...vaultsGone(OWNED, '?3'),
  [
    'pass_file_parts',
    `update pass_file_parts set user_id = coalesce(
       (select owner_id from pass_vaults where id = pass_file_parts.vault_id), '')
      where user_id = ?1`,
  ],
  ['pass_links', 'delete from pass_links where user_id = ?1'],
  [
    'pass_vaults',
    `update pass_vaults set seq = ${SEQ}
      where id in (select vault_id from pass_members where email = ?2 or user_id = ?1)`,
  ],
  ['pass_vaults', `update pass_vaults set owner_id = '' where owner_id = ?1`],
  ['pass_members', 'update pass_members set invited_by = null where invited_by = ?1'],
  [
    'pass_members',
    `update pass_members
        set state = 'removed', key = null, user_id = null, invited_by = null,
            email = 'erased-' || lower(hex(randomblob(12))), seq = ${SEQ}
      where (email = ?2 or user_id = ?1) and state = 'active'
        and vault_id in (select id from pass_vaults where deleted_at is null)`,
  ],
  ['pass_members', 'delete from pass_members where email = ?2 or user_id = ?1'],
  [
    'pass_vaults',
    `delete from pass_vaults where deleted_at is not null
        and not exists (select 1 from pass_members where vault_id = pass_vaults.id)`,
  ],
  ['pass_keyrings', 'delete from pass_keyrings where user_id = ?1'],
]
