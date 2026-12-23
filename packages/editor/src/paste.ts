import {
  type ChangeSpec,
  EditorSelection,
  type EditorState,
  type SelectionRange,
  type Extension,
  type TransactionSpec,
} from '@codemirror/state'
import { type Command, EditorView } from '@codemirror/view'
import { syntaxTree } from '@codemirror/language'
import { isItem, type Lead, leadOf } from '@orden/markdown/lead'
import { rangeWrittenAsIs } from './code'
import { ourOwn } from './copy'
import { fenceLead, fenceNear } from './fence'
import { wordsBesidePicture } from './images'
import { loadLineCommands } from './line-door'
import { enclosingNamed } from './nodes'
import { later } from './writing'

const converter = (): Promise<(html: string) => string> =>
  import('@orden/markdown/from-html').then((one) => one.htmlToMarkdown)
export function delimitedToTable(text: string): string | null {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .filter((line) => line.length > 0)
  const [firstLine] = lines
  if (firstLine === undefined || lines.length < 2) return null
  const separator = firstLine.includes('\t') ? '\t' : lines.every((line) => line.split(',').length > 2) ? ',' : null
  if (!separator || lines.every((line) => line.startsWith(separator))) return null
  const rows = lines.map((line) => line.split(separator).map((cell) => cell.trim()))
  const [header = [], ...body] = rows
  const columns = header.length
  if (columns < 2 || rows.some((row) => row.length !== columns)) return null
  if (
    separator === ',' &&
    lines.some((line) => /,\s/.test(line)) &&
    (lines.some((line) => /[.!?]$/.test(line.trimEnd())) || !rows.flat().some((cell) => /^[\d$€£%.,+-]+$/.test(cell)))
  ) {
    return null
  }
  const escape = (cell: string) => cell.replace(/\|/g, '\\|')
  const render = (row: string[]) => `| ${row.map(escape).join(' | ')} |`
  return [render(header), `| ${Array.from({ length: columns }, () => '---').join(' | ')} |`, ...body.map(render)].join(
    '\n',
  )
}
const copiedHere = (html: string, text: string): string | null => (text && ourOwn(html) ? text : null)
export interface Landing {
  changes: ChangeSpec
  range: SelectionRange
}
export function withLineFeeds(text: string): string {
  return text.replace(/\r\n?/g, '\n')
}
export function plainAt(range: SelectionRange, written: string): Landing {
  const text = withLineFeeds(written)
  return {
    changes: { from: range.from, to: range.to, insert: text },
    range: EditorSelection.cursor(range.from + text.length),
  }
}
export function everywhere(state: EditorState, land: (range: SelectionRange) => Landing): TransactionSpec {
  return { ...state.changeByRange(land), scrollIntoView: true, userEvent: 'input.paste' }
}
const inserted = (state: EditorState, text: string): TransactionSpec =>
  everywhere(state, (range) => plainAt(range, text))
function codeLead(state: EditorState, range: SelectionRange): string {
  const block =
    fenceNear(state, range.from) ?? enclosingNamed(syntaxTree(state).resolveInner(range.from, 1), 'BlockMath')
  return block ? fenceLead(state, block) : ''
}
function heldInCode(state: EditorState, text: string): TransactionSpec | null {
  if (!/[\r\n]/.test(text) || state.selection.ranges.every((range) => !codeLead(state, range))) {
    return null
  }
  return everywhere(state, (range) => plainAt(range, text.replace(/\r\n?|\n/g, `\n${codeLead(state, range)}`)))
}
const asText = (state: EditorState, text: string): TransactionSpec | null =>
  text ? (heldInCode(state, text) ?? inserted(state, text)) : null
