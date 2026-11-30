import type { Context } from 'hono'
import { NO_SUCH_SPACE, now, readBody, type Env, type Variables } from '../../../sync-server/src/api'
import { ONLY_THOSE_WHO_MANAGE, reachedSpace } from '../../../sync-server-engine/src/api'
import { closeChats } from './ask'
import { toldOfCategories } from './categories'

interface App {
  Bindings: Env
  Variables: Variables
}
export async function turnChats(context: Context<App>): Promise<Response> {
  const env = context.env
  const body = await readBody(context)
  const on = body.flag('on')
  if (body.problem) return context.json({ error: body.problem }, 400)
  if (on === undefined) return context.json({ error: 'send on: true or false' }, 400)
  const space = await reachedSpace(env, context.get('who'), context.req.param('space') ?? '')
  if (!space) return context.json({ error: NO_SUCH_SPACE }, 404)
  if (!space.manages) return context.json({ error: ONLY_THOSE_WHO_MANAGE }, 403)
  const changed = await env.DB.prepare('update spaces set chats = ?, updated_at = ? where id = ? and chats <> ?')
    .bind(on ? 1 : 0, now(), space.id, on ? 1 : 0)
    .run()
  if (!changed.meta.changes) return context.json({ chats: on })
  if (!on) {
    const { results } = await env.DB.prepare('select chat_id, who from chat_sockets where space_id = ?')
      .bind(space.id)
      .all<{ chat_id: string; who: string }>()
    await closeChats(env, results)
  }
  await toldOfCategories(env, space.id)
  return context.json({ chats: on })
}
