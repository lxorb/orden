import { type Changes, type Invite, keyProofIn, LONGEST_NAME, MOST_PAGE, personKeyIn, pinIn } from '@orden/pass/wire'
import { Hono } from 'hono'
import { type App, objectIn } from '../../sync-server/src/api'
import { ITEM_COLUMNS, type ItemDb, itemRowOf, keyringRowOf, VAULT_SELECT, type VaultDb, vaultRowOf } from './rows'
import { seqNow } from './seq'

export const changes = new Hono<App>()
type InviteDb = Omit<Invite, 'fromKey' | 'proof' | 'pin'> & Record<'pub' | 'signPub' | 'proof' | 'pin', string | null>
function sinceIn(raw: string | undefined): number | null {
  const since = Number(raw ?? '0')
  return Number.isSafeInteger(since) && since >= 0 ? since : null
}
changes.get('/changes', async (context) => {
  const user = context.get('user')
  const since = sinceIn(context.req.query('since'))
  if (since === null) return context.json({ error: 'since must be a whole number' }, 400)
  const env = context.env
  const top = await seqNow(env.DB)
  const { results: rows } = await env.DB.prepare(
    `select ${ITEM_COLUMNS}, seq
       from pass_items
      where vault_id in (select m.vault_id from pass_members m
                           join pass_vaults v on v.id = m.vault_id
                          where m.email = ?1 and m.state = 'active' and v.deleted_at is null)
        and seq > ?2 and seq <= ?3
      order by seq limit ?4`,
  )
    .bind(user.email, since, top, MOST_PAGE + 1)
    .all<ItemDb & { seq: number }>()
  const more = rows.length > MOST_PAGE
  const page = rows.slice(0, MOST_PAGE)
  const seq = more ? (page[page.length - 1]?.seq ?? since) : top
  const [vaults, keyring, invites] = await Promise.all([
    env.DB.prepare(
      `${VAULT_SELECT}
        where m.email = ?1
          and (m.state in ('active', 'removed') and m.seq > ?2 or m.state = 'active' and v.seq > ?2
               or m.state <> 'active' and ?3)`,
    )
      .bind(user.email, since, context.req.query('closed') === '1' ? 1 : 0)
      .all<VaultDb>(),
    env.DB.prepare('select keyring, rev from pass_keyrings where user_id = ? and seq > ?')
      .bind(user.id, since)
      .first<{ keyring: string; rev: number }>(),
    env.DB.prepare(
      `select m.vault_id as vault, m.role, m.key, v.meta, coalesce(u.email, '') as "from",
              coalesce(u.name, '') as fromName, m.key_version as keyVersion, k.pub, k.sign_pub as signPub,
              v.key_proof as proof, m.pin
         from pass_members m
         join pass_vaults v on v.id = m.vault_id
         left join users u on u.id = m.invited_by
         left join pass_keyrings k on k.user_id = m.invited_by
        where m.email = ? and m.state in ('pending', 'confirm') and v.deleted_at is null
        order by m.vault_id`,
    )
      .bind(user.email)
      .all<InviteDb>(),
  ])
  const answer: Changes = {
    seq,
    more,
    keyring: keyring ? keyringRowOf(keyring) : null,
    vaults: vaults.results.map((one) => vaultRowOf(one, user.id)),
    items: page.map((one) => ({ ...itemRowOf(one), seq: undefined })),
    invites: invites.results.map(({ pub, signPub, ...one }): Invite => ({
      ...one,
      fromName: one.fromName.slice(0, LONGEST_NAME),
      fromKey: personKeyIn({ pub, signPub }),
      proof: keyProofIn(objectIn(one.proof)),
      pin: pinIn(objectIn(one.pin)),
    })),
  }
  return context.json(answer)
})
