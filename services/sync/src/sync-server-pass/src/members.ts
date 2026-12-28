import { isSignature } from '@orden/pass/shape'
import {
  handoversIn,
  isCount,
  isRole,
  isSealed,
  LONGEST_NAME,
  type Member,
  MOST_HANDOVERS,
  MOST_KEY_BYTES,
  MOST_MEMBERS,
  MOST_VAULTS,
  pinIn,
} from '@orden/pass/wire'
import { atLeast, type Role } from '@orden/pass/types'
import { type Context, Hono } from 'hono'
import {
  accountAddress,
  listIn,
  readBody,
  isEmail,
  normaliseEmail,
  NOT_AN_EMAIL,
  TRY_IN_AN_HOUR,
  within,
  type App,
} from '../../sync-server/src/api'
import { holdsSql, vaultFor } from './access'
import { atKey, changing, holds, memberIs, type Must, must, refusing, WAITING, written } from './must'
import {
  ALREADY_MEMBER,
  NO_SUCH_MEMBER,
  NOT_A_KEY,
  NOT_A_PROOF,
  NOT_A_ROLE,
  OWNER_STAYS,
  TOO_MANY_MEMBERS,
  TOO_MANY_VAULTS,
} from './refusals'
import { SEQ } from './seq'
import { tellVault } from './tell'
import { jsonOf, optionalIn } from './trust-body'

export const members = new Hono<App>()
const LONGEST_ADDRESS = 320
const HERE = "state <> 'removed'"
const THEIR_LINKS = `vault_id = ?1
  and user_id = (select user_id from pass_members where vault_id = ?1 and email = ?2)`
