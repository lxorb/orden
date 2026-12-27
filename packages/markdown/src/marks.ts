import { Table, TaskList } from '@lezer/markdown'
import { blockConstructs } from './grammar'
import { HIGHLIGHT_COLOURS, writeHighlight } from './highlights'
import { wordParser } from './word-grammar'

const pageParser = wordParser.configure([Table, TaskList, ...blockConstructs])
const MARKS: Readonly<Record<string, { mark: string; name: string }>> = {
  em: { mark: '*', name: 'Emphasis' },
  strong: { mark: '**', name: 'StrongEmphasis' },
  del: { mark: '~~', name: 'Strikethrough' },
  sup: { mark: '^', name: 'Superscript' },
  sub: { mark: '~', name: 'Subscript' },
  mark: { mark: '==', name: 'Highlight' },
}
const RAISED = new Set(['sup', 'sub'])
const LEAVES = new Set(['Document', 'Escape'])
const A_TAG = /^<(\/?)(\w+)(?: class="([\w-]+)")?>$/
const ANY_TAG = /(?<!\\)(?:\\\\)*<\/?\w+>/g
const TAGGED = '\0'
const LETTERS = /[\p{L}\p{N}](?:[^]*[\p{L}\p{N}])?/u
interface Marked {
  tag: string
  raw: string
  open: string
  close: string
  from: number
  to: number
  within: Marked | undefined
}
function asTag(one: Marked): boolean {
  if (!RAISED.has(one.tag) && one.tag !== 'mark') return false
  Object.assign(one, { open: one.raw, close: `</${one.tag}>` })
  return true
}
function read(text: string): { words: string; marks: Marked[] } {
  const marks: Marked[] = []
  const open: Marked[] = []
  const closed = new Map<string, Marked>()
  let [words, at] = ['', 0]
  pageParser.parse(text).iterate({
    enter({ name, from, to }) {
      const raw = name === 'HTMLTag' ? text.slice(from, to) : ''
      const [, closes, tag = '', className] = A_TAG.exec(raw) ?? []
      const mark = MARKS[tag]?.mark
      const closing = closes && mark ? open.pop() : undefined
      if (!LEAVES.has(name)) for (const one of open) if (RAISED.has(one.tag)) asTag(one)
      if (!mark) return
      words += text.slice(at, from)
      at = to
      const place = words.length
      if (closing) closed.set(closing.raw, Object.assign(closing, { to: place }))
      if (closes) return
      const [within, last] = [open.at(-1), closed.get(raw)]
      if (last?.to === place && last.within === within) return void open.push(last)
      const tone = HIGHLIGHT_COLOURS.find((one) => one.className && one.className === className)
      const opening = mark + (tone ? writeHighlight('', tone) : '')
      const one = { tag, raw, open: opening, close: mark, from: place, to: place, within }
      if (!open.some((outer) => outer.tag === tag)) marks.push(one)
      open.push(one)
    },
  })
  return { words: words + text.slice(at), marks }
}
function write(words: string, marks: readonly Marked[]): { text: string; missed: Marked[] } {
  const ends = marks.flatMap(({ open, close, from, to }, order) => [
    { written: open, at: from, opens: 1, far: -to, order },
    { written: close, at: to, opens: 0, far: -from, order: -order },
  ])
  ends.sort((a, b) => a.at - b.at || a.opens - b.opens || a.far - b.far || a.order - b.order)
  const placeOf: number[] = []
  let text = ''
  let read = 0
  for (const { written, at } of [...ends, { written: ' ', at: words.length }]) {
    text += words.slice(read, at) + written
    while (read < at) placeOf.push(read++)
    while (placeOf.length < text.length) placeOf.push(at)
  }
  text = text.slice(0, -1)
  const found = new Set<string>()
  pageParser.parse(text).iterate({
    enter: ({ name, from, to }) => void found.add(`${name} ${placeOf[from]} ${placeOf[to]}`),
  })
  const holds = ({ tag, raw, open, from, to }: Marked) => open === raw || found.has(`${MARKS[tag]?.name} ${from} ${to}`)
  return { text, missed: marks.filter((one) => !holds(one)) }
}
function lessened(one: Marked, words: string): boolean {
  if (asTag(one)) return true
  const said = words.slice(one.from, one.to).replace(ANY_TAG, (tag) => TAGGED.repeat(tag.length))
  const letters = LETTERS.exec(said)
  if (!letters || letters[0].length === said.length || said.replace(LETTERS, '').includes(TAGGED)) return false
  one.from += letters.index
  one.to = one.from + letters[0].length
  return true
}
export function marked(text: string): string {
  const { words, marks } = read(text)
  if (!marks.length) return text
  for (let kept = marks; ;) {
    const { text, missed } = write(words, kept)
    if (!missed.length) return text
    const gone = new Set<Marked>()
    let end = -1
    for (const one of missed.sort((a, b) => a.to - b.to || b.from - a.from)) {
      if (one.from <= end) continue
      end = one.to
      if (!lessened(one, words)) gone.add(one)
    }
    kept = kept.filter((one) => !gone.has(one))
  }
}
