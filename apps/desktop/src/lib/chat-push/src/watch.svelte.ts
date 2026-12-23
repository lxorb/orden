import { account, request, type SignIn } from '../../accounts/src/api'
import { answer, isRecord, isString, keepJson, method, stored, wordSaid } from '../../platform/src/api'
import { type Kept, registrar } from './registrar'

const KEPT = 'orden:chat-push'
function keptHere(): Kept | null {
  const held = stored(KEPT)
  if (!isRecord(held)) return null
  const { token, id, user } = held
  return isString(token) && isString(id) && isString(user) ? { token, id, user } : null
}
export function watchPush(app: string): () => void {
  const read = method('pushToken')
  if (!read) return () => undefined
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
  answer('__ordenPushToken', () => void settle())
  const online = () => void settle()
  window.addEventListener('online', online)
  const stop = $effect.root(() => {
    $effect(() => {
      session = account.me
      void settle()
    })
  })
  return () => {
    stop()
    window.removeEventListener('online', online)
    answer('__ordenPushToken', undefined)
  }
}
