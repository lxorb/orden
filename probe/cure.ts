import { owed, oweTogether } from '../../../held-database/src/api'
import {
  forget,
  ifFree,
  isRecord,
  keep,
  livingWindows,
  locksHere,
  locksWork,
  log,
  stored,
  stringList,
} from '../../../platform/src/api'
import { loadSlots } from '../../../session/src/api'
import type { Way } from '../commands/types'
import type { Around } from './gather'
import type { Mention } from './mentions'

export interface Waiting {
  id: string
  chat: string
  text: string
  chips: Mention[]
  around?: Around
  once?: Way
}
interface Change {
  was: readonly string[]
  now: readonly Waiting[]
}
const WHO = 'chats'
const rows = owed<Waiting & { window: number }>('ai-waiting')
let written: readonly string[] | null = null
let last = ''
const idsOf = (list: readonly Waiting[]) => list.map((one) => one.id)
const without = (list: readonly Waiting[], ids: readonly string[]) => list.filter((one) => !ids.includes(one.id))
const rowsOf = async (window: number) =>
  (await rows.of(WHO)).map((one) => one.value).filter((one) => one.window === window)
function write(window: number, { was, now }: Change): Promise<void> {
  const ids = idsOf(now)
  return oweTogether([
    ...was.filter((id) => !ids.includes(id)).map((id) => rows.owing(WHO, id, () => undefined)),
    ...now.map((one) => rows.owing(WHO, one.id, () => ({ ...one, window }))),
  ])
}
const LEFT = 'orden:ai-waiting-left:'
const leftKey = (window: number) => LEFT + String(window)
const isChange = (one: unknown): one is Change => isRecord(one) && !!stringList(one.was) && Array.isArray(one.now)
function leftBy(window: number): Change {
  const left = stored(leftKey(window))
  return isChange(left) ? left : { was: [], now: [] }
}
const windowsLeft = () =>
  Object.keys(localStorage).flatMap((key) => (key.startsWith(LEFT) ? [Number(key.slice(LEFT.length))] : []))
export function leaveWaiting(window: number, now: readonly Waiting[]): void {
  const { was, now: before } = written ? { was: written, now: [] } : leftBy(window)
  const left: Change = { was, now: [...without(before, idsOf(now)), ...now] }
  if (!left.was.length && !left.now.length) return
  if (keep(leftKey(window), JSON.stringify(left), true)) return
  forget(leftKey(window))
  log('warn', 'ai: storage took no copy of the words the page left')
}
async function land(window: number): Promise<void> {
  await write(window, leftBy(window))
  forget(leftKey(window))
}
async function ifGone(window: number, mine: number, work: () => Promise<void>): Promise<void> {
  const { ownSlot, slotLock } = await loadSlots()
  const locks = locksHere()
  if (locks && (await locksWork(locks))) {
    let working: Promise<void> | undefined
    await ifFree(locks, slotLock(window), () => (working = work()))
    await working
  } else if (mine === 0 && !(await livingWindows()).map(ownSlot).includes(window)) await work()
}
async function takeOver(from: number, to: number): Promise<void> {
  await land(from)
  const left = await rowsOf(from)
  await oweTogether(left.map(({ id }) => rows.owing(WHO, id, (was) => was && { ...was, window: to })))
}
export async function takeWaiting(window: number, put: (mine: readonly Waiting[]) => Promise<void>): Promise<void> {
  const others = new Set([...(await rows.of(WHO)).map((one) => one.value.window), ...windowsLeft()])
  others.delete(window)
  for (const one of others) await ifGone(one, window, () => takeOver(one, window))
  await land(window)
  const mine = await rowsOf(window)
  await put(mine)
  written = idsOf(mine)
}
export async function keepWaiting(window: number, now: readonly Waiting[]): Promise<void> {
  const was = written
  const words = JSON.stringify([window, now])
  if (!was || words === last) return
  last = words
  written = [...new Set([...was, ...idsOf(now)])]
  try {
    await write(window, { was, now })
    if (last === words) {
      written = idsOf(now)
      forget(leftKey(window))
    }
  } catch (error) {
    last = ''
    log('warn', `ai: what waits to be sent could not be kept: ${String(error)}`)
  }
}
