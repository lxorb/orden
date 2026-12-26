import type { SyntaxNode } from '@lezer/common'
import { Lexer, type Token, type Tokens, type TokensList } from 'marked'
import { blockParser } from './grammar'
import { columnOf, quoteEnd } from './lead'
import { rowCells } from './table-row'

interface Holder {
  quotes: number
  column: number
}
interface Definitions extends Tokens.Generic {
  from: number
  items: { term: Token[]; details: Token[][] }[]
}
type Prose = 'paragraph' | 'text'
const BLANK_LINE = /\n[ \t>]*\n/
const ESCAPED = /\\([!-/:-@[-`{-~])/g
const alignOf = (rule: string): Tokens.Table['align'][number] =>
  /^:.*:$/.test(rule) ? 'center' : rule.endsWith(':') ? 'right' : rule.startsWith(':') ? 'left' : null

export class BlockLexer<P = string, R = string> extends Lexer<P, R> {
  private src = ''
  override lex(src: string): TokensList {
    this.src = src.replace(/\r\n?/g, '\n')
    const top = blockParser.parse(this.src).topNode
    for (const token of this.read(top, { quotes: 0, column: 0 })) this.tokens.push(token)
    return super.lex('')
  }
  private read(parent: SyntaxNode, holder: Holder, prose: Prose = 'paragraph'): Token[] {
    const out: Token[] = []
    let above: SyntaxNode | null = null
    for (let node = parent.firstChild; node; node = node.nextSibling) {
      if (node.name.endsWith('Mark')) continue
      const gap = above ? this.src.slice(above.to, node.from) : ''
      if (BLANK_LINE.test(gap)) out.push({ type: 'space', raw: gap })
      if (node.name === 'DefinitionDetail') this.define(out, above ?? node, node)
      else out.push(...this.block(node, holder, prose))
      above = node
    }
    return out
  }
  private block(node: SyntaxNode, holder: Holder, prose: Prose): Token[] {
    const raw = this.src.slice(node.from, node.to)
    switch (node.name) {
      case 'Paragraph':
        return this.prose(this.words(this.indented(node.from, holder), node.to, holder), prose)
      case 'Task':
        return this.prose(this.words(node.from + 3, node.to, holder).trimStart(), prose)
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
        return [{ type: 'footnoteDef', raw, id, tokens: this.inline(words.trim()) }]
      }
      case 'AbbrevDef':
        return [{ type: 'abbrDef', raw }]
      case 'LinkReference': {
        const def = this.options.tokenizer?.def(this.words(node.from, node.to, holder))
        if (!def) return this.prose(raw, prose)
        this.tokens.links[def.tag] ??= def
        return [{ ...def, raw }]
      }
      case 'HTMLBlock':
      case 'CommentBlock':
      case 'ProcessingInstructionBlock':
        return [{ type: 'html', block: true, pre: false, raw, text: this.words(node.from, node.to, holder) }]
      default: {
        const marks = node.getChildren('HeaderMark')
        const text = this.src.slice(marks[0]?.to, marks[1]?.from ?? node.to).trim()
        return [{ type: 'heading', raw, depth: Number(node.name.slice(-1)), text, tokens: this.inline(text) }]
      }
    }
  }
  private prose(words: string, type: Prose): Token[] {
    const out: Token[] = []
    let text = ''
    const close = () => {
      const said = text.replace(/\n$/, '')
      if (said.trim()) out.push({ type, raw: text, text: said, tokens: this.inline(said) })
      text = ''
    }
    for (const line of words.split(/(?<=\n)/)) {
      let own: Tokens.Generic | undefined
      for (const read of this.options.extensions?.block ?? [])
        own ??= read.call({ lexer: this as unknown as Lexer }, line, out)
      if (!own) {
        text += line
        continue
      }
      close()
      out.push(own)
    }
    close()
    return out
  }
  private define(out: Token[], above: SyntaxNode, node: SyntaxNode) {
    const term = /^(?:paragraph|text)$/.test(out.at(-1)?.type ?? '') ? (out.pop() as Tokens.Paragraph) : null
    const from = term ? above.to - term.raw.length : node.from
    if (out.at(-1)?.type !== 'definitionList') out.push({ type: 'definitionList', raw: '', from, items: [] })
    const list = out.at(-1) as Definitions
    if (term || !list.items.length) list.items.push({ term: term?.tokens ?? [], details: [] })
    list.items.at(-1)?.details.push(this.inline(this.src.slice(node.from + 1, node.to).trim()))
    list.raw = this.src.slice(list.from, node.to)
  }
  private list(node: SyntaxNode, holder: Holder, raw: string): Tokens.List {
    const nodes = node.getChildren('ListItem')
    const items = nodes.map((one) => this.item(one, holder))
    const loose =
      nodes.some((one, at) => at > 0 && BLANK_LINE.test(this.src.slice(nodes[at - 1]?.to, one.from))) ||
      items.some((item) => item.tokens.some((token) => token.type === 'space'))
    for (const item of items) {
      item.loose = loose
      if (loose) for (const token of item.tokens) if (token.type === 'text') token.type = 'paragraph'
      if (!item.task) continue
      const box = { type: 'checkbox', raw: item.checked ? '[x] ' : '[ ] ', checked: item.checked } as Tokens.Checkbox
      const first = item.tokens[0]
      if (loose && first?.type === 'paragraph') first.tokens?.unshift(box)
      else item.tokens.unshift(loose ? { type: 'paragraph', raw: box.raw, text: box.raw, tokens: [box] } : box)
    }
    const ordered = node.name === 'OrderedList'
    return { type: 'list', raw, ordered, start: ordered ? Number.parseInt(raw, 10) : '', loose, items }
  }
  private item(node: SyntaxNode, holder: Holder): Tokens.ListItem {
    const mark = node.firstChild?.to ?? node.from
    const first = node.firstChild?.nextSibling
    const raw = this.src.slice(node.from, node.to)
    const start = this.columnAt(mark)
    const gap = first && !this.src.slice(mark, first.from).includes('\n') ? this.columnAt(first.from) - start : 1
    const column = start + (gap > 4 ? 1 : gap)
    const task = first?.name === 'Task'
    const checked = task && this.src.charAt(first.from + 1) !== ' '
    const tokens = this.read(node, { ...holder, column }, 'text')
    return { type: 'list_item', raw, task, checked, loose: false, text: raw, tokens }
  }
  private code(node: SyntaxNode, holder: Holder, raw: string): Tokens.Code {
    const info = node.getChild('CodeInfo')
    const text = node.getChildren('CodeText').reduce((all, { from, to }) => all + this.src.slice(from, to), '')
    if (node.name === 'CodeBlock') return { type: 'code', raw, codeBlockStyle: 'indented', text }
    const own = this.columnAt(node.from) - holder.column
    const lang = info ? this.src.slice(info.from, info.to).replace(ESCAPED, '$1') : ''
    return { type: 'code', raw, lang, text: own > 0 ? text.replace(new RegExp(`^ {${own}}`, 'gm'), '') : text }
  }
  private table(node: SyntaxNode, raw: string): Tokens.Table {
    const cells = (one: SyntaxNode | null, count?: number) => rowCells(this.src.slice(one?.from, one?.to), count)
    const align = cells(node.getChild('TableDelimiter')).map(alignOf)
    const row = (one: SyntaxNode | null, header: boolean) =>
      cells(one, align.length).map((text, at) => ({
        text,
        tokens: this.inline(text),
        header,
        align: align[at] ?? null,
      }))
    const rows = node.getChildren('TableRow').map((one) => row(one, false))
    return { type: 'table', raw, align, header: row(node.getChild('TableHeader'), true), rows }
  }
  private columnAt(at: number): number {
    return columnOf(this.src.slice(this.src.lastIndexOf('\n', at - 1) + 1, at))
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
