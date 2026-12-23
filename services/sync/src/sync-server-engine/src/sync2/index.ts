import { heldName, keepRequestOf, opsRequestOf, pullRequestOf, pushRequestOf, type OpResult } from '@orden/sync-core'
import { indexRequestOf, searchRequestOf } from '@orden/scan/wire'
import { Hono } from 'hono'
import {
  type App,
  cursorIn,
  KEPT_FROM_TOKENS,
  laterOf,
  NO_SUCH_NOTE,
  OUT_OF_SPACE,
  pokeSpace,
  programKeptFrom,
  ROOM_AWAY,
  TOO_MANY_CHANGES,
  whoIs,
  within,
} from '../../../sync-server/src/api'
import { atLeast, refusal, spaceOf } from '../spaces/space'
import { deviceOf } from './device'
import { keepDoc, pullDocs, pushDocs } from './docs'
import { answer, requestBody } from './envelope'
import { feedPage } from './feed'
import { mendedSpace } from './mend'
import { applyOps } from './ops'
import { preparedSpace, prepareSpace } from './prepare'
import { indexItems, searchPage } from './reading'

const NOT_A_REQUEST = 'that is not a request this route reads'
export const v2Spaces = new Hono<App>()
v2Spaces.post('/:space/prepare', atLeast('read', 'space'), async (context) => {
  const space = spaceOf(context)
  const cursor = await prepareSpace(context.env, space.id, await deviceOf(context))
  return answer(context, { cursor })
})
v2Spaces.post('/:space/ops', atLeast('read', 'space'), async (context) => {
  const space = spaceOf(context)
  const request = opsRequestOf(await requestBody(context))
  if (!request) return context.json({ error: NOT_A_REQUEST }, 400)
  if (!(await within(context.env, 'tree-ops', whoIs(context.get('who'))))) {
    return context.json({ error: TOO_MANY_CHANGES }, 429)
  }
  const device = await deviceOf(context)
  await preparedSpace(context.env, space, device)
  const who = context.get('who')
  const asker = who.kind === 'user' ? who.user.id : null
  const done = await applyOps(context.env, space, asker, device, request.ops, whoIs(who))
  if (done.changed) {
    await pokeSpace(context.env, laterOf(context), space.id, done.cursor, device)
  }
  return answer(context, { results: done.value.map(heldNamed), cursor: done.cursor })
})
function heldNamed(result: OpResult): OpResult {
  return 'name' in result ? { ...result, name: heldName(result.name) } : result
}
v2Spaces.get('/:space/feed', atLeast('read', 'space'), async (context) => {
  const space = spaceOf(context)
  if (await programKeptFrom(context.env, context.get('who'), space.id)) {
    return context.json({ error: KEPT_FROM_TOKENS }, 403)
  }
  await preparedSpace(context.env, space)
  if (space.role === 'owner') await mendedSpace(context.env, space, laterOf(context))
  const page = await feedPage(context.env, space.id, cursorIn(context.req.query('since')), whoIs(context.get('who')))
  return answer(context, { ...page, device: await deviceOf(context) })
})
v2Spaces.post('/:space/index', atLeast('read', 'space'), async (context) => {
  const space = spaceOf(context)
  const request = indexRequestOf(await requestBody(context))
  if (!request) return context.json({ error: NOT_A_REQUEST }, 400)
  return answer(context, { items: await indexItems(context.env, space.id, request.ids, whoIs(context.get('who'))) })
})
v2Spaces.post('/:space/search', atLeast('read', 'space'), async (context) => {
  const space = spaceOf(context)
  const request = searchRequestOf(await requestBody(context))
  if (!request) return context.json({ error: NOT_A_REQUEST }, 400)
  const page = await searchPage(context.env, space.id, request)
  return answer(context, { hits: page.hits, loose: page.loose, after: page.after })
})
export const v2Docs = new Hono<App>()
v2Docs.post('/pull', async (context) => {
  const request = pullRequestOf(await requestBody(context))
  if (!request) return context.json({ error: NOT_A_REQUEST }, 400)
  const docs = await pullDocs(context.env, context.get('who'), request.docs, request.part)
  if (!docs) return context.json({ error: ROOM_AWAY }, 503, { 'retry-after': '1' })
  return answer(context, { docs })
})
v2Docs.post('/push', async (context) => {
  const request = pushRequestOf(await requestBody(context))
  if (!request) return context.json({ error: NOT_A_REQUEST }, 400)
  const who = context.get('who')
  if (!(await within(context.env, 'doc-push', whoIs(who)))) {
    return context.json({ error: TOO_MANY_CHANGES }, 429)
  }
  const docs = await pushDocs(context.env, who, await deviceOf(context), request.docs)
  return answer(context, { docs })
})
v2Docs.post('/keep', async (context) => {
  const request = keepRequestOf(await requestBody(context))
  if (!request) return context.json({ error: NOT_A_REQUEST }, 400)
  const who = context.get('who')
  for (const scope of ['doc-push', 'doc-keep'] as const) {
    if (!(await within(context.env, scope, whoIs(who)))) return context.json({ error: TOO_MANY_CHANGES }, 429)
  }
  const kept = await keepDoc(context.env, who, request)
  if (kept === 'gone') return context.json({ error: NO_SUCH_NOTE }, 404)
  if (kept === 'role') return context.json({ error: refusal('write') }, 403)
  if (kept === 'full') return context.json({ error: OUT_OF_SPACE }, 507)
  return answer(context, { ok: true })
})
