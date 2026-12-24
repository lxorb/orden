import { isNumber, isRecord, isString, keep, type KeyFor, log, forget, stored } from '../../../platform/src/api'
import type { Thread } from '../../../ai-providers/src/api'
import { asWritten } from './thread-file'

const keyOf = (id: string): KeyFor<'orden:ai-left'> => `orden:ai-left:${id}`
export function leaveTurns(given: Thread): void {
  const { id, turns, answering } = asWritten(given)
  const asked = Math.max(0, turns.map((one) => one.role === 'you' && !one.steered).lastIndexOf(true))
  const after = turns.slice(0, asked).map((one) => one.id)
  const left = JSON.stringify({ at: Date.now(), answering, after, turns: turns.slice(asked) })
  if (!keep(keyOf(id), left, true)) log('warn', 'ai: storage took no copy of an answer the page left')
}
export const forgetLeft = (id: string): void => forget(keyOf(id))
export function withLeft(id: string, value: Record<string, unknown>): Record<string, unknown> {
  if (!isString(value.answering) || !Array.isArray(value.turns)) return value
  const left = stored(keyOf(id))
  if (!isRecord(left) || !isNumber(left.at) || !Array.isArray(left.turns) || !Array.isArray(left.after)) return value
  if (isNumber(value.answeringAt) && value.answeringAt > left.at) return value
  const after = new Set<unknown>(left.after)
  const before = value.turns.filter(isRecord).filter((one) => after.has(one.id))
  return { ...value, turns: [...before, ...left.turns.filter(isRecord)], answering: left.answering }
}
