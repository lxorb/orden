import {
  acceptedIn,
  isCount,
  isPassId,
  isSealed,
  keyProofIn,
  MOST_KEY_BYTES,
  MOST_META_BYTES,
  MOST_PAGE,
  MOST_VAULTS,
} from '@orden/pass/wire'
import { Hono } from 'hono'
import { type App, isObject, MOST_BODY_BYTES, now, objectIn, readBody, textAtMost } from '../../sync-server/src/api'
import { holdsSql, membershipOf, rotated, vaultFor } from './access'
import { filesGone } from './files'
import { NOT_A_PROOF, NOT_A_VAULT, STALE, TAKEN, TOO_MANY_VAULTS } from './refusals'
import { ITEM_COLUMNS, type ItemDb, itemRowOf, vaultRowOf } from './rows'
import { bump, SEQ } from './seq'
import { membersOf, tell, tellVault } from './tell'
import { jsonOf, optionalIn } from './trust-body'

export const vaults = new Hono<App>()
vaults.put('/vaults/:id', async (context) => {
  const user = context.get('user')
  const id = context.req.param('id')
  const body = await readBody(context)
  const rev = body.count('rev')
  const meta = body.text('meta', MOST_META_BYTES)
  const key = body.nullableText('key', MOST_KEY_BYTES)
  const keyVersion = body.count('keyVersion') ?? 1
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isPassId(id) || !isCount(rev) || !isSealed(meta, MOST_META_BYTES)) {
    return context.json({ error: NOT_A_VAULT }, 400)
  }
  const proof = optionalIn(body.sent.proof, keyProofIn)
  const accepted = optionalIn(body.sent.accepted, acceptedIn)
  if (proof === undefined || accepted === undefined) {
    return context.json({ error: NOT_A_PROOF }, 400)
  }
  const db = context.env.DB
  if (rev === 0) {
    if (!isSealed(key, MOST_KEY_BYTES) || !isCount(keyVersion) || keyVersion < 1) {
      return context.json({ error: NOT_A_VAULT }, 400)
    }
    const results = await db.batch([
      bump(db),
      db
        .prepare(
          `insert into pass_vaults
             (id, owner_id, rev, meta, key_version, deleted_at, seq, key_proof)
           select ?1, ?2, 1, ?3, ?4, null, ${SEQ}, ?6
            where (select count(*) from pass_vaults where owner_id = ?2 and deleted_at is null) < ?5
           on conflict(id) do nothing`,
        )
        .bind(id, user.id, meta, keyVersion, MOST_VAULTS, jsonOf(proof)),
      db
        .prepare(
          `insert into pass_members
             (vault_id, email, user_id, role, state, key, key_version, invited_by, seq, accepted)
           select ?1, ?2, ?3, 'owner', 'active', ?4, ?5, null, ${SEQ}, ?6
            where exists (select 1 from pass_vaults where id = ?1 and owner_id = ?3 and seq = ${SEQ})`,
        )
        .bind(id, user.email, user.id, key, keyVersion, jsonOf(accepted)),
    ])
    if (!results[1]?.meta.changes) {
      const held = await membershipOf(context.env, id, user.email)
      if (held) return context.json({ error: STALE, current: vaultRowOf(held, user.id) }, 409)
      const taken = await db.prepare('select 1 as one from pass_vaults where id = ?').bind(id).first()
      return context.json({ error: taken ? TAKEN : TOO_MANY_VAULTS }, 409)
    }
    await tell(context)
    return context.json({ rev: 1 })
  }
  const held = await vaultFor(context, id, 'manager')
  if (held instanceof Response) return held
  const results = await db.batch([
    bump(db),
    db
      .prepare(
        `update pass_vaults set rev = rev + 1, meta = ?1, seq = ${SEQ}
          where id = ?2 and rev = ?3 and deleted_at is null and ${holdsSql('?2', '?4', 'manager')}`,
      )
      .bind(meta, id, rev, user.email),
  ])
  if (!results[1]?.meta.changes) {
    const after = await vaultFor(context, id, 'manager')
    if (after instanceof Response) return after
    return context.json({ error: STALE, current: vaultRowOf(after, user.id) }, 409)
  }
  await tellVault(context, id)
  return context.json({ rev: rev + 1 })
})
vaults.put('/vaults/:id/trust', async (context) => {
  const user = context.get('user')
  const id = context.req.param('id')
  const { sent } = await readBody(context)
  const proof = optionalIn(sent.proof, keyProofIn)
  const accepted = optionalIn(sent.accepted, acceptedIn)
  const keyVersion = sent.keyVersion
  if (proof === undefined || accepted === undefined || (proof !== null && !isCount(keyVersion))) {
    return context.json({ error: NOT_A_PROOF }, 400)
  }
  const held = await vaultFor(context, id, proof === null ? 'viewer' : 'manager')
  if (held instanceof Response) return held
  if (proof !== null && keyVersion !== held.key_version) return rotated(context, held)
  const db = context.env.DB
  await db.batch([
    bump(db),
    ...(accepted === null
      ? []
      : [
          db
            .prepare(
              `update pass_members set accepted = ?, seq = ${SEQ}
                where vault_id = ? and email = ? and state = 'active'`,
            )
            .bind(jsonOf(accepted), id, user.email),
        ]),
    ...(proof === null
      ? []
      : [
          db
            .prepare(
              `update pass_vaults set key_proof = ?1, seq = ${SEQ}
                where id = ?2 and key_version = ?3 and deleted_at is null
                  and ${holdsSql('?2', '?4', 'manager')}`,
            )
            .bind(jsonOf(proof), id, keyVersion, user.email),
        ]),
  ])
  await tellVault(context, id)
  return context.json({ ok: true })
})
const UNSEEN = `select id from (select id, rev from pass_items where vault_id = ?1 and deleted_at is null
                                except select key, value from json_each(?2))`
