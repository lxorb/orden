import { freed, inTurn, locksHere } from '../../platform/src/api'

const named = (who: string | null) => `orden:changing:${who ?? ''}:`
export function changing(who: string | null, key: string, run: () => Promise<void>): Promise<void> {
  return inTurn(() => `${named(who)}${key}`, run)
}
export const changeOver = (who: string | null, key: string): Promise<void> => freed(`${named(who)}${key}`)
export async function changesNow(who: string | null): Promise<string[]> {
  const { held = [] } = (await (await locksHere())?.query()) ?? {}
  return held.flatMap(({ name }) => (name?.startsWith(named(who)) ? [name.slice(named(who).length)] : []))
}
export async function changesDone(who: string | null): Promise<void> {
  await Promise.all((await changesNow(who)).map((key) => changeOver(who, key)))
}
