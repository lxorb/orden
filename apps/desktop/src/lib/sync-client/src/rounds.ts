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
  one: (id: string) => Promise<boolean>,
  gone: (id: string) => void = () => undefined,
): Promise<void> {
  let failed: { error: unknown } | null = null
  for (const id of [...due]) {
    if (!alive()) break
    due.delete(id)
    let done = false
    try {
      done = await one(id)
    } catch (error) {
      if (statusOf(error) === 401) throw error
      done = outOfReach(error)
      if (done) gone(id)
      else failed ??= { error }
    } finally {
      if (!done) due.add(id)
    }
  }
  if (failed) throw failed.error
}
