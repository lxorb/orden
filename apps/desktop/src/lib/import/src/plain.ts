import { plainWords } from '@orden/markdown/escapes'
import { bareOf, headingMark } from '@orden/markdown/lead'
import { rowsOf } from '@orden/markdown/links'
import { taskAt } from '@orden/markdown/tasks'
import type { LinkFormat } from '../../link-format/src/api'
import { htmlLine } from './counted'
import { folderPlan, isNoteFile } from './folder'
import type { Meta } from './meta'
import { keptName, Names, safeName, safeParts, withoutNotionId } from './names'
import type { FormatId, ImportPlan } from './plan'
import type { Source } from './sources'
import { pageMarkdown } from './from-page'

const HTML = /\.(html?|xhtml)$/i
const TEXT = /\.txt$/i
const PLAIN_TEXT: ReadonlySet<FormatId> = new Set(['apple-notes'])
const MARKDOWN_SAYS = [
  /^>[ \t]/m,
  /\[[^\]\n]+\]\([^)\s]+\)/,
  /\[\[[^\]\n]+\]\]/,
  /(\*\*|__)\S[^\n]*?\S\1/,
  /(^|\s)\*\S(?:[^*\n]*\S)?\*(?=[\s.,;:!?)]|$)/m,
  /(^|[\s("'])_\S[^_\n]*\S_(?=[\s.,;:!?)"'\]-]|$)/m,
  /(^|[\s("'])~~\S(?:[^~\n]*\S)?~~(?=[\s.,;:!?)"'\]-]|$)/m,
]
const opensMarkdown = (line: string): boolean =>
  (headingMark(line) !== '' && bareOf(line).trim() !== '') || /[ x]/i.test(taskAt(line)?.mark ?? '')
const saysMarkdown = (text: string): boolean =>
  MARKDOWN_SAYS.some((pattern) => pattern.test(text)) ||
  rowsOf(text).some(({ text: line, code }) => code?.fenced ?? opensMarkdown(line))
function textWords(text: string, format: FormatId | undefined): string {
  const plain = format !== undefined && PLAIN_TEXT.has(format)
  return !plain && saysMarkdown(text) ? text : plainWords(text)
}
const BUNDLE_TEXT = /\.textbundle\/text\.(md|markdown|txt)$/i
export interface PlainOptions {
  format?: FormatId
  skip?: (path: string) => boolean
  words?: (text: string, source: Source) => string
  meta?: (source: Source) => Meta | undefined
  asTheyAre?: boolean
  links?: LinkFormat | undefined
}
export async function readPlain(sources: readonly Source[], options: PlainOptions = {}): Promise<ImportPlan> {
  const names = new Names()
  let html = 0
  const note = (path: string) => (options.asTheyAre ? /\.(md|markdown)$/i.test(path) : isNoteFile(path))
  const target = (source: Source): string | null => {
    if (options.skip?.(source.path)) return null
    const path = options.asTheyAre
      ? (placedPath(source.path, undefined, keptName)?.trimStart() ?? null)
      : placedPath(source.path, withoutNotionId)
    if (path === null) return null
    if (HTML.test(path) && !options.asTheyAre) return path.replace(HTML, '.md')
    return note(path) ? path.replace(/\.txt$/i, '.md') : path
  }
  for (const source of sources) {
    if (target(source) === source.path) names.keep(source.path)
  }
  const plan = await folderPlan(sources, {
    format: options.format ?? 'markdown',
    links: options.links,
    place: (source) => {
      const path = target(source)
      if (path === null) return { to: null }
      const to = names.free(path, path === source.path)
      if (HTML.test(source.path) && !options.asTheyAre) {
        html += 1
        return { to, read: (text) => ({ text: pageMarkdown(text), title: null }) }
      }
      if (!note(path)) return { to }
      return {
        to,
        read: (text, at) => {
          const said = TEXT.test(at.path) ? textWords(text, options.format) : text
          const words = options.words?.(said, at) ?? said
          return {
            text: words,
            title: null,
            meta: options.meta?.(at) ?? {},
            kept: options.asTheyAre === true,
            own: true,
          }
        },
      }
    },
  })
  plan.lost.push(...htmlLine(html))
  return plan
}
function placedPath(
  path: string,
  each?: (part: string) => string,
  named: (part: string, extension?: string) => string = safeName,
): string | null {
  if (BUNDLE_TEXT.test(path)) {
    const bundle = path.replace(/\/text\.(md|markdown|txt)$/i, '')
    return `${safeParts(bundle.replace(/\.textbundle$/i, ''), each, named)}.md`
  }
  const inside = /\.textbundle\/(.*)$/i.exec(path)
  if (inside) {
    const rest = inside[1] ?? ''
    if (/^info\.json$/i.test(rest)) return null
    return safeParts(rest, each, named)
  }
  return safeParts(path, each, named)
}
