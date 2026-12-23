import { type AgentAsked, portOf } from '@orden/contracts'
import { actOf } from '../../../agent-protocol/src/api'
import { invoke, isDesktop } from '../../../platform/src/api'
import type { Part, Question, ToolOutput } from '../../../ai-providers/src/api'

const OPENCODE = 'per_'
const READER = 'ask_'
export const ASKS = 'ask_reader'
export interface Asked {
  id: string
  verb: string
  category: string
  site?: string
  summary?: string
  questions?: Question[]
}
export interface Answers {
  answer(id: string, allow: boolean, always?: boolean): Promise<boolean>
  answered(id: string, signal: AbortSignal): Promise<boolean>
  asked(of: { agent: string; thread: string }, on: (asked: Asked) => void): Promise<() => void>
}
const EVERYDAY = new Set(['writing', 'settings', 'showing', 'tools'])
export function alwaysOffered(category: string | undefined): boolean {
  return category !== undefined && EVERYDAY.has(category)
}
function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {}
}
function questionIn(payload: unknown): { kind: string; approval: Record<string, unknown> } {
  const event = record(payload)
  return { kind: String(event.kind), approval: record(event.approval) }
}
export function askedAt(parts: readonly Part[], asked: Asked): number {
  const said = asked.questions?.[0]?.question.trim()
  const at = (fits: (args: Record<string, unknown>) => boolean) =>
    parts.findIndex(
      (part) =>
        part.kind === 'tool' &&
        part.state === 'running' &&
        actOf(part.verb, record(part.args)) === asked.verb &&
        fits(record(part.args)),
    )
  if (said === undefined) return at(() => true)
  const named = at(({ id, message }) => id === asked.id || (typeof message === 'string' && message.trim()) === said)
  return named < 0 ? at(({ id, message }) => !id && !message) : named
}
export function askedResult(asked: Asked): ToolOutput {
  return {
    text: '',
    images: [],
    error: false,
    approval: asked.id,
    ...(asked.questions ? { questions: asked.questions } : { category: asked.category }),
    ...(asked.site ? { site: asked.site } : {}),
    ...(asked.summary ? { asks: asked.summary } : {}),
  }
}
const reader = () => {
  const port = portOf('agents.reader')
  return port.ok ? port.value : null
}
function readerAsked({ id, kind, message, choices, placeholder }: AgentAsked): Asked {
  const question: Question = {
    question: message,
    header: '',
    options: kind === 'choice' ? choices.map((label) => ({ label, description: '' })) : [],
    ...(placeholder ? { placeholder } : {}),
  }
  return { id, verb: ASKS, category: '', questions: [question] }
}
export async function replyTo(id: string, given: string[][] | null): Promise<void> {
  if (id.startsWith(READER)) {
    reader()?.answer(id, given?.flat().join(', ') ?? null)
    return
  }
  const { opencode } = await import('../../../opencode-client/src/api')
  await (given ? opencode.answer(id, given) : opencode.dismiss(id))
}
async function heard(on: (payload: unknown) => void): Promise<() => void> {
  if (!isDesktop) return () => undefined
  const { listen } = await import('@tauri-apps/api/event')
  return listen<unknown>('orden://agent', ({ payload }) => on(payload))
}
export const crateAnswers: Answers = {
  async answer(id, allow, always = false) {
    if (id.startsWith(OPENCODE)) {
      const { opencode } = await import('../../../opencode-client/src/api')
      return opencode.reply(id, !allow ? 'reject' : always ? 'always' : 'once').then(
        () => true,
        () => false,
      )
    }
    if (id.startsWith(READER)) {
      if (allow) return false
      await replyTo(id, null)
      return true
    }
    return invoke('agents_answer', { id, allow, always: always ? 'thread' : null }).then(
      () => true,
      () => false,
    )
  },
  async answered(id, signal) {
    if (id.startsWith(READER)) {
      await reader()?.gone(id, signal)
      return !signal.aborted
    }
    return new Promise((resolve) => {
      let done = false
      let stop: (() => void) | null = null
      const end = (allowed: boolean) => {
        if (done) return
        done = true
        stop?.()
        signal.removeEventListener('abort', aborted)
        resolve(allowed)
      }
      const aborted = () => end(false)
      signal.addEventListener('abort', aborted)
      void heard((payload) => {
        const { kind, approval } = questionIn(payload)
        if (kind !== 'answered' || approval.id !== id) return
        end(approval.answer === 'allowed' || approval.answer === 'done')
      }).then((unlisten) => {
        if (done) unlisten()
        else stop = unlisten
      })
      if (signal.aborted) end(false)
    })
  },
  async asked(of, on) {
    const theirs = (one: { agent?: unknown; thread?: unknown }) => one.agent === of.agent && one.thread === of.thread
    const unasked = await reader()?.asked((one) => {
      if (theirs(one)) on(readerAsked(one))
    })
    const unheard = await heard((payload) => {
      const { kind, approval } = questionIn(payload)
      if (kind !== 'asked' || typeof approval.id !== 'string' || !theirs(approval)) return
      const words = (value: unknown) => (typeof value === 'string' ? value : '')
      on({
        id: approval.id,
        verb: words(approval.verb),
        category: words(approval.category),
        ...(words(approval.site) ? { site: words(approval.site) } : {}),
        ...(words(approval.summary) ? { summary: words(approval.summary) } : {}),
      })
    })
    return () => {
      unasked?.()
      unheard()
    }
  },
}
