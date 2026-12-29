import { isPassId, type ItemRow, MOST_ITEMS, MOST_VERSIONS, type Version } from '@orden/pass/wire'
import { type Context, Hono } from 'hono'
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
import { bound } from '../../sync-server-engine/src/api'
import { rotated, vaultFor } from './access'
import { filesGone } from './files'
import { type Sealed, sealedIn } from './item-body'
import { atKey, holds, type Must, must, refusing, written } from './must'
import { NO_SUCH_ITEM, NOT_AN_ITEM, STALE, TOO_MANY_ITEMS } from './refusals'
import { ITEM_COLUMNS, type ItemDb, itemRowOf } from './rows'
import { SEQ } from './seq'
import { tellVault } from './tell'

export const items = new Hono<App>()
export async function itemOf(env: Env, vault: string, id: string): Promise<ItemRow | null> {
  const row = await env.DB.prepare(`select ${ITEM_COLUMNS} from pass_items where vault_id = ? and id = ?`)
    .bind(vault, id)
    .first<ItemDb>()
  return row && itemRowOf(row)
}
const ITEM = 'select 1 from pass_items where vault_id = ? and id = ?'
export const LIVE_ITEM = `${ITEM} and deleted_at is null`
const staleItem = (context: Context<App>, vault: string, id: string) => async () =>
  context.json({ error: STALE, current: await itemOf(context.env, vault, id) }, 409)
export const liveAt = (context: Context<App>, vault: string, id: string, rev: number): Must =>
  must(staleItem(context, vault, id), `exists (${LIVE_ITEM} and rev = ?)`, vault, id, rev)
export const roomFor = (context: Context<App>, vault: string, id: string): Must =>
  must(
    refusing(context, TOO_MANY_ITEMS),
    `exists (${LIVE_ITEM})
      or (select count(*) from pass_items where vault_id = ? and deleted_at is null) < ?`,
    vault,
    id,
    vault,
    MOST_ITEMS,
  )
export function itemWritten(db: D1Database, vault: string, id: string, sent: Sealed, at: number): D1PreparedStatement {
  return db
    .prepare(
      `insert into pass_items (vault_id, id, rev, key, body, key_version, at, deleted_at, seq)
       values (?, ?, 1, ?, ?, ?, ?, null, ${SEQ})
       on conflict(vault_id, id) do update set
         rev = pass_items.rev + 1, key = excluded.key, body = excluded.body,
         key_version = excluded.key_version, at = excluded.at, deleted_at = null, seq = excluded.seq
       returning rev`,
    )
    .bind(vault, id, sent.key, sent.body, sent.keyVersion, at)
}
export function itemGone(db: D1Database, vault: string, id: string, at: number): D1PreparedStatement[] {
  return [
    db
      .prepare(
        `update pass_items set rev = rev + 1, key = '', body = '', deleted_at = ?, seq = ${SEQ}
          where vault_id = ? and id = ?`,
      )
      .bind(at, vault, id),
    db.prepare('delete from pass_versions where vault_id = ? and id = ?').bind(vault, id),
    db.prepare('delete from pass_links where vault_id = ? and item_id = ?').bind(vault, id),
  ]
}
function keepOld(db: D1Database, vault: string, id: string) {
  return db
    .prepare(
      `insert into pass_versions (vault_id, id, rev, key, body, key_version, at)
       select vault_id, id, rev, key, body, key_version, at from pass_items
        where vault_id = ? and id = ? and deleted_at is null
       on conflict(vault_id, id, rev) do nothing`,
    )
    .bind(vault, id)
}
function holdLinks(db: D1Database, vault: string, id: string, trashed: boolean) {
  return db
    .prepare(
      `update pass_links set held_at = case when ? then coalesce(held_at, ?) else null end
        where vault_id = ? and item_id = ?`,
    )
    .bind(trashed ? 1 : 0, now(), vault, id)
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
  const done = await written(
    context,
    [
      holds(context, vault, 'editor'),
      atKey(context, vault, sent.keyVersion),
      must(
        staleItem(context, vault, id),
        'coalesce((select rev from pass_items where vault_id = ? and id = ?), 0) = ?',
        vault,
        id,
        sent.rev,
      ),
      roomFor(context, vault, id),
    ],
    [
      keepOld(db, vault, id),
      itemWritten(db, vault, id, sent, at),
      trimOld(db, vault, id),
      ...(trashed === undefined ? [] : [holdLinks(db, vault, id, trashed)]),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, vault)
  return context.json({ rev: sent.rev + 1, at })
})
items.delete('/items/:vault/:id', async (context) => {
  const vault = context.req.param('vault')
  const id = context.req.param('id')
  const rev = Number(context.req.query('rev') ?? '')
  if (!Number.isSafeInteger(rev) || rev < 1 || !isPassId(id)) {
    return context.json({ error: NOT_AN_ITEM }, 400)
  }
  const db = context.env.DB
  const at = now()
  const done = await written(
    context,
    [
      holds(context, vault, 'editor'),
      must(refusing(context, NO_SUCH_ITEM, 404), `exists (${ITEM})`, vault, id),
      liveAt(context, vault, id, rev),
    ],
    [
      ...itemGone(db, vault, id, at),
      ...filesGone('vault_id = ?1 and item_id = ?2', '?3').map((sql) => bound(context.env, sql, [vault, id, at])),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, vault)
  return context.json({ rev: rev + 1 })
})
items.get('/items/:vault/:id/versions', async (context) => {
  const vault = context.req.param('vault')
  const id = context.req.param('id')
  const held = await vaultFor(context, vault, 'viewer')
  if (held instanceof Response) return held
  const current = await itemOf(context.env, vault, id)
  if (current?.deleted !== false) return context.json({ error: NO_SUCH_ITEM }, 404)
  const { results } = await context.env.DB.prepare(
    `select rev, key, body, key_version as keyVersion, at from pass_versions
      where vault_id = ? and id = ? order by rev desc limit ?`,
  )
    .bind(vault, id, MOST_VERSIONS)
    .all<Version>()
  return context.json({ versions: results })
})
