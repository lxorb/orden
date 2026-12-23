import { account, request, type SignIn } from '../../accounts/src/api'
import { hub } from '../../hub/src/api'
import { answer, isRecord, isString, keepJson, method, stored, whenBack, wordSaid } from '../../platform/src/api'
import { type Kept, registrar } from './registrar'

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
    keep: (kept) => keepJson(KEPT, kept),
    register: async (session, body) => {
      const said = await request<{ id?: unknown }>('/v2/push/targets', { token: session, body })
      return isString(said.id) ? said.id : null
    },
    remove: async (session, id) => {
      await request(`/v2/push/targets/${encodeURIComponent(id)}`, { method: 'DELETE', token: session })
    },
    zone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
  })
  const again = () => void settle()
  answer('__ordenPushToken', again)
  hub.opened(again)
  whenBack(again)
  $effect.root(() => {
    $effect(() => {
      session = account.me
      void settle()
    })
  })
}
