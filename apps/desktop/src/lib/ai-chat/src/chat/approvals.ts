import type { Category } from '../../../agent-protocol/src/api'
import { verdictOn } from '../../../automation/src/api'
import { invoke } from '../../../platform/src/api'
import { until } from './stopping'

const OPENCODE = 'per_'
const READER = 'ask_'
export const ASKS = 'ask_reader'
export interface Answers {
  answer(id: string, allow: boolean, always?: boolean): Promise<boolean>
  answered(id: string, signal: AbortSignal): Promise<boolean>
}
const EVERYDAY = new Set(['writing', 'settings', 'showing', 'tools'])
export function alwaysOffered(category: Category | undefined): boolean {
  return category !== undefined && EVERYDAY.has(category)
}
export async function replyTo(id: string, given: string[][] | null): Promise<void> {
  if (id.startsWith(READER)) {
    await invoke('agents_reply', { id, answer: given?.flat().join(', ') ?? null })
    return
  }
  const { opencode } = await import('../../../opencode-client/src/api')
  await (given ? opencode.answer(id, given) : opencode.dismiss(id))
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
      if (!allow) await replyTo(id, null)
      return !allow
    }
    return invoke('agents_answer', { id, allow, always: always ? 'thread' : null }).then(
      () => true,
      () => false,
    )
  },
  async answered(id, signal) {
    return until(signal, verdictOn(id)).catch((error: unknown) => {
      if (signal.aborted) return false
      throw error
    })
  },
}
