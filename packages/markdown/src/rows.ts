import { calloutEnd, isNumbered, leadOf, quoteEnd } from './lead'
import type { Block, Item, Paragraph, Word } from './tokens'

const breaksIn = (words: readonly Word[]): number =>
  words.reduce((sum, one) => sum + (one.type === 'br' ? 1 : 'tokens' in one ? breaksIn(one.tokens) : 0), 0)
function markOf({ task, checked }: Item, line: string, depth: number): string {
  const lead = leadOf(line)
  const indent = line.slice(lead.quote, lead.indent)
  if (task) return `${indent}<input ${checked ? 'checked="" ' : ''}disabled="" type="checkbox">`
  if (isNumbered(lead)) return `${indent}<span class="orden-ordered-mark">${lead.marker}</span> `
  return `${indent}<span class="orden-bullet" data-depth="${Math.min(depth, 2)}"></span> `
}
const blank = (rows: number): Block[] => Array.from({ length: Math.max(0, rows) }, () => ({ type: 'gap', raw: '' }))
export function rowsOf(tokens: readonly Block[], read: string): Block[] {
  const lineOn = (at: number): { line: string; next: number } => {
    const end = read.indexOf('\n', at)
    const next = end === -1 ? read.length : end
    return { line: read.slice(read.lastIndexOf('\n', at - 1) + 1, next), next: next + 1 }
  }
  function gap(from: number | undefined): Block[] {
    let [at, lines] = [(from ?? 0) - 1, 0]
    for (; at >= 0 && /[\s>]/.test(read.charAt(at)); at--) if (read.charAt(at) === '\n') lines++
    return blank(at < 0 ? lines : lines - 1)
  }
  function said({ from = 0, tokens }: Paragraph, item: boolean, mark?: string, done = false): Block[] {
    const rows: Word[][] = [[]]
    for (const one of tokens) {
      if (one.type === 'br') rows.push([])
      else if (one.type !== 'checkbox') rows.at(-1)?.push(one)
    }
    let at = from
    return rows.map((words, count) => {
      const { line } = lineOn(at)
      for (let left = breaksIn(words) + 1; left > 0; left--) at = lineOn(at).next
      const [indent = ''] = /^[ \t]*/.exec(line.slice(quoteEnd(line))) ?? []
      const own = words.map((one, at) => {
        if (one.type !== 'words') return one
        const said = at ? one.text : one.text.trimStart()
        return { ...one, text: at < words.length - 1 ? said : said.trimEnd() }
      })
      const after = words.length ? line.slice(line.trimEnd().length) : ''
      return { type: 'row', raw: '', item, before: count ? indent : (mark ?? indent), after, done, tokens: own }
    })
  }
  function listed(item: Item, depth: number): Block[] {
    let mark: string | undefined = markOf(item, lineOn(item.from).line, depth)
    const own = item.tokens.filter(({ type }) => type !== 'checkbox')
    const [first] = own
    if (first?.type !== 'text' && first?.type !== 'paragraph')
      own.unshift({ type: 'text', raw: '', text: '', from: item.from, tokens: [] })
    return own.flatMap((block, at) => {
      if (block.type !== 'text' && block.type !== 'paragraph') return [...gap(block.from), ...rowed(block, depth + 1)]
      const rows = said(block, true, mark, at === 0 && item.checked)
      mark = undefined
      return at ? [...gap(block.from), ...rows] : rows
    })
  }
  function rowed(block: Block, depth = 0): Block[] {
    if (block.type === 'text' || block.type === 'paragraph') return said(block, false)
    if (block.type === 'blockquote' && !calloutEnd(block.text)) return [{ ...block, tokens: apart(block.tokens) }]
    if (block.type !== 'list') return [block]
    return block.items.flatMap((item, at) => [...(at ? gap(item.from) : []), ...listed(item, depth)])
  }
  const apart = (blocks: readonly Block[]): Block[] =>
    blocks.flatMap((block, at) => (at ? [...gap(block.from), ...rowed(block)] : rowed(block)))
  const under = read.slice(read.trimEnd().length).split('\n').length - 1
  return [...gap(tokens[0]?.from), ...apart(tokens), ...blank(under)]
}
