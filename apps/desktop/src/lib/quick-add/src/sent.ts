import { windows } from '../../platform/src/api'
import type { Entry } from './entry'

export interface Sent {
  readonly entry: Entry
  readonly open: boolean
}
const unsettled = new Map<string, string>()
export async function sent(entry: Entry, open: boolean): Promise<boolean> {
  const same = JSON.stringify([entry, open])
  const id = unsettled.get(same) ?? crypto.randomUUID()
  unsettled.set(same, id)
  const added = await windows.ask('quick-add', { entry, open } satisfies Sent, id)
  if (added) unsettled.delete(same)
  return added
}
