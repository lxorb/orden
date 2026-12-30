import type { Completion, CompletionContext, CompletionResult } from '@codemirror/autocomplete'
import type { EditorView } from '@codemirror/view'
import { emojiTable, loadEmoji } from '@orden/markdown/engines'
import { inCode } from './code'
import { enclosingNamed, nodeAt } from './nodes'
import { type SlashBlock, slashRows, slashRowsLoaded, type SlashShape } from './slash'
import { snippets } from './snippets'

function summarise(body: string): string {
  const first = (body.split('\n')[0] ?? '').trim()
  return first.length > 48 ? `${first.slice(0, 47)}…` : first
}
const IN_WORD = /[\p{L}\p{N}\p{M}_-]/u
const LOOK_BACK = 250
function folded(text: string): string {
  return text.normalize('NFC').toLowerCase()
}
const UNSPACED =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}]/u
const ASCII = /^[\x20-\x7e]*$/
function onBoundary(before: string, at: number): boolean {
  const low = before.charCodeAt(at - 1)
  const paired = low >= 0xdc00 && low <= 0xdfff && at > 1
  const previous = before.slice(paired ? at - 2 : at - 1, at)
  return !IN_WORD.test(previous) || UNSPACED.test(previous)
}
function typedLength(before: string, trigger: string, whole: boolean): number {
  const wanted = folded(trigger)
  const plain = ASCII.test(wanted)
  const most = Math.min(before.length, plain ? wanted.length : wanted.length * 4)
  const least = plain && whole ? wanted.length : 2
  for (let length = most; length >= least; length--) {
    const typed = folded(before.slice(before.length - length))
    if (typed.length < 2 || !onBoundary(before, before.length - length)) continue
    if (whole ? typed === wanted : wanted.startsWith(typed)) return length
  }
  return 0
}
function triggered(
  context: CompletionContext,
  entries: readonly [string, string][],
): { from: number; matches: [string, string][] } | null {
  const line = context.state.doc.lineAt(context.pos)
  const before = context.state.sliceDoc(Math.max(line.from, context.pos - LOOK_BACK), context.pos)
  const found = entries
    .map((entry) => ({ entry, length: typedLength(before, entry[0], !context.explicit) }))
    .filter((one) => one.length > 0)
  const longest = found.reduce((most, one) => Math.max(most, one.length), 0)
  if (!longest) return null
  return {
    from: context.pos - longest,
    matches: found.filter((one) => one.length === longest).map((one) => one.entry),
  }
}
export function snippetCompletions(context: CompletionContext): CompletionResult | null {
  const entries = Object.entries(snippets())
  if (!entries.length) return null
  const typed = triggered(context, entries)
  if (!typed || inCode(context.state, typed.from)) return null
  if (enclosingNamed(nodeAt(context.state, typed.from, 1), 'FrontMatter')) return null
  const { matches } = typed
  return {
    from: typed.from,
    options: matches.map(([trigger, body]) => ({
      label: trigger,
      detail: summarise(body),
      apply: body,
      type: 'keyword',
    })),
  }
}
const shapes = new WeakMap<Completion, SlashShape | null>()
export const slashShape = (completion: Completion): SlashShape | null | undefined => shapes.get(completion)
export const isSlash = (completion: Completion): boolean => shapes.has(completion)
export const SLASH_TYPED = /(?:^|\s)\/([\w-]*)$/
const insert = (block: SlashBlock) => (view: EditorView, _completion: Completion, from: number, to: number) => {
  view.dispatch({
    changes: { from: from - 1, to },
    selection: { anchor: from - 1 },
    userEvent: 'input.complete',
  })
  block.run(view)
}
export function slashCompletions(
  context: CompletionContext,
): CompletionResult | Promise<CompletionResult | null> | null {
  const view = context.view
  const line = context.state.doc.lineAt(context.pos)
  const typed = SLASH_TYPED.exec(line.text.slice(0, context.pos - line.from))
  if (!typed || inCode(context.state, context.pos, -1)) return null
  const rows = slashRows()
  if (!rows) return slashRowsLoaded().then(() => slashCompletions(context))
  const blocks = rows().filter((block) => !view || !block.ready || block.ready(view))
  if (!blocks.length) return null
  const groups = [...new Set(blocks.flatMap((block) => (block.group ? [block.group] : [])))]
  return {
    from: context.pos - (typed[1] ?? '').length,
    options: blocks.map((block, at) => {
      const option: Completion = {
        label: block.label,
        apply: insert(block),
        type: 'text',
        boost: blocks.length - at,
        ...(block.group ? { section: { name: block.group, rank: groups.indexOf(block.group) } } : {}),
        ...(block.markdown ? { detail: block.markdown } : {}),
      }
      shapes.set(option, block.icon ?? null)
      return option
    }),
  }
}
const WORDY = /[\p{L}\p{N}_]/u
export function emojiCompletions(
  context: CompletionContext,
): CompletionResult | Promise<CompletionResult | null> | null {
  const typed = context.matchBefore(/:[a-z0-9_+-]{2,}/i)
  if (!typed || (typed.from === typed.to && !context.explicit)) return null
  if (WORDY.test(context.state.sliceDoc(typed.from - 1, typed.from))) return null
  if (inCode(context.state, typed.from)) return null
  const table = emojiTable()
  if (!table) return loadEmoji().then(() => (emojiTable() ? emojiCompletions(context) : null))
  const query = typed.text.slice(1).toLowerCase()
  const found = table.search(query).slice(0, 24)
  if (!found.length) return null
  return {
    from: typed.from,
    options: found.map((entry) => ({
      label: `:${entry.name}:`,
      detail: entry.emoji,
      apply: entry.emoji,
      type: 'text',
    })),
  }
}
