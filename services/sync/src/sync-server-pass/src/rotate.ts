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
import { atRev, holds, must, refusing, UNSEEN, written } from './must'
import { KEEPS_ITS_OWNER, NOT_A_KEY, NOT_EVERYONE } from './refusals'
import { SEQ } from './seq'
import { tellVault } from './tell'
import { jsonOf, optionalIn } from './trust-body'

export const rotations = new Hono<App>()
const AT_ONCE = 1000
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
rotations.post('/vaults/:id/rotate', async (context) => {
  const id = context.req.param('id')
  const sent = await objectBody(context)
  if (!sent) return context.json({ error: NOT_AN_OBJECT }, 400)
  const { rev, keyVersion, meta } = sent
  const people = entriesIn(sent.members, MOST_MEMBERS, emailIn, keyIn)
  const sealed = entriesIn(sent.items, MOST_ITEMS, (raw) => (isPassId(raw) ? raw : null), resealedIn)
  const proof = optionalIn(sent.proof, keyProofIn)
  if (
    !isCount(rev) ||
    rev < 1 ||
    !isCount(keyVersion) ||
    !isSealed(meta, MOST_META_BYTES) ||
    people === null ||
    sealed === null ||
    proof === undefined
  )
    return context.json({ error: NOT_A_KEY }, 400)
  const db = context.env.DB
  const peopleJson = JSON.stringify(Object.fromEntries(people))
  const items = [...sealed.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
  const revs = JSON.stringify(Object.fromEntries(items.map(([item, one]) => [item, one.rev])))
  const done = await written(
    context,
    [
      holds(context, id, 'manager'),
      atRev(context, id, rev, keyVersion - 1),
      must(
        refusing(context, KEEPS_ITS_OWNER),
        `not exists (select 1 from pass_members where vault_id = ? and (role = 'owner' or email = ?)
                        and email not in (select key from json_each(?)))`,
        id,
        context.get('user').email,
        peopleJson,
      ),
      must(
        refusing(context, NOT_EVERYONE),
        `not exists (${UNSEEN})
          and (select count(*) from pass_items where vault_id = ? and deleted_at is null) = ?`,
        id,
        revs,
        id,
        items.length,
      ),
    ],
    [
      db
        .prepare(
          `update pass_vaults set rev = rev + 1, meta = ?, key_version = ?, seq = ${SEQ}, key_proof = ?
            where id = ?`,
        )
        .bind(meta, keyVersion, jsonOf(proof), id),
      db
        .prepare(
          `update pass_members set key = j.value, key_version = ?2, seq = ${SEQ},
                  state = case when pass_members.state = 'active' then 'active' else 'pending' end
             from json_each(?3) j
            where pass_members.vault_id = ?1 and pass_members.email = j.key
              and pass_members.state <> 'removed'`,
        )
        .bind(id, keyVersion, peopleJson),
      db
        .prepare(
          `update pass_members set key = null, seq = ${SEQ},
                  state = case when exists (select 1 from pass_keyrings k
                                             where k.user_id = pass_members.user_id)
                               then 'confirm' else 'pending' end
            where vault_id = ? and state <> 'removed' and email not in (select key from json_each(?))`,
        )
        .bind(id, peopleJson),
      db.prepare('delete from pass_versions where vault_id = ?').bind(id),
      ...chunks(items, AT_ONCE).map((piece, at) =>
        db
          .prepare(
            `update pass_items set key = json_extract(j.value, '$.key'),
                    body = json_extract(j.value, '$.body'), rev = pass_items.rev + 1,
                    key_version = ?2, seq = ${SEQ} + ?4 + j.n
               from (select key, value, row_number() over (order by key) as n
                       from json_each(?3)) j
              where pass_items.vault_id = ?1 and pass_items.id = j.key`,
          )
          .bind(id, keyVersion, JSON.stringify(Object.fromEntries(piece)), at * AT_ONCE),
      ),
      db.prepare('update pass_seq set seq = seq + ? where id = 1').bind(items.length),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
  return context.json({ rev: rev + 1, keyVersion })
})
