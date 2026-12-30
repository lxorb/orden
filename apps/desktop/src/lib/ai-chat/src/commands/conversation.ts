import { copyText } from '../../../ui-controls/src/api'
import { ai, type AutoCompact, complete, type Message, present, type Thread } from '../../../ai-providers/src/api'
import { textOf } from '../chat/transcript'
import { compactsAt } from '../chat/usage'
import { threadMarkdown } from '../store/export'
import { tokens } from '../store/numbers'
import { shown } from './evaluate'
import { tasks, type TaskKind } from './tasks.svelte'
import type { Panel } from './types'

const RECAP =
  'Say in one line of at most eight words what this conversation is about. Answer with the line alone, in the language of the conversation, without quotation marks.'
export async function askOnce(thread: Thread, messages: readonly Message[], signal?: AbortSignal): Promise<string> {
  const provider = ai.provider(thread.provider)
  if (!provider) throw new Error('Add an AI provider in Settings first.')
  return await complete({ provider, model: thread.model, messages, ...present({ signal }) })
}
export async function recap(thread: Thread): Promise<string> {
  const said = await askOnce(thread, [
    { role: 'system', content: RECAP },
    { role: 'user', content: shown(thread.turns) || thread.title },
  ])
  const [line = ''] = said.trim().split('\n')
  return line.replace(/^["“'`]+|["”'`.]+$/g, '').slice(0, 80)
}
export function nthAnswer(thread: Pick<Thread, 'turns'>, n: number): string {
  const answers = thread.turns.map((turn) => (turn.role === 'model' ? textOf(turn.parts).trim() : ''))
  return answers.filter(Boolean).at(-Math.max(1, n)) ?? ''
}
export async function copy(thread: Thread, args: string): Promise<void> {
  const words = nthAnswer(thread, Number.parseInt(args, 10) || 1)
  if (words) await copyText(words)
}
export async function exportThread(panel: Panel, thread: Thread, name: string): Promise<void> {
  const title = name.trim()
  if (title) await panel.noteFrom(threadMarkdown({ ...thread, title }, title))
  else await copyText(threadMarkdown(thread, 'Untitled'))
}
export function autocompactIn(args: string): AutoCompact | null {
  const word = args.trim().toLowerCase()
  if (word === 'auto' || word === 'off') return word
  const found = /^(\d+(?:\.\d+)?)\s*([km]?)$/.exec(word)
  if (!found) return null
  const scale = found[2] === 'm' ? 1_000_000 : found[2] === 'k' ? 1_000 : 1
  return Math.round(Number(found[1]) * scale)
}
export function autocompact(panel: Panel, thread: Thread, args: string): void {
  const asked = autocompactIn(args)
  if (asked !== null) {
    thread.autocompact = asked
    panel.touched(thread)
  }
  const auto = thread.autocompact ?? 'auto'
  const at = compactsAt(thread.usage.window, auto)
  panel.line(thread, `◔ ${auto}${at ? `, ${tokens(at)}` : ''}`)
}
const GLYPH: Record<TaskKind, string> = {
  goal: '◎',
  loop: '↻',
  subtask: '↳',
  batch: '☰',
  research: '⌕',
  fork: '⑂',
}
export function listJobs(panel: Panel, thread: Thread): void {
  const now = Date.now()
  const rows = tasks.of(thread.id).map(({ kind, label, started }) => {
    const [line = ''] = label.split('\n')
    return `${GLYPH[kind]} ${line.slice(0, 80)}, ${Math.round((now - started) / 60_000)}m`
  })
  panel.line(thread, rows.join('\n') || '∅')
}
