import { DIAGRAM_SCHEMES, diagramKey } from '@orden/markdown/diagrams'
import { Hono } from 'hono'
import {
  type Env,
  fits,
  fitsSql,
  hooks,
  NOT_A_HASH,
  now,
  OUT_OF_SPACE,
  said,
  type Space,
  SVG_POLICY,
  type Variables,
  type Whoever,
} from '../../sync-server/src/api'
import {
  allows,
  blobKey,
  BYTES,
  hashOfBytes,
  held,
  holdsItsName,
  letGo,
  reachedSpace,
  readSpaceFiles,
  seesPicture,
  shownInPublic,
  spellsADiagramName,
  stillThere,
  WRONG_BYTES,
} from '../../sync-server-engine/src/api'

const LIMITS: Record<string, number> = {
  'image/png': 16 * 1024 * 1024,
  'image/jpeg': 16 * 1024 * 1024,
  'image/gif': 16 * 1024 * 1024,
  'image/webp': 16 * 1024 * 1024,
  'image/avif': 16 * 1024 * 1024,
  'application/pdf': 64 * 1024 * 1024,
  'text/css': 512 * 1024,
  'text/javascript': 512 * 1024,
  'image/svg+xml': 512 * 1024,
}
const HASH = /^[a-f0-9]{64}$/
const STILL_READING = 'that file may still be in a note - try again tomorrow'
function typeOf(header: string): string {
  return (header.split(';')[0] ?? '').trim().toLowerCase()
}
export const blobs = new Hono<{ Bindings: Env; Variables: Variables }>()
blobs.put('/:hash', async (context) => {
  const user = context.get('user')
  const hash = context.req.param('hash').toLowerCase()
  if (!HASH.test(hash)) return context.json({ error: NOT_A_HASH }, 400)
  const type = typeOf(context.req.header('content-type') ?? '')
  const limit = LIMITS[type]
  if (limit === undefined) {
    return context.json({ error: 'images, PDFs and a site’s own css or js only' }, 415)
  }
  const declared = Number(context.req.header('content-length') ?? 0)
  if (declared > limit) return context.json({ error: 'that file is too big' }, 413)
  const { mine, there } = await held(context.env, user.id, hash)
  const typed = async () => (await context.env.NOTES.head(blobKey(hash)))?.httpMetadata?.contentType !== BYTES
  const asked = context.req.query('space')
  if (mine && (type === BYTES || (await typed()))) {
    await homeIn(context.env, user, asked, hash)
    return context.json({ hash, stored: false })
  }
  const body = await context.req.arrayBuffer()
  if (!body.byteLength) return context.json({ error: 'nothing to store' }, 400)
  if (body.byteLength > limit) return context.json({ error: 'that file is too big' }, 413)
  const verified = (await hashOfBytes(body)) === hash && !spellsADiagramName(body)
  if (!verified && type !== 'image/svg+xml') return context.json({ error: WRONG_BYTES }, 400)
  const drawn = said((name) => context.req.header(name), 'diagram')
  if (!verified && drawn !== undefined && !(await drawnFrom(context.env, context.get('who'), hash, drawn))) {
    return context.json({ error: WRONG_BYTES }, 400)
  }
  if (!verified && there) return context.json({ error: WRONG_BYTES }, 400)
  const put = () => context.env.NOTES.put(blobKey(hash), body, { httpMetadata: { contentType: type } })
  if (mine) {
    await put()
    await context.env.DB.prepare('update blobs set type = ?1 where hash = ?2 and type = ?3')
      .bind(type, hash, BYTES)
      .run()
    await homeIn(context.env, user, asked, hash)
    return context.json({ hash, stored: false })
  }
  if (!(await fits(context.env, user.id, body.byteLength))) {
    return context.json({ error: OUT_OF_SPACE }, 507)
  }
  const placed = !there || (verified && (!(await holdsItsName(context.env, hash, body.byteLength)) || !(await typed())))
  if (placed) await put()
  const written = await context.env.DB.prepare(
    `insert into blobs (hash, user_id, size, type, created_at)
     select ?1, ?2, ?3, ?4, ?5 where ${fitsSql('?2', '?3')}
     on conflict(hash, user_id) do nothing`,
  )
    .bind(hash, user.id, body.byteLength, type, now())
    .run()
  if (!written.meta.changes) {
    const after = await held(context.env, user.id, hash)
    if (!after.mine) {
      if (!after.there) await context.env.NOTES.delete(blobKey(hash))
      return context.json({ error: OUT_OF_SPACE }, 507)
    }
  }
  if (!(await stillThere(context.env, hash))) await put()
  await homeIn(context.env, user, asked, hash)
  return context.json({ hash, stored: true }, 201)
})
async function homeIn(env: Env, user: Variables['user'], space: string | undefined, hash: string): Promise<void> {
  if (!space) return
  await env.DB.prepare(
    `insert or ignore into space_blobs (space_id, hash, created_at)
       select sp.id, ?2, ?5 from spaces sp
        where sp.id = ?1 and sp.deleted = 0
          and (sp.user_id = ?3
               or exists (select 1 from space_members m where m.space_id = sp.id and m.email = ?4
                            and (m.item = '' or m.role = 'write')))`,
  )
    .bind(space, hash, user.id, user.email, now())
    .run()
}
async function drawnFrom(env: Env, who: Whoever, hash: string, said: string): Promise<boolean> {
  const preimage = new URLSearchParams(said)
  const spaceId = preimage.get('space')
  const language = preimage.get('language')
  const code = preimage.get('code')
  const scheme = DIAGRAM_SCHEMES.find((one) => one === preimage.get('scheme'))
  if (spaceId === null || language === null || code === null || scheme === undefined) return false
  if ((await diagramKey(spaceId, language, code, scheme)) !== hash) return false
  const space = await reachedSpace(env, who, spaceId)
  return space !== null && allows(space.role, 'write')
}
blobs.delete('/:hash', async (context) => {
  const user = context.get('user')
  const hash = context.req.param('hash').toLowerCase()
  if (!HASH.test(hash)) return context.json({ error: NOT_A_HASH }, 400)
  if (!(await letGo(context.env, user.id, hash))) {
    return context.json({ error: STILL_READING }, 409)
  }
  return context.json({ ok: true })
})
async function declaredType(env: Env, hash: string): Promise<string> {
  const row = await env.DB.prepare("select type from blobs where hash = ? and type like 'image/%' limit 1")
    .bind(hash)
    .first<{ type: string }>()
  return row?.type ?? BYTES
}
async function keptType(env: Env, hash: string): Promise<string> {
  const row = await env.DB.prepare('select type from blobs where hash = ? order by type = ? limit 1')
    .bind(hash, BYTES)
    .first<{ type: string }>()
  return row?.type ?? BYTES
}
export const publicBlobs = new Hono<{ Bindings: Env; Variables: Partial<Variables> }>()
const DRESSING = new Set(['text/css', 'text/javascript'])
async function publishedAnywhere(env: Env, hash: string): Promise<boolean> {
  const { results } = await env.DB.prepare(
    `select * from spaces s
      where s.deleted = 0 and s.files like ?1
        and exists (select 1 from published_notes p where p.space_id = s.id) limit 50`,
  )
    .bind(`%${hash}%`)
    .all<Space>()
  for (const space of results) {
    for (const file of readSpaceFiles(space.files)) {
      if (file.hash === hash && (await hooks().blog.publishesFile(env, space, file))) return true
    }
  }
  return false
}
publicBlobs.get('/:name', async (context) => {
  const hash = context.req.param('name').split('.')[0]?.toLowerCase() ?? ''
  if (!HASH.test(hash)) return context.notFound()
  const said = await keptType(context.env, hash)
  const who = context.get('who')
  const dressing = DRESSING.has(said)
  const open = !dressing && (await shownInPublic(context.env, hash, said))
  const seen = open || (!dressing && !!who && (await seesPicture(context.env, who, hash)))
  const published = !seen && (await publishedAnywhere(context.env, hash))
  if (!seen && !published) return context.notFound()
  const object = await context.env.NOTES.get(blobKey(hash))
  if (!object) return context.notFound()
  const stored = object.httpMetadata?.contentType ?? BYTES
  const type = stored === BYTES ? await declaredType(context.env, hash) : stored
  if (type === BYTES || (DRESSING.has(type) && !published)) return context.notFound()
  return new Response(object.body, {
    headers: {
      'content-type': type,
      'cache-control': open || published ? 'public, max-age=300' : 'private, max-age=86400',
      vary: 'authorization',
      etag: `"${hash}"`,
      'x-content-type-options': 'nosniff',
      ...(type === 'image/svg+xml' ? { 'content-security-policy': SVG_POLICY } : {}),
    },
  })
})