const INSIDE = 'vault_id = ?1 and exists (select 1 from pass_vaults where id = ?1 and deleted_at is not null)'
function revsIn(value: unknown): Record<string, unknown> | null {
  return isObject(value) && Object.values(value).every(isCount) ? value : null
}
vaults.delete('/vaults/:id', async (context) => {
  const user = context.get('user')
  const id = context.req.param('id')
  const raw = await textAtMost(context.req.raw, MOST_BODY_BYTES)
  const seen = jsonOf(revsIn(objectIn(raw)?.seen))
  if (seen === null && raw !== '') return context.json({ error: NOT_A_VAULT }, 400)
  const held = await vaultFor(context, id, 'owner')
  if (held instanceof Response) return held
  const told = await membersOf(context.env, id)
  const db = context.env.DB
  const results = await db.batch([
    bump(db),
    db
      .prepare(
        `update pass_vaults set deleted_at = ?3, meta = '', rev = rev + 1, seq = ${SEQ}
          where id = ?1 and ${holdsSql('?1', '?4', 'owner')} and (?2 is null or not exists (${UNSEEN}))`,
      )
      .bind(id, seen, now(), user.email),
    db.prepare(`update pass_members set key = null where ${INSIDE}`).bind(id),
    db.prepare(`delete from pass_members where ${INSIDE} and user_id is null`).bind(id),
    db.prepare(`delete from pass_items where ${INSIDE}`).bind(id),
    db.prepare(`delete from pass_versions where ${INSIDE}`).bind(id),
    db.prepare(`delete from pass_links where ${INSIDE}`).bind(id),
    ...filesGone(db, INSIDE, [id]),
  ])
  if (!results[1]?.meta.changes) {
    const after = await vaultFor(context, id, 'owner')
    if (after instanceof Response) return after
    const { results: newer } = await db
      .prepare(`select ${ITEM_COLUMNS} from pass_items where vault_id = ?1 and id in (${UNSEEN}) order by id limit ?3`)
      .bind(id, seen, MOST_PAGE)
      .all<ItemDb>()
    return context.json({ error: STALE, current: newer.map(itemRowOf) }, 409)
  }
  await tell(context, told)
  return context.json({ ok: true })
})
vaults.get('/vaults/:id/items', async (context) => {
  const id = context.req.param('id')
  const after = context.req.query('after') ?? ''
  if (after !== '' && !isPassId(after)) return context.json({ error: NOT_A_VAULT }, 400)
  const held = await vaultFor(context, id, 'viewer')
  if (held instanceof Response) return held
  const { results } = await context.env.DB.prepare(
    `select ${ITEM_COLUMNS} from pass_items
      where vault_id = ? and deleted_at is null and id > ? order by id limit ?`,
  )
    .bind(id, after, MOST_PAGE + 1)
    .all<ItemDb>()
  return context.json({
    items: results.slice(0, MOST_PAGE).map(itemRowOf),
    more: results.length > MOST_PAGE,
  })
})
