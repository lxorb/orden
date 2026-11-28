import {
  codeBlocks,
  documentTitle,
  findLinks,
  noteWithoutComments,
  renderMarkdown,
  type Wikilink,
} from '@orden/markdown'
import { diagramAlt, diagramFigure, diagramKey, isDiagram } from '@orden/markdown/diagrams'
import '@orden/markdown/eager'
import { askInChunks, escape, type Note, places, readFront } from '../../sync-server/src/api'
import { noteKey } from '../../sync-server-engine/src/api'
import { type Around, type Drawn, isMarkdown, nameOf, pictureAt, resolvers, stemOf } from './around'
import { blogFence } from './code'
import { keptCover } from './kept-cover'

const MOST_EMBEDDED = 20
const MOST_DIAGRAMS = 24
async function embedded(around: Around, source: string): Promise<(link: Wikilink) => string | null> {
  const byName = new Map<string, Note>()
  for (const { note } of around.listed) {
    if (!isMarkdown(note.path)) continue
    byName.set(nameOf(note.path), note)
    byName.set(`/${nameOf(note.path)}`, note)
  }
  const wanted = new Set<string>()
  for (const link of findLinks(source)) {
    if (!link.embed || link.kind !== 'wikilink' || !link.target) continue
    if (wanted.size >= MOST_EMBEDDED) break
    wanted.add(nameOf(link.target))
  }
  const bodies = new Map<string, string>()
  await Promise.all(
    [...wanted].map(async (name) => {
      const note = byName.get(name)
      if (!note) return
      const object = await around.env.NOTES.get(noteKey(around.space.id, note.id))
      if (object) bodies.set(name, noteWithoutComments(await object.text()))
    }),
  )
  return (link) => bodies.get(nameOf(link.target)) ?? null
}
async function heldDiagrams(around: Around, hashes: readonly string[]): Promise<Set<string>> {
  if (!hashes.length) return new Set<string>()
  const found = await askInChunks(hashes, async (chunk) => {
    const { results } = await around.env.DB.prepare(
      `select hash from blobs where user_id = ? and type = 'image/svg+xml'
        and hash in (${places(chunk.length)})`,
    )
      .bind(around.space.user_id, ...chunk)
      .all<{ hash: string }>()
    return results
  })
  return new Set(found.map((row) => row.hash))
}
async function diagramsIn(around: Around, source: string): Promise<Map<string, string>> {
  const fences = codeBlocks(source)
    .filter((one) => isDiagram(one.language))
    .slice(0, MOST_DIAGRAMS)
  if (!fences.length) return new Map<string, string>()
  const spaceId = around.space.id
  const named = await Promise.all(
    fences.map(async (one) => ({
      fence: one,
      light: await diagramKey(spaceId, one.language, one.code, 'light'),
      dark: await diagramKey(spaceId, one.language, one.code, 'dark'),
    })),
  )
  const held = await heldDiagrams(around, [...new Set(named.flatMap((one) => [one.light, one.dark]))])
  const drawn = new Map<string, string>()
  for (const { fence, light, dark } of named) {
    if (!held.has(light)) continue
    drawn.set(
      `${fence.language}\n${fence.code}`,
      diagramFigure(fence.language.toLowerCase(), diagramAlt(fence.code), {
        light: `/i/${light}.svg`,
        dark: held.has(dark) ? `/i/${dark}.svg` : null,
      }),
    )
  }
  return drawn
}
function firstPicture(html: string): string | undefined {
  const found = /<img\b[^>]*\ssrc="([^"]+)"/i.exec(html)?.[1]
  return found && /^(https?:\/\/|\/[^/])/i.test(found) ? found : undefined
}
export function titled(html: string, title: string, author: string | null): string {
  const cover = /^\s*<div class="orden-cover">[\s\S]*?<\/div>/.exec(html)?.[0] ?? ''
  const rest = html.slice(cover.length)
  const heading = /^\s*<h1\b[^>]*>[\s\S]*?<\/h1>/.exec(rest)?.[0]
  const byline = author ? `<p class="by">by ${escape(author)}</p>` : ''
  return heading
    ? cover + heading + byline + rest.slice(heading.length)
    : `${cover}<h1>${escape(title)}</h1>${byline}${rest}`
}
export async function markdownNote(around: Around, note: Note, text: string): Promise<Drawn> {
  const source = noteWithoutComments(text)
  const front = readFront(note.front)
  const drawn = await diagramsIn(around, source)
  const kept = keptCover(note.meta)
  const keptSrc = kept ? pictureAt(around, kept.src) : undefined
  const rendered = renderMarkdown(source, {
    escapeHtml: true,
    footnotes: true,
    toc: true,
    breaks: around.breaks,
    cover: kept ? (keptSrc ? { ...kept, src: keptSrc } : false) : true,
    code: (code, language) =>
      isDiagram(language) ? (drawn.get(`${language}\n${code}`) ?? null) : blogFence(code, language),
    ...resolvers(around, note.path),
    resolveEmbed: await embedded(around, source),
  })
  const title = front.title ?? documentTitle(source) ?? stemOf(note.path)
  return {
    title,
    body: titled(rendered, title, around.author),
    description: front.description ?? front.summary,
    image: pictureAt(around, front.image) ?? keptSrc ?? firstPicture(rendered),
    date: front.date,
  }
}
