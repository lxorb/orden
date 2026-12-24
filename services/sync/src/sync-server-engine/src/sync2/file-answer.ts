import type { Context } from 'hono'
import type { App } from '../../../sync-server/src/api'

export const BYTES = 'application/octet-stream'
export function blobKey(hash: string): string {
  return `blobs/${hash}`
}
export async function fileAnswer(context: Context<App>, hash: string, type = BYTES): Promise<Response | null> {
  const etag = `"${hash}"`
  const headers = {
    'cache-control': context.req.path.endsWith(`/${hash}`)
      ? 'private, max-age=31536000, immutable'
      : 'private, no-cache',
    etag,
    'x-content-type-options': 'nosniff',
  }
  if (context.req.header('if-none-match')?.includes(etag)) return new Response(null, { status: 304, headers })
  const object = await context.env.NOTES.get(blobKey(hash))
  return (
    object &&
    new Response(object.body, {
      headers: { ...headers, 'content-type': type, 'content-length': String(object.size) },
    })
  )
}
