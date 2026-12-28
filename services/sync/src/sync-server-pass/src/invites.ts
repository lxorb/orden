import { acceptedIn } from '@orden/pass/wire'
import { Hono } from 'hono'
import { type App, readBody } from '../../sync-server/src/api'
import { membershipOf } from './access'
import { membershipEnded } from './members'
import { memberIs, must, refusing, WAITING, written } from './must'
import { NO_SUCH_INVITE, NOT_A_PROOF, NOT_READY } from './refusals'
import { vaultRowOf } from './rows'
import { SEQ } from './seq'
import { tellVault } from './tell'
import { jsonOf, optionalIn } from './trust-body'

export const invites = new Hono<App>()
invites.post('/invites/:vault/accept', async (context) => {
  const user = context.get('user')
  const vault = context.req.param('vault')
  const accepted = optionalIn((await readBody(context)).sent.accepted, acceptedIn)
  if (accepted === undefined) return context.json({ error: NOT_A_PROOF }, 400)
  const done = await written(
    context,
    [
      must(
        refusing(context, NO_SUCH_INVITE, 404),
        `${memberIs(WAITING)} and exists (select 1 from pass_vaults where id = ? and deleted_at is null)`,
        vault,
        user.email,
        vault,
      ),
      must(
        refusing(context, NOT_READY),
        memberIs('key is not null and key_version = (select key_version from pass_vaults where id = vault_id)'),
        vault,
        user.email,
      ),
    ],
    [
      context.env.DB.prepare(
        `update pass_members set state = 'active', user_id = ?, seq = ${SEQ}, accepted = coalesce(?, accepted)
          where vault_id = ? and email = ?`,
      ).bind(user.id, jsonOf(accepted), vault, user.email),
    ],
  )
  if (done instanceof Response) return done
  await tellVault(context, vault)
  const after = await membershipOf(context.env, vault, user.email)
  return context.json({ vault: after && vaultRowOf(after, user.id) })
})
invites.post('/invites/:vault/decline', async (context) => {
  const { email } = context.get('user')
  const vault = context.req.param('vault')
  const done = await written(
    context,
    [must(refusing(context, NO_SUCH_INVITE, 404), memberIs(WAITING), vault, email)],
    membershipEnded(context.env.DB, vault, email),
  )
  if (done instanceof Response) return done
  await tellVault(context, vault)
  return context.json({ ok: true })
})
