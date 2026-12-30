import { calloutEnd, isNumbered, leadOf, quoteEnd } from './lead'
import type { Block, Item, Paragraph, Word } from './tokens'

type Look = 'li' | 'code' | null
const breaksIn = (words: readonly Word[]): number =>
  words.reduce((sum, one) => sum + (one.type === 'br' ? 1 : 'tokens' in one ? breaksIn(one.tokens) : 0), 0)
const plain = (text: string): Word => ({ type: 'words', raw: '', text })
const row = (tokens: Word[], look: Look = null): Block => ({ type: 'row', raw: '', look, tokens })
const blank = (rows: number): Block[] => Array.from({ length: Math.max(0, rows) }, () => ({ type: 'gap', raw: '' }))
function led([first, ...rest]: readonly Block[], lead: Word): Block[] {
  if (first?.type === 'gap') return [row([lead], 'li'), ...rest]
  if (first?.type === 'row') return [row([lead, ...first.tokens], first.look ?? 'li'), ...rest]
  if (first?.type === 'heading') return [{ ...first, tokens: [lead, ...first.tokens] }, ...rest]
  if (first?.type === 'blockquote') return [{ ...first, tokens: led(first.tokens, lead) }, ...rest]
  return [row([lead], 'li'), ...(first ? [first] : []), ...rest]
}
export function rowsOf(tokens: readonly Block[], read: string, escaped: boolean): Block[] {
  const lineOn = (at: number): { start: number; end: number; line: string } => {
    const start = read.lastIndexOf('\n', at - 1) + 1
    const next = read.indexOf('\n', at)
    const end = next === -1 ? read.length : next
    return { start, end, line: read.slice(start, end) }
  }
  const between = (from: number, to = from): Block[] => blank(read.slice(from, to).split('\n').length - 1)
  function gap(from = 0): Block[] {
    let [at, lines] = [from - 1, 0]
    for (; /[\s>]/.test(read.charAt(at)); at--) if (read.charAt(at) === '\n') lines++
    return blank(lines - 1)
  }
  function leadIn({ from, task, checked }: Item, depth: number): Word {
    const { start, end } = lineOn(from)
    const before = read.slice(start, from)
    const inner = before.slice(quoteEnd(before))
    const own = read.slice(from, end)
    const lead = leadOf(own)
    const mark = isNumbered(lead)
      ? `<span class="orden-ordered-mark">${lead.marker}</span> `
      : `<span class="orden-bullet" data-depth="${Math.min(depth, 2)}"></span> `
    const text = (inner.trim() ? '' : inner) + own.slice(lead.quote, lead.indent) + (task ? '' : mark)
    return { type: 'lead', raw: '', text, box: task ? checked : null }
  }
  function said({ from = 0, tokens }: Paragraph, look: Look, first = false, done = false): Block[] {
    const rows: Word[][] = [[]]
    for (const one of tokens) {
      if (one.type === 'br') rows.push([])
      else if (one.type !== 'checkbox') rows.at(-1)?.push(one)
    }
    let at = from
    return rows.map((words, count) => {
      const { line } = lineOn(at)
      for (let left = breaksIn(words) + 1; left > 0; left--) at = lineOn(at).end + 1
      const [indent = ''] = !first || count ? (/^[ \t]*/.exec(line.slice(quoteEnd(line))) ?? []) : []
      const own = words.map((one, at) => {
        if (one.type !== 'words') return one
        const said = at ? one.text : one.text.trimStart()
        return { ...one, text: at < words.length - 1 ? said : said.trimEnd() }
      })
      const after = words.length ? line.slice(line.trimEnd().length) : ''
      const shown: Word[] = done ? [{ type: 'done', raw: '', tokens: own }] : own
      return row([plain(indent), ...shown, plain(after)], look)
    })
  }
  function written({ from = 0, text }: { from?: number; text: string }, look: Look): Block[] {
    let at = from
    return Array.from(text.trimEnd().split('\n'), () => {
      const { start, end, line } = lineOn(at)
      const before = read.slice(start, at)
      const said = before.slice(quoteEnd(before)).trim() ? read.slice(at, end) : line.slice(quoteEnd(line))
      at = end + 1
      return row([plain(said)], look)
    })
  }
  function listed(item: Item, depth: number): Block[] {
    const [first, ...rest] = item.tokens.filter(({ type }) => type !== 'checkbox')
    const wordy = first?.type === 'text' || first?.type === 'paragraph'
    const above = between(item.from, first?.from)
    const own = wordy ? said(first, 'li', !above.length, item.checked) : first ? rowed(first, depth + 1) : []
    return [
      ...led([...above, ...own], leadIn(item, depth)),
      ...rest.flatMap((block) => [...gap(block.from), ...rowed(block, depth + 1, 'li')]),
    ]
  }
  function rowed(block: Block, depth = 0, look: Look = null): Block[] {
    if (block.type === 'text' || block.type === 'paragraph') return said(block, look)
    if (block.type === 'code' && !('lang' in block)) return written(block, 'code')
    if (block.type === 'html' && escaped) return written(block, null)
    if (block.type === 'blockquote' && !calloutEnd(block.text))
      return [{ ...block, tokens: apart(block.tokens, block.from) }]
    if (block.type !== 'list') return [block]
    return block.items.flatMap((item, at) => [...(at ? gap(item.from) : []), ...listed(item, depth)])
  }
  const apart = (blocks: readonly Block[], from = 0): Block[] =>
    blocks.flatMap((block, at) => [...(at ? gap(block.from) : between(from, block.from)), ...rowed(block)])
  const under = read.slice(read.trimEnd().length).split('\n').length - 1
  return [...apart(tokens), ...blank(under)]
}
