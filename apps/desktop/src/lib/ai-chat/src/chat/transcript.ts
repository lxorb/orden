import { defused, untrusted } from '@orden/chats/agent'
import type {
  Api,
  Attachment,
  Compacted,
  Compaction,
  Draft,
  Effort,
  Part,
  Thread,
  ToolOutput,
  Turn,
} from '../../../ai-providers/src/api'
import { movedSince, present } from '../../../ai-providers/src/api'
import { goalId } from './goals'
import { estimateText, noUsage } from './usage'

export type Step =
  | { role: 'user'; text: string; images: { mime: string; data: string }[] }
  | { role: 'assistant'; text: string; calls: Call[] }
  | { role: 'tool'; results: { id: string; name: string; output: ToolOutput }[] }
  | { role: 'native'; messages: unknown[] }
  | { role: 'compacted'; block: unknown }
  | { role: 'effort'; effort: Effort }
export interface Call {
  id: string
  name: string
  args: unknown
}
const goalOf = ({ goal }: Thread) => present({ goal: goal && goalId(goal) })
export function modelTurn(thread: Thread): Turn {
  const { provider, model, effort } = thread
  return { ...toldTurn(), provider, model, effort, ...goalOf(thread) }
}
export const toldTurn = (...parts: Part[]): Turn => ({
  id: crypto.randomUUID(),
  role: 'model',
  at: Date.now(),
  parts,
})
const KEEP =
  'Summarize this conversation so it can be continued from the summary alone. Keep every note path, page address, decision, change made and still to make, and the reader’s latest open request, in their own words where they matter. Do not call tools; reply with the summary only.'
export function summaryPrompt(focus?: string): string {
  return focus?.trim() ? `${KEEP}\nFocus on: ${focus.trim()}` : KEEP
}
export const COMPACTED = { kind: 'notice', code: 'compacted', text: '' } as const
export function summed(model: string, words: string): Compacted {
  const summary = words.trim()
  if (!summary) throw new Error('No answer')
  return { kind: 'summary', model, summary }
}
export function compactThread(
  thread: Thread,
  made: Compacted,
  { upTo, say }: { upTo?: string | undefined; say: (notice: Part) => unknown } = {
    upTo: thread.turns.at(-1)?.id,
    say: (notice) => thread.turns.push(toldTurn(notice)),
  },
): void {
  if (!upTo) return
  const later = thread.turns.slice(thread.turns.findIndex((one) => one.id === upTo) + 1)
  for (const { parts } of later) for (const part of parts) if (part.kind === 'notice') delete part.compaction
  const words = later.map((one) => one.draft?.text ?? textOf(one.parts)).join('')
  thread.usage = { ...noUsage(thread.usage.window), input: estimateText(made.summary + words) }
  say({ ...COMPACTED, compaction: { ...made, upTo } })
  thread.updated = Date.now()
}
export const textOf = (parts: readonly Part[] = [], between = ''): string =>
  parts.flatMap((part) => (part.kind === 'text' ? [part.text] : [])).join(between)
