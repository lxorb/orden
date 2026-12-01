import { pictureLinks, pictureName, pictureSource, picturesMoved } from '@orden/markdown/pictures-written'
import type { Env, User } from '../../../sync-server/src/api'
import { blobKey, homePicture, keptPicture, seesPicture } from '../../../sync-server-engine/src/api'

const PICTURES_AT = 'https://orden.so/i/'
const BIG = 16 * 1024 * 1024
const KINDS: readonly { type: string; extension: string; most: number; is: (bytes: Uint8Array) => boolean }[] = [
  { type: 'image/png', extension: 'png', most: BIG, is: (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e },
  { type: 'image/jpeg', extension: 'jpg', most: BIG, is: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { type: 'image/gif', extension: 'gif', most: BIG, is: (b) => b[0] === 0x47 && b[1] === 0x49 && b[2] === 0x46 },
  {
    type: 'image/webp',
    extension: 'webp',
    most: BIG,
    is: (b) => ascii(b, 0, 4) === 'RIFF' && ascii(b, 8, 12) === 'WEBP',
  },
  {
    type: 'image/avif',
    extension: 'avif',
    most: BIG,
    is: (b) => ascii(b, 4, 8) === 'ftyp' && /^avi[fs]$/.test(ascii(b, 8, 12)),
  },
  {
    type: 'image/svg+xml',
    extension: 'svg',
    most: 512 * 1024,
    is: (b) => /^\s*(?:<\?xml[^>]*>\s*)?(?:<!--[\s\S]*?-->\s*)*<svg\b/i.test(ascii(b, 0, 512)),
  },
]
function ascii(bytes: Uint8Array, from: number, to: number): string {
  return String.fromCharCode(...bytes.subarray(from, to))
}
function bytesOf(data: string): Uint8Array | null {
  const comma = data.startsWith('data:') ? data.indexOf(',') : -1
  if (data.startsWith('data:') && !/;base64$/i.test(data.slice(0, comma))) return null
  try {
    const read = atob((comma === -1 ? data : data.slice(comma + 1)).replace(/\s+/g, ''))
    return Uint8Array.from(read, (one) => one.charCodeAt(0))
  } catch {
    return null
  }
}
async function userOf(env: Env, userId: string): Promise<User> {
  const user = await env.DB.prepare('select * from users where id = ?').bind(userId).first<User>()
  if (!user) throw new Refusal('Sign in again.')
  return user
}
async function keptAddress(env: Env, user: User, bytes: Uint8Array, space?: string): Promise<string> {
  const kind = KINDS.find((one) => one.is(bytes))
  if (!kind) throw new Refusal('That is not a picture: PNG, JPEG, GIF, WebP, AVIF or SVG.')
  if (bytes.byteLength > kind.most) throw new Refusal('That picture is too large.')
  const hash = await keptPicture(env, user, bytes.slice().buffer, kind.type, space)
  if (hash === null) throw new Refusal('This account is out of space.')
  return `${PICTURES_AT}${hash}.${kind.extension}`
}
export class Refusal extends Error {}
function folderOf(path: string): string {
  const at = path.lastIndexOf('/')
  return at === -1 ? '' : path.slice(0, at)
}
function folded(path: string): string | null {
  const out: string[] = []
  for (const part of path.split('/')) {
    if (!part || part === '.') continue
    if (part === '..') {
      if (!out.length) return null
      out.pop()
    } else out.push(part)
  }
  return out.join('/')
}
async function spaceFile(env: Env, spaceId: string, note: string, target: string): Promise<string | null> {
  const beside = folded(`${folderOf(note)}/${target}`)
  const fromRoot = folded(target)
  const name = pictureName(target)
  const row = await env.DB.prepare(
    `select hash from notes where space_id = ?1 and kind = 'file' and deleted = 0 and hash != ''
       and (path = ?2 or path = ?3 or path = ?4 or substr(path, -length(?5)) = ?5)
     order by path = ?2 desc, path = ?3 desc, path = ?4 desc, length(path) limit 1`,
  )
    .bind(spaceId, beside ?? '', fromRoot ?? '', name, `/${name}`)
    .first<{ hash: string }>()
  return row?.hash ?? null
}
async function spacePicture(
  env: Env,
  user: User,
  spaceId: string,
  note: string,
  target: string,
): Promise<string | null> {
  const hash = await spaceFile(env, spaceId, note, target)
  const object = hash ? await env.NOTES.get(blobKey(hash)) : null
  return object ? keptAddress(env, user, new Uint8Array(await object.arrayBuffer()), spaceId) : null
}
async function shownHere(env: Env, user: User, spaceId: string, hash: string): Promise<boolean> {
  const mine = await env.DB.prepare('select 1 as one from blobs where hash = ? and user_id = ? limit 1')
    .bind(hash, user.id)
    .first()
  if (mine) {
    await homePicture(env, user, spaceId, hash)
    return true
  }
  const homed = await env.DB.prepare('select 1 as one from space_blobs where space_id = ? and hash = ? limit 1')
    .bind(spaceId, hash)
    .first()
  return !!homed && (await seesPicture(env, { kind: 'user', user, program: true }, hash))
}
export async function picturesWritten(
  env: Env,
  spaceId: string,
  userId: string,
  note: string,
  content: string,
  before: string,
): Promise<string> {
  if (!pictureLinks(content).length) return content
  const user = await userOf(env, userId)
  const had = new Set(pictureLinks(before).map((one) => one.target))
  const fresh = [...new Set(pictureLinks(content).map((one) => one.target))].filter((one) => !had.has(one))
  const moved = new Map<string, string>()
  const missing: string[] = []
  for (const target of fresh) {
    const source = pictureSource(target)
    if (source.kind === 'remote') continue
    if (source.kind === 'kept') {
      if (await shownHere(env, user, spaceId, source.hash)) {
        if (!target.includes('/i/'))
          moved.set(target, `${PICTURES_AT}${source.hash}.${pictureName(target).split('.').pop() ?? 'png'}`)
      } else missing.push(target)
      continue
    }
    if (source.kind === 'data') {
      const bytes = bytesOf(target)
      if (!bytes) missing.push('a data: picture')
      else moved.set(target, await keptAddress(env, user, bytes, spaceId))
      continue
    }
    const stored = await spacePicture(env, user, spaceId, note, source.path)
    if (stored === null) missing.push(target)
    else moved.set(target, stored)
  }
  if (missing.length) {
    throw new Refusal(
      `Not saved: these pictures are not in Orden and would show as not found: ${missing.join(', ')}. ` +
        'A file on your own computer does not reach Orden: add each with add_picture, or write it as ![description](data:image/png;base64,…), or leave the link out.',
    )
  }
  return moved.size ? picturesMoved(content, moved) : content
}
export async function pictureKept(env: Env, spaceId: string, userId: string, data: string): Promise<string> {
  const bytes = bytesOf(data.trim())
  if (!bytes?.byteLength) throw new Refusal('That is not a picture in base64 or a data: address.')
  return keptAddress(env, await userOf(env, userId), bytes, spaceId)
}
