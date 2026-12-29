import { type CodeBlock, codeBlocks, lexMarkdown, noteWithoutComments, withoutComments } from '@orden/markdown'
import { coverOf } from '@orden/markdown/cover'
import { diagramKey, isDiagram } from '@orden/markdown/diagrams'
import { frontMatterValue, stripFrontMatter } from '@orden/markdown/front-matter'
import { decodeTarget, foldName, isNoteTarget, isPdfTarget, withoutBlockIds } from '@orden/markdown/links'
import { metaFromText } from '@orden/sync-core'
import { now, sha256 } from './crypto'
import { NAMES_REV } from './site/front'
import type { Env } from './types'

export const RESTAMP = 'on conflict(user_id, hash) do update set since = max(since, excluded.since)'
const FRONT_PICTURES = ['image'] as const
const PICTURE = /\/i\/([a-f0-9]{64})(?:\.[a-z0-9]+)?(?:[?#].*)?$/i
const ANYWHERE = /\/i\/([a-f0-9]{64})(?![a-f0-9])/gi
const ASSET_NAMED = /(?<![0-9a-z])([0-9a-f]{16}\.[0-9a-z]{1,10})(?![0-9a-z])/gi
export const hashNamed = (n: string): string =>
  `(${n}.kind = 'file' and ${n}.path like 'assets/%' and instr(substr(${n}.path, 8), '/') = 0
    and lower(${n}.name) like substr(${n}.hash, 1, 16) || '.%')`
export function assetsNamedIn(source: string): Set<string> {
  const found = new Set<string>()
  for (const match of source.matchAll(ASSET_NAMED)) if (match[1]) found.add(match[1].toLowerCase())
  return found
}
async function assetsShown(env: Env, spaceId: string, source: string): Promise<string[]> {
  const named = [...assetsNamedIn(source)]
  if (!named.length) return []
  const { results } = await env.DB.prepare(
    `select distinct hash from notes
      where space_id = ?1 and kind = 'file' and lower(name) in (select value from json_each(?2))
        and substr(hash, 1, 16) = substr(lower(name), 1, 16)`,
  )
    .bind(spaceId, JSON.stringify(named))
    .all<{ hash: string }>()
  return results.map((one) => one.hash)
}
export const pictureHash = (address: string): string | undefined => PICTURE.exec(address.trim())?.[1]?.toLowerCase()
export function picturesOfMeta(meta: Readonly<Record<string, string>> | null | undefined): string[] {
  return Object.values(meta ?? {}).flatMap((said) => pictureHash(said) ?? [])
}
export type Way = 'named' | 'beside' | 'pictured'
const written = (way: Way, target: string): string => `${way}\n${foldName(target.trim())}`
export function wayWritten(name: string): [Way, string] {
  const end = name.indexOf('\n')
  return [name.slice(0, end) as Way, name.slice(end + 1)]
}
export const DIAGRAM = 'svg/'
const MOST_DIAGRAMS = 24
export function diagramsNamed(
  spaceId: string,
  source: string,
): Promise<{ fence: CodeBlock; light: string; dark: string }[]> {
  const fences = codeBlocks(source).filter((one) => isDiagram(one.language))
  return Promise.all(
    fences.slice(0, MOST_DIAGRAMS).map(async (fence) => ({
      fence,
      light: await diagramKey(spaceId, fence.language, fence.code, 'light'),
      dark: await diagramKey(spaceId, fence.language, fence.code, 'dark'),
    })),
  )
}
export function picturesOf(source: string, liveHtml = false): Set<string> {
  const found = new Set<string>()
  const add = (address: string | null | undefined) => {
    const hash = address ? pictureHash(address) : undefined
    if (hash) found.add(hash)
  }
  const link = (target: string | undefined, way: Way) => {
    if (target && isNoteTarget(target) && isPdfTarget(target)) found.add(written(way, target))
  }
  const picture = (address: string | undefined, way: Way = 'pictured') => {
    add(address)
    link(address, way)
  }
  const html = liveHtml
    ? (markup: string) => {
        const plain = decoded(markup).replace(/[\t\n\f\r ]+/g, '')
        for (const match of plain.matchAll(ANYWHERE)) if (match[1]) found.add(match[1].toLowerCase())
      }
    : (markup: string) => {
        for (const address of drawnByHtml(markup)) add(address)
      }
  const canvas = cardsOf(source)
  if (canvas) {
    for (const card of canvas) {
      if (card.type === 'file') picture(card.file, 'named')
      add(card.background)
      if (typeof card.text === 'string') {
        for (const hash of picturesOf(card.text, liveHtml)) found.add(hash)
      }
    }
    return found
  }
  picture(coverOf(source)?.src)
  for (const key of FRONT_PICTURES) add(frontMatterValue(source, key))
  const tokens = lexMarkdown(withoutComments(withoutBlockIds(stripFrontMatter(source))))
  visit(tokens, picture, html, link)
  return found
}
function visit(
  value: unknown,
  picture: (address: string | undefined, way?: Way) => void,
  html: (markup: string) => void,
  link: (target: string | undefined, way: Way) => void,
): void {
  if (Array.isArray(value)) {
    for (const one of value) visit(one, picture, html, link)
    return
  }
  if (!value || typeof value !== 'object') return
  const token = value as { type?: unknown; href?: unknown; text?: unknown; link?: unknown }
  if (token.type === 'code' || token.type === 'codespan') return
  if (token.type === 'image' && typeof token.href === 'string') picture(token.href)
  if (token.type === 'link' && typeof token.href === 'string') {
    link(decodeTarget(token.href.split('#')[0]?.trim() ?? ''), 'beside')
  }
  if (token.type === 'html' && typeof token.text === 'string') {
    html(token.text)
  }
  if (token.type === 'embed' || token.type === 'wikilink') {
    const said = token.link as { embed?: boolean; target?: string } | undefined
    if (said?.embed) picture(said.target, 'named')
    else link(said?.target, 'named')
  }
  for (const inner of Object.values(token)) {
    if (inner && typeof inner === 'object') visit(inner, picture, html, link)
  }
}
interface Card {
  type: unknown
  file: string | undefined
  background: string | undefined
  text: unknown
}
function cardsOf(source: string): Card[] | null {
  if (!source.trimStart().startsWith('{')) return null
  try {
    const parsed = JSON.parse(source) as { nodes?: unknown }
    if (!Array.isArray(parsed.nodes)) return null
    return parsed.nodes
      .filter((node): node is Record<string, unknown> => !!node && typeof node === 'object')
      .map((node) => ({
        type: node.type,
        file: typeof node.file === 'string' ? node.file : undefined,
        background: typeof node.background === 'string' ? node.background : undefined,
        text: node.text,
      }))
  } catch {
    return null
  }
}
export async function keepPictures(
  env: Env,
  note: { id: string; space_id: string },
  content: string,
  vouch = false,
  unvouched: readonly string[] = [],
): Promise<boolean> {
  try {
    const live = await htmlIsLive(env, note.space_id)
    const { results: before } = await env.DB.prepare('select hash from note_pictures where note_id = ?')
      .bind(note.id)
      .all<{ hash: string }>()
    const row = await env.DB.prepare('select meta from notes where id = ?')
      .bind(note.id)
      .first<{ meta: string | null }>()
    const pictures = picturesOf(content, live)
    for (const hash of picturesOfMeta(metaFromText(row?.meta))) pictures.add(hash)
    for (const hash of await assetsShown(env, note.space_id, content)) pictures.add(hash)
    const shown = live ? pictures : new Set([...pictures, ...picturesOf(content, true)])
    const drawn = (await diagramsNamed(note.space_id, noteWithoutComments(content)))
      .flatMap((one) => [one.light, one.dark])
      .map((hash) => DIAGRAM + hash)
    const blocked = new Set(unvouched)
    for (const hash of await assetsShown(env, note.space_id, unvouched.join(' '))) blocked.add(hash)
    const named = JSON.stringify([...pictures, ...drawn])
    const fresh = [...pictures].filter((hash) => !blocked.has(hash) && !before.some((one) => one.hash === hash))
    const vouched = [...drawn, ...(vouch ? fresh : [])]
    await env.DB.batch([
      env.DB.prepare(
        `insert into unused_blobs (user_id, hash, since)
           select distinct b.user_id, b.hash, ?3
             from note_pictures p
             join notes n on n.id = p.note_id
             join spaces sp on sp.id = n.space_id
             join blobs b on b.hash = p.hash
            where p.note_id = ?1 and p.hash not in (select value from json_each(?2))
              and (b.user_id = sp.user_id
                   or exists (select 1 from space_members m join users u on u.email = m.email
                               where m.space_id = sp.id and u.id = b.user_id))
         ${RESTAMP}`,
      ).bind(note.id, JSON.stringify([...shown]), now()),
      env.DB.prepare('delete from note_pictures where note_id = ?').bind(note.id),
      env.DB.prepare(
        `insert or ignore into note_pictures (note_id, hash)
           select ?1, value from json_each(?2)`,
      ).bind(note.id, named),
      env.DB.prepare(
        `delete from vouched_pictures
          where note_id = ?1 and hash not in (select value from json_each(?2))`,
      ).bind(note.id, named),
      env.DB.prepare('update notes set front_rev = ?3 where id = ?1 and hash = ?2 and front_rev < ?3').bind(
        note.id,
        await sha256(content),
        NAMES_REV,
      ),
      ...(vouched.length
        ? [
            env.DB.prepare(
              `insert or ignore into vouched_pictures (note_id, hash)
                 select ?1, value from json_each(?2)`,
            ).bind(note.id, JSON.stringify(vouched)),
          ]
        : []),
    ])
    return true
  } catch {
    await env.DB.prepare('update notes set front_rev = 0 where id = ?')
      .bind(note.id)
      .run()
      .catch(() => undefined)
    return false
  }
}
export async function htmlIsLive(env: Env, spaceId: string): Promise<boolean> {
  const shared = await env.DB.prepare(
    `select 1 as one from space_members where space_id = ?1
     union all select 1 from space_links where space_id = ?1
     union all select 1 from guest_members where space_id = ?1
     limit 1`,
  )
    .bind(spaceId)
    .first()
  return !shared
}
export function forgetPictures(env: Env, noteId: string): D1PreparedStatement {
  return env.DB.prepare('delete from note_pictures where note_id = ?').bind(noteId)
}
const DRAWN = new Set(['src', 'srcset', 'poster', 'style'])
function drawnByHtml(html: string): string[] {
  const found: string[] = []
  let at = 0
  while ((at = html.indexOf('<', at)) !== -1) {
    const name = /^<([a-zA-Z][\w:-]*)/.exec(html.slice(at, at + 64))
    if (!name) {
      at += 1
      continue
    }
    at += name[0].length
    while (at < html.length && html[at] !== '>') {
      const attribute = /^[\s/]*([^\s"'>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]*)))?/.exec(html.slice(at))
      if (!attribute?.[0]) {
        at += 1
        continue
      }
      at += attribute[0].length
      const key = attribute[1]?.toLowerCase() ?? ''
      const value = decoded(attribute[2] ?? attribute[3] ?? attribute[4] ?? '')
      if (!DRAWN.has(key)) continue
      if (key === 'src' || key === 'poster') found.push(value)
      if (key === 'srcset') {
        for (const candidate of value.split(',')) found.push(candidate.trim().split(/\s+/)[0] ?? '')
      }
      if (key === 'style') {
        for (const match of value.matchAll(/url\(\s*["']?([^"')]+)/gi)) found.push(match[1] ?? '')
      }
    }
  }
  return found
}
const NAMED: Record<string, string> = {
  amp: '&',
  sol: '/',
  colon: ':',
  period: '.',
  quot: '"',
  apos: "'",
  lt: '<',
  gt: '>',
  lpar: '(',
  rpar: ')',
  tab: '\t',
  newline: '\n',
  nbsp: '\u00a0',
}
function decoded(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);?/gi, (whole, said: string) => {
    if (said.startsWith('#')) {
      const code = said[1] === 'x' || said[1] === 'X' ? parseInt(said.slice(2), 16) : parseInt(said.slice(1), 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : whole
    }
    return NAMED[said.toLowerCase()] ?? whole
  })
}
