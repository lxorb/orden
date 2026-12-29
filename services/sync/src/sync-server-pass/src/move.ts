import { isPassId } from '@orden/pass/wire'
import { Hono } from 'hono'
import { type App, now, readBody } from '../../sync-server/src/api'
import { sealedIn } from './item-body'
import { itemGone, itemWritten, liveAt, roomFor } from './items'
import { atKey, holds, must, refusing, written } from './must'
import { NOT_AN_ITEM, TAKEN } from './refusals'
import { LIVE_ITEM } from './rows'
import { bump } from './seq'
import { membersOf, tell } from './tell'

export const moves = new Hono<App>()
moves.post('/items/:vault/:id/move', async (context) => {
  const vault = context.req.param('vault')
  const id = context.req.param('id')
  const body = await readBody(context)
  const to = body.text('to', 64)
  const sent = sealedIn(body)
  const staysOut = body.flag('trashed') === false
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (!sent || sent.rev < 1 || !isPassId(id) || !isPassId(to) || to === vault) {
    return context.json({ error: NOT_AN_ITEM }, 400)
  }
  const db = context.env.DB
  const at = now()
  const done = await written(
    context,
    [
      holds(context, vault, 'viewer'),
      holds(context, to, 'viewer'),
      holds(context, vault, 'editor'),
      holds(context, to, 'editor'),
      atKey(context, to, sent.keyVersion),
      liveAt(context, vault, id, sent.rev),
      must(refusing(context, TAKEN), `not exists (${LIVE_ITEM})`, to, id),
      roomFor(context, to, id),
    ],
    [
      itemWritten(db, to, id, sent, at),
      bump(db),
      db.prepare('update pass_file_parts set vault_id = ? where vault_id = ? and item_id = ?').bind(to, vault, id),
      db
        .prepare(
          `update pass_links set vault_id = ?, held_at = null
            where vault_id = ? and item_id = ? and user_id = ? and ?`,
        )
        .bind(to, vault, id, context.get('user').id, staysOut ? 1 : 0),
      ...itemGone(db, vault, id, at),
    ],
  )
  if (done instanceof Response) return done
  const [one, other] = await Promise.all([membersOf(context.env, vault), membersOf(context.env, to)])
  await tell(context, [...one, ...other])
  const [moved] = done as D1Result<{ rev: number }>[]
  return context.json({ rev: moved?.results[0]?.rev, at })
})
