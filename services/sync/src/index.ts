import './wiring'
import { type Context, Hono, type MiddlewareHandler } from 'hono'
import {
  SIGN_IN,
  SIGN_IN_TO_DO_THAT,
  readBody,
  hostnameOf,
  spaceForHost,
  blogRootOf,
  isAppHost,
  isOwnOrigin,
  isSiteHost,
  passHost,
  siteOrigin,
  serveApp,
  servePass,
  switchChannel,
  cleanPersonName,
  NAME_LIMIT,
  failed,
  programMayReach,
  push,
  sendDue,
  sweepVersions,
  expireGuests,
  guestMayReach,
  presentGuest,
  renameGuest,
  settings,
  protectedRoutes,
  usage,
  themes,
  QUOTA,
  usedBytes,
  steadyEnv,
  SAID,
  type Env,
  type Variables,
  type Whoever,
} from './sync-server/src/api'
import {
  people,
  ownProfile,
  presentOwnProfile,
  fillFronts,
  sweepLeftovers,
  finishErasing,
  sweepAnswers,
  notes,
  activity,
  rooms,
  devices,
  hubDoor,
  v2Docs,
  v2Spaces,
  sweepMisnamed,
  v2Blobs,
  v2Files,
  sweepTreeOps,
  spaces,
  join,
  expireRequests,
  sharedBelow,
  sharedWithMe,
  time,
  inbox,
  pad,
  purgeExpired,
  trash,
} from './sync-server-engine/src/api'
import {
  account,
  addressUndo,
  accountById,
  auth,
  forgetHalfDone,
  left,
  presentUser,
  requireWhoever,
  resealBorrowed,
  second,
  sessions,
  sweepLeaving,
} from './sync-server-accounts/src/api'
import { cors } from 'hono/cors'
import {
  ask,
  bearer,
  mcp,
  mcpAdmin,
  aiVault,
  onlineAdmin,
  sweepAudit,
  machineBundle,
  onlineDoor,
  isMachineHost,
  machineDomain,
  online,
  syncAdmin,
} from './sync-server-machines/src/api'
import { blobs, publicBlobs, siteIcons } from './sync-server-blobs/src/api'
import { servePublished } from './sync-server-blog/src/api'
import { crashes, feedback, openWaitingIssues, sweepCrashes } from './sync-server-feedback/src/api'
import {
  chatDoor,
  chats,
  mailReports,
  sweepReports,
  sweepChats,
  sendChatReminders,
  oauth,
  oauthMetadata,
  expireClients,
} from './sync-server-chats/src/api'
import { openLink, pass, sweepPassLinks, servePassLink } from './sync-server-pass/src/api'
const app = new Hono<{ Bindings: Env; Variables: Variables }>()
app.onError(failed)
const ACCOUNT_ONLY = /^\/(?:v1|v2|oauth|\.well-known|mcp|rooms)(?:\/|$)/
app.use('*', async (context, next) => {
  if (
    ACCOUNT_ONLY.test(context.req.path) &&
    !isAppHost(context.env, context.req.url) &&
    (await spaceForHost(context.env, new URL(context.req.url).host))
  ) {
    return context.text('Not found', 404)
  }
  await next()
  return undefined
})
const appOrigins = cors({
  origin: (origin, context: Context<{ Bindings: Env }>) =>
    /^(https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?|tauri:\/\/localhost|https?:\/\/tauri\.localhost)$/.test(origin) ||
    isOwnOrigin(context.env, origin)
      ? origin
      : '',
  allowHeaders: ['authorization', 'content-type', ...SAID(['device', 'device-id', 'diagram'])],
  allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  maxAge: 86400,
})
app.use('/v1/*', appOrigins)
app.use('/v2/*', appOrigins)
app.route('/v1/auth', auth)
app.use('/i/*', appOrigins, async (context, next) => {
  const header = context.req.header('authorization')
  const who = header ? ((await requireWhoever(context.env, header)) ?? (await asProgram(context.env, header))) : null
  if (who) context.set('who', who)
  await next()
})
app.route('/i', publicBlobs)
app.route('/themes', themes)
const anyOrigin = cors({
  origin: '*',
  allowHeaders: ['authorization', 'content-type', 'mcp-protocol-version', 'mcp-session-id'],
  exposeHeaders: ['www-authenticate', 'mcp-protocol-version', 'mcp-session-id'],
})
app.use('/mcp', anyOrigin)
app.route('/mcp', mcp)
app.route('/rooms', rooms)
app.route('/v2/hub', hubDoor)
app.route('/v2/chats', chatDoor)
app.route('/v2/online', onlineDoor)
app.route('/v2/online/machine', machineBundle)
app.route('/v1/join', join)
app.route('/v1/account/left', left)
app.route('/v1/account/undo', addressUndo)
app.route('/v1/feedback', feedback)
app.route('/v1/crashes', crashes)
app.route('/v1/usage', usage)
app.route('/v1/pass-link', openLink)
app.use('/.well-known/*', anyOrigin)
app.route('/.well-known', oauthMetadata)
app.use('/oauth/*', anyOrigin)
app.route('/oauth', oauth)
const guard: MiddlewareHandler<{ Bindings: Env; Variables: Variables }> = async (context, next) => {
  const header = context.req.header('authorization')
  const who: Asking | null = (await requireWhoever(context.env, header)) ?? (await asProgram(context.env, header))
  if (!who) return context.json({ error: SIGN_IN }, 401)
  context.set('who', who)
  if (who.kind === 'guest') {
    const path = context.req.path
    if (!guestMayReach(context.req.method, path)) {
      return context.json({ error: SIGN_IN_TO_DO_THAT }, 403)
    }
    context.set('guest', who.guest)
  } else {
    if (who.program) {
      const path = context.req.path
      if (!programMayReach(context.req.method, path, who.readOnly === true)) {
        return context.json({ error: 'that is not something a token can do' }, 403)
      }
    }
    context.set('user', who.user)
  }
  await next()
}
app.use('/v1/*', guard)
app.use('/v2/*', guard)
type Asking = Whoever & { program?: true; readOnly?: boolean }
async function asProgram(env: Env, header: string | undefined): Promise<Asking | null> {
  const token = await bearer(env, header)
  if (!token) return null
  const user = await accountById(env, token.user_id)
  if (!user) return null
  return { kind: 'user', user, program: true, readOnly: !!token.read_only }
}
app.get('/v1/me', async (context) => {
  const who = context.get('who')
  if (who.kind === 'guest') return context.json({ guest: presentGuest(who.guest) })
  const flags = await context.env.DB.prepare('select sync_version from users where id = ?')
    .bind(who.user.id)
    .first<{ sync_version: number }>()
  const [profile, nicks] = await Promise.all([
    ownProfile(context.env, who.user.id),
    context.env.DB.prepare('select space_id, nick from space_nicks where user_id = ?')
      .bind(who.user.id)
      .all<{ space_id: string; nick: string }>(),
  ])
  return context.json({
    user: {
      ...presentUser(who.user),
      syncVersion: flags?.sync_version === 2 ? 2 : 1,
      ...(profile ? presentOwnProfile(profile, Date.now()) : {}),
      nicks: Object.fromEntries(nicks.results.map((row) => [row.space_id, row.nick])),
    },
  })
})
app.patch('/v1/me', async (context) => {
  const who = context.get('who')
  const body = await readBody(context)
  const given = body.text('name', NAME_LIMIT * 8)
  if (body.problem) return context.json({ error: body.problem }, 400)
  const name = cleanPersonName(given ?? '')
  if (name.length > NAME_LIMIT) {
    return context.json({ error: `use at most ${NAME_LIMIT} characters` }, 400)
  }
  if (who.kind === 'guest') {
    const named = name || who.guest.name
    await renameGuest(context.env, who.guest.id, named)
    return context.json({ guest: presentGuest({ ...who.guest, name: named }) })
  }
  await context.env.DB.prepare('update users set name = ? where id = ?')
    .bind(name || null, who.user.id)
    .run()
  return context.json({ user: presentUser({ ...who.user, name: name || null }) })
})
app.get('/v1/usage', async (context) => {
  const user = context.get('user')
  return context.json({ used: await usedBytes(context.env, user.id), limit: QUOTA })
})
app.route('/v1/ask', ask)
app.route('/v1/blobs', blobs)
app.route('/v1/shared', sharedWithMe)
app.route('/v1/shared', sharedBelow)
app.route('/v1/spaces', spaces)
app.route('/v1/trash', trash)
app.route('/v1/settings', settings)
app.route('/v1/protected', protectedRoutes)
app.route('/v2/site-icons', siteIcons)
app.route('/v1/mcp', mcpAdmin)
app.route('/v1/sessions', sessions)
app.route('/v1/second', second)
app.route('/v1/account', account)
app.route('/v1', activity)
app.route('/v1', notes)
app.route('/v2/devices', devices)
app.route('/v2/ai', aiVault)
app.route('/v2/pass', pass)
app.route('/v2/spaces', v2Spaces)
app.route('/v2/docs', v2Docs)
app.route('/v2/files', v2Files)
app.route('/v2/blobs', v2Blobs)
app.route('/v2/admin', syncAdmin)
app.route('/v2/push', push)
app.route('/v2/time', time)
app.route('/v2/inbox', inbox)
app.route('/v2/pad', pad)
app.route('/v2/chats', chats)
app.route('/v2', people)
app.route('/v2/online/admin', onlineAdmin)
app.route('/v2/online', online)
app.get('/health', (context) => context.json({ ok: true }))
app.get('/p/*', async (context, next) => {
  if (isSiteHost(context.env, context.req.url) || isAppHost(context.env, context.req.url)) {
    return await servePublished(context.env, new URL(context.req.url), context.req.raw)
  }
  await next()
  return undefined
})
app.get('/pass-link/:id', async (context, next) => {
  if (isAppHost(context.env, context.req.url) && !isSiteHost(context.env, context.req.url)) {
    return await servePassLink(context.env, context.req.raw)
  }
  await next()
  return undefined
})
app.all('*', async (context) => {
  const url = new URL(context.req.url)
  if (hostnameOf(url.host) === passHost(context.env)) {
    const switched = switchChannel(context.req.raw)
    if (switched) return switched
    const assets = context.env.ASSETS
    if (assets) return unframed(await servePass(assets, context.req.raw), url, null)
    return context.text('Not found', 404)
  }
  const space = await spaceForHost(context.env, url.host)
  if (space) return context.text('Not found', 404)
  const site = isSiteHost(context.env, context.req.url)
  if (site) {
    if (url.pathname === '/sw.js') return leftBehind()
    if (!ACCOUNT_ONLY.test(url.pathname) && !STAYS_ON_THE_SITE.test(url.pathname)) {
      const moved = context.req.method === 'GET' || context.req.method === 'HEAD' ? 301 : 308
      return context.redirect(`${context.env.APP_ORIGIN.replace(/\/+$/, '')}${url.pathname}${url.search}`, moved)
    }
  }
  const hostname = hostnameOf(url.host)
  const root = blogRootOf(context.env, hostname)
  if (!site && !isAppHost(context.env, context.req.url) && root && hostname !== root) {
    return context.redirect(siteOrigin(context.env), 302)
  }
  const switched = site ? null : switchChannel(context.req.raw)
  if (switched) return switched
  const assets = context.env.ASSETS
  const framer = !site && isAppHost(context.env, context.req.url) ? siteOrigin(context.env) : null
  if (assets) return unframed(await serveApp(assets, context.req.raw), url, framer)
  return context.text('Not found', 404)
})
const STAYS_ON_THE_SITE = /^\/(?:handoff(?:\.html)?$|health$|assets\/|i\/|themes(?:\/|$)|[^/]+\.(?!html$)[a-z0-9]+$)/i
function leftBehind(): Response {
  return new Response(
    `self.addEventListener('install', () => self.skipWaiting())
self.addEventListener('activate', (event) => event.waitUntil((async () => {
  for (const key of await caches.keys()) await caches.delete(key)
  await self.registration.unregister()
  for (const one of await self.clients.matchAll({ type: 'window' })) one.navigate(one.url)
})()))
`,
    { headers: { 'content-type': 'text/javascript', 'cache-control': 'no-store' } },
  )
}
function unframed(response: Response, url: URL, framer: string | null): Response {
  if (!response.headers.get('content-type')?.includes('text/html')) return response
  const headers = new Headers(response.headers)
  if (framer && (url.searchParams.has('demo') || url.pathname.startsWith('/demo/'))) {
    headers.set('content-security-policy', `frame-ancestors 'self' ${framer}`)
    headers.delete('x-frame-options')
  } else {
    headers.set('content-security-policy', "frame-ancestors 'none'")
    headers.set('x-frame-options', 'DENY')
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  })
}
const EVERY_MINUTE = '* * * * *'
function scheduled(event: ScheduledEvent, given: Env, context: ExecutionContext) {
  const env = steadyEnv(given)
  const at = Date.now()
  if (event.cron === EVERY_MINUTE) {
    context.waitUntil(sendDue(env, at))
    context.waitUntil(sendChatReminders(env, at))
    context.waitUntil(openWaitingIssues(env, at))
    context.waitUntil(mailReports(env))
    return
  }
  context.waitUntil(purgeExpired(env, at))
  context.waitUntil(expireGuests(env, at))
  context.waitUntil(expireRequests(env, at))
  context.waitUntil(expireClients(env, at))
  context.waitUntil(sweepVersions(env, at))
  context.waitUntil(sweepPassLinks(env, at))
  context.waitUntil(sweepTreeOps(env, at))
  context.waitUntil(sweepAnswers(env, at))
  context.waitUntil(sweepChats(env, at))
  context.waitUntil(sweepReports(env, at))
  context.waitUntil(sweepAudit(env, at))
  context.waitUntil(sweepCrashes(env, at))
  context.waitUntil(forgetHalfDone(env, at))
  context.waitUntil(resealBorrowed(env))
  context.waitUntil(sweepLeftovers(env))
  context.waitUntil(sweepLeaving(env, at))
  context.waitUntil(finishErasing(env))
  context.waitUntil(sweepMisnamed(env))
  context.waitUntil(fillFronts(env, null))
}
function serve(request: Request, env: Env, context?: ExecutionContext) {
  if (isMachineHost(new URL(request.url).hostname, machineDomain(env))) return fetch(request)
  return app.fetch(request, steadyEnv(env), context)
}
export default { fetch: serve, scheduled }
export { NoteRoom } from './sync-server-engine/src/api'
export { AccountHub } from './sync-server-engine/src/api'
export { ChatLog } from './sync-server-chats/src/api'
export { AppRelay } from './sync-server-machines/src/api'
