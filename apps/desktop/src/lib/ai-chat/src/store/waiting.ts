import { owed, oweTogether } from '../../../held-database/src/api'
import { ifFree, livingWindows, locksHere, locksWork, log } from '../../../platform/src/api'
import { loadSlots } from '../../../session/src/api'
import type { Once } from '../commands/types'
import type { Around } from './gather'
import type { Mention } from './mentions'

export interface Waiting {
  id: string
  chat: string
  text: string
  chips: Mention[]
  around?: Around
  once?: Once
}
const WHO = 'chats'
const rows = owed<Waiting & { window: number }>('ai-waiting')
let written: readonly string[] | null = null
let last = ''
const rowsOf = async (window: number) =>
  (await rows.of(WHO)).map((one) => one.value).filter((one) => one.window === window)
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
  const left = await rowsOf(from)
  await oweTogether(left.map(({ id }) => rows.owing(WHO, id, (was) => was && { ...was, window: to })))
}
export async function takeWaiting(window: number): Promise<Waiting[]> {
  const others = new Set((await rows.of(WHO)).map((one) => one.value.window))
  others.delete(window)
  for (const one of others) await ifGone(one, window, () => takeOver(one, window))
  const mine = await rowsOf(window)
  written = mine.map((one) => one.id)
  return mine
}
export async function keepWaiting(window: number, now: readonly Waiting[]): Promise<void> {
  const was = written
  const words = JSON.stringify([window, now])
  if (!was || words === last) return
  last = words
  const ids = (written = now.map((one) => one.id))
  try {
    await oweTogether([
      ...was.filter((id) => !ids.includes(id)).map((id) => rows.owing(WHO, id, () => undefined)),
      ...now.map((one) => rows.owing(WHO, one.id, () => ({ ...one, window }))),
    ])
  } catch (error) {
    last = ''
    written = [...new Set([...was, ...written])]
    log('warn', `ai: what waits to be sent could not be kept: ${String(error)}`)
  }
}
