import { unawaited } from '@orden/contracts'
import { isRecord, isString, Kept, pollDelay, UNLESS_EMPTY } from '../../platform/src/api'
import { api, ApiError } from './client'

interface Owed {
  readonly ends: string
}
const isOwed = (one: unknown): one is Owed => isRecord(one) && isString(one.ends)
const owed = new Kept<readonly Owed[]>(
  'orden:sign-outs-owed',
  (saved) => (Array.isArray(saved) ? saved.filter(isOwed) : []),
  { form: UNLESS_EMPTY },
)
let again: ReturnType<typeof setTimeout> | undefined
export function oweSignOut(session: string): void {
  owed.change((all) => [...all.filter((one) => one.ends !== session), { ends: session }])
  unawaited(saySignOuts())
}
async function heard({ ends }: Owed): Promise<boolean> {
  try {
    await api.signOut(ends)
    return true
  } catch (error) {
    return error instanceof ApiError && error.status === 401
  }
}
export async function saySignOuts(tries = 0): Promise<void> {
  const said = owed.now
  const answers = await Promise.all(said.map(heard))
  const ended = new Set(said.filter((_one, at) => answers[at]).map((one) => one.ends))
  if (ended.size) owed.change((all) => all.filter((one) => !ended.has(one.ends)))
  clearTimeout(again)
  if (owed.now.length) again = setTimeout(() => unawaited(saySignOuts(tries + 1)), pollDelay(tries, false))
}
