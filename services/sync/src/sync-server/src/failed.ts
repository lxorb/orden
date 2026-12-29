import type { Context } from 'hono'
import { HTTPException } from 'hono/http-exception'
import { matchedRoutes } from 'hono/route'
import type { App } from './types'

const SAID_LIMIT = 300
const PRIVATE: readonly (readonly [RegExp, string])[] = [
  [/"[^]*"/g, '<words>'],
  [/\b[a-z][a-z\d+.-]*:\/\/\S+/gi, '<link>'],
  [/[^\s@<>,;:"'()[\]]+@[^\s@<>,;:"'()[\]]+/g, '<address>'],
  [/\b\d{1,3}(?:\.\d{1,3}){3}\b|\b[a-f\d]{0,4}(?::[a-f\d]{0,4}){3,7}/gi, '<ip>'],
]
const nothingPrivate = (said: string): string =>
  PRIVATE.reduce((left, [what, instead]) => left.replace(what, instead), said)
export function note(at: string, error: unknown, id: string | null): void {
  const named = error instanceof Error ? error : null
  const said = named ? named.message : String(error)
  const coded = (error as { code?: unknown } | null)?.code
  const code = typeof coded === 'string' ? coded : undefined
  console.error(
    JSON.stringify({
      failed: at,
      name: named?.name ?? typeof error,
      code,
      said: nothingPrivate(said).slice(0, SAID_LIMIT),
      id,
    }),
  )
}
export function record(done: string, of: Record<string, string | number | null>): void {
  console.warn(JSON.stringify({ done, ...of }))
}
export function failed(error: Error, context: Context<App>): Response {
  if (error instanceof HTTPException) return error.getResponse()
  const id = context.req.header('cf-ray') ?? null
  const { method } = context.req
  note(`${method} ${matchedRoutes(context).find((one) => one.method === method)?.path ?? '*'}`, error, id)
  return context.json({ error: 'something went wrong here - try again', id }, 500)
}
