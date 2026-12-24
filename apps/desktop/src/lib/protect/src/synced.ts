import { syncStore, unawaited } from '@orden/contracts'
import { account, request, type SignIn } from '../../accounts/src/api'
import { forget, inTurn, isRecord } from '../../platform/src/api'
import { hashedOf, protection } from './protection.svelte'
import { isOver, protectedMap } from './ways'

for (const key of ['orden:protected-base', 'orden:protected-stirred']) forget(key)
interface Remote {
  password: unknown
  spaces: Record<string, unknown>
}
async function asked(path: string, how: Parameters<typeof request>[1]): Promise<Remote | null> {
  const said = await request<unknown>(path, how).catch(() => null)
  return isRecord(said) && isRecord(said.spaces) ? { password: said.password, spaces: said.spaces } : null
}
const oneAtATime = <T>(run: Parameters<typeof inTurn<T>>[1]) => inTurn(() => 'orden:protect-account', run)
export function pushWays(root: string): Promise<void> {
  return oneAtATime(async (turn) => {
    const { signIn, user } = account
    const space = syncStore()?.remoteIdFor(root)
    if (!signIn || !user || !space || isOver(protection.ways(root))) return
    const body = await turn.write(() => protection.sending(root, space, user.id))
    if (!body) return
    const path = `/v1/protected/spaces/${encodeURIComponent(space)}`
    const remote = await asked(path, { method: 'PUT', token: signIn, body })
    const theirs = remote && protectedMap(remote.spaces[space])
    if (theirs) await turn.write(() => protection.adopt(root, space, user.id, theirs, body.protected))
  })
}
export async function pushPassword(token = account.signIn, accountId = account.user?.id ?? null): Promise<void> {
  const password = protection.password
  if (!token || !accountId || !password) return
  protection.ownedBy(accountId)
  await request('/v1/protected/password', { method: 'PUT', token, body: { password } }).catch(() => undefined)
}
export async function pulled(
  token: SignIn,
  accountId: string,
  pairs: readonly { root: string; spaceId: string }[],
): Promise<void> {
  const owed = await oneAtATime(async (turn) => {
    const remote = await asked('/v1/protected', { token })
    if (!remote) return null
    return turn.write(() => ({
      password: protection.adoptPassword(hashedOf(remote.password), accountId),
      roots: pairs
        .filter(({ root, spaceId }) => protection.adopt(root, spaceId, accountId, protectedMap(remote.spaces[spaceId])))
        .map(({ root }) => root),
    }))
  })
  if (!owed) return
  if (owed.password) await pushPassword(token, accountId)
  for (const root of owed.roots) await pushWays(root)
  const { notesOnly } = await import('./notes-only')
  for (const { root } of pairs) unawaited(notesOnly(root))
}
