import { owed, oweTogether } from '../../../held-database/src/api'
import { amend, forget, isRecord, type KeyFor, log, stored, storedKeys, stringList } from '../../../platform/src/api'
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
let mayHold: readonly string[] | null = null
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
const leftKey = (window: number): KeyFor<'orden:ai-waiting-left'> => `${LEFT}${window}`
const isChange = (one: unknown): one is Change => isRecord(one) && !!stringList(one.was) && Array.isArray(one.now)
const changeIn = (left: unknown): Change => (isChange(left) ? left : { was: [], now: [] })
const windowsLeft = () => storedKeys().flatMap((key) => (key.startsWith(LEFT) ? [Number(key.slice(LEFT.length))] : []))
export function leaveWaiting(window: number, now: readonly Waiting[]): void {
  const leaving = (left: () => unknown): Change | undefined => {
    const { was, now: before } = mayHold ? { was: mayHold, now: [] } : changeIn(left())
    const all = [...without(before, idsOf(now)), ...now]
    return was.length || all.length ? { was, now: all } : undefined
  }
  if (amend(leftKey(window), leaving, { quiet: true })) return
  if (mayHold) forget(leftKey(window))
  log('warn', 'ai: storage took no copy of the words the page left')
}
async function land(window: number): Promise<void> {
  await write(window, changeIn(stored(leftKey(window))))
  forget(leftKey(window))
}
async function takeOver(from: number, to: number): Promise<void> {
  await land(from)
  const left = await rowsOf(from)
  await oweTogether(left.map(({ id }) => rows.owing(WHO, id, (was) => was && { ...was, window: to })))
}
export async function takeWaiting(
  window: number,
  starting: boolean,
  put: (come: readonly Waiting[]) => Promise<void>,
): Promise<number> {
  const { ofThoseGone } = await loadSlots()
  const others = new Set([...(await rows.of(WHO)).map((one) => one.value.window), ...windowsLeft()])
  const wait = await ofThoseGone(others, window, starting, (one) => takeOver(one, window))
  if (!mayHold) await land(window)
  const come = without(await rowsOf(window), mayHold ?? [])
  await put(come)
  if (come.length) last = ''
  mayHold = [...(mayHold ?? []), ...idsOf(come)]
  return wait
}
export async function keepWaiting(window: number, now: readonly Waiting[]): Promise<void> {
  const was = mayHold
  const words = JSON.stringify([window, now])
  if (!was || words === last) return
  last = words
  mayHold = [...new Set([...was, ...idsOf(now)])]
  try {
    await write(window, { was, now })
    if (last !== words) return
    mayHold = mayHold.filter((id) => !was.includes(id) || idsOf(now).includes(id))
    forget(leftKey(window))
  } catch (error) {
    last = ''
    log('warn', `ai: what waits to be sent could not be kept: ${String(error)}`)
  }
}
