import { atLeast } from '@orden/pass/types'
import { isPassId, MOST_ITEMS } from '@orden/pass/wire'
import { type Context, Hono } from 'hono'
import { type App, now, readBody } from '../../sync-server/src/api'
import { holdsSql, rotated, vaultFor } from './access'
import { sealedIn } from './item-body'
import { CURRENT_KEY, itemOf, LIVE, restGone } from './items'
import { NOT_AN_ITEM, NOT_YOUR_ROLE, STALE, TAKEN, TOO_MANY_ITEMS } from './refusals'
import { itemRowOf, type VaultDb } from './rows'
import { bump, SEQ } from './seq'
import { membersOf, tell } from './tell'

export const moves = new Hono<App>()
async function targetFor(context: Context<App>, vault: string, to: string): Promise<VaultDb | Response> {
  const [source, target] = await Promise.all([vaultFor(context, vault, 'viewer'), vaultFor(context, to, 'viewer')])
  if (source instanceof Response) return source
  if (target instanceof Response) return target
  const may = atLeast(source.role, 'editor') && atLeast(target.role, 'editor')
  return may ? target : context.json({ error: NOT_YOUR_ROLE }, 403)
}
moves.post('/items/:vault/:id/move', async (context) => {
  const user = context.get('user')
  const vault = context.req.param('vault')
  const id = context.req.param('id')
  const body = await readBody(context)
  const to = body.text('to', 64)
  const sent = sealedIn(body)
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!sent || sent.rev < 1 || !isPassId(id) || !isPassId(to) || to === vault) {
    return context.json({ error: NOT_AN_ITEM }, 400)
  }
  const target = await targetFor(context, vault, to)
  if (target instanceof Response) return target
  if (sent.keyVersion !== target.key_version) return rotated(context, target)
  const db = context.env.DB
  const at = now()
  const results = await db.batch([
    bump(db),
    db
      .prepare(
        `insert into pass_items (vault_id, id, rev, key, body, key_version, at, deleted_at, seq)
         select ?1, ?2, 1, ?3, ?4, ?5, ?6, null, ${SEQ}
          where exists (select 1 from pass_items where vault_id = ?7 and id = ?2 and rev = ?8
                          and deleted_at is null)
            and ${CURRENT_KEY} = ?5 and ${LIVE} < ?9
            and ${holdsSql('?1', '?10', 'editor')} and ${holdsSql('?7', '?10', 'editor')}
         on conflict(vault_id, id) do update set
           rev = pass_items.rev + 1, key = excluded.key, body = excluded.body,
           key_version = excluded.key_version, at = excluded.at, deleted_at = null,
           seq = excluded.seq
          where pass_items.deleted_at is not null`,
      )
      .bind(to, id, sent.key, sent.body, sent.keyVersion, at, vault, sent.rev, MOST_ITEMS, user.email),
    bump(db),
    db
      .prepare(
        `update pass_items set rev = rev + 1, key = '', body = '', deleted_at = ?4, seq = ${SEQ}
          where vault_id = ?1 and id = ?2 and rev = ?3 and deleted_at is null
            and exists (select 1 from pass_items where vault_id = ?5 and id = ?2
                          and deleted_at is null and seq = ${SEQ} - 1)`,
      )
      .bind(vault, id, sent.rev, at, to),
    ...restGone(db, vault, id),
    db
      .prepare(
        `update pass_file_parts set vault_id = ?1 where vault_id = ?2 and item_id = ?3
            and exists (select 1 from pass_items where vault_id = ?2 and id = ?3
                          and deleted_at is not null)
            and exists (select 1 from pass_items where vault_id = ?1 and id = ?3
                          and deleted_at is null)`,
      )
      .bind(to, vault, id),
  ])
  if (!results[3]?.meta.changes) {
    const after = await targetFor(context, vault, to)
    if (after instanceof Response) return after
    const current = await itemOf(context.env, vault, id)
    if (current?.deleted_at !== null || current.rev !== sent.rev) {
      return context.json({ error: STALE, current: current && itemRowOf(current) }, 409)
    }
    const there = await itemOf(context.env, to, id)
    if (there?.deleted_at === null) return context.json({ error: TAKEN }, 409)
    if (sent.keyVersion !== after.key_version) return rotated(context, after)
    return context.json({ error: TOO_MANY_ITEMS }, 409)
  }
  const [one, other] = await Promise.all([membersOf(context.env, vault), membersOf(context.env, to)])
  await tell(context, [...one, ...other])
  const moved = await itemOf(context.env, to, id)
  return context.json({ rev: moved?.rev ?? 1, at })
})