export function emptyItemAt({ doc }: EditorState, range: SelectionRange): Lead | null {
  const { from, text } = doc.lineAt(range.from)
  const lead = leadOf(text)
  const { indent, marker, item, words } = lead
  const empty = marker && item > indent + marker.length && !text.slice(words).trim()
  return empty && range.empty && range.from >= from + words ? lead : null
}
export function keptBreak(state: EditorState, range: SelectionRange, text: string): SelectionRange {
  if (range.empty || range.to === 0 || text.endsWith('\n')) return range
  if (state.doc.lineAt(range.to).from !== range.to) return range
  return EditorSelection.range(range.from, range.to - 1)
}
export const ADDRESS = /^(?:https?:\/\/|mailto:|www\.)[^\s<>]+$/i
const STYLED_BLOCK = /<div\b[^>]*\bstyle\s*=\s*(["'])(.*?)\1/gis
const KEPT_SPACES = /(?:^|;)\s*white-space\s*:\s*pre\s*(?:;|$)/i
const MONOSPACED = /(?:^|;)\s*font-family\s*:[^;]*(?:monospace|consolas|menlo|monaco|courier)/i
function fromCodeEditor(html: string): boolean {
  for (const [, , style = ''] of html.matchAll(STYLED_BLOCK)) {
    if (KEPT_SPACES.test(style) && MONOSPACED.test(style)) return true
  }
  return false
}
function longestTicks(code: string): number {
  return [...code.matchAll(/`+/g)].reduce((most, [run]) => Math.max(most, run.length), 0)
}
function fenced(code: string): string {
  const fence = '`'.repeat(Math.max(2, longestTicks(code)) + 1)
  return `${fence}\n${code}\n${fence}`
}
function inlineCode(code: string): string {
  const ticks = '`'.repeat(longestTicks(code) + 1)
  const padded = code.startsWith('`') || code.endsWith('`') ? ` ${code} ` : code
  return `${ticks}${padded}${ticks}`
}
function codeEditorPaste(html: string, text: string): string | null {
  if (!text || !fromCodeEditor(html)) return null
  const code = withLineFeeds(text).replace(/\n+$/, '')
  if (!code.trim()) return null
  return code.includes('\n') ? fenced(code) : inlineCode(code.trim())
}
const LIST_HTML = /mso-list|<(?:ul|ol)\b/i
const TABLE_HTML = /<table\b/i
const LINKED_CELLS = /<t[dh]\b[^>]*>(?:(?!<\/t[dh]>)[\s\S])*<(?:a|code)\b/i
function tablePaste(html: string, text: string): string | null {
  if (TABLE_HTML.test(html) ? LINKED_CELLS.test(html) : LIST_HTML.test(html)) return null
  return delimitedToTable(text)
}
export async function pastedMarkdown(html: string, text: string): Promise<string | null> {
  const ours = copiedHere(html, text)
  if (ours) return ours
  const code = codeEditorPaste(html, text)
  if (code) return code
  const table = tablePaste(html, text)
  if (table) return table
  if (!html.trim()) return null
  const htmlToMarkdown = await converter()
  return htmlToMarkdown(html) || null
}
type Make = (state: EditorState) => TransactionSpec | null
function pasting(view: EditorView) {
  const land = later(view)
  return (text: string, made: Promise<Make>) =>
    made
      .catch((): Make => (state) => asText(state, text))
      .then(land)
      .catch(() => undefined)
}
const inWrittenAsIs = (state: EditorState): boolean =>
  state.selection.ranges.some((range) => rangeWrittenAsIs(state, range))
const overWords = (state: EditorState, text: string): boolean =>
  ADDRESS.test(text.trim()) && state.selection.ranges.some((range) => !range.empty)
async function written(html: string, text: string): Promise<Make> {
  const [{ linkedPaste, placed, plainly }, markdown] = await Promise.all([
    loadLineCommands(),
    pastedMarkdown(html, text),
  ])
  return (state) => {
    if (overWords(state, text)) return linkedPaste(state, text) ?? inserted(state, text)
    if (inWrittenAsIs(state)) return asText(state, text)
    return markdown ? placed(state, markdown) : text ? plainly(state, text) : null
  }
}
export const richPaste = (): Extension =>
  EditorView.domEventHandlers({
    paste(event, view) {
      if (view.state.readOnly) return false
      const data = event.clipboardData
      if (!data) return false
      const html = data.getData('text/html')
      const text = data.getData('text/plain')
      if (data.files.length && !wordsBesidePicture(html, text)) return false
      const { state } = view
      const { main, ranges } = state.selection
      if (inWrittenAsIs(state) && !overWords(state, text)) {
        const held = heldInCode(state, text)
        if (!held) return false
        event.preventDefault()
        view.dispatch(held)
        return true
      }
      const listed = ranges.length === 1 && isItem(text) && emptyItemAt(state, main)
      const asItIs = !listed && !overWords(state, text) && !delimitedToTable(text)
      if (!html.trim() && asItIs && ranges.every((range) => keptBreak(state, range, text) === range)) return false
      event.preventDefault()
      void pasting(view)(text, written(html, text))
      return true
    },
  })
export const pasteHere: Command = (view) => {
  if (view.state.readOnly) return false
  const paste = pasting(view)
  void readClipboard().then(({ html, text }) => paste(text, written(html, text)))
  return true
}
async function readClipboard(): Promise<{ html: string; text: string }> {
  try {
    const items = await navigator.clipboard.read()
    let html = ''
    let text = ''
    for (const item of items) {
      if (!html && item.types.includes('text/html')) html = await (await item.getType('text/html')).text()
      if (!text && item.types.includes('text/plain')) text = await (await item.getType('text/plain')).text()
    }
    if (html || text) return { html, text }
  } catch {
    // Fall through to the text below, which some webviews allow when `read` is
    // refused outright.
  }
  return { html: '', text: await navigator.clipboard.readText().catch(() => '') }
}
export const pastePlain: Command = (view) => {
  if (view.state.readOnly) return false
  const paste = pasting(view)
  void readClipboard().then(({ text }) =>
    paste(
      text,
      loadLineCommands().then(
        ({ plainly }) =>
          (state) =>
            heldInCode(state, text) ?? (text ? plainly(state, text) : null),
      ),
    ),
  )
  return true
}
