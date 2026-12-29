import type { Category } from '../../../agent-protocol/src/api'
import { verdictOn } from '../../../automation/src/api'
import { invoke } from '../../../platform/src/api'
import { until } from './stopping'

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
export async function replyTo(id: string, answer: string | null): Promise<void> {
  await invoke('agents_reply', { id, answer })
}
export const crateAnswers: Answers = {
  async answer(id, allow, always = false) {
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
