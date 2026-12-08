import { forget, isRecord, keepJson, stored } from '../../platform/src/api'
import { type Ink, inkIn } from './ink'

export type Told = Record<string, Ink | 'own' | undefined>
const KEY = 'orden:inks'
const MOST = 600
const asked = new Set<string>()
export async function measure(src: string, id: string, seen: Told, keeps: boolean): Promise<void> {
  if (asked.has(id)) return
  asked.add(id)
  const ink = await inkIn(src)
  if (ink === undefined) return
  seen[id] = ink ?? 'own'
  if (!keeps) return
  const kept = stored(KEY)
  const all = { ...(isRecord(kept) ? kept : {}), [id]: ink ?? 'own' }
  keepJson(KEY, Object.fromEntries(Object.entries(all).slice(-MOST)))
}
export function forgetInks(): void {
  forget(KEY)
}
