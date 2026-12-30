import { unescaped } from './html'
import type { SyntaxNode } from '@lezer/common'
import { blockParser } from './grammar'
import { columnOf, holdersEnd, isHeading, quoteEnd } from './lead'
import { blockMark, parseWikilink, shownText, WIKILINK_INNER } from './links'
import { rowCells } from './table-row'
import { labelOf, linkTarget, wordTokens } from './inline'
import type { Align, Block, Code, Definitions, Item, List, Paragraph, Table, Word } from './tokens'

interface Holder {
  quotes: number
  column: number
}
type Prose = Paragraph['type']
const BLANK_LINE = /\n[ \t>]*\n/
const alignOf = (rule: string): Align =>
  /^:.*:$/.test(rule) ? 'center' : rule.endsWith(':') ? 'right' : rule.startsWith(':') ? 'left' : null

const EMBED_LINE = new RegExp(`^ {0,3}!\\[\\[(${WIKILINK_INNER})\\]\\][ \\t]*\\n?$`)
const CONTENTS = /^\[toc\][ \t]*\n?$/i
export interface Reading {
  names?: ReadonlyMap<number, string>
  breaks?: boolean
  toc?: boolean
}
function ownLine(raw: string, toc: boolean): Block | null {
  if (toc && CONTENTS.test(raw)) return { type: 'toc', raw }
  const link = parseWikilink(EMBED_LINE.exec(raw)?.[1] ?? '', true)
  return link && { type: 'embed', raw, text: shownText(link), link }
}
export function lexed(src: string, reading: Reading = {}): Block[] {
  return new Blocks(src.replace(/\r\n?/g, '\n'), reading).all()
}
class Blocks {
  private readonly links = new Map<string, ReturnType<typeof linkTarget>>()
  private readonly waiting: { words: string; tokens: Word[] }[] = []
  private readonly marks = new Map<number, string>()
  private readonly alone: { at: number; mark: string }[] = []
  constructor(
    private readonly src: string,
    private readonly reading: Reading,
  ) {
    this.mark(reading.names)
  }
  all(): Block[] {
    const tokens = this.read(blockParser.parse(this.src).topNode, { quotes: 0, column: 0 })
    for (const { words, tokens } of this.waiting)
      for (const one of wordTokens(words, this.links, this.reading.breaks)) tokens.push(one)
    return tokens
  }
  private inline(words: string): Word[] {
    const tokens: Word[] = []
    this.waiting.push({ words, tokens })
    return tokens
  }
  private mark(names?: ReadonlyMap<number, string>) {
    if (!names?.size) return
    let above = { at: 0, line: '' }
    for (const [row, line] of this.src.split('\n').entries()) {
      const id = names.get(row)
      const here = { at: row ? above.at + above.line.length + 1 : 0, line }
      const { at, line: words } = !line.slice(holdersEnd(line)) ? above : here
      const said = words.slice(holdersEnd(words))
      if (id && (!said || said.startsWith('[!') || isHeading(said))) this.alone.push({ at, mark: blockMark(id) })
      else if (id) this.marks.set(at, (this.marks.get(at) ?? '') + blockMark(id))
      above = here
    }
  }
  private unplaced(before: number): Block[] {
    const count = this.alone.findIndex(({ at }) => at > before)
    return this.alone
      .splice(0, count < 0 ? this.alone.length : count)
      .map(({ mark }) => ({ type: 'paragraph', raw: '', text: mark, tokens: this.inline(mark) }))
  }
  private read(parent: SyntaxNode, holder: Holder, prose: Prose = 'paragraph'): Block[] {
    const out: Block[] = []
    let above: SyntaxNode | null = null
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (node.name.endsWith('Mark')) continue
      const gap = above ? this.src.slice(above.to, node.from) : ''
      if (BLANK_LINE.test(gap)) out.push({ type: 'space', raw: gap })
      if (node.name === 'DefinitionDetail') this.define(out, above ?? node, node)
      else {
        if (above || !parent.parent) out.push(...this.unplaced(node.from))
        for (const one of this.block(node, holder, prose)) out.push({ from: node.from, ...one })
      }
      above = node
    }
    const item = parent.name === 'ListItem' && parent.nextSibling
    out.push(...this.unplaced(item ? item.from : parent.parent ? parent.to : Infinity))
    return out
  }
  private block(node: SyntaxNode, holder: Holder, prose: Prose): Block[] {
    const raw = this.src.slice(node.from, node.to)
    switch (node.name) {
      case 'Paragraph':
        return this.prose(this.words(this.indented(node.from, holder), node.to, holder), node.from, prose)
      case 'Task': {
        const from = node.to - this.src.slice(node.from + 3, node.to).trimStart().length
        return this.prose(this.words(from, node.to, holder), from, prose)
      }
      case 'HorizontalRule':
        return [{ type: 'hr', raw }]
      case 'Blockquote': {
        const inside = { quotes: holder.quotes + 1, column: this.columnAt(node.from + 1) + 1 }
        const text = this.words(node.from, node.to, inside).replace(/^>[ \t]?/, '')
        return [{ type: 'blockquote', raw, text, tokens: this.read(node, inside) }]
      }
      case 'BulletList':
      case 'OrderedList':
        return [this.list(node, holder, raw)]
      case 'FencedCode':
      case 'CodeBlock':
        return [this.code(node, holder, raw)]
      case 'Table':
        return [this.table(node, raw)]
      case 'BlockMath': {
        const [open, close] = node.getChildren('MathMark')
        return [{ type: 'blockMath', raw, text: this.words(open?.to ?? 0, close?.from ?? 0, holder).trim() }]
      }
      case 'FootnoteDef': {
        const [, id = '', words = ''] = /^\[\^([^\]]+)\]:(.*)/.exec(raw) ?? []
        return [{ type: 'footnoteDef', raw, id, tokens: this.inline(words.trim() + this.nameAt(node.from)) }]
      }
      case 'AbbrevDef':
        return [{ type: 'abbrDef', raw }]
      case 'LinkReference': {
        const part = (name: string) => {
          const found = node.getChild(name)
          return found && this.words(found.from, found.to, holder)
        }
        const label = labelOf(part('LinkLabel')?.slice(1, -1) ?? '')
        if (!this.links.has(label)) this.links.set(label, linkTarget(part('URL'), part('LinkTitle')))
        return [{ type: 'def', raw }]
      }
      case 'HTMLBlock':
      case 'CommentBlock':
      case 'ProcessingInstructionBlock':
        return [{ type: 'html', raw, text: this.words(node.from, node.to, holder) }]
      default: {
        const marks = node.getChildren('HeaderMark')
        const text = this.src.slice(marks[0]?.to, marks[1]?.from ?? node.to).trim()
        return [{ type: 'heading', raw, depth: Number(node.name.slice(-1)), text, tokens: this.inline(text) }]
      }
    }
  }
  private lineAt = (at: number): number => this.src.lastIndexOf('\n', at - 1) + 1
  private nameAt = (at: number): string => this.marks.get(this.lineAt(at)) ?? ''
  private prose(words: string, from: number, type: Prose): Block[] {
    const out: Block[] = []
    let raw = ''
    let text = ''
    let blank = true
    const close = () => {
      const said = text.replace(/\n$/, '')
      if (!blank) out.push({ type, raw, from: start, text: said, tokens: this.inline(said) })
      raw = ''
      text = ''
      blank = true
    }
    let at = from
    let start = from
    for (const line of words.split(/(?<=\n)/)) {
      const mark = this.nameAt(at)
      const here = at
      if (blank) start = here
      at = this.src.indexOf('\n', at) + 1
      const own = ownLine(line, this.reading.toc === true)
      if (!own) {
        raw += line
        blank &&= !line.trim()
        text += mark ? line.replace(/\n?$/, (end) => mark + end) : line
        continue
      }
      close()
      out.push({ ...own, from: here })
    }
    close()
    return out
  }
  private define(out: Block[], above: SyntaxNode, node: SyntaxNode) {
    const last = out.at(-1)
    const term = last?.type === 'paragraph' || last?.type === 'text' ? last : null
    if (term) out.pop()
    const from = term ? above.to - term.raw.length : node.from
    if (out.at(-1)?.type !== 'definitionList') out.push({ type: 'definitionList', raw: '', from, items: [] })
    const list = out.at(-1) as Definitions
    if (term || !list.items.length) list.items.push({ term: term?.tokens ?? [], details: [] })
    list.items.at(-1)?.details.push(this.inline(this.src.slice(node.from + 1, node.to).trim() + this.nameAt(node.from)))
    list.raw = this.src.slice(list.from, node.to)
  }
  private list(node: SyntaxNode, holder: Holder, raw: string): List {
    const nodes = node.getChildren('ListItem')
    const items = nodes.map((one) => this.item(one, holder))
    const loose =
      nodes.some((one, at) => at > 0 && BLANK_LINE.test(this.src.slice(nodes[at - 1]?.to, one.from))) ||
      items.some((item) => item.tokens.some((token) => token.type === 'space'))
    for (const item of items) {
      if (loose) for (const token of item.tokens) if (token.type === 'text') token.type = 'paragraph'
      if (!item.task) continue
      const box = { type: 'checkbox' as const, raw: item.checked ? '[x] ' : '[ ] ', checked: item.checked }
      const first = item.tokens[0]
      if (loose && first?.type === 'paragraph') first.tokens.unshift(box)
      else item.tokens.unshift(loose ? { type: 'paragraph', raw: box.raw, text: box.raw, tokens: [box] } : box)
    }
    const ordered = node.name === 'OrderedList'
    return { type: 'list', raw, ordered, start: ordered ? Number.parseInt(raw, 10) : 1, loose, items }
  }
  private item(node: SyntaxNode, holder: Holder): Item {
    const mark = node.firstChild?.to ?? node.from
    const first = node.firstChild?.nextSibling
    const raw = this.src.slice(node.from, node.to)
    const start = this.columnAt(mark)
    const gap = first && !this.src.slice(mark, first.from).includes('\n') ? this.columnAt(first.from) - start : 1
    const column = start + (gap > 4 ? 1 : gap)
    const task = first?.name === 'Task'
    const checked = task && this.src.charAt(first.from + 1) !== ' '
    const tokens = this.read(node, { ...holder, column }, 'text')
    return { raw, from: node.from, task, checked, text: raw, tokens }
  }
  private code(node: SyntaxNode, holder: Holder, raw: string): Code {
    const info = node.getChild('CodeInfo')
    const text = node.getChildren('CodeText').reduce((all, { from, to }) => all + this.src.slice(from, to), '')
    if (node.name === 'CodeBlock') return { type: 'code', raw, text }
    const own = this.columnAt(node.from) - holder.column
    const lang = info ? unescaped(this.src.slice(info.from, info.to)) : ''
    return { type: 'code', raw, lang, text: own > 0 ? text.replace(new RegExp(`^ {${own}}`, 'gm'), '') : text }
  }
  private table(node: SyntaxNode, raw: string): Table {
    const cells = (one: SyntaxNode | null, count?: number) => rowCells(this.src.slice(one?.from, one?.to), count)
    const align = cells(node.getChild('TableDelimiter')).map(alignOf)
    const row = (one: SyntaxNode | null) => {
      const mark = this.nameAt(one?.from ?? 0)
      return cells(one, align.length).map((cell, at) => {
        const text = at === align.length - 1 ? cell + mark : cell
        return { text, tokens: this.inline(text) }
      })
    }
    const rows = node.getChildren('TableRow').map((one) => row(one))
    return { type: 'table', raw, align, header: row(node.getChild('TableHeader')), rows }
  }
  private columnAt(at: number): number {
    return columnOf(this.src.slice(this.lineAt(at), at))
  }
  private indented(from: number, { column }: Holder): number {
    let at = from
    while (at > 0 && /[ \t]/.test(this.src.charAt(at - 1)) && this.columnAt(at - 1) >= column) at--
    return at
  }
  private words(from: number, to: number, { quotes, column }: Holder): string {
    const said = this.src.slice(from, to)
    if (!quotes && !column) return said
    return said.replace(/\n([^\n]*)/g, (_, line: string) => {
      let at = quoteEnd(line, quotes) ?? quoteEnd(line)
      while (/[ \t]/.test(line.charAt(at)) && columnOf(line.slice(0, at)) < column) at++
      return `\n${line.slice(at)}`
    })
  }
}
