import {
  isCount,
  isPassId,
  isSealed,
  keyProofIn,
  MOST_ITEM_BYTES,
  MOST_ITEMS,
  MOST_KEY_BYTES,
  MOST_MEMBERS,
  MOST_META_BYTES,
} from '@orden/pass/wire'
import { Hono } from 'hono'
import {
  type App,
  chunks,
  isEmail,
  isObject,
  normaliseEmail,
  NOT_AN_OBJECT,
  objectBody,
} from '../../sync-server/src/api'
import { holdsSql, vaultFor } from './access'
import { type Ended, endedIn, membershipEnded } from './members'
import { KEEPS_ITS_OWNER, NOT_A_KEY, NOT_EVERYONE, STALE } from './refusals'
import { vaultRowOf } from './rows'
import { bump, SEQ } from './seq'
import { tellVault } from './tell'
import { jsonOf, optionalIn } from './trust-body'

export const rotations = new Hono<App>()
const AT_ONCE = 1000
const mine = (keyVersion: string) =>
  `exists (select 1 from pass_vaults where id = ?1 and seq = ${SEQ} and key_version = ${keyVersion})`
const MINE = mine('?2')
interface Resealed {
  key: string
  body: string
  rev: number
}
function entriesIn<T>(
  value: unknown,
  most: number,
  name: (key: string) => string | null,
  each: (one: unknown) => T | null,
): Map<string, T> | null {
  if (!isObject(value)) return null
  const entries = Object.entries(value)
  if (entries.length > most) return null
  const kept = new Map<string, T>()
  for (const [raw, one] of entries) {
    const named = name(raw)
    const read = each(one)
    if (named === null || kept.has(named) || read === null) return null
    kept.set(named, read)
  }
  return kept
}
function keyIn(value: unknown): string | null {
  return isSealed(value, MOST_KEY_BYTES) ? value : null
}
function resealedIn(value: unknown): Resealed | null {
  if (!isObject(value)) return null
  const { key, body, rev } = value
  if (!isSealed(key, MOST_KEY_BYTES) || !isSealed(body, MOST_ITEM_BYTES) || !isCount(rev)) {
    return null
  }
  return rev < 1 ? null : { key, body, rev }
}
function emailIn(raw: string): string | null {
  const email = normaliseEmail(raw)
  return isEmail(email) ? email : null
}
rotations.post('/vaults/:id/rotate/:gone?', async (context) => {
  const user = context.get('user')
  const id = context.req.param('id')
  const sent = await objectBody(context)
  if (!sent) return context.json({ error: NOT_AN_OBJECT }, 400)
  const { rev, keyVersion, meta } = sent
  const people = entriesIn(sent.members, MOST_MEMBERS, emailIn, keyIn)
  const sealed = entriesIn(sent.items, MOST_ITEMS, (raw) => (isPassId(raw) ? raw : null), resealedIn)
  const proof = optionalIn(sent.proof, keyProofIn)
  const named = context.req.param('gone')
  const gone = named === undefined ? null : (emailIn(named) ?? undefined)
  if (
    !isCount(rev) ||
    rev < 1 ||
    !isCount(keyVersion) ||
    !isSealed(meta, MOST_META_BYTES) ||
    people === null ||
    sealed === null ||
    proof === undefined ||
    gone === undefined ||
    (gone !== null && people.has(gone))
  )
    return context.json({ error: NOT_A_KEY }, 400)
  const held = await vaultFor(context, id, 'manager')
  if (held instanceof Response) return held
  if (held.rev !== rev || held.key_version + 1 !== keyVersion) {
    return context.json({ error: STALE, current: vaultRowOf(held, user.id) }, 409)
  }
  const db = context.env.DB
  const [owner, { results: live }] = await Promise.all([
    db
      .prepare(`select email from pass_members where vault_id = ? and role = 'owner'`)
      .bind(id)
      .first<{ email: string }>(),
    db
      .prepare('select id, rev from pass_items where vault_id = ? and deleted_at is null')
      .bind(id)
      .all<{ id: string; rev: number }>(),
  ])
  if (!people.has(user.email) || (owner && !people.has(owner.email))) {
    return context.json({ error: KEEPS_ITS_OWNER }, 409)
  }
  if (sealed.size !== live.length || !live.every((one) => sealed.get(one.id)?.rev === one.rev))
    return context.json({ error: NOT_EVERYONE }, 409)
  const peopleJson = JSON.stringify(Object.fromEntries(people))
  const revs = JSON.stringify(Object.fromEntries(live.map((one) => [one.id, one.rev])))
  const pieces = chunks(
    [...sealed.entries()].sort(([a], [b]) => (a < b ? -1 : 1)),
    AT_ONCE,
  )
  const results = await db.batch<Ended>([
    bump(db),
    db
      .prepare(
        `update pass_vaults set rev = rev + 1, meta = ?4, key_version = ?2, seq = ${SEQ},
                key_proof = ?7
          where id = ?1 and rev = ?3 and key_version = ?2 - 1 and deleted_at is null
            and (select count(*) from pass_items where vault_id = ?1 and deleted_at is null) = ?5
            and (select count(*) from pass_items i join json_each(?6) j on j.key = i.id
                  where i.vault_id = ?1 and i.deleted_at is null and i.rev = j.value) = ?5
            and ${holdsSql('?1', '?8', 'manager')}
            and ?8 in (select key from json_each(?9))`,
      )
      .bind(id, keyVersion, rev, meta, live.length, revs, jsonOf(proof), user.email, peopleJson),
    ...(gone === null ? [] : membershipEnded(db, id, gone, mine('?3'), keyVersion)),
    db
      .prepare(
        `update pass_members set key = j.value, key_version = ?2, seq = ${SEQ},
                state = case when pass_members.state = 'active' then 'active' else 'pending' end
           from json_each(?3) j
          where pass_members.vault_id = ?1 and pass_members.email = j.key
            and pass_members.state <> 'removed' and ${MINE}`,
      )
      .bind(id, keyVersion, peopleJson),
    db
      .prepare(
        `update pass_members set key = null, seq = ${SEQ},
                state = case when exists (select 1 from pass_keyrings k
                                           where k.user_id = pass_members.user_id)
                             then 'confirm' else 'pending' end
          where vault_id = ?1 and state in ('active', 'pending', 'confirm') and role <> 'owner'
            and email not in (select key from json_each(?3)) and ${MINE}`,
      )
      .bind(id, keyVersion, peopleJson),
    db.prepare(`delete from pass_versions where vault_id = ?1 and ${MINE}`).bind(id, keyVersion),
    ...pieces.map((piece, at) =>
      db
        .prepare(
          `update pass_items set key = json_extract(j.value, '$.key'),
                  body = json_extract(j.value, '$.body'), rev = pass_items.rev + 1,
                  key_version = ?2, seq = ${SEQ} + ?4 + j.n
             from (select key, value, row_number() over (order by key) as n
                     from json_each(?3)) j
            where pass_items.vault_id = ?1 and pass_items.id = j.key
              and pass_items.deleted_at is null and ${MINE}`,
        )
        .bind(id, keyVersion, JSON.stringify(Object.fromEntries(piece)), at * AT_ONCE),
    ),
    db
      .prepare(
        `update pass_seq set seq = seq + ?3
          where id = 1 and exists (select 1 from pass_vaults
                                    where id = ?1 and seq = pass_seq.seq and key_version = ?2)`,
      )
      .bind(id, keyVersion, live.length),
  ])
  if (!results[1]?.meta.changes) {
    const after = await vaultFor(context, id, 'manager')
    if (after instanceof Response) return after
    if (after.rev !== rev || after.key_version + 1 !== keyVersion) {
      return context.json({ error: STALE, current: vaultRowOf(after, user.id) }, 409)
    }
    return context.json({ error: NOT_EVERYONE }, 409)
  }
  await tellVault(context, id, endedIn(results))
  return context.json({ rev: rev + 1, keyVersion })
})
