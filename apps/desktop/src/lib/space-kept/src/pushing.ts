import { syncStore } from '@orden/contracts'
import { account, api, type By, fromServer } from '../../accounts/src/api'
import { isRecord, without } from '../../platform/src/api'

export type Said = Readonly<Record<string, unknown>>
export type { By }
export type Calls = typeof api
export function reached(root: string, readers: boolean) {
  const { signIn } = account
  const spaceId = syncStore()?.remoteIdFor(root) ?? null
  const role = spaceId ? account.spaces.find((one) => one.id === spaceId)?.role : undefined
  return !signIn || !spaceId || (role === 'read' && !readers) ? null : { calls: api, signIn, spaceId }
}
export const answered = (asked: Promise<Said>): Promise<{ said: Said; landed: boolean } | null> =>
  asked.then(
    (said) => ({ said, landed: true }),
    (error: unknown) =>
      fromServer(error) && error.status === 409 && isRecord(error.body)
        ? { said: without(error.body, 'error'), landed: false }
        : null,
  )
export const refreshed = () => account.loadSpaces().catch(() => undefined)
