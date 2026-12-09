import { isCanvasTarget, isPagesTarget } from '@orden/markdown/links'
import {
  type Camera,
  cameraOf,
  type Env,
  escape,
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
import { blobKey, noteKey, readSpaceFiles } from '../../sync-server-engine/src/api'
import { type Around, blobUrl, type Drawn, filesOf, isMarkdown, type Listed, pagesOf } from './around'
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
function face(base64: string): Response {
  const binary = atob(base64)
  const bytes = new Uint8Array(binary.length)
  for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at)
  return asset(bytes, 'font/woff2')
}
function served(path: string): Response | null {
  if (path === PAGE_CSS_PATH) return asset(PAGE_CSS, 'text/css; charset=utf-8')
  if (path === MATH_CSS_PATH) return asset(MATH_SHEET, 'text/css; charset=utf-8')
  const font = MATH_FONTS[path]
  return font ? face(font) : null
}
async function textOf(env: Env, space: Space, note: Note): Promise<string> {
  const object = await env.NOTES.get(note.kind === 'file' ? blobKey(note.hash) : noteKey(space.id, note.id))
  return object ? object.text() : ''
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
async function drawnOf(around: Around, note: Note, camera: Camera | null = null): Promise<Drawn | null> {
  const kind = kindOf(note)
  if (!kind) return null
  const text = await textOf(around.env, around.space, note)
  if (kind === 'markdown') return markdownNote(around, note, text)
  if (kind === 'plane') return planeNote(around, note, text, camera)
  return baseNote(around, note, text)
}
interface Look {
  origin: string
  base: boolean
  canonical: string
  indexed: boolean
  theme: Theme | null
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
      url: look.canonical,
      description: drawn.description,
      image: drawn.image?.startsWith('/') ? `${look.origin}${drawn.image}` : drawn.image,
      author: look.author,
      article: true,
      date: drawn.date,
    },
    sheets,
  )
  const robots = look.indexed ? '' : '\n<meta name="robots" content="noindex">'
  const script = !look.base && offersCopy(drawn) ? `\n<script>${COPY_SCRIPT}</script>` : ''
  const theme = look.theme ? ` data-theme="${look.theme}"` : ''
  return `<!doctype html>
<html lang="en"${theme}><head>
${look.base ? `<base href="${escape(look.origin)}/">\n` : ''}${head}${robots}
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
    base: false,
    canonical: `${origin}/p/`,
    indexed: false,
    theme: null,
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
export async function servePublished(env: Env, url: URL, _request: Request): Promise<Response> {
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
  const found = row ? await liveNote(env, row.space_id, row.note_id) : null
  if (!row || !found) return missing(env, url.origin)
  const options = readOptions(row.options)
  const around = await aroundOf(env, found.space, options.byline)
  const drawn = await drawnOf(around, found.note, options.camera)
  if (!drawn) return missing(env, url.origin)
  const page = pageOf(drawn, env, {
    origin: url.origin,
    base: false,
    canonical: `${siteOrigin(env) || url.origin}/p/${encodeURIComponent(slug)}`,
    indexed: options.indexed,
    theme: null,
    author: around.author,
  })
  return html(page, 200, {
    'cache-control': 'public, max-age=60',
    ...(offersCopy(drawn)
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
  const found = await liveNote(env, spaceId, noteId)
  if (!found) return missing(env, origin)
  const chosen = { byline: options.byline !== false, indexed: options.indexed === true }
  const row = await env.DB.prepare('select slug from published_notes where note_id = ? and space_id = ?')
    .bind(noteId, spaceId)
    .first<{ slug: string }>()
  const around = await aroundOf(env, found.space, chosen.byline)
  const drawn = await drawnOf(around, found.note, options.camera ?? null)
  if (!drawn) return missing(env, origin)
  const page = pageOf(drawn, env, {
    origin,
    base: true,
    canonical: `${siteOrigin(env) || origin}/p/${row ? encodeURIComponent(row.slug) : ''}`,
    indexed: chosen.indexed,
    theme,
    author: around.author,
  })
  return html(page, 200, { 'cache-control': 'private, no-store' })
}
export async function publishesFile(env: Env, space: Space, file: SpaceFile): Promise<boolean> {
  const around = await aroundOf(env, space, false)
  if (around.shut(space.id, file.path)) return false
  const wanted = blobUrl(file)
  for (const { note } of around.listed.slice(0, MOST_CHECKED)) {
    if (kindOf(note) === 'base') continue
    const drawn = await drawnOf(around, note)
    if (drawn?.body.includes(`="${wanted}`)) return true
  }
  return false
}
