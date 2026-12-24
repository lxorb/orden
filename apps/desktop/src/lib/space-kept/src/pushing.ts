import { syncStore } from '@orden/contracts'
import { account, api, fromServer } from '../../accounts/src/api'
import { isRecord, without, quietly } from '../../platform/src/api'

export type Said = Readonly<Record<string, unknown>>
export function reached(root: string, readers: boolean) {
  const { signIn } = account
  const spaceId = syncStore()?.remoteIdFor(root) ?? null
  const role = spaceId ? account.spaces.find((one) => one.id === spaceId)?.role : undefined
  return !signIn || !spaceId || (role === 'read' && !readers) ? null : { signIn, spaceId }
}
type Way = NonNullable<ReturnType<typeof reached>>
const TURNED_DOWN: readonly number[] = [400, 413]
export const answered = (way: Way, body: Said): Promise<{ said: Said; landed: boolean } | 'refused' | null> =>
  api.saveSpacePart(way.signIn, way.spaceId, Object.keys(body)[0] ?? '', body).then(
    (said) => ({ said, landed: true }),
    (error: unknown) =>
      fromServer(error) && error.status === 409 && isRecord(error.body)
        ? { said: without(error.body, 'error'), landed: false }
        : fromServer(error) && TURNED_DOWN.includes(error.status)
          ? 'refused'
          : null,
  )
export const refreshed = () => account.loadSpaces().catch(quietly)
