import type { Env, User } from '../../../sync-server/src/api'
import { blobKey, seesPicture, shownInPublic } from '../../../sync-server-engine/src/api'
import type { TokenRow } from './tokens'

const PICTURE = /\/i\/([a-f0-9]{64})(?:\.[a-z0-9]+)?(?:[?#].*)?$/i
const SHOWN = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp'])
const MOST_BYTES = 4 * 1024 * 1024
export const PICTURE_TOOLS = [
  {
    name: 'read_picture',
    description:
      'Look at a picture a note shows. Give its address as the note writes it, such as https://orden.so/i/<hash>.png.',
    inputSchema: {
      type: 'object',
      additionalProperties: false,
      properties: { address: { type: 'string' } },
      required: ['address'],
    },
  },
]
type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }
const said = (text: string): Content[] => [{ type: 'text', text }]
function base64(bytes: Uint8Array): string {
  let out = ''
  for (let at = 0; at < bytes.length; at += 0x8000) out += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(out)
}
export async function readPicture(env: Env, token: TokenRow, args: Record<string, unknown>): Promise<Content[]> {
  const address = typeof args.address === 'string' ? args.address.trim() : ''
  const hash = PICTURE.exec(address)?.[1]?.toLowerCase()
  if (!hash) return said('That is not the address of a picture kept in Orden.')
  const user = await env.DB.prepare('select * from users where id = ?').bind(token.user_id).first<User>()
  const type = (
    await env.DB.prepare("select type from blobs where hash = ? and type like 'image/%' limit 1")
      .bind(hash)
      .first<{ type: string }>()
  )?.type
  const who = user ? { kind: 'user' as const, user, program: true as const } : null
  const seen = !!who && !!type && ((await shownInPublic(env, hash, type)) || (await seesPicture(env, who, hash)))
  const object = seen ? await env.NOTES.get(blobKey(hash)) : null
  if (!object || !type) return said('No picture there that you can see.')
  if (!SHOWN.has(type)) return said('That picture is in a kind that cannot be shown here.')
  if (object.size > MOST_BYTES) return said('That picture is too large to show here.')
  return [{ type: 'image', data: base64(new Uint8Array(await object.arrayBuffer())), mimeType: type }]
}
