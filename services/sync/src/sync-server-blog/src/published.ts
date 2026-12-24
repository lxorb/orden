import { isCanvasTarget, isPagesTarget } from '@orden/markdown/links'
import {
  type Camera,
  cameraOf,
  type Env,
  escape,
  fromBase64,
  headOf,
  isWebNote,
  type Note,
  objectIn,
  type Shut,
  shutFor,
  siteOrigin,
  type Space,
  type SpaceFile,
} from '../../sync-server/src/api'
import { blobKey, isMarkdown, noteText, readSpaceFiles } from '../../sync-server-engine/src/api'
import { type Around, blobUrl, type Drawn, filesOf, type Listed, pagesOf } from './around'
import { COPY_SCRIPT, copySource } from './copy'
import { markdownNote } from './markdown'
import { MATH_CSS, MATH_CSS_PATH, MATH_FONTS } from './math'
import { planeNote } from './plane'
import { PAGE_CSS, PAGE_CSS_PATH } from './style'
import { baseNote } from './table'

interface PublishOptions {
  byline?: boolean
  indexed?: boolean
  camera?: Camera | null
}
type Theme = 'light' | 'dark'
const AT = '/p/_'
const MATH_SHEET = MATH_CSS.replaceAll('url(/s/', `url(${AT}/s/`)
const MOST_LISTED = 500
const MOST_CHECKED = 20
const NO_SCRIPT = "script-src 'none'"
const POLICY = [
  "default-src 'none'",
  NO_SCRIPT,
  "connect-src 'none'",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "img-src 'self' https: data:",
  "media-src 'self' https: data:",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join('; ')
type Kind = 'markdown' | 'plane' | 'base'
function kindOf(note: Note): Kind | null {
  if (isCanvasTarget(note.path) || isPagesTarget(note.path)) return note.kind === 'file' ? null : 'plane'
  if (/\.base$/i.test(note.path)) return 'base'
  if (isMarkdown(note.path)) return note.kind === 'file' || isWebNote(note) ? null : 'markdown'
  return null
}
export function readOptions(raw: string | null | undefined): Required<PublishOptions> {
  const said = objectIn(raw)
  return { byline: said?.byline !== false, indexed: said?.indexed === true, camera: cameraOf(said?.camera) }
}
function asset(body: string | Uint8Array, type: string): Response {
  return new Response(body, {
    headers: {
      'content-type': type,
      'cache-control': 'public, max-age=31536000, immutable',
      'x-content-type-options': 'nosniff',
    },
  })
}
function served(path: string): Response | null {
  if (path === PAGE_CSS_PATH) return asset(PAGE_CSS, 'text/css; charset=utf-8')
  if (path === MATH_CSS_PATH) return asset(MATH_SHEET, 'text/css; charset=utf-8')
  const font = MATH_FONTS[path]
  return font ? asset(fromBase64(font), 'font/woff2') : null
}
async function textOf(env: Env, space: Space, note: Note): Promise<string> {
  if (note.kind !== 'file') return await noteText(env, space.id, note)
  const object = await env.NOTES.get(blobKey(note.hash))
  return object ? await object.text() : ''
}
async function listedIn(env: Env, space: Space, shut: Shut): Promise<Listed[]> {
  const { results } = await env.DB.prepare(
    `select n.*, p.slug as published_slug from published_notes p
      join notes n on n.id = p.note_id and n.space_id = p.space_id
      where p.space_id = ? and n.deleted = 0 limit ?`,
  )
    .bind(space.id, MOST_LISTED)
    .all<Note & { published_slug: string }>()
  return results
    .filter((one) => kindOf(one) && !shut(space.id, one.path))
    .map(({ published_slug, ...note }) => ({ note, slug: published_slug }))
}
async function filesOfNote({ env, space, shut, files }: Around, note: Note): Promise<Around['files']> {
  const { results } = await env.DB.prepare(
    `select n.path, n.hash from vouched_pictures p
      join notes n on n.hash = p.hash and n.kind = 'file' and n.space_id = ? and n.deleted = 0
      where p.note_id = ?`,
  )
    .bind(space.id, note.id)
    .all<SpaceFile>()
  return new Map([...files, ...filesOf(results.filter((file) => !shut(space.id, file.path)))])
}
async function aroundOf(env: Env, space: Space, byline: boolean): Promise<Around> {
  const owner = await env.DB.prepare('select name from users where id = ?')
    .bind(space.user_id)
    .first<{ name: string | null }>()
  const shut = await shutFor(env, space.user_id)
  const listed = await listedIn(env, space, shut)
  return {
    env,
    space,
    shut,
    author: byline ? (owner?.name ?? null) : null,
    listed,
    pages: pagesOf(listed),
    files: filesOf(readSpaceFiles(space.files).filter((file) => !shut(space.id, file.path))),
  }
}
async function drawnOf(within: Around, note: Note, camera?: Camera | null): Promise<Drawn> {
  const kind = kindOf(note)
  const text = await textOf(within.env, within.space, note)
  const around = { ...within, files: await filesOfNote(within, note) }
  if (kind === 'markdown') return markdownNote(around, note, text)
  if (kind === 'plane') return planeNote(around, note, text, camera)
  return baseNote(around, note, text)
}
interface Asked {
  origin: string
  slug: string
  preview?: Theme
}
interface Look extends Asked {
  indexed: boolean
  author: string | null
}
function offersCopy(drawn: Drawn): boolean {
  return !drawn.wide && drawn.body.includes('<pre><code')
}
function pageOf(drawn: Drawn, env: Env, look: Look): string {
  const sheets = [`${AT}${PAGE_CSS_PATH}`]
  if (drawn.body.includes('class="katex')) sheets.push(`${AT}${MATH_CSS_PATH}`)
  const head = headOf(
    {
      title: drawn.title,
      site: 'Orden',
      url: `${siteOrigin(env) || look.origin}/p/${encodeURIComponent(look.slug)}`,
      description: drawn.description,
      image: drawn.image?.startsWith('/') ? `${look.origin}${drawn.image}` : drawn.image,
      author: look.author,
      date: drawn.date,
    },
    sheets,
  )
  const robots = look.indexed ? '' : '\n<meta name="robots" content="noindex">'
  const script = !look.preview && offersCopy(drawn) ? `\n<script>${COPY_SCRIPT}</script>` : ''
  return `<!doctype html>
<html lang="en"${look.preview ? ` data-theme="${look.preview}"` : ''}><head>
${look.preview ? `<base href="${escape(look.origin)}/">\n` : ''}${head}${robots}
</head><body>
<main id="write"${drawn.wide ? ' class="wide"' : ''}>${drawn.body}
<footer><span>Published with <a href="${escape(siteOrigin(env))}">Orden</a></span></footer>
</main>${script}</body></html>`
}
function html(body: string, status: number, headers: Record<string, string>): Response {
  return new Response(body, {
    status,
    headers: {
      'content-type': 'text/html; charset=utf-8',
      'content-security-policy': POLICY,
      'referrer-policy': 'strict-origin-when-cross-origin',
      'x-content-type-options': 'nosniff',
      ...headers,
    },
  })
}
function missing(env: Env, origin: string): Response {
  const page = pageOf({ title: 'Not found', body: '<h1>Not found</h1>' }, env, {
    origin,
    slug: '',
    indexed: false,
    author: null,
  })
  return html(page, 404, { 'cache-control': 'no-store', 'x-robots-tag': 'noindex' })
}
async function liveNote(env: Env, spaceId: string, noteId: string): Promise<{ space: Space; note: Note } | null> {
  const space = await env.DB.prepare('select * from spaces where id = ? and deleted = 0').bind(spaceId).first<Space>()
  if (!space) return null
  const note = await env.DB.prepare('select * from notes where id = ? and space_id = ? and deleted = 0')
    .bind(noteId, spaceId)
    .first<Note>()
  if (!note || !kindOf(note) || (await shutFor(env, space.user_id))(space.id, note.path)) return null
  return { space, note }
}
async function drawnPage(
  env: Env,
  spaceId: string,
  noteId: string,
  { byline, indexed, camera }: PublishOptions,
  asked: Asked,
): Promise<{ drawn: Drawn; page: string } | null> {
  const found = await liveNote(env, spaceId, noteId)
  if (!found) return null
  const around = await aroundOf(env, found.space, byline !== false)
  const drawn = await drawnOf(around, found.note, camera)
  return { drawn, page: pageOf(drawn, env, { ...asked, indexed: indexed === true, author: around.author }) }
}
export async function servePublished(env: Env, url: URL): Promise<Response> {
  if (url.pathname.startsWith(`${AT}/`)) {
    return served(url.pathname.slice(AT.length)) ?? new Response('Not found', { status: 404 })
  }
  let slug = url.pathname.replace(/^\/p\/+/, '').replace(/\/+$/, '')
  try {
    slug = decodeURIComponent(slug)
  } catch {
    return missing(env, url.origin)
  }
  if (!slug || slug.includes('/')) return missing(env, url.origin)
  const row = await env.DB.prepare('select note_id, space_id, options from published_notes where slug = ?')
    .bind(slug)
    .first<{ note_id: string; space_id: string; options: string }>()
  const options = readOptions(row?.options)
  const shown = row && (await drawnPage(env, row.space_id, row.note_id, options, { origin: url.origin, slug }))
  if (!shown) return missing(env, url.origin)
  return html(shown.page, 200, {
    'cache-control': 'public, max-age=60',
    ...(offersCopy(shown.drawn)
      ? { 'content-security-policy': POLICY.replace(NO_SCRIPT, `script-src ${await copySource()}`) }
      : {}),
    ...(options.indexed ? {} : { 'x-robots-tag': 'noindex' }),
  })
}
export async function previewPublished(
  env: Env,
  spaceId: string,
  noteId: string,
  options: PublishOptions,
  theme: Theme,
  origin: string,
): Promise<Response> {
  const row = await env.DB.prepare('select slug from published_notes where note_id = ? and space_id = ?')
    .bind(noteId, spaceId)
    .first<{ slug: string }>()
  const shown = await drawnPage(env, spaceId, noteId, options, { origin, slug: row?.slug ?? '', preview: theme })
  return shown ? html(shown.page, 200, { 'cache-control': 'private, no-store' }) : missing(env, origin)
}
export async function publishesFile(env: Env, space: Space, file: SpaceFile): Promise<boolean> {
  const around = await aroundOf(env, space, false)
  if (around.shut(space.id, file.path)) return false
  const wanted = blobUrl(file)
  for (const { note } of around.listed.slice(0, MOST_CHECKED)) {
    if (kindOf(note) === 'base') continue
    if ((await drawnOf(around, note)).body.includes(`="${wanted}`)) return true
  }
  return false
}
