import { unawaited } from '@orden/contracts'
import { account, request, type SignIn } from '../../accounts/src/api'
import {
  answer,
  inFront,
  isRecord,
  isString,
  amend,
  method,
  oneAtATime,
  retrying,
  stored,
  whenBack,
  wordSaid,
} from '../../platform/src/api'
import { type Kept, registrar } from './registrar'
import { takenOf } from './taken'

const KEPT = 'orden:chat-push'
function keptHere(): Kept | null {
  const held = stored(KEPT)
  if (!isRecord(held)) return null
  const { token, id, user } = held
  return isString(token) && isString(id) && isString(user) ? { token, id, user } : null
}
export function watchPush(app: string): void {
  const read = method('pushToken')
  if (!read) return
  let session: SignIn | null = null
  const { settle } = registrar({
    app,
    token: () => wordSaid().then(read),
    me: () => (account.user && session ? { user: account.user.id, session } : null),
    kept: keptHere,
    keep: (kept) => amend(KEPT, () => kept),
    register: async (session, body) => {
      const said = await request<{ id?: unknown }>('/v2/push/targets', { token: session, body })
      return isString(said.id) ? said.id : null
    },
    remove: async (session, id) => {
      await request(`/v2/push/targets/${encodeURIComponent(id)}`, { method: 'DELETE', token: session })
    },
    zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  })
  const retry = retrying(() => void settle().then((owed) => (owed ? retry.again() : retry.rest())), { after: inFront })
  answer('__ordenPushToken', retry.now)
  $effect.root(() => {
    $effect(() => {
      session = account.me
      retry.now()
    })
  })
}
export function watchTaken(ready: () => boolean, mark: (chat: string, seq: number) => Promise<boolean>): void {
  const [read, taken] = [method('pushReads'), method('pushReadTaken')]
  if (!read || !taken) return
  const marks = oneAtATime(async () => {
    const word = await wordSaid()
    if (!ready()) return
    for (const one of takenOf(read(word))) if (await mark(one.chat, one.seq)) taken(word, JSON.stringify(one))
  })
  const take = () => unawaited(marks())
  whenBack(take)
  $effect.root(() => {
    $effect(() => {
      if (ready()) take()
    })
  })
}
