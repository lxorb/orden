import { isPassId, MOST_ITEMS, MOST_VERSIONS } from '@orden/pass/wire'
import { Hono } from 'hono'
import {
  type App,
  type Env,
  fits,
  now,
  OUT_OF_SPACE,
  readBody,
  TOO_MANY_CHANGES,
  within,
} from '../../sync-server/src/api'
import { holdsSql, rotated, vaultFor } from './access'
import { filesGone } from './files'
import { type Sealed, sealedIn } from './item-body'
import { NO_SUCH_ITEM, NOT_AN_ITEM, STALE, TOO_MANY_ITEMS } from './refusals'
import { ITEM_COLUMNS, type ItemDb, itemRowOf, versionOf, type VersionDb } from './rows'
import { bump, SEQ } from './seq'
import { tellVault } from './tell'

export const items = new Hono<App>()
export const CURRENT_KEY = '(select key_version from pass_vaults where id = ?1 and deleted_at is null)'
export const LIVE = '(select count(*) from pass_items where vault_id = ?1 and deleted_at is null)'
const GONE = 'exists (select 1 from pass_items where vault_id = ?1 and id = ?2 and deleted_at is not null)'
export function restGone(db: D1Database, vault: string, id: string): D1PreparedStatement[] {
  return [
    db.prepare(`delete from pass_versions where vault_id = ?1 and id = ?2 and ${GONE}`).bind(vault, id),
    db.prepare(`delete from pass_links where vault_id = ?1 and item_id = ?2 and ${GONE}`).bind(vault, id),
  ]
}
export async function itemOf(env: Env, vault: string, id: string): Promise<ItemDb | null> {
  return await env.DB.prepare(`select ${ITEM_COLUMNS} from pass_items where vault_id = ? and id = ?`)
    .bind(vault, id)
    .first<ItemDb>()
}
function writeOf(db: D1Database, vault: string, id: string, sent: Sealed, at: number, email: string) {
  if (sent.rev === 0) {
    return db
      .prepare(
        `insert into pass_items (vault_id, id, rev, key, body, key_version, at, deleted_at, seq)
         select ?1, ?2, 1, ?3, ?4, ?5, ?6, null, ${SEQ}
          where ${CURRENT_KEY} = ?5 and ${LIVE} < ?7 and ${holdsSql('?1', '?8', 'editor')}
         on conflict(vault_id, id) do nothing`,
      )
      .bind(vault, id, sent.key, sent.body, sent.keyVersion, at, MOST_ITEMS, email)
  }
  return db
    .prepare(
      `update pass_items set rev = rev + 1, key = ?4, body = ?5, key_version = ?6, at = ?7,
              deleted_at = null, seq = ${SEQ}
        where vault_id = ?1 and id = ?2 and rev = ?3 and ${CURRENT_KEY} = ?6
          and (deleted_at is null or ${LIVE} < ?8) and ${holdsSql('?1', '?9', 'editor')}`,
    )
    .bind(vault, id, sent.rev, sent.key, sent.body, sent.keyVersion, at, MOST_ITEMS, email)
}
function keepOld(db: D1Database, vault: string, id: string, sent: Sealed) {
  return db
    .prepare(
      `insert into pass_versions (vault_id, id, rev, key, body, key_version, at)
       select vault_id, id, rev, key, body, key_version, at from pass_items
        where vault_id = ?1 and id = ?2 and rev = ?3 and deleted_at is null
          and ${CURRENT_KEY} = ?4
       on conflict(vault_id, id, rev) do nothing`,
    )
    .bind(vault, id, sent.rev, sent.keyVersion)
}
function holdLinks(db: D1Database, vault: string, id: string, sent: Sealed, trashed: boolean) {
  return db
    .prepare(
      `update pass_links set held_at = case when ?5 then coalesce(held_at, ?6) else null end
        where vault_id = ?1 and item_id = ?2
          and exists (select 1 from pass_items where vault_id = ?1 and id = ?2 and rev = ?3
                                                 and body = ?4 and deleted_at is null)`,
    )
    .bind(vault, id, sent.rev + 1, sent.body, trashed ? 1 : 0, now())
}
function trimOld(db: D1Database, vault: string, id: string) {
  return db
    .prepare(
      `delete from pass_versions where vault_id = ?1 and id = ?2
          and rev not in (select rev from pass_versions where vault_id = ?1 and id = ?2
                           order by rev desc limit ?3)`,
    )
    .bind(vault, id, MOST_VERSIONS)
}
items.put('/items/:vault/:id', async (context) => {
  const user = context.get('user')
  const vault = context.req.param('vault')
  const id = context.req.param('id')
  const body = await readBody(context)
  const sent = sealedIn(body)
  const trashed = body.flag('trashed')
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!sent || !isPassId(vault) || !isPassId(id)) return context.json({ error: NOT_AN_ITEM }, 400)
  const held = await vaultFor(context, vault, 'editor')
  if (held instanceof Response) return held
  if (sent.keyVersion !== held.key_version) return rotated(context, held)
  if (!(await within(context.env, 'pass-items', user.id))) {
    return context.json({ error: TOO_MANY_CHANGES }, 429)
  }
  if (!(await fits(context.env, held.owner_id, sent.body.length + sent.key.length))) {
    return context.json({ error: OUT_OF_SPACE }, 507)
  }
  const db = context.env.DB
  const at = now()
  const write = writeOf(db, vault, id, sent, at, user.email)
  const holding = trashed === undefined ? [] : [holdLinks(db, vault, id, sent, trashed)]
  const results = await db.batch(
    sent.rev === 0
      ? [bump(db), write, ...holding]
      : [bump(db), keepOld(db, vault, id, sent), write, trimOld(db, vault, id), ...holding],
  )
  if (!results[sent.rev === 0 ? 1 : 2]?.meta.changes) {
    const current = await itemOf(context.env, vault, id)
    const after = await vaultFor(context, vault, 'editor')
    if (after instanceof Response) return after
    if (sent.keyVersion !== after.key_version) return rotated(context, after)
    if ((current?.rev ?? 0) === sent.rev) return context.json({ error: TOO_MANY_ITEMS }, 409)
    return context.json({ error: STALE, current: current && itemRowOf(current) }, 409)
  }
  await tellVault(context, vault)
  return context.json({ rev: sent.rev + 1, at })
})
items.delete('/items/:vault/:id', async (context) => {
  const user = context.get('user')
  const vault = context.req.param('vault')
  const id = context.req.param('id')
  const rev = Number(context.req.query('rev') ?? '')
  if (!Number.isSafeInteger(rev) || rev < 1 || !isPassId(id)) {
    return context.json({ error: NOT_AN_ITEM }, 400)
  }
  const held = await vaultFor(context, vault, 'editor')
  if (held instanceof Response) return held
  const db = context.env.DB
  const results = await db.batch([
    bump(db),
    db
      .prepare(
        `update pass_items set rev = rev + 1, key = '', body = '', deleted_at = ?4, seq = ${SEQ}
          where vault_id = ?1 and id = ?2 and rev = ?3 and deleted_at is null
            and ${holdsSql('?1', '?5', 'editor')}`,
      )
      .bind(vault, id, rev, now(), user.email),
    ...restGone(db, vault, id),
    ...filesGone(db, `vault_id = ?1 and item_id = ?2 and ${GONE}`, [vault, id]),
  ])
  if (!results[1]?.meta.changes) {
    const after = await vaultFor(context, vault, 'editor')
    if (after instanceof Response) return after
    const current = await itemOf(context.env, vault, id)
    if (!current) return context.json({ error: NO_SUCH_ITEM }, 404)
    return context.json({ error: STALE, current: itemRowOf(current) }, 409)
  }
  await tellVault(context, vault)
  return context.json({ rev: rev + 1 })
})
items.get('/items/:vault/:id/versions', async (context) => {
  const vault = context.req.param('vault')
  const id = context.req.param('id')
  const held = await vaultFor(context, vault, 'viewer')
  if (held instanceof Response) return held
  const current = await itemOf(context.env, vault, id)
  if (current?.deleted_at !== null) return context.json({ error: NO_SUCH_ITEM }, 404)
  const { results } = await context.env.DB.prepare(
    `select rev, key, body, key_version, at from pass_versions
      where vault_id = ? and id = ? order by rev desc limit ?`,
  )
    .bind(vault, id, MOST_VERSIONS)
    .all<VersionDb>()
  return context.json({ versions: results.map(versionOf) })
})
