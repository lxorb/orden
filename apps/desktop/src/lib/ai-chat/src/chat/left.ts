import {
  amend,
  heardElsewhere,
  isRecord,
  stored,
  type KeyFor,
  log,
  forget,
  parsed,
  storedKeys,
  storedText,
} from '../../../platform/src/api'
import { list, type Thread } from '../../../ai-providers/src/api'
import { asWritten } from './thread-file'

const LEFT = 'orden:ai-left:'
const MOST = 256 * 1024
const keyOf = (id: string): KeyFor<'orden:ai-left'> => `${LEFT}${id}`
const mine = new Set<string>()
export interface Left {
  id: string
  value: Record<string, unknown>
  over: () => void
}
function leave(id: string, value: object): void {
  mine.add(id)
  if (!amend(keyOf(id), () => value, { quiet: true })) log('warn', 'ai: storage took no copy of a chat the page left')
}
export const leaveDeleted = (id: string, space: string): void => leave(id, { space, deleted: true })
export function leaveThread(given: Thread, filed: boolean): void {
  const thread = asWritten(given)
  const { id, turns } = thread
  const short = JSON.stringify(thread).length < MOST
  const asked = short ? 0 : Math.max(0, turns.map((one) => one.role === 'you' && !one.steered).lastIndexOf(true))
  leave(id, { ...thread, filed, after: turns.slice(0, asked).map((one) => one.id), turns: turns.slice(asked) })
}
export function forgetLeft(id: string): void {
  if (mine.delete(id)) forget(keyOf(id))
}
export function otherWindowLeft(listener: (id: string) => void): void {
  heardElsewhere(
    (key) => key.startsWith(LEFT) && stored(key) !== null,
    (key) => key && listener(key.slice(LEFT.length)),
  )
}
export function leftBefore(): Left[] {
  return storedKeys().flatMap((key) => {
    const id = key.slice(LEFT.length)
    if (!key.startsWith(LEFT) || mine.has(id)) return []
    const text = storedText(key)
    const value = parsed(text)
    const over = () => {
      if (storedText(key) === text) forget(key)
    }
    return isRecord(value) ? [{ id, value, over }] : []
  })
}
export function withLeft(file: unknown, { value: left }: Left): unknown {
  const was = isRecord(file) ? file : null
  if (Number(was?.updated) > Number(left.updated ?? left.at)) return null
  const after = new Set(list(left.after))
  const turns = [...list(was?.turns).filter((one) => isRecord(one) && after.has(one.id)), ...list(left.turns)]
  return left.space
    ? { ...left, filed: undefined, after: undefined, turns }
    : was && { ...was, answering: left.answering, turns }
}