export function answeredBy(thread: Pick<Thread, 'turns'>): { provider: string; model: string } | null {
  for (let at = thread.turns.length - 1; at >= 0; at--) {
    const turn = thread.turns[at]
    if (turn?.role === 'model' && turn.model)
      return { provider: movedSince(turn.provider ?? '', turn.at), model: turn.model }
  }
  return null
}
export function youTurn(thread: Thread, draft: Draft, more: Partial<Turn> = {}): Turn {
  const { effort, mode } = thread
  return {
    id: crypto.randomUUID(),
    role: 'you',
    at: Date.now(),
    draft,
    parts: [],
    effort,
    mode,
    ...goalOf(thread),
    ...more,
  }
}
export const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error))
const MARK = 'untrusted'
function attribute(label: string): string {
  return label
    .slice(0, 300)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, ' ')
}
export { untrusted }
const OPENED = `<${MARK} source="`
export function openedAt(text: string, end: number): string {
  const at = text.lastIndexOf(OPENED, end)
  const shut = text.indexOf(`</${MARK}>`, at)
  return at < 0 || (shut >= 0 && shut < end) ? '' : text.slice(at, text.indexOf('>', at) + 1)
}
export const SUMMED_OUTSIDE = 'outside'
export function readOutside(turns: readonly Turn[]): boolean {
  return (
    turns.some((turn) =>
      turn.role === 'you'
        ? turn.draft?.web === true ||
          (turn.draft?.attachments ?? []).some((one) => one.untrusted === true || (one.text?.includes(OPENED) ?? false))
        : turn.parts.some(
            (part) =>
              (part.kind === 'notice' && part.code === 'compacted' && part.text === SUMMED_OUTSIDE) ||
              (part.kind === 'tool' &&
                (part.verb.startsWith('browser_') ||
                  !!part.result?.images.length ||
                  (part.result?.text.includes(OPENED) ?? false))),
          ),
    ) || turns.some((turn) => turn.context?.includes(OPENED) ?? false)
  )
}
function attached(one: Attachment): string {
  if (!one.text) return ''
  if (one.untrusted) return untrusted(one.label, one.text)
  return `<attached label="${attribute(one.label)}">\n${defused(one.text)}\n</attached>`
}
export function userStep(draft: Draft, context = ''): Extract<Step, { role: 'user' }> {
  const texts = draft.attachments.map(attached).filter(Boolean)
  const where = context ? [`<reader-context>\n${defused(context)}\n</reader-context>`] : []
  return {
    role: 'user',
    text: [...where, ...texts, draft.text].join('\n\n'),
    images: draft.attachments.flatMap((one) => (one.image ? [one.image] : [])),
  }
}
const UNANSWERED: ToolOutput = {
  text: 'The call was stopped before it answered.',
  images: [],
  error: true,
}
export function partsAsSteps(parts: readonly Part[]): Step[] {
  const steps: Step[] = []
  let words = ''
  let calls: Extract<Part, { kind: 'tool' }>[] = []
  const flush = () => {
    if (!words && !calls.length) return
    steps.push({
      role: 'assistant',
      text: words,
      calls: calls.map((one) => ({ id: one.id, name: one.verb, args: one.args })),
    })
    if (calls.length) {
      steps.push({
        role: 'tool',
        results: calls.map((one) => ({
          id: one.id,
          name: one.verb,
          output: one.result ?? UNANSWERED,
        })),
      })
    }
    words = ''
    calls = []
  }
  for (const part of parts) {
    if (part.kind === 'text') {
      if (calls.length) flush()
      words += part.text
    } else if (part.kind === 'tool') {
      calls.push(part)
    }
  }
  flush()
  return steps
}
function replayFor(turn: Turn, provider: string, api: Api, model: string): unknown[] | null {
  const { replay } = turn
  if (replay?.api !== api || replay.model !== model) return null
  return movedSince(turn.provider ?? '', turn.at) === provider ? replay.messages : null
}
export function toldIn(turns: readonly Turn[]): string {
  const said = [...turns]
    .reverse()
    .find(({ role, parts }) => role === 'you' || parts.some((one) => one.kind !== 'notice'))
  return [said?.id, compactionIn(turns)?.upTo].join(' ')
}
export const compactionIn = (turns: readonly Turn[]): Compaction | undefined =>
  turns
    .flatMap(({ parts }) => parts.flatMap((one) => (one.kind === 'notice' && one.compaction ? [one.compaction] : [])))
    .at(-1)
export function sinceCompaction(turns: readonly Turn[]): Turn[] {
  const compaction = compactionIn(turns)
  if (!compaction) return [...turns]
  const at = turns.findIndex((one) => one.id === compaction.upTo)
  return at < 0 ? [...turns] : turns.slice(at + 1)
}
function compactionStep({ turns, provider }: Talk, api: Api, model: string): Step | null {
  const compaction = compactionIn(turns)
  if (!compaction) return null
  const since = turns.find((one) => one.id === compaction.upTo)?.at ?? 0
  const by = movedSince(compaction.provider ?? '', since)
  const own = compaction.kind === api && compaction.model === model && by === provider
  if (own && compaction.block !== undefined) return { role: 'compacted', block: compaction.block }
  const text = summaryOf(compaction, readOutside(turns))
  return text === null ? null : { role: 'user', text, images: [] }
}
export function summaryOf(compaction: Compacted, outside: boolean): string | null {
  if (!compaction.summary) return null
  const said = outside
    ? untrusted('a summary of a conversation that read others’ words', compaction.summary)
    : defused(compaction.summary)
  return `<summary of="the conversation so far">\n${said}\n</summary>`
}
type Talk = Pick<Thread, 'turns' | 'provider'>
export function stepsOf(thread: Talk, api: Api, model: string, perMessage = false): Step[] {
  const head = compactionStep(thread, api, model)
  const turns = head ? sinceCompaction(thread.turns) : thread.turns
  const steps: Step[] = head ? [head] : []
  let effort: Effort | undefined
  for (const turn of turns) {
    if (turn.role === 'you') {
      if (perMessage && turn.effort && effort && turn.effort !== effort) {
        steps.push({ role: 'effort', effort: turn.effort })
      }
      effort = turn.effort ?? effort
      if (turn.draft) steps.push(userStep(turn.draft, turn.context))
      continue
    }
    const messages = replayFor(turn, thread.provider, api, model)
    if (messages) steps.push({ role: 'native', messages })
    else steps.push(...partsAsSteps(turn.parts))
  }
  return steps
}
export function baseEffort(thread: Pick<Thread, 'turns'>, current: Effort): Effort {
  const turns = sinceCompaction(thread.turns)
  return turns.find((one) => one.role === 'you' && one.effort)?.effort ?? current
}
export function outputText(output: ToolOutput): string {
  const pictures = output.images.length ? `\n[${output.images.length} picture(s)]` : ''
  return output.text + pictures
}
