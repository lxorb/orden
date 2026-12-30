import type { Context, MiddlewareHandler } from 'hono'
import { matchedRoutes } from 'hono/route'
import { type App, askHub, note, pokeSpace, whoIs } from '../../../sync-server/src/api'
import { deviceOf } from '../sync2/device'

export const UNTOLD = {
  'only reads': [
    'POST /v1/notes/said',
    'POST /v2/spaces/:space/prepare',
    'POST /v2/spaces/:space/index',
    'POST /v2/spaces/:space/search',
    'POST /v2/docs/pull',
    'POST /v2/blobs/have',
    'POST /v1/account/left',
    'POST /v1/shared/:noteId/file',
    'POST /v2/chats/search',
    'POST /v2/chats/:chat/search',
    'POST /v2/pass/people/key',
  ],
  'tells of itself, with its place in the feed': [
    'POST /v1/spaces/:spaceId/notes',
    'PUT /v1/notes/:id',
    'DELETE /v1/notes/:id',
    'POST /v1/shared/:noteId/notes',
    'POST /v1/trash/notes/:id/restore',
    'POST /v1/trash/folders/:id/restore',
    'POST /v2/spaces/:space/ops',
    'PUT /v2/files/:space/:id',
    'POST /v2/docs/push',
    'POST /v2/docs/keep',
    'POST /mcp',
  ],
  'belongs to what the hub has a word of its own for': [
    'PATCH /v1/me',
    'PATCH /v1/settings',
    'PUT /v2/me/profile',
    'PUT /v2/me/avatar',
    'DELETE /v2/me/avatar',
    'PUT /v2/spaces/:id/nick',
    'PUT /v2/ai/accounts',
    'PUT /v2/pad',
    'POST /v2/pad',
    'PUT /v2/pass/keyring',
    'PUT /v2/pass/vaults/:id',
    'PUT /v2/pass/vaults/:id/trust',
    'DELETE /v2/pass/vaults/:id',
    'PUT /v2/pass/items/:vault/:id',
    'DELETE /v2/pass/items/:vault/:id',
    'POST /v2/pass/items/:vault/:id/move',
    'POST /v2/pass/vaults/:id/invites',
    'PUT /v2/pass/vaults/:id/members/:email/key',
    'PUT /v2/pass/vaults/:id/members/:email',
    'DELETE /v2/pass/vaults/:id/members/:email',
    'PUT /v2/pass/vaults/:id/owner',
    'POST /v2/pass/invites/:vault/accept',
    'POST /v2/pass/invites/:vault/decline',
    'POST /v2/pass/vaults/:id/rotate',
    'PUT /v2/chats/spaces/:space',
    'POST /v2/chats/categories',
    'PATCH /v2/chats/categories/:category',
    'DELETE /v2/chats/categories/:category',
    'POST /v2/chats',
    'DELETE /v2/chats/:chat',
    'PATCH /v2/chats/:chat',
    'POST /v2/chats/:chat/events',
    'POST /v2/chats/:chat/read',
    'PUT /v2/chats/:chat/me',
    'PUT /v2/chats/blocks/:who',
    'DELETE /v2/chats/blocks/:who',
    'PUT /v2/chats/reminders/:id',
    'DELETE /v2/chats/reminders/:id',
    'POST /v2/online/machine/start',
    'POST /v2/online/machine/stop',
    'POST /v2/online/terms',
    'PATCH /v2/online/terms/:term',
    'DELETE /v2/online/terms/:term',
  ],
  'signs in or out, and a device that does so asks for everything': [
    'POST /v1/auth/code',
    'POST /v1/auth/verify',
    'POST /v1/auth/second',
    'POST /v1/auth/signout',
    'POST /v1/auth/signout/:session{[a-f0-9]{64}}',
    'DELETE /v1/sessions/:id',
    'DELETE /v1/sessions',
    'POST /v1/account/undo/:token',
    'POST /v1/account/delete/code',
    'POST /v1/account/delete/verify',
    'DELETE /v1/account',
    'POST /oauth/register',
    'POST /oauth/authorize',
    'POST /oauth/token',
    'DELETE /mcp',
    'POST /v1/mcp/token',
    'DELETE /v1/mcp/token',
    'DELETE /v1/mcp/clients/:id',
  ],
  'is no part of a space or of the list of them': [
    'PUT /v1/ask/key',
    'DELETE /v1/ask/key',
    'POST /v1/ask/heard',
    'PUT /v1/blobs/:hash',
    'DELETE /v1/blobs/:hash',
    'PUT /v2/blobs/:hash',
    'PUT /v1/notes/:id/paper',
    'POST /v1/notes/:id/activity',
    'POST /v2/site-icons',
    'DELETE /v2/site-icons',
    'POST /v2/time',
    'POST /v2/inbox',
    'PUT /v2/pass/files/:vault/:item/:file',
    'DELETE /v2/pass/files/:vault/:item/:file',
    'POST /v2/pass/links',
    'DELETE /v2/pass/links/:id',
    'DELETE /v2/pass/links',
    'POST /v2/chats/:chat/reports',
    'POST /v2/push/targets',
    'DELETE /v2/push/targets/:id',
    'POST /v1/feedback',
    'POST /v1/crashes',
    'POST /v1/crashes/groups/:signature/issue',
    'POST /v1/usage',
    'POST /v2/admin/sync-version',
    'POST /v2/admin/sync-rollout',
    'POST /v2/admin/sync-rollout/back',
    'POST /v2/online/admin/service',
    'POST /v2/online/admin/allow',
    'POST /v2/online/admin/machines/:id/stop',
    'POST /v2/online/admin/machines/:id/release',
    'POST /v2/online/admin/machines/:id/reboot',
    'POST /v2/online/admin/machines/:id/ssh',
    'POST /v2/online/admin/machines/:id/remove',
  ],
} as const satisfies Record<string, readonly string[]>
const untold = new Set<string>(Object.values(UNTOLD).flat())
const READS = ['GET', 'HEAD', 'OPTIONS']
export const MINE = '*'
export const NOTHING = ''
export const told: MiddlewareHandler<App> = async (context, next) => {
  await next()
  const { method } = context.req
  if (!context.env.HUB || READS.includes(method) || !context.res.ok) return
  const route = matchedRoutes(context).find((one) => one.method === method)
  if (!route || untold.has(`${method} ${route.path}`)) return
  laterOf(context).waitUntil(
    telling(context).catch((error: unknown) => note(`told ${method} ${route.path}`, error, null)),
  )
}
function laterOf(context: Context): Pick<ExecutionContext, 'waitUntil'> {
  try {
    return context.executionCtx
  } catch {
    return { waitUntil: (work) => void work }
  }
}
async function telling(context: Context<App>): Promise<void> {
  const { env, var: held } = context
  const who = 'who' in held ? held.who : null
  const from = who ? await deviceOf(context) : ''
  const space = held.changed ?? ('space' in held ? held.space.id : MINE)
  if (space === NOTHING) return
  if (space !== MINE) await pokeSpace(env, space, 0, from)
  else if (who) {
    await askHub(env, whoIs(who), 'changed', { 'x-orden-space': MINE, 'x-orden-seq': '0', 'x-orden-from': from })
  }
}
