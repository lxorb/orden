import { unawaited } from '@orden/contracts'
import { isRecord, isString, Kept, retrying, sha256, UNLESS_EMPTY } from '../../platform/src/api'
import { request } from './client'

interface Unnamed {
  readonly ends: string
}
interface Owed {
  readonly session: string
}
const unnamed = (one: unknown): one is Unnamed => isRecord(one) && isString(one.ends)
const isOwed = (one: unknown): one is Owed => isRecord(one) && isString(one.session)
const owed = new Kept<readonly (Unnamed | Owed)[]>(
  'orden:sign-outs-owed',
  (saved) => (Array.isArray(saved) ? saved.filter((one) => unnamed(one) || isOwed(one)) : []),
  { form: UNLESS_EMPTY, heard: () => saySignOuts() },
)
export function oweSignOut(token: string): void {
  owed.change((all) => [...all.filter((one) => !unnamed(one) || one.ends !== token), { ends: token }])
  saySignOuts()
}
async function nameThem(): Promise<void> {
  for (const { ends } of owed.now.filter(unnamed)) {
    const session = await sha256(ends)
    const same = (one: Unnamed | Owed) => (unnamed(one) ? one.ends === ends : one.session === session)
    owed.change((all) => (all.some(same) ? [...all.filter((one) => !same(one)), { session }] : all))
  }
}
async function heard({ session }: Owed): Promise<boolean> {
  const said = await request<{ ok?: unknown } | null>(`/v1/auth/signout/${session}`, { method: 'POST' }).catch(
    () => null,
  )
  return said?.ok === true
}
async function say(): Promise<void> {
  await nameThem()
  const said = owed.now.filter(isOwed)
  const answers = await Promise.all(said.map(heard))
  const ended = new Set(said.filter((_one, at) => answers[at]).map((one) => one.session))
  if (ended.size) owed.change((all) => all.filter((one) => unnamed(one) || !ended.has(one.session)))
  if (owed.now.length) saying.again()
  else saying.rest()
}
const saying = retrying(() => unawaited(say()), { waits: { first: 20_000, most: 120_000 } })
export const saySignOuts = saying.now
