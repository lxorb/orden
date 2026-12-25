import { Hono } from 'hono'
import {
  type App,
  cursorIn,
  type Env,
  NOT_AN_OBJECT,
  objectBody,
  TOO_MANY_CHANGES,
  within,
} from '../../sync-server/src/api'
import { deviceOf } from './sync2/device'

export function pageOf<Row extends { seq: number }>(results: readonly Row[], since: number, most: number) {
  const rows = results.slice(0, most)
  return { rows, cursor: rows.at(-1)?.seq ?? since, more: results.length > most }
}
const BUSY = 'other changes kept arriving first, send these again'
export function keptRoutes<Change>(kept: {
  since(env: Env, userId: string, since: number): Promise<{ cursor: number; more: boolean }>
  changesOf(body: Record<string, unknown>): Change[] | null
  write(env: Env, user: string, changes: readonly Change[], by: string): Promise<{ cursor: number } | 'full' | 'busy'>
  notAChange: string
  tooMany: string
}): Hono<App> {
  const routes = new Hono<App>()
  routes.get('/', async (context) =>
    context.json(await kept.since(context.env, context.get('user').id, cursorIn(context.req.query('since')))),
  )
  routes.post('/', async (context) => {
    const body = await objectBody(context)
    if (!body) return context.json({ error: NOT_AN_OBJECT }, 400)
    const changes = kept.changesOf(body)
    if (!changes) return context.json({ error: kept.notAChange }, 400)
    const user = context.get('user').id
    if (!changes.length) return context.json({ cursor: 0 })
    if (!(await within(context.env, 'tree-ops', user))) return context.json({ error: TOO_MANY_CHANGES }, 429)
    const answer = await kept.write(context.env, user, changes, await deviceOf(context))
    if (answer === 'busy') return context.json({ error: BUSY }, 503, { 'retry-after': '1' })
    return answer === 'full' ? context.json({ error: kept.tooMany }, 413) : context.json(answer)
  })
  return routes
}
