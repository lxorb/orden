import { quietly } from '../../platform/src/api'
import { ANSWERED_LANGUAGES, DIAGRAM_LANGUAGES, RENDERED_LANGUAGES } from '@orden/markdown/diagrams'
import { codeBlocks, type EmbeddedNote, findLinks, type Wikilink } from '@orden/markdown'
import { loadFor } from '@orden/markdown/engines'
import { highlightedFence } from '@orden/markdown/highlight'
import { escapeAll } from '@orden/markdown/html'
import { embedKind } from '@orden/markdown/links'
import { drawDiagram } from './diagrams'
import { loadParsers, type Parser } from '../../highlight/src/api'
import type { Scheme } from '../../theme/src/api'

export type Fence = (code: string, language: string) => string | null
export async function prepareEmbeds(
  source: string,
  read: (target: string) => Promise<string | EmbeddedNote | null>,
): Promise<(link: Wikilink) => string | EmbeddedNote | null> {
  const wanted = new Set(
    findLinks(source)
      .filter((link) => link.embed && link.kind === 'wikilink' && link.target && embedKind(link.target) === null)
      .map((link) => link.target),
  )
  const bodies = new Map<string, string | EmbeddedNote>()
  await Promise.all(
    [...wanted].map(async (target) => {
      const body = await read(target).catch(quietly)
      if (body) bodies.set(target, body)
    }),
  )
  return (link) => bodies.get(link.target) ?? null
}
interface FenceOptions {
  highlight?: boolean
  query?: ((code: string, language: string) => Promise<string | null>) | undefined
  base?: boolean
  pictures?: boolean
}
export async function prepareNote(
  source: string,
  scheme: Scheme,
  read: ((target: string) => Promise<string | EmbeddedNote | null>) | undefined,
  options: FenceOptions = {},
): Promise<{ fence: Fence; embed?: (link: Wikilink) => string | EmbeddedNote | null }> {
  const embedded: string[] = []
  const embed = read
    ? await prepareEmbeds(source, async (target) => {
        const body = await read(target)
        if (body !== null) embedded.push(typeof body === 'string' ? body : body.text)
        return body
      })
    : undefined
  const fence = await prepareFences([source, ...embedded].join('\n\n'), scheme, options)
  return embed ? { fence, embed } : { fence }
}
export type Drawer = (...asked: Parameters<typeof drawDiagram>) => Promise<string>
export async function prepareFences(
  source: string,
  scheme: Scheme,
  options: FenceOptions = {},
  draw: Drawer = drawDiagram,
): Promise<Fence> {
  const blocks = codeBlocks(source)
  const diagrams = new Map<string, string>()
  const answers = new Map<string, string>()
  const languages = new Set<string>()
  const drawings = blocks
    .filter((block) => DIAGRAM_LANGUAGES.has(block.language))
    .map(async (block) => {
      const svg = await draw(block.code, block.language, scheme, 'document', options.pictures).catch(quietly)
      if (svg) diagrams.set(`${block.language}\n${block.code}`, svg)
    })
  const asking = options.query
  const answering = asking
    ? blocks
        .filter((block) => ANSWERED_LANGUAGES.has(block.language))
        .map(async (block) => {
          const html = await asking(block.code, block.language).catch(quietly)
          if (html)
            answers.set(
              `${block.language}
${block.code}`,
              html,
            )
        })
    : []
  for (const block of blocks) {
    if (block.language && !RENDERED_LANGUAGES.has(block.language)) languages.add(block.language)
  }
  const [parsers] = await Promise.all([
    options.highlight === false ? new Map<string, Parser>() : loadParsers(languages),
    loadFor(source),
    ...drawings,
    ...answering,
  ])
  return fenceFrom({ parsers, diagrams, answers, base: options.base === true })
}
export interface FencesFound {
  parsers: ReadonlyMap<string, Parser>
  diagrams: ReadonlyMap<string, string>
  answers?: ReadonlyMap<string, string>
  base?: boolean
}
export function fenceFrom(found: FencesFound): Fence {
  const { parsers, diagrams, answers } = found
  return (code, language) => {
    if (language === 'base' && found.base) {
      const words = escapeAll(code)
      return `<figure class="base-fence" data-base-code="${words}"><pre><code>${words}</code></pre></figure>\n`
    }
    if (ANSWERED_LANGUAGES.has(language)) {
      const rows = answers?.get(`${language}
${code}`)
      return rows === undefined ? null : `<figure class="query">${rows}</figure>\n`
    }
    if (DIAGRAM_LANGUAGES.has(language)) {
      const svg = diagrams.get(`${language}\n${code}`)
      return svg ? `<figure class="diagram" data-language="${language}">${svg}</figure>\n` : null
    }
    const parser = parsers.get(language)
    if (!parser) return null
    return highlightedFence(code, language, parser)
  }
}
