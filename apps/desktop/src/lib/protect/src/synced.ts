import { syncStore, unawaited } from '@orden/contracts'
import { account, request, type SignIn } from '../../accounts/src/api'
import { isNumber, isRecord, isString, Kept, readEach, recordOf } from '../../platform/src/api'
import { hashedOf, isOver, protectedMap, type Way, protection } from './protection.svelte'

interface Remote {
  password: unknown
  spaces: Record<string, unknown>
}
function remoteOf(value: unknown): Remote | null {
  if (!isRecord(value) || !isRecord(value.spaces)) return null
  return { password: value.password, spaces: value.spaces }
}
interface Base {
  space: string
  ways: Record<string, Way>
}
const baseIn = (one: unknown): Base | null =>
  isRecord(one) && isString(one.space) ? { space: one.space, ways: protectedMap(one.ways) } : null
const bases = new Kept('orden:protected-base', (saved) => readEach(saved, baseIn))
const baseOf = (root: string, space: string) => {
  const known = bases.now[root]
  return known?.space === space ? known.ways : null
}
const keepBase = (root: string, space: string, ways: Record<string, Way>) =>
  bases.change((all) => ({ ...all, [root]: { space, ways } }))
export function heldThere(root: string): Record<string, Way> | null {
  const spaceId = syncStore()?.remoteIdFor(root) ?? null
  return spaceId === null ? null : baseOf(root, spaceId)
}
const queued = new Map<string, Promise<void>>()
const stirred = new Kept('orden:protected-stirred', (saved) => recordOf(saved, isNumber))
const stirredOf = (root: string): number => stirred.now[root] ?? 0
const alike = (one: Record<string, Way>, other: Record<string, Way>) =>
  Object.keys(one).length === Object.keys(other).length && Object.entries(one).every(([key, way]) => other[key] === way)
const stir = (root: string): void => stirred.change((all) => ({ ...all, [root]: (all[root] ?? 0) + 1 }))
export function pushWays(root: string): Promise<void> {
  stir(root)
  const next = (queued.get(root) ?? Promise.resolve()).then(() => pushNow(root))
  queued.set(root, next)
  return next
}
async function based(root: string, spaceId: string, signIn: SignIn) {
  const known = baseOf(root, spaceId)
  if (known) return known
  protection.said(root, false)
  const accountId = account.user?.id
  const remote = remoteOf(await request<unknown>('/v1/protected', { token: signIn }).catch(() => null))
  if (!remote || !accountId) return null
  const theirs = protectedMap(remote.spaces[spaceId])
  keepBase(root, spaceId, theirs)
  protection.adopt(root, theirs, accountId)
  return theirs
}
async function pushNow(root: string): Promise<void> {
  const { signIn } = account
  const spaceId = syncStore()?.remoteIdFor(root) ?? null
  if (!signIn || !spaceId) return
  const base = await based(root, spaceId, signIn)
  if (!base) return
  const ways: Record<string, Way> = protection.ways(root)
  if (isOver(ways)) return
  const answer = await request<unknown>(`/v1/protected/spaces/${encodeURIComponent(spaceId)}`, {
    method: 'PUT',
    token: signIn,
    body: { protected: ways, base },
  }).then(
    (said) => remoteOf(said) ?? remoteOf({ spaces: { [spaceId]: ways } }),
    () => null,
  )
  stir(root)
  const now = alike(ways, protection.ways(root))
  protection.said(root, answer !== null && now, ways)
  if (!answer) return
  const held = protectedMap(answer.spaces[spaceId])
  if (now) keepBase(root, spaceId, held)
  const accountId = account.user?.id
  if (now && accountId && !alike(held, ways)) protection.adopt(root, held, accountId)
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
  const before = new Map(pairs.map(({ root }) => [root, stirredOf(root)]))
  const remote = remoteOf(await request<unknown>('/v1/protected', { token }).catch(() => null))
  if (!remote) return
  const owed = pairs.filter(({ root, spaceId }) => {
    if (stirredOf(root) !== before.get(root)) return false
    const theirs = protectedMap(remote.spaces[spaceId])
    if (!baseOf(root, spaceId)) protection.said(root, false)
    keepBase(root, spaceId, theirs)
    return protection.adopt(root, theirs, accountId)
  })
  if (protection.adoptPassword(hashedOf(remote.password), accountId)) await pushPassword(token, accountId)
  for (const { root } of owed) await pushWays(root)
  const { notesOnly } = await import('./notes-only')
  for (const { root } of pairs) unawaited(notesOnly(root))
}
