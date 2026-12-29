import { documentTitle, findLinks, noteWithoutComments, renderMarkdown, type Wikilink } from '@orden/markdown'
import { diagramAlt, diagramFigure, isDiagram } from '@orden/markdown/diagrams'
import '@orden/markdown/eager'
import { namesOnly } from '@orden/markdown/links'
import { among, diagramsNamed, escape, type Note, readFront } from '../../sync-server/src/api'
import { isMarkdown } from '../../sync-server-engine/src/api'
import { type Around, type Drawn, nameOf, pictureAt, publicText, resolvers, stemOf } from './around'
import { blogFence } from './code'
import { keptCover } from './kept-cover'

const MOST_EMBEDDED = 20
export function embeddedIn(pages: Around['pages'], text: string): Map<string, Note> {
  const wanted = new Set<string>()
  for (const link of findLinks(noteWithoutComments(text))) {
    if (!link.embed || link.kind !== 'wikilink' || !link.target) continue
    if (wanted.size >= MOST_EMBEDDED) break
    wanted.add(nameOf(link.target))
  }
  const found = [...wanted].map((name) => [name, pages.get(name)?.note] as const)
  return new Map(found.flatMap(([name, note]) => (note && isMarkdown(note.path) ? [[name, note]] : [])))
}
async function embedded(around: Around, text: string): Promise<(link: Wikilink) => string | null> {
  const bodies = await Promise.all(
    [...embeddedIn(around.pages, text)].map(
      async ([name, note]) => [name, noteWithoutComments(await publicText(around.env, around.space.id, note))] as const,
    ),
  )
  const byName = new Map(bodies)
  return (link) => byName.get(nameOf(link.target)) ?? null
}
async function heldDiagrams(around: Around, hashes: readonly string[]): Promise<Set<string>> {
  const found = await among<{ hash: string }>(
    around.env,
    hashes,
    `select hash from blobs where user_id = ?2 and type = 'image/svg+xml'
        and hash in (select value from json_each(?1))`,
    around.space.user_id,
  )
  return new Set(found.map((row) => row.hash))
}
async function diagramsIn(around: Around, source: string): Promise<Map<string, string>> {
  const named = await diagramsNamed(around.space.id, source)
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
  const front = readFront(namesOnly(note.front ?? ''))
  const drawn = await diagramsIn(around, source)
  const kept = keptCover(note.meta)
  const keptSrc = kept ? pictureAt(around, kept.src, note.path) : undefined
  const rendered = renderMarkdown(source, {
    escapeHtml: true,
    footnotes: true,
    toc: true,
    cover: kept ? (keptSrc ? { ...kept, src: keptSrc } : false) : true,
    code: (code, language) =>
      isDiagram(language) ? (drawn.get(`${language}\n${code}`) ?? null) : blogFence(code, language),
    ...resolvers(around, note.path),
    resolveEmbed: await embedded(around, text),
  })
  const title = front.title ?? documentTitle(source) ?? stemOf(note.path)
  return {
    title,
    body: titled(rendered, title, around.author),
    description: front.description ?? front.summary,
    image: pictureAt(around, front.image, note.path) ?? keptSrc ?? firstPicture(rendered),
    date: front.date,
  }
}
