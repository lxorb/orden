import {
  amend,
  heardElsewhere,
  isRecord,
  isString,
  stored,
  type KeyFor,
  log,
  forget,
  parsed,
  storedKeys,
  storedText,
  windows,
} from '../../../platform/src/api'
import { list, present, type Thread } from '../../../ai-providers/src/api'
import { changedOnly, joined } from './change'
import { laterGoal } from './goals'
import { threadIn } from './thread-file'

const BEFORE = 'orden:ai-left:'
const LEFT = 'orden:ai-left-by:'
const keyOf = (id: string): KeyFor<'orden:ai-left-by'> => `${LEFT}${id}:${windows.me}`
const isLeft = (key: string) => key.startsWith(LEFT) || key.startsWith(BEFORE)
const chatOf = (key: string) => key.split(':')[2] ?? ''
export interface Left {
  id: string
  value: Record<string, unknown>
  isOld: boolean
  over: () => void
}
function leave(id: string, value: object): void {
  const left = { ...value, at: Date.now() }
  if (!amend(keyOf(id), () => left, { quiet: true })) log('warn', 'ai: storage took no copy of a chat the page left')
}
export const leaveDeleted = (id: string, space: string): void => leave(id, { space, deleted: true })
export const leaveThread = (thread: Thread, filed: boolean): void => leave(thread.id, { ...thread, filed })
export const forgetLeft = (id: string): void => forget(keyOf(id))
export function otherWindowLeft(listener: (id: string) => void): void {
  heardElsewhere(
    (key) => isLeft(key) && stored(key) !== null,
    (key) => key && listener(chatOf(key)),
  )
}
export function leftBefore(): Left[] {
  const others = storedKeys().filter((key) => isLeft(key) && !key.endsWith(`:${windows.me}`))
  const all = others.flatMap((key) => {
    const text = storedText(key)
    const value = parsed(text)
    const over = () => {
      if (storedText(key) === text) forget(key)
    }
    return isRecord(value) ? [{ id: chatOf(key), value, isOld: key.startsWith(BEFORE), over }] : []
  })
  return all.sort((one, other) => Number(one.value.at ?? 0) - Number(other.value.at ?? 0))
}
export function landed(held: string | null, left: Left): Thread | null {
  const file = parsed(held)
  if (held !== null && !isRecord(file)) return null
  if (left.isOld) {
    const thread = threadIn(withLeft(file, left))
    return thread && Object.assign(thread, { goal: laterGoal(threadIn(file)?.goal, thread.goal) })
  }
  const [was, thread] = [file, { ...left.value, filed: undefined, at: undefined }].map(answeringIn)
  return thread && was ? joined(was, left.value.filed === true ? changedOnly(thread) : thread) : (thread ?? null)
}
function answeringIn(value: unknown): Thread | null {
  const thread = threadIn(value, true)
  const { answering } = isRecord(value) ? value : {}
  return thread && { ...thread, ...present({ answering: isString(answering) ? answering : undefined }) }
}
function withLeft(file: unknown, { value: left }: Left): unknown {
  const was = isRecord(file) ? file : null
  if (Number(was?.updated) > Number(left.updated ?? left.at)) return file
  const after = new Set(list(left.after))
  const turns = [...list(was?.turns).filter((one) => isRecord(one) && after.has(one.id)), ...list(left.turns)]
  return left.space
    ? { ...left, filed: undefined, after: undefined, turns }
    : was && { ...was, answering: left.answering, turns }
}
