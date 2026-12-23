import { freed, inTurn, locksHere, locksWork } from '../../platform/src/api'

const named = (who: string | null) => `orden:changing:${who ?? ''}:`
export function changing(who: string | null, run: () => Promise<void>): Promise<void> {
  const name = `${named(who)}${crypto.randomUUID()}`
  return inTurn(() => name, run)
}
export async function changesDone(who: string | null): Promise<void> {
  if (!(await locksWork())) return
  const { held = [] } = (await locksHere()?.query()) ?? {}
  await Promise.all(held.flatMap(({ name }) => (name?.startsWith(named(who)) ? [freed(name)] : [])))
}
