import { type EditorState, type Extension, Prec } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { NOT_PROSE } from './code'
import { enclosingNamed, nodeAt } from './nodes'

const RULES: { pattern: RegExp; insert: string; dash?: boolean }[] = [
  { pattern: /(?:^|[\s([{"'])(?:[*_]{1,3}|~~|==)?(")$/, insert: '“' },
  { pattern: /(")$/, insert: '”' },
  { pattern: /(?:^|[\s([{"“])(?:[*_]{1,3}|~~|==)?(')$/, insert: '‘' },
  { pattern: /(')$/, insert: '’' },
  { pattern: /(–-)$/, insert: '—', dash: true },
  { pattern: /(--)$/, insert: '–', dash: true },
  { pattern: /(\.\.\.)$/, insert: '…' },
]
const BREAK = /^[ \t]{0,3}(?:>[ \t]*)*[-*_]+$/
export interface Replacement {
  consumed: number
  insert: string
}
const DIVIDER_ROW = /^[ \t]*(?:>[ \t]*)*\|?[ \t:|-]*$/
const COMMENT_OPENING = /<!-?-?$/
const TAG_OPEN =
  /<[A-Za-z][\w-]*(?:\s+[\w:-]+(?:\s*=\s*(?:"[^"]*"|'[^']*'|[^\s"'>]+))?)*\s+[\w:-]+\s*=\s*(?:"[^"]*|'[^']*)?$/
function withinMaths(before: string): boolean {
  const bare = before.replace(/\\./g, '').replace(/(`+)[\s\S]*?\1/g, '')
  let open = false
  for (let at = bare.indexOf('$'); at >= 0; at = bare.indexOf('$', at + 1)) {
    if (open) open = /\s/.test(bare[at - 1] ?? ' ')
    else open = !/[\s\d]/.test(bare[at + 1] ?? ' ')
  }
  return open
}
function withinOpen(before: string, opening: string, closing: string): boolean {
  const opened = before.lastIndexOf(opening)
  return opened >= 0 && !before.includes(closing, opened + opening.length)
}
function writingMarkup(before: string): boolean {
  return (
    withinOpen(before, '[[', ']]') ||
    withinOpen(before, '<!--', '-->') ||
    withinOpen(before, '](', ')') ||
    TAG_OPEN.test(before.slice(0, -1)) ||
    withinMaths(before) ||
    COMMENT_OPENING.test(before.slice(0, -1))
  )
}
const drawingLine = (before: string) => BREAK.test(before) || (before.includes('|') && DIVIDER_ROW.test(before))
export function smartReplacement(before: string): Replacement | null {
  if (writingMarkup(before)) return null
  const markup = drawingLine(before)
  for (const rule of RULES) {
    if (markup && rule.dash) continue
    const [, replaced = ''] = rule.pattern.exec(before) ?? []
    if (replaced) return { consumed: replaced.length, insert: rule.insert }
  }
  return null
}
export function inCodeSpan(lineText: string, offset: number, inItem = false): boolean {
  if (/^\s*(```|~~~)/.test(lineText)) return true
  if (!inItem && /^\s{4,}/.test(lineText)) return true
  return (lineText.slice(0, offset).match(/`/g)?.length ?? 0) % 2 === 1
}
function inOpenFrontMatter(state: EditorState, pos: number): boolean {
  const doc = state.doc
  const at = doc.lineAt(pos).number
  if (at < 2 || doc.line(1).text.trimEnd() !== '---') return false
  for (let number = 2; number < at; number++) {
    const text = doc.line(number).text.trimEnd()
    if (text === '' || text === '---' || text === '...') return false
  }
  return true
}
export function keepsStraightQuotes(state: EditorState, pos: number): boolean {
  if (inOpenFrontMatter(state, pos)) return true
  const line = state.doc.lineAt(pos)
  const inner = nodeAt(state, pos, -1)
  const inItem = enclosingNamed(inner, 'ListItem') !== null
  if (inCodeSpan(line.text, pos - line.from, inItem)) return true
  return enclosingNamed(inner, NOT_PROSE) !== null
}
export const smartPunctuation = (): Extension =>
  Prec.high(
    EditorView.inputHandler.of((view, from, to, text) => {
      if (text.length !== 1 || !`"'-.`.includes(text)) return false
      if (keepsStraightQuotes(view.state, from)) return false
      const line = view.state.doc.lineAt(from)
      const replacement = smartReplacement(view.state.doc.sliceString(line.from, from) + text)
      if (!replacement) return false
      const start = from - (replacement.consumed - 1)
      view.dispatch({
        changes: { from: start, to, insert: replacement.insert },
        selection: { anchor: start + replacement.insert.length },
        userEvent: 'input.type',
      })
      return true
    }),
  )
const PRESSED: Record<string, string> = {
  '“': '"',
  '”': '"',
  '„': '"',
  '‘': "'",
  '’': "'",
  '‚': "'",
  '–': '--',
  '—': '--',
  '…': '...',
}
function pressedFor(state: EditorState, pos: number, sign: string): string | null {
  const keys = PRESSED[sign]
  if (!keys) return null
  const before = state.sliceDoc(state.doc.lineAt(pos).from, pos) + keys
  if (keepsStraightQuotes(state, pos)) return keys
  const naming = withinOpen(before, '[[', ']]')
  return !naming && (writingMarkup(before) || drawingLine(before)) ? keys : null
}
export const signsAsPressed = Prec.high(
  EditorView.inputHandler.of((view, from, to, text) => {
    if (navigator.maxTouchPoints < 2 || !/iPhone|iPad|Macintosh/.test(navigator.userAgent)) return false
    const keys = pressedFor(view.state, from, text)
    if (!keys) return false
    view.dispatch({
      changes: { from, to, insert: keys },
      selection: { anchor: from + keys.length },
      userEvent: 'input.type',
    })
    return true
  }),
)
