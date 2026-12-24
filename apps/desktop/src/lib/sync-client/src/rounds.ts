import { ApiError, fromServer } from '../../accounts/src/api'
import { Refused } from './transport'

function statusOf(error: unknown): number | null {
  return error instanceof Refused || error instanceof ApiError ? error.status : null
}
function outOfReach(error: unknown): boolean {
  const said = error instanceof Refused ? error.told : fromServer(error)
  const status = statusOf(error)
  return said && (status === 403 || status === 404)
}
export async function eachDue(
  due: Set<string>,
  alive: () => boolean,
  one: (id: string) => Promise<void>,
  gone: (id: string) => void = () => undefined,
): Promise<void> {
  let failed: { error: unknown } | null = null
  while (due.size && alive()) {
    const [id] = due
    if (id === undefined) break
    due.delete(id)
    try {
      await one(id)
    } catch (error) {
      if (statusOf(error) === 401) throw error
      if (outOfReach(error)) gone(id)
      else failed ??= { error }
    }
  }
  if (failed) throw failed.error
}
