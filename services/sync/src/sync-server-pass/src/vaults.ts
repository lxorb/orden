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
import { membershipOf, vaultFor } from './access'
import { filesGone } from './files'
import { atKey, atRev, holds, must, refusing, UNSEEN, written } from './must'
import { NOT_A_PROOF, NOT_A_VAULT, STALE, TAKEN, TOO_MANY_VAULTS } from './refusals'
import { ITEM_COLUMNS, type ItemDb, itemRowOf, vaultRowOf } from './rows'
import { SEQ } from './seq'
import { tell, tellVault } from './tell'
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
    const taken = async () => {
      const held = await membershipOf(context.env, id, user.email)
      return context.json(held ? { error: STALE, current: vaultRowOf(held, user.id) } : { error: TAKEN }, 409)
    }
    const made = await written(
      context,
      [
        must(taken, 'not exists (select 1 from pass_vaults where id = ?)', id),
        must(
          refusing(context, TOO_MANY_VAULTS),
          '(select count(*) from pass_vaults where owner_id = ? and deleted_at is null) < ?',
          user.id,
          MOST_VAULTS,
        ),
      ],
      [
        db
          .prepare(
            `insert into pass_vaults (id, owner_id, rev, meta, key_version, deleted_at, seq, key_proof)
             values (?, ?, 1, ?, ?, null, ${SEQ}, ?)`,
          )
          .bind(id, user.id, meta, keyVersion, jsonOf(proof)),
        db
          .prepare(
            `insert into pass_members
               (vault_id, email, user_id, role, state, key, key_version, invited_by, seq, accepted)
             values (?, ?, ?, 'owner', 'active', ?, ?, null, ${SEQ}, ?)`,
          )
          .bind(id, user.email, user.id, key, keyVersion, jsonOf(accepted)),
      ],
    )
    if (made instanceof Response) return made
    await tell(context)
    return context.json({ rev: 1 })
  }
  const done = await written(
    context,
    [holds(context, id, 'manager'), atRev(context, id, rev)],
    [db.prepare(`update pass_vaults set rev = rev + 1, meta = ?, seq = ${SEQ} where id = ?`).bind(meta, id)],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
  return context.json({ rev: rev + 1 })
})
vaults.put('/vaults/:id/trust', async (context) => {
  const user = context.get('user')
  const id = context.req.param('id')
  const { sent } = await readBody(context)
  const proof = optionalIn(sent.proof, keyProofIn)
  const accepted = optionalIn(sent.accepted, acceptedIn)
  const keyVersion = isCount(sent.keyVersion) ? sent.keyVersion : null
  if (proof === undefined || accepted === undefined || (proof !== null && keyVersion === null)) {
    return context.json({ error: NOT_A_PROOF }, 400)
  }
  const db = context.env.DB
  const done = await written(
    context,
    [
      holds(context, id, proof === null ? 'viewer' : 'manager'),
      ...(proof === null ? [] : [atKey(context, id, keyVersion ?? 0)]),
    ],
    [
      ...(accepted === null
        ? []
        : [
            db
              .prepare(`update pass_members set accepted = ?, seq = ${SEQ} where vault_id = ? and email = ?`)
              .bind(jsonOf(accepted), id, user.email),
          ]),
      ...(proof === null
        ? []
        : [db.prepare(`update pass_vaults set key_proof = ?, seq = ${SEQ} where id = ?`).bind(jsonOf(proof), id)]),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
  return context.json({ ok: true })
})
function revsIn(value: unknown): Record<string, unknown> | null {
  return isObject(value) && Object.values(value).every(isCount) ? value : null
}
vaults.delete('/vaults/:id', async (context) => {
  const id = context.req.param('id')
  const raw = await textAtMost(context.req.raw, MOST_BODY_BYTES)
  const seen = jsonOf(revsIn(objectIn(raw)?.seen))
  if (seen === null && raw !== '') return context.json({ error: NOT_A_VAULT }, 400)
  const db = context.env.DB
  const newer = async () => {
    const { results } = await db
      .prepare(`select ${ITEM_COLUMNS} from pass_items where vault_id = ? and id in (${UNSEEN}) order by id limit ?`)
      .bind(id, id, seen, MOST_PAGE)
      .all<ItemDb>()
    return context.json({ error: STALE, current: results.map(itemRowOf) }, 409)
  }
  const done = await written(
    context,
    [holds(context, id, 'owner'), ...(seen === null ? [] : [must(newer, `not exists (${UNSEEN})`, id, seen)])],
    [
      db
        .prepare(`update pass_vaults set deleted_at = ?, meta = '', rev = rev + 1, seq = ${SEQ} where id = ?`)
        .bind(now(), id),
      ...[
        'update pass_members set key = null where vault_id = ?',
        'delete from pass_members where vault_id = ? and user_id is null',
        'delete from pass_items where vault_id = ?',
        'delete from pass_versions where vault_id = ?',
        'delete from pass_links where vault_id = ?',
      ].map((sql) => db.prepare(sql).bind(id)),
      ...filesGone(db, 'vault_id = ?1', [id]),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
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
