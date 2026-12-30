import { type Block, type Doc, type Item, type Span, titleMissing } from './document'
import { pictureWords } from './picture-size'

const STEP = '  '
const RULE = '-'.repeat(32)
const CHECKS = { true: '[x] ', false: '[ ] ' }
function spanText(span: Span): string {
  if (span.picture !== undefined) return pictureWords(span)
  if (span.note !== undefined) return `[${span.note}]`
  return span.text
}
function textOf(spans: readonly Span[]): string {
  const runs: { href: string | undefined; words: string }[] = []
  for (const span of spans) {
    const href = span.href
    const last = runs.at(-1)
    if (href !== undefined && last?.href === href) last.words += spanText(span)
    else runs.push({ href, words: spanText(span) })
  }
  return runs.map(({ href, words }) => (href !== undefined && href !== words ? `${words} (${href})` : words)).join('')
}
const GRAPHEMES = new Intl.Segmenter()
const shownWidth = (text: string): number => [...GRAPHEMES.segment(text)].length
function widths(rows: readonly string[][]): number[] {
  const out: number[] = []
  for (const row of rows) {
    row.forEach((cell, at) => {
      out[at] = Math.max(out[at] ?? 0, shownWidth(cell))
    })
  }
  return out
}
function tableLines(block: Extract<Block, { kind: 'table' }>): string[] {
  const head = block.head.map(textOf)
  const body = block.rows.map((row) => row.map(textOf))
  const columns = widths([head, ...body])
  const padded = (cell: string, width: number, right: boolean) => {
    const gap = ' '.repeat(Math.max(0, width - shownWidth(cell)))
    return right ? gap + cell : cell + gap
  }
  const line = (cells: readonly string[]) =>
    cells
      .map((cell, at) => padded(cell, columns[at] ?? 0, block.align[at] === 'right'))
      .join('  ')
      .trimEnd()
  const rule = columns.map((width) => '-'.repeat(width)).join('  ')
  return [line(head), rule, ...body.map(line)]
}
function itemLines(item: Item, marker: string, indent: string): string[] {
  const check = item.checked === null ? '' : CHECKS[item.checked ? 'true' : 'false']
  const own = `${indent}${marker}${check}${textOf(item.spans)}`
  return [own, ...blockLines(item.blocks, indent + STEP)]
}
function linesOf(block: Block, indent: string): string[] {
  const put = (lines: readonly string[]) => lines.map((line) => indent + line)
  switch (block.kind) {
    case 'heading':
      return put([textOf(block.spans)])
    case 'paragraph':
      return put(textOf(block.spans).split('\n')).map((line) => line.trimEnd())
    case 'code':
      return put(block.code.split('\n'))
    case 'maths':
      return put(block.tex.split('\n'))
    case 'quote': {
      const lines = [...(block.label ? [block.label] : []), ...blockLines(block.blocks)]
      return put(lines.map((line) => `> ${line}`.trimEnd()))
    }
    case 'list':
      return block.items.flatMap((item, at) => itemLines(item, block.ordered ? `${block.start + at}. ` : '- ', indent))
    case 'table':
      return put(tableLines(block))
    case 'terms':
      return put(
        block.entries.flatMap(({ term, details }) => [textOf(term), ...details.map((one) => STEP + textOf(one))]),
      )
    case 'rule':
      return put([RULE])
    case 'break':
      return []
  }
}
function blockLines(blocks: readonly Block[], indent = ''): string[] {
  let begun = false
  return blocks.flatMap((block) => {
    const lines = linesOf(block, indent)
    const apart = begun && block.kind !== 'break'
    begun ||= lines.length > 0
    return apart ? ['', ...lines] : lines
  })
}
export function toPlainText(doc: Doc): string {
  const lines = [
    ...(titleMissing(doc) ? [doc.title, ''] : []),
    ...blockLines(doc.blocks),
    ...(doc.notes.length ? ['', RULE, ''] : []),
    ...doc.notes.map((note) => `[${note.label}] ${textOf(note.spans)}`),
  ]
  return `${lines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()}\n`
}
