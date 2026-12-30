import { escapeAll } from '@orden/markdown/html'
import { CODE_PALETTE } from '@orden/editor'
import {
  type EmbeddedNote,
  frontMatterValue,
  type PictureResolver,
  renderMarkdown,
  type Wikilink,
} from '@orden/markdown'
import { exportCss, tokensCss } from '@orden/themes/raw'
import { inScheme } from '@orden/themes/write'
import type { PageLook, Scheme } from '../../theme/src/api'
import { attachmentsMissing, busy } from '../../ui-kit/src/api'
import { asked, invoke, isDesktop } from '../../platform/src/api'
import { type Fence, prepareNote } from '../../fences/src/api'
import { titleOf } from './document'
import {
  pageCss,
  pageSetupFor,
  runningDate,
  withRunningText,
  chooseTarget,
  CONTENT_POLICY,
  INLINED_POLICY,
  inlinedOnly,
} from '../../files-out/src/api'
import { PANDOC_FORMATS, type PandocFormat } from '../../export-formats/src/api'
import { paletteCss } from '../../highlight/src/api'
import { mathCss } from './math-fonts'
import { DEFAULT_PAGE_SETUP, type DialogAnswer, type PageSetup } from '@orden/contracts'
import { diskPathOf } from '../../web-backend/src/api'

export interface HtmlOptions {
  bare?: boolean
  policy?: string
  pictures?: PictureResolver
  scheme?: Scheme
  css?: string
  paper?: PageLook | undefined
  page?: PageSetup
  date?: string
  fence?: Fence
  readNote?: (target: string) => Promise<string | EmbeddedNote | null>
  embed?: (link: Wikilink) => string | EmbeddedNote | null
  escapeHtml?: boolean
}
const worn = ({ scheme = 'light', css = '' }: Partial<PageLook>): string => inScheme(`${tokensCss}\n${css}`, scheme)
export const buildBody = (source: string, options: HtmlOptions = {}): string =>
  renderMarkdown(source, {
    footnotes: true,
    toc: true,
    cover: true,
    blockAnchors: true,
    resolveLink: ({ target }, from) => (target === '' && !from ? { href: '' } : null),
    ...(options.fence ? { code: options.fence } : {}),
    ...(options.embed ? { resolveEmbed: options.embed } : {}),
    ...(options.pictures ? { resolvePicture: options.pictures } : {}),
    ...(options.escapeHtml ? { escapeHtml: true } : {}),
  })
const laidOut = (body: string, source: string, options: HtmlOptions): string =>
  [
    mathCss(body),
    exportCss,
    paletteCss(CODE_PALETTE),
    pageCss(pageSetupFor(source, options.page ?? DEFAULT_PAGE_SETUP)),
  ].join('\n')
export const buildStyles = (body: string, source: string, options: HtmlOptions = {}): string =>
  `${laidOut(body, source, options)}\n${worn(options)}`
export function buildHtml(source: string, name: string, options: HtmlOptions = {}): string {
  const title = titleOf(source, name)
  const author = frontMatterValue(source, 'author')
  const lang = frontMatterValue(source, 'lang') ?? 'en'
  const body = buildBody(source, options)
  const meta = [
    '<meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="${options.policy ?? CONTENT_POLICY}">`,
    author ? `<meta name="author" content="${escapeAll(author)}">` : '',
    `<title>${escapeAll(title)}</title>`,
  ]
    .filter(Boolean)
    .join('\n')
  if (options.bare) {
    return `<!doctype html>\n<html lang="${escapeAll(lang)}">\n<head>\n${meta}\n</head>\n<body>\n${body}</body>\n</html>\n`
  }
  const scheme = options.scheme ?? 'light'
  const setup = pageSetupFor(source, options.page ?? DEFAULT_PAGE_SETUP)
  const date = runningDate(source, options.date)
  const { paper } = options
  const looks = paper && paper.scheme !== scheme ? { screen: options, print: paper } : { all: options }
  const styles = Object.entries(looks).map(([on, look]) => `<style media="${on}">\n${worn(look)}\n</style>`)
  const page = withRunningText(`<div id="write">\n${body}</div>\n`, setup, title, date)
  return `<!doctype html>
<html lang="${escapeAll(lang)}" data-theme="${scheme}" data-pointer="hand">
<head>
${meta}
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="generator" content="Orden">
<style>
${laidOut(body, source, options)}
</style>
${styles.join('\n')}
</head>
<body>
${page}</body>
</html>
`
}
export async function renderNote(source: string, name: string, options: HtmlOptions = {}): Promise<string> {
  const prepared = await prepareNote(source, options.scheme ?? 'light', options.readNote, {
    highlight: !options.bare,
  })
  const built = buildHtml(source, name, { ...options, ...prepared })
  return options.policy === INLINED_POLICY ? inlinedOnly(built) : built
}
export async function exportPandoc(
  source: string,
  name: string,
  format: PandocFormat,
  note: string | null = null,
  answer: DialogAnswer | undefined,
) {
  if (!isDesktop) return
  const spec = PANDOC_FORMATS.find((entry) => entry.id === format)
  if (!spec) return
  const target = await chooseTarget(name, spec.extension, spec.label, answer)
  if (!target) return
  const at = note === null ? null : await diskPathOf(note)
  const missing = await asked(() => invoke('run_pandoc', { source, output: target, format, note: at }))
  if (missing === null) return
  if (missing.length) {
    busy.failed(attachmentsMissing(missing.length))
  }
  return target
}
