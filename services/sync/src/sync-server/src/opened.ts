import { isObject } from './body'

export const OPEN_HEADER = 'x-orden-open'
export const WRITTEN_HEADER = 'x-orden-written'
export const ITEM_HEADER = 'x-orden-item'
export const PUSHER_HEADER = 'x-orden-pusher'
interface OpenAnswer {
  open: boolean
}
export function openAnswer(open: boolean): Response {
  return Response.json({ open } satisfies OpenAnswer)
}
export async function openIn(answer: Response | null): Promise<boolean | null> {
  if (!answer?.ok) return null
  const body: unknown = await answer.json().catch(() => null)
  return isObject(body) && typeof body.open === 'boolean' ? body.open : null
}
