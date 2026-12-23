import { frame, type Framed, unframe } from '@orden/sync-core'
import type { Context } from 'hono'
import { bytesAtMost, MOST_BODY_BYTES, objectBody } from '../../../sync-server/src/api'

const OCTETS = 'application/octet-stream'
export async function requestBody(context: Context): Promise<unknown> {
  const type = context.req.header('content-type') ?? ''
  if (!type.startsWith(OCTETS)) return (await objectBody(context)) ?? undefined
  const bytes = await bytesAtMost(context.req.raw, MOST_BODY_BYTES)
  return bytes ? (unframe(new Uint8Array(bytes)) ?? undefined) : undefined
}
function framed(context: Context): boolean {
  const type = context.req.header('content-type') ?? ''
  const accept = context.req.header('accept') ?? ''
  return type.startsWith(OCTETS) || accept.includes(OCTETS)
}
export function answer(context: Context, value: Framed, status: 200 | 201 = 200): Response {
  if (framed(context)) {
    return new Response(frame(value), { status, headers: { 'content-type': OCTETS } })
  }
  return context.json(JSON.parse(JSON.stringify(value, bytesAsNumbers)) as object, status)
}
function bytesAsNumbers(_key: string, value: unknown): unknown {
  return value instanceof Uint8Array ? [...value] : value
}
