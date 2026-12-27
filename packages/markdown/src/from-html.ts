import TurndownService from 'turndown'
import { gfm } from 'turndown-plugin-gfm'
import { escapeText } from './escapes'
import { blockParser } from './grammar'
import { HIGHLIGHT_COLOURS } from './highlights'
import { appHref, safeHref, safeSrc } from './html'
import { codeTagged, marked, SEAM } from './marks'
import { tagNameAt } from './tags'
import { taskWords } from './task-line'

const ESCAPED_FIELD = /\\\[([^[\]\\]*?::[^[\]\\]*?)\\\](?!\()/g
const withFields = (words: string): string => words.replace(ESCAPED_FIELD, '[$1]')
export const NEVER =
  'script style noscript template head meta link title iframe object embed button select textarea svg canvas video audio'.split(
    ' ',
  )
const CONTROL_WORDS = new Set(['label', 'legend', 'option', 'button', 'select', 'textarea'])
const NOT_A_FIELD = new Set(['hidden', 'submit', 'button', 'image', 'reset'])
const WORDS_A_FIELD = 20
export function formSays(form: Node): boolean {
  let words = 0
  let fields = 0
  const walk = (node: Node) => {
    for (const one of node.childNodes) {
      if (one.nodeType === 3) words += (one.textContent ?? '').split(/\s+/).filter(Boolean).length
      if (one.nodeType !== 1) continue
      const name = one.nodeName.toLowerCase()
      if (name === 'img' || name === 'picture') words += WORDS_A_FIELD
      if (name === 'textarea' || name === 'select') fields++
      if (name === 'input') {
        const type = (one as Element).getAttribute('type')?.toLowerCase() ?? 'text'
        if (!NOT_A_FIELD.has(type)) fields++
      }
      if (!CONTROL_WORDS.has(name) && !NEVER.includes(name)) walk(one)
    }
  }
  walk(form)
  return fields === 0 ? words > 0 : words >= fields * WORDS_A_FIELD
}
export interface FromHtmlOptions {
  image?: (source: string, alt: string) => string
  fileTargets?: boolean
  appTargets?: boolean
  mediaLinks?: boolean
  plainTasks?: boolean
}
const MEDIA: Record<string, string> = {
  video: 'src',
  audio: 'src',
  embed: 'src',
  iframe: 'src',
  object: 'data',
}
function mediaLink(node: Element, options: FromHtmlOptions): string {
  const attribute = MEDIA[node.nodeName.toLowerCase()] ?? 'src'
  const source = (node.getAttribute(attribute) ?? node.querySelector('source[src]')?.getAttribute('src') ?? '').trim()
  if (!source || !mayPointAt(source, options)) return ''
  const name = source.split(/[?#]/)[0]?.split('/').pop() ?? ''
  let shown = name
  try {
    shown = decodeURIComponent(name)
  } catch {
    // Not an escape after all; the name is shown as it was written.
  }
  const words = escapeText((shown || source).replace(/\s+/g, ' '))
  return `\n\n[${words}](${destination(source)})\n\n`
}
function texOf(maths: Element): string {
  const said =
    maths.getAttribute('data-tex') ??
    maths.querySelector('annotation[encoding="application/x-tex"]')?.textContent ??
    maths.getAttribute('alttext') ??
    ''
  return angled(said.replace(/\s+/g, ' ').trim())
}
const saysAFormula = (node: Element): boolean => node.nodeName.toLowerCase() === 'math' || node.hasAttribute('data-tex')
function drawnBeside(node: Element): boolean {
  if (node.getAttribute('aria-hidden') !== 'true') return false
  return !!node.parentElement?.querySelector('math, [data-tex]')
}
function saysWords(node: Node): boolean {
  if (node.nodeType === 3) return !!node.nodeValue?.trim()
  if (node.nodeType !== 1 || drawnBeside(node as Element)) return false
  for (let kid = node.firstChild; kid; kid = kid.nextSibling) {
    if (saysWords(kid)) return true
  }
  return false
}
function holdsOnly(parent: Element, one: Node): boolean {
  for (let kid = parent.firstChild; kid; kid = kid.nextSibling) {
    if (kid !== one && saysWords(kid)) return false
  }
  return true
}
const angled = (tex: string): string => tex.replace(/</g, '\\lt ').replace(/>/g, '\\gt ')
const BESIDE_ROWS = new Set(['CAPTION', 'COLGROUP', 'COL'])
function firstBody(element: Element | null): boolean {
  if (element?.nodeName !== 'TBODY') return false
  for (let before = element.previousElementSibling; before; before = before.previousElementSibling) {
    if (BESIDE_ROWS.has(before.nodeName)) continue
    if (before.nodeName !== 'THEAD' || before.textContent.trim()) return false
  }
  return true
}
function headed(table: HTMLTableElement): boolean {
  const first = table.rows[0]
  if (!first) return false
  const parent = first.parentElement
  if (parent?.nodeName === 'THEAD') return true
  const looked = parent?.nodeName === 'TABLE' || firstBody(parent)
  return looked && first.previousElementSibling === null && [...first.cells].every((one) => one.nodeName === 'TH')
}
function alone(table: HTMLTableElement): boolean {
  const cells = table.rows[0]?.cells
  return table.rows.length === 1 && cells?.length === 1 && cells[0]?.nodeName === 'TD'
}
function spanOf(cell: Element): number {
  const said = Number(cell.getAttribute('colspan'))
  return Number.isInteger(said) && said > 1 ? Math.min(said, MOST_COLUMNS) : 1
}
const MOST_COLUMNS = 100
const MOST_ROWS_SPANNED = 1000
function rowsBelow(cell: Element): number {
  const said = Number(cell.getAttribute('rowspan'))
  return Number.isInteger(said) && said > 1 ? Math.min(said, MOST_ROWS_SPANNED) - 1 : 0
}
interface Gaps {
  before: Map<Element, number>
  after: Map<Element, number>
}
const gapsOfTable = new WeakMap<Element, Gaps>()
function gapsOf(table: HTMLTableElement): Gaps {
  const known = gapsOfTable.get(table)
  if (known) return known
  const gaps: Gaps = { before: new Map(), after: new Map() }
  const covered: number[] = []
  for (const row of Array.from(table.rows)) {
    let column = 0
    for (const cell of Array.from(row.cells)) {
      let skipped = 0
      while ((covered[column] ?? 0) > 0) {
        covered[column] = (covered[column] ?? 0) - 1
        column++
        skipped++
      }
      if (skipped) gaps.before.set(cell, skipped)
      const across = spanOf(cell)
      for (let over = 0; over < across; over++) covered[column + over] = rowsBelow(cell)
      column += across
    }
    let after = 0
    for (let at = column; at < covered.length; at++) {
      if ((covered[at] ?? 0) > 0) {
        covered[at] = (covered[at] ?? 0) - 1
        after = at + 1 - column
      }
    }
    if (after) gaps.after.set(row, after)
  }
  gapsOfTable.set(table, gaps)
  return gaps
}
const ALIGNED: ReadonlyMap<string, string> = new Map([
  ['left', ':--'],
  ['right', '--:'],
  ['center', ':-:'],
])
function emptyHeading(table: HTMLTableElement): string {
  const across = [...(table.rows[0]?.cells ?? [])].reduce((sum, one) => sum + spanOf(one), 0)
  return `|${'  |'.repeat(across)}\n|${' --- |'.repeat(across)}`
}
const LISTS = new Set(['UL', 'OL'])
const OWNS_A_LINE = new Set(['P', 'DIV', 'DD', 'LI', 'TD', 'TH', 'BLOCKQUOTE', 'SECTION', 'BODY'])
const HEADING = /^H[1-6]$/
function standsAlone(maths: Element): boolean {
  if (OWNS_A_LINE.has(maths.nodeName)) return true
  let one: Element = maths
  let over: Element | null = maths.parentElement
  while (over) {
    if (HEADING.test(over.nodeName)) return false
    if (!holdsOnly(over, one)) return false
    if (OWNS_A_LINE.has(over.nodeName)) return true
    one = over
    over = over.parentElement
  }
  return false
}
function fenceFor(code: string): string {
  const longest = [...code.matchAll(/`+/g)].reduce((most, run) => Math.max(most, run[0].length), 0)
  return '`'.repeat(Math.max(3, longest + 1))
}
const A_LANGUAGE = /^[\w+#.-]{1,24}$/
const THE_APP_S_OWN = new Set(['ai', 'query'])
function languageOf(pre: Element): string {
  const code = pre.querySelector('code')
  for (const one of [pre, code]) {
    const named = one?.getAttribute('data-language') ?? one?.getAttribute('data-lang') ?? ''
    const first = named.trim().split(/\s+/)[0]
    if (first) return named_(first)
  }
  const classes = `${pre.className} ${code?.className ?? ''}`
  return named_(/(?:language|lang)-(\S+)/.exec(classes)?.[1] ?? '')
}
function named_(said: string): string {
  const language = said.toLowerCase()
  return A_LANGUAGE.test(language) && !THE_APP_S_OWN.has(language) ? said : ''
}
export interface Work {
  lists: number
  items: number
  walked: number
}
const nothing = (): Work => ({ lists: 0, items: 0, walked: 0 })
const work = nothing()
export function workDone(): Work {
  const done = { ...work }
  Object.assign(work, nothing())
  return done
}
function indexer(): (parent: Element | null, node: Node) => number {
  const counted = new WeakMap<Element, Map<Node, number>>()
  return (parent, node) => {
    if (!parent) return 0
    work.items += 1
    let places = counted.get(parent)
    if (!places) {
      work.lists += 1
      places = new Map()
      const kids = parent.children
      let items = 0
      for (const kid of Array.from(kids)) {
        work.walked += 1
        if (kid.nodeName === 'LI') places.set(kid, items++)
      }
      counted.set(parent, places)
    }
    return places.get(node) ?? 0
  }
}
function altOf(image: Element): string {
  const words = (image.getAttribute('alt') ?? '').replace(/\s+/g, ' ').trim()
  if (image.closest('a')) {
    return words.replace(/\\/g, '/').replace(/\[/g, '(').replace(/\]/g, ')')
  }
  return words.replace(/([\\[\]])/g, '\\$1')
}
const IN_DESTINATION = /[\s\p{Cc}()<>\\"]/gu
const KEPT: Record<string, string> = { '(': '%28', ')': '%29' }
export const destination = (address: string): string =>
  address.replace(IN_DESTINATION, (character) => {
    return KEPT[character] ?? encodeURIComponent(character)
  })
function preformattedText(node: Node): string {
  if (node.nodeName === 'BR') return '\n'
  if (node.nodeType === 3) return node.nodeValue ?? ''
  if (node.nodeType !== 1) return ''
  return [...node.childNodes].map(preformattedText).join('')
}
const WORD_LIST = /mso-list\s*:\s*l\d+\s+level(\d+)/i
const WORD_LIST_MARK = /mso-list\s*:\s*ignore/i
const BLOCKS =
  'address,article,aside,blockquote,div,dl,figure,footer,form,h1,h2,h3,h4,h5,h6,header,hr,li,main,nav,ol,p,pre,section,table,ul'
const HEAVY = /(?:^|;)\s*font-weight\s*:\s*(?:bold|bolder|[6-9]00)\b/iu
const LIGHT = /(?:^|;)\s*font-weight\s*:\s*(?:normal|lighter|[1-5]00)\b/iu
const SLANTED = /(?:^|;)\s*font-style\s*:\s*(?:italic|oblique)\b/iu
const UPRIGHT = /(?:^|;)\s*font-style\s*:\s*normal\b/iu
const STRUCK = /(?:^|;)\s*text-decoration(?:-line)?\s*:[^;]*\bline-through\b/iu
const RAISED = /(?:^|;)\s*vertical-align\s*:\s*(super|sub)\b/iu
function joined(node: Element, side: -1 | 1): boolean {
  for (let next = side < 0 ? node.previousSibling : node.nextSibling; next;) {
    if (next.nodeType === 1) return true
    if (next.textContent?.trim()) return false
    next = side < 0 ? next.previousSibling : next.nextSibling
  }
  return false
}
const TAGS: Readonly<Record<string, string>> = {
  B: 'strong',
  STRONG: 'strong',
  I: 'em',
  EM: 'em',
  DEL: 'del',
  S: 'del',
  STRIKE: 'del',
  SUP: 'sup',
  SUB: 'sub',
  MARK: 'mark',
  U: 'u',
}
const holding = new WeakMap<Element, boolean>()
function holdsBlock(node: Element): boolean {
  const known = holding.get(node) ?? Array.from(node.children).some((one) => one.matches(BLOCKS) || holdsBlock(one))
  holding.set(node, known)
  return known
}
const inCode = (node: (ParentNode & { isCode?: boolean }) | null): boolean => node?.isCode === true
function tagsOf(node: Element): string[] {
  if (inCode(node) || holdsBlock(node)) return []
  const style = node.getAttribute('style') ?? ''
  const own = TAGS[node.nodeName]
  const bold = own === 'strong' ? !LIGHT.test(style) : HEAVY.test(style)
  const slanted = own === 'em' ? !UPRIGHT.test(style) : SLANTED.test(style)
  const tags = new Set<string>()
  if ((bold || slanted) && (own || !node.closest('h1,h2,h3,h4,h5,h6'))) {
    if (bold) tags.add('strong')
    if (slanted) tags.add('em')
  }
  if (STRUCK.test(style)) tags.add('del')
  const raised = RAISED.exec(style)?.[1]?.toLowerCase()
  if (raised) tags.add(raised.slice(0, 3))
  if (own && own !== 'strong' && own !== 'em') tags.add(own)
  return [...tags]
}
const around = (content: string, opening: string, closing: string): string =>
  content
    .split(/(\n\s*\n)/u)
    .map((words) => words.replace(/\S(?:[^]*\S)?/u, (said) => opening + said + closing))
    .join('')
function linkedBlocks(content: string, target: string): string {
  let fenced = false
  const blocks = content
    .trim()
    .split(/\n{2,}/u)
    .map((block) => {
      const closes = /(?:^|\n)`{3,}\s*$/u.test(block)
      if (fenced) {
        fenced = !closes
        return block
      }
      if (/^`{3,}/u.test(block)) {
        fenced = !/\n`{3,}\s*$/u.test(block)
        return block
      }
      if (block.includes('\n') || /^(?:-{3,}|\*{3,}|_{3,})$/u.test(block)) return block
      const found = /^(#{1,6} |> |(?:[-+*] |\d+[.)] )(?:\[[ x]\] )?)?(.*)$/u.exec(block.trim())
      return `${found?.[1] ?? ''}[${found?.[2] ?? ''}](${target})`
    })
  return `\n\n${blocks.join('\n\n')}\n\n`
}
function titleOf(link: Element): string {
  const title = (link.getAttribute('title') ?? '')
    .replace(/\s+/g, ' ')
    .replace(/(["\\])/g, '\\$1')
    .trim()
  return title ? ` "${title}"` : ''
}
function mayPointAt(said: string, options: FromHtmlOptions, picture = false): boolean {
  if (options.fileTargets === true && /^file:/i.test(said.trim())) return true
  if (picture) return safeSrc(said)
  if (options.appTargets === true && appHref(said)) return true
  return safeHref(said)
}
const CALLOUT_HEAD = ['callout-title', 'markdown-alert-title']
function calloutType(node: Element): string | null {
  const said = node.getAttribute('data-callout')
  if (node.classList.contains('callout') && said) return said
  if (!node.classList.contains('markdown-alert')) return null
  const named = Array.from(node.classList).find((one) => one.startsWith('markdown-alert-'))
  return named?.slice('markdown-alert-'.length) ?? null
}
const calloutHead = (node: Element): Element | null =>
  Array.from(node.children).find((one) => CALLOUT_HEAD.some((name) => one.classList.contains(name))) ?? null
const FOOTNOTE_LABEL = /^[^\]\s]+$/
function labelled(said: string | null | undefined): string | null {
  const label = said?.trim() ?? ''
  return FOOTNOTE_LABEL.test(label) ? label : null
}
function fromFragment(href: string, prefix: RegExp): string | null {
  const rest = href.replace(prefix, '')
  if (rest === href) return null
  try {
    return labelled(decodeURIComponent(rest))
  } catch {
    return labelled(rest)
  }
}
function footnoteRefLabel(node: Element): string | null {
  if (node.nodeName !== 'SUP' || node.children.length !== 1) return null
  const link = node.firstElementChild
  if (link?.nodeName !== 'A') return null
  const href = link.getAttribute('href') ?? ''
  if (link.hasAttribute('data-footnote-ref')) return fromFragment(href, /^#(?:user-content-)?fn-/)
  if (node.classList.contains('footnote-ref') && href.startsWith('#fn-')) {
    return labelled(link.textContent)
  }
  return null
}
const isBackLink = (node: Element): boolean =>
  node.nodeName === 'A' && (node.classList.contains('footnote-back') || node.hasAttribute('data-footnote-backref'))
function footnoteDefLabel(node: Element): string | null {
  if (node.nodeName !== 'LI') return null
  const own = Array.from(node.children).find((one) => one.classList.contains('footnote-back'))
  if (own && node.id.startsWith('fn-')) return labelled(own.textContent)
  if (!node.querySelector('a[data-footnote-backref]')) return null
  return fromFragment(`#${node.id}`, /^#(?:user-content-)?fn-/)
}
const quoted = (lines: readonly string[]): string => lines.map((line) => (line ? `> ${line}` : '>')).join('\n')
const FROM_A_SHEET = /<google-sheets-html-origin|\bdata-sheets-root\b|urn:schemas-microsoft-com:office:excel/i
const FROM_LIBREOFFICE = /<meta\b[^>]*\bcontent=["']?LibreOffice/i
const CALC_CELLS = /\bsd(?:val|num)=|<colgroup\b[^>]*\bwidth=/i
function fromASheet(html: string): boolean {
  return FROM_A_SHEET.test(html) || (FROM_LIBREOFFICE.test(html) && CALC_CELLS.test(html))
}
function converter(options: FromHtmlOptions, sheet: boolean): TurndownService {
  const heads = (table: HTMLTableElement) => sheet || headed(table)
  const service = new TurndownService({
    headingStyle: 'atx',
    hr: '---',
    bulletListMarker: '-',
    codeBlockStyle: 'fenced',
    fence: '```',
    emDelimiter: '*',
    strongDelimiter: '**',
    linkStyle: 'inlined',
    blankReplacement: (_content, node) => {
      if (options.mediaLinks === true && node.nodeName === 'OBJECT') return mediaLink(node, options)
      return (node as { isBlock?: boolean }).isBlock ? '\n\n' : ''
    },
  })
  service.use(gfm)
  service.escape = (text) => escapeText(text, { addresses: true }).replace(/\S(?=\s*$)/u, `$&${SEAM}`)
  service.remove((node) => {
    const name = node.nodeName.toLowerCase()
    return NEVER.includes(name) || (name === 'form' && !formSays(node))
  })
  if (options.mediaLinks === true)
    service.addRule('media', {
      filter: (node) => node.nodeName.toLowerCase() in MEDIA,
      replacement: (_content, node) => mediaLink(node, options),
    })
  service.remove((node) => drawnBeside(node))
  const indexIn = indexer()
  service.addRule('code', {
    filter: 'code',
    replacement: (content) => content && codeTagged(content.replace(/\r?\n|\r/g, ' ')),
  })
  service.addRule('marks', {
    filter: (node) =>
      node.nodeName in TAGS ||
      (node.nodeName === 'SPAN' && tagsOf(node).length > 0) ||
      (node.nodeName === 'CODE' && inCode(node.parentNode)),
    replacement: (content, node) => {
      const tags = tagsOf(node)
      const toned = HIGHLIGHT_COLOURS.some((one) => one.tone !== null && one.className === node.className)
      const opening = tags
        .map((tag) => (tag === 'mark' && toned ? `<mark class="${node.className}">` : `<${tag}>`))
        .join('')
      const closing = tags.map((tag) => `</${tag}>`).reverse()
      return around(content, opening, closing.join(''))
    },
  })
  service.addRule('heading', {
    filter: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'],
    replacement: (content, node) => {
      const words = content.replace(/\s*\n\s*/gu, ' ').trim()
      return `\n\n${'#'.repeat(Number(node.nodeName.charAt(1)))} ${words}\n\n`
    },
  })
  service.addRule('looseTask', {
    filter: (node) => {
      if ((node as HTMLInputElement).type !== 'checkbox') return false
      const words = node.parentElement
      return (
        words?.nodeName === 'P' &&
        words.parentElement?.nodeName === 'LI' &&
        words.parentElement.firstElementChild === words &&
        words.firstChild === node
      )
    },
    replacement: (_content, node) => ((node as HTMLInputElement).checked ? '[x] ' : '[ ] '),
  })
  service.addRule('list', {
    filter: ['ul', 'ol'],
    replacement: (content, node) => {
      const parent = node.parentNode
      const above = node.previousElementSibling?.nodeName === node.nodeName && joined(node, -1)
      const below = node.nextElementSibling?.nodeName === node.nodeName && joined(node, 1)
      if (parent?.nodeName === 'LI') {
        const after = parent.lastElementChild === node ? '' : below ? '\n' : '\n\n'
        return `\n${content}${after}`
      }
      return `${above ? '\n' : '\n\n'}${content}${below ? '\n' : '\n\n'}`
    },
  })
  service.addRule('listItem', {
    filter: 'li',
    replacement: (content, node, settings) => {
      const parent = node.parentNode as Element | null
      const ordered = parent?.nodeName === 'OL'
      const from = Number(parent?.getAttribute('start') ?? 1) || 1
      const at = indexIn(parent, node)
      const marker = ordered ? `${from + at}.` : (settings.bulletListMarker ?? '-')
      const indent = ' '.repeat(marker.length + 1)
      const body = content
        .replace(/^\n+/, '')
        .replace(/\n+$/, '\n')
        .replace(/\n/g, `\n${indent}`)
        .replace(/^(\[[ x]\])\s*/, '$1 ')
        .replace(/^(\[[ x]\] )([^\n]*)/, (line) => (options.plainTasks === true ? line : withFields(line)))
      const ended = body.replace(/\n[ \t]*$/, '\n')
      const ends = node.nextSibling && !ended.endsWith('\n') ? '\n' : ''
      return `${marker} ${ended}${ends}`
    },
  })
  service.addRule('strayList', {
    filter: (node) => LISTS.has(node.nodeName) && LISTS.has(node.parentNode?.nodeName ?? ''),
    replacement: (content, node, settings) => {
      const parent = node.parentNode as Element
      let item = node.previousSibling
      while (item && item.nodeName !== 'LI') item = item.previousSibling
      if (!item) return `\n\n${content}\n\n`
      const from = Number(parent.getAttribute('start') ?? 1) || 1
      const marker = parent.nodeName === 'OL' ? `${from + indexIn(parent, item)}.` : (settings.bulletListMarker ?? '-')
      const indent = ' '.repeat(marker.length + 1)
      const lines = content.replace(/^\n+|\n+$/g, '').replace(/\n/g, `\n${indent}`)
      return `${indent}${lines}\n`
    },
  })
  service.addRule('cell', {
    filter: ['th', 'td'],
    replacement: (content, node) => {
      const said = content
        .replace(/\s*\n+\s*/g, ' ')
        .replace(/\|/g, '\\|')
        .trim()
      const first = (node as Element).previousElementSibling === null
      const table = (node as Element).closest('table')
      if (table && alone(table)) return content.trim()
      const held = table ? (gapsOf(table).before.get(node) ?? 0) : 0
      return `${first ? '|' : ''}${'  |'.repeat(held)} ${said} |${'  |'.repeat(spanOf(node) - 1)}`
    },
  })
  service.addRule('row', {
    filter: 'tr',
    replacement: (content, node) => {
      const row = node as HTMLTableRowElement
      const table = row.closest('table')
      const heading = table !== null && table.rows[0] === row && heads(table)
      const after = table ? (gapsOf(table).after.get(row) ?? 0) : 0
      if (!heading || alone(table)) return `\n${content}${'  |'.repeat(after)}`
      const borders = [...row.cells].flatMap((one) => {
        const align = (one.getAttribute('align') ?? '').toLowerCase()
        const border = ALIGNED.get(align) ?? '---'
        return Array.from({ length: spanOf(one) }, () => border)
      })
      return `\n${content}\n| ${borders.join(' | ')} |`
    },
  })
  const captions = new WeakMap<Node, string>()
  service.addRule('caption', {
    filter: 'caption',
    replacement: (content, node) => {
      captions.set(node, content.replace(/\s*\n+\s*/g, ' ').trim())
      return ''
    },
  })
  service.addRule('table', {
    filter: (node) => node.nodeName === 'TABLE',
    replacement: (content, node) => {
      const table = node as HTMLTableElement
      const rows = content.replace(/^\n+/, '').trimEnd()
      const caption = table.caption ? (captions.get(table.caption) ?? '') : ''
      const above = caption ? `\n\n${caption}` : ''
      if (!rows) return above ? `${above}\n\n` : ''
      if (alone(table) || heads(table)) return `${above}\n\n${rows}\n\n`
      return `${above}\n\n${emptyHeading(table)}\n${rows}\n\n`
    },
  })
  service.addRule('preformatted', {
    filter: 'pre',
    replacement: (_content, node) => {
      const code = preformattedText(node).replace(/\n+$/, '')
      if (!code.trim()) return ''
      const fence = fenceFor(code)
      return `\n\n${fence}${languageOf(node)}\n${code}\n${fence}\n\n`
    },
  })
  service.addRule('maths', {
    filter: (node) => saysAFormula(node),
    replacement: (content, node) => {
      const tex = texOf(node)
      if (!tex) return content
      if (standsAlone(node)) return `\n\n$$\n${tex}\n$$\n\n`
      return `$${tex.replace(/(?<!\\)\$/g, '\\$')}$`
    },
  })
  service.addRule('link', {
    filter: (node) => node.nodeName === 'A' && !!node.getAttribute('href'),
    replacement: (content, node) => {
      const href = node.getAttribute('href') ?? ''
      if (inCode(node) || !mayPointAt(href, options)) return content
      const target = `${destination(href)}${titleOf(node)}`
      return holdsBlock(node) ? linkedBlocks(content, target) : around(content, '[', `](${target})`)
    },
  })
  service.addRule('tag', {
    filter: (node) => {
      const words = node.textContent
      return node.classList.contains('tag') && tagNameAt(words, 0) === words.slice(1)
    },
    replacement: (_content, node) => node.textContent,
  })
  service.addRule('picture', {
    filter: 'img',
    replacement: (_content, node) => {
      const source = node.getAttribute('src') ?? ''
      if (!source || !mayPointAt(source, options, true)) return ''
      const alt = altOf(node)
      return `![${alt}](${destination(options.image ? options.image(source, alt) : source)})`
    },
  })
  service.addRule('definitionList', {
    filter: 'dl',
    replacement: (content) => (content.trim() ? `\n\n${content.trim()}\n\n` : ''),
  })
  service.addRule('definitionTerm', {
    filter: 'dt',
    replacement: (content, node) => {
      const words = content.replace(/\s*\n+\s*/g, ' ').trim()
      const after = (node as Element).previousElementSibling?.nodeName === 'DD' ? '\n' : ''
      return words ? `${after}${words}\n` : ''
    },
  })
  service.addRule('definitionDetail', {
    filter: 'dd',
    replacement: (content) => {
      const words = content.replace(/\s*\n+\s*/g, ' ').trim()
      return words ? `: ${words}\n` : ''
    },
  })
  service.addRule('calloutHead', {
    filter: (node) => {
      const parent = node.parentElement
      return parent !== null && calloutType(parent) !== null && calloutHead(parent) === node
    },
    replacement: () => '',
  })
  service.addRule('callout', {
    filter: (node) => calloutType(node) !== null,
    replacement: (content, node) => {
      const type = calloutType(node) ?? 'note'
      const title = calloutHead(node)?.textContent.replace(/\s+/g, ' ').trim() ?? ''
      const sign = node.nodeName === 'DETAILS' ? (node.hasAttribute('open') ? '+' : '-') : ''
      const named = title && title.toLowerCase() !== type.toLowerCase() ? ` ${title}` : ''
      const body = content.replace(/^\n+|\n+$/g, '')
      return `\n\n${quoted([`[!${type}]${sign}${named}`, ...(body ? body.split('\n') : [])])}\n\n`
    },
  })
  service.addRule('footnoteBack', {
    filter: (node) => isBackLink(node),
    replacement: () => '',
  })
  service.addRule('footnoteHeading', {
    filter: (node) => node.id === 'footnote-label' && node.closest('section[data-footnotes]') !== null,
    replacement: () => '',
  })
  service.addRule('footnoteRef', {
    filter: (node) => footnoteRefLabel(node) !== null,
    replacement: (_content, node) => `[^${footnoteRefLabel(node) ?? ''}]`,
  })
  service.addRule('footnoteDef', {
    filter: (node) => footnoteDefLabel(node) !== null,
    replacement: (content, node) => {
      const words = content.replace(/^\n+|\n+$/g, '').replace(/\n/g, '\n    ')
      return `[^${footnoteDefLabel(node) ?? ''}]: ${words.trim()}\n`
    },
  })
  service.addRule('wordListMark', {
    filter: (node) => node.nodeType === 1 && WORD_LIST_MARK.test((node as Element).getAttribute('style') ?? ''),
    replacement: () => '',
  })
  service.addRule('wordListItem', {
    filter: (node) => node.nodeName === 'P' && WORD_LIST.test((node as Element).getAttribute('style') ?? ''),
    replacement: (content, node) => {
      const words = content.trim()
      if (!words) return ''
      const style = (node as Element).getAttribute('style') ?? ''
      const level = Number(WORD_LIST.exec(style)?.[1] ?? 1)
      const shown = (node as Element).querySelector('[style*="mso-list"]')?.textContent ?? ''
      const number = /^\s*(\d+)[.)]/.exec(shown)?.[1]
      const marker = number ? `${number}.` : '-'
      return `\n${'    '.repeat(Math.max(0, level - 1))}${marker} ${words}\n`
    },
  })
  return service
}
function tidy(markdown: string): string {
  const kept: string[] = []
  let fence: string | null = null
  for (const line of markdown.split('\n')) {
    if (fence !== null) {
      kept.push(line)
      if (new RegExp(`^\\s*${fence}\`*\\s*$`).test(line)) fence = null
      continue
    }
    fence = /^\s*(`{3,})/.exec(line)?.[1] ?? null
    const tidied = line.replace(/^[ \t]+$/, '')
    if (fence === null && tidied === '' && kept.at(-1) === '') continue
    kept.push(tidied)
  }
  return kept.join('\n').trim()
}
function plainTasked(written: string): string {
  let out = ''
  let at = 0
  blockParser.parse(written).iterate({
    enter({ name, from }) {
      if (name !== 'Task') return
      out += written.slice(at, from)
      const end = written.indexOf('\n', from)
      at = end < 0 ? written.length : end
      out += taskWords(written.slice(from, at))
    },
  })
  return out + written.slice(at)
}
export function htmlToMarkdown(html: string, options: FromHtmlOptions = {}): string {
  if (!html.trim()) return ''
  const written = marked(tidy(converter(options, fromASheet(html)).turndown(html)))
  return options.plainTasks === true ? plainTasked(written) : written
}
