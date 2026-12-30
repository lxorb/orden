import { APP_PROTOCOL } from '@orden/sync-core'
import type { MiddlewareHandler } from 'hono'
import { said, tokenIn } from './said'
import { offeredOf } from './shut-door'

const FLOOR = '0.24.1'
const UPDATE_ORDEN = 'This version of Orden is too old. Update Orden to go on. What you wrote stays on this device.'
const SESSION = /^[\da-f]{64}$/

const VERSION = /^(\d+)\.(\d+)\.(\d+)(?:-(\d+))?$/

function versionOf(text: string | null | undefined): number[] | null {
  const parts = VERSION.exec((text ?? '').trim())
  if (!parts) return null
  return [Number(parts[1]), Number(parts[2]), Number(parts[3]), parts[4] === undefined ? Infinity : Number(parts[4])]
}
export function atLeastVersion(app: string | null | undefined, min: string): boolean {
  const have = versionOf(app)
  const need = versionOf(min)
  if (!have || !need) return false
  for (let at = 0; at < need.length; at++) {
    const [one, two] = [have[at] ?? 0, need[at] ?? 0]
    if (one !== two) return one > two
  }
  return true
}
export const floor: MiddlewareHandler = async ({ req, json }, next) => {
  const offered = offeredOf(req.header('sec-websocket-protocol'))
  const app =
    said((name) => req.header(name), 'app') ??
    offered.find((one) => one.startsWith(APP_PROTOCOL))?.slice(APP_PROTOCOL.length)
  const byApp =
    req.path.startsWith('/v1/auth/') || !!req.header('upgrade') || SESSION.test(tokenIn(req.header('authorization')) ?? '')
  if (byApp && !atLeastVersion(app, FLOOR)) return json({ error: UPDATE_ORDEN }, 503)
  return await next()
}