function invitedRole(value: string | undefined): Role | null {
  return isRole(value) && value !== 'owner' ? value : null
}
function vouchIn(value: unknown): string | null | undefined {
  if (value === undefined || value === null) return null
  return isSignature(value) ? value : undefined
}
members.get('/vaults/:id/members', async (context) => {
  const id = context.req.param('id')
  const held = await vaultFor(context, id, 'viewer')
  if (held instanceof Response) return held
  const { results } = await context.env.DB.prepare(
    `select m.email,
            case when m.state = 'active' then coalesce(u.name, '') else '' end as name,
            m.role, m.state,
            case when m.state = 'active' or ?2 then k.pub end as pub,
            case when m.state = 'active' or ?2 then k.sign_pub end as signPub,
            m.vouch
       from pass_members m
       left join users u on u.email = m.email
       left join pass_keyrings k on k.user_id = u.id
      where m.vault_id = ?1 and m.state <> 'removed'
      order by m.role = 'owner' desc, m.email`,
  )
    .bind(id, atLeast(held.role, 'manager') ? 1 : 0)
    .all<Member>()
  return context.json({
    members: results.map((one) => ({ ...one, name: one.name.slice(0, LONGEST_NAME) })),
  })
})
members.post('/vaults/:id/invites', async (context) => {
  const user = context.get('user')
  const id = context.req.param('id')
  const body = await readBody(context)
  const email = await accountAddress(context.env, normaliseEmail(body.text('email', LONGEST_ADDRESS) ?? ''))
  const role = invitedRole(body.text('role', 16))
  const key = body.nullableText('key', MOST_KEY_BYTES) ?? null
  const keyVersion = body.count('keyVersion')
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isEmail(email)) return context.json({ error: NOT_AN_EMAIL }, 400)
  if (!role) return context.json({ error: NOT_A_ROLE }, 400)
  if (key !== null && (!isSealed(key, MOST_KEY_BYTES) || !isCount(keyVersion))) {
    return context.json({ error: NOT_A_KEY }, 400)
  }
  const vouch = vouchIn(body.sent.vouch)
  const pin = optionalIn(body.sent.pin, pinIn)
  if (vouch === undefined || pin === undefined) return context.json({ error: NOT_A_PROOF }, 400)
  if (!(await within(context.env, 'pass-invites', user.id))) {
    return context.json({ error: TRY_IN_AN_HOUR }, 429)
  }
  const db = context.env.DB
  const done = await written(
    context,
    [
      holds(context, id, 'manager'),
      ...(key === null ? [] : [atKey(context, id, keyVersion ?? 0)]),
      must(refusing(context, ALREADY_MEMBER), `not ${memberIs(HERE)}`, id, email),
      must(
        refusing(context, TOO_MANY_MEMBERS),
        `(select count(*) from pass_members where vault_id = ? and ${HERE}) < ?`,
        id,
        MOST_MEMBERS,
      ),
    ],
    [
      db
        .prepare(
          `insert into pass_members
             (vault_id, email, user_id, role, state, key, key_version, invited_by, seq, vouch, pin)
           values (?1, ?2, (select id from users where email = ?2), ?3,
             case when ?4 is null and exists (select 1 from pass_keyrings k join users u on u.id = k.user_id
                                               where u.email = ?2)
                  then 'confirm' else 'pending' end,
             ?4, ?5, ?6, ${SEQ}, ?7, ?8)
           on conflict(vault_id, email) do update set
             user_id = excluded.user_id, role = excluded.role, state = excluded.state,
             key = excluded.key, key_version = max(pass_members.key_version, excluded.key_version),
             invited_by = excluded.invited_by, seq = excluded.seq,
             vouch = excluded.vouch, pin = excluded.pin, accepted = null
           returning state`,
        )
        .bind(
          id,
          email,
          role,
          key,
          key === null ? 0 : keyVersion,
          user.id,
          role === 'manager' ? vouch : null,
          jsonOf(pin),
        ),
      db.prepare(`update pass_vaults set seq = ${SEQ} where id = ?`).bind(id),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
  const [made] = done as D1Result<Pick<Member, 'state'>>[]
  return context.json({ state: made?.results[0]?.state })
})
members.put('/vaults/:id/members/:email/key', async (context) => {
  const id = context.req.param('id')
  const email = normaliseEmail(context.req.param('email'))
  const body = await readBody(context)
  const key = body.text('key', MOST_KEY_BYTES)
  const keyVersion = body.count('keyVersion')
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isSealed(key, MOST_KEY_BYTES) || !isCount(keyVersion)) {
    return context.json({ error: NOT_A_KEY }, 400)
  }
  const done = await written(
    context,
    [
      holds(context, id, 'manager'),
      atKey(context, id, keyVersion),
      must(refusing(context, NO_SUCH_MEMBER, 404), memberIs(WAITING), id, email),
    ],
    [
      context.env.DB.prepare(
        `update pass_members set key = ?, key_version = ?, state = 'pending', seq = ${SEQ}
          where vault_id = ? and email = ?`,
      ).bind(key, keyVersion, id, email),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
  return context.json({ ok: true })
})
const mayChange = (context: Context<App>, id: string, email: string): Must[] => [
  must(refusing(context, NO_SUCH_MEMBER, 404), memberIs(HERE), id, email),
  must(refusing(context, OWNER_STAYS), memberIs("role <> 'owner'"), id, email),
]
members.put('/vaults/:id/members/:email', async (context) => {
  const id = context.req.param('id')
  const email = normaliseEmail(context.req.param('email'))
  const body = await readBody(context)
  const role = invitedRole(body.text('role', 16))
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!role) return context.json({ error: NOT_A_ROLE }, 400)
  const vouch = vouchIn(body.sent.vouch)
  if (vouch === undefined) return context.json({ error: NOT_A_PROOF }, 400)
  const db = context.env.DB
  const done = await written(
    context,
    [holds(context, id, 'manager'), ...mayChange(context, id, email)],
    [
      db
        .prepare(`update pass_members set role = ?, vouch = ?, seq = ${SEQ} where vault_id = ? and email = ?`)
        .bind(role, role === 'manager' ? vouch : null, id, email),
      db
        .prepare(`delete from pass_links where ${THEIR_LINKS} and not ${holdsSql('?1', '?2', 'editor')}`)
        .bind(id, email),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
  return context.json({ ok: true })
})
export function membershipEnded(db: D1Database, vault: string, email: string): D1PreparedStatement[] {
  return [
    db.prepare(`update pass_vaults set seq = ${SEQ} where id = ?`).bind(vault),
    ...[
      `delete from pass_links where ${THEIR_LINKS}`,
      'delete from pass_members where vault_id = ?1 and email = ?2 and user_id is null',
      `update pass_members set state = 'removed', key = null,
              seq = case when state = 'active' then ${SEQ} else 0 end
        where vault_id = ?1 and email = ?2 returning user_id as ended`,
    ].map((sql) => db.prepare(sql).bind(vault, email)),
  ]
}
members.delete('/vaults/:id/members/:email', async (context) => {
  const id = context.req.param('id')
  const email = normaliseEmail(context.req.param('email'))
  const wanted = email === context.get('user').email ? 'viewer' : 'manager'
  const done = await written(
    context,
    [holds(context, id, wanted), ...mayChange(context, id, email)],
    membershipEnded(context.env.DB, id, email),
  )
  if (done instanceof Response) return done
  const ended = (done as D1Result<{ ended?: string }>[]).flatMap(({ results }) =>
    results.flatMap((one) => one.ended ?? []),
  )
  await tellVault(context, id, ended)
  return context.json({ ok: true })
})
members.put('/vaults/:id/owner', async (context) => {
  const id = context.req.param('id')
  const body = await readBody(context)
  const email = normaliseEmail(body.text('email', LONGEST_ADDRESS) ?? '')
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!isEmail(email)) return context.json({ error: NOT_AN_EMAIL }, 400)
  const handover = vouchIn(body.sent.handover)
  if (handover === undefined) return context.json({ error: NOT_A_PROOF }, 400)
  const held = await vaultFor(context, id, 'owner')
  if (held instanceof Response) return held
  const db = context.env.DB
  const heir = await db
    .prepare(
      `select m.user_id as id, k.sign_pub as signPub
         from pass_members m left join pass_keyrings k on k.user_id = m.user_id
        where m.vault_id = ? and m.email = ?`,
    )
    .bind(id, email)
    .first<{ id: string | null; signPub: string | null }>()
  const before = handoversIn(listIn(held.handovers)) ?? []
  const handovers =
    handover !== null && heir?.signPub
      ? [...before, { to: heir.signPub, sig: handover }].slice(-MOST_HANDOVERS)
      : before
  const heirId = heir?.id ?? null
  const done = await written(
    context,
    [
      holds(context, id, 'owner'),
      must(
        refusing(context, NO_SUCH_MEMBER, 404),
        memberIs("state = 'active' and role <> 'owner' and user_id = ?"),
        id,
        email,
        heirId,
      ),
      must(
        refusing(context, TOO_MANY_VAULTS),
        '(select count(*) from pass_vaults where owner_id = ? and deleted_at is null) < ?',
        heirId,
        MOST_VAULTS,
      ),
      must(
        () => changing(context),
        `(select handovers from pass_vaults where id = ?) = ?
          and (select sign_pub from pass_keyrings where user_id = ?) is ?`,
        id,
        held.handovers,
        heirId,
        heir?.signPub ?? null,
      ),
    ],
    [
      db
        .prepare(`update pass_vaults set owner_id = ?, handovers = ?, seq = ${SEQ} where id = ?`)
        .bind(heirId, JSON.stringify(handovers), id),
      db
        .prepare(
          `update pass_members set role = case email when ?2 then 'owner' else 'manager' end, seq = ${SEQ}
            where vault_id = ?1 and email in (?2, ?3)`,
        )
        .bind(id, email, context.get('user').email),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, id)
  return context.json({ ok: true })
})
