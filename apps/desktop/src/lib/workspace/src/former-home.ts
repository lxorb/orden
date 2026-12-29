import { isRecord } from '../../platform/src/api'
import type { RootMoved } from './roots-moved'

export const HOME_CARRIED = 'orden:home-carried'
export interface Former {
  homes: RootMoved[]
  waiting: boolean
  dumped: boolean
  after: string | null
  carried?: boolean
}
export function formerSaid(): Former | null {
  const said = (globalThis as { __ORDEN_FORMER__?: unknown }).__ORDEN_FORMER__
  if (!isRecord(said) || !Array.isArray(said.homes)) return null
  return said as unknown as Former
}
export async function finishFormerHome(former: Former | null = formerSaid()): Promise<boolean> {
  if (former === null) return false
  const { invoke, storedKeys, storedText } = await import('../../platform/src/api')
  if (former.waiting) {
    const keys = storedKeys().filter((key) => key !== HOME_CARRIED)
    const kept = await invoke('keep_after_move', {
      text: JSON.stringify(Object.fromEntries(keys.map((key) => [key, storedText(key)]))),
    }).then(
      () => true,
      () => false,
    )
    if (!kept || former.dumped) return false
    await invoke('restart')
    return true
  }
  if (former.after !== null) await invoke('drop_after_move').catch(() => undefined)
  if (!former.carried) return false
  const { moveEnds } = await import('./moves')
  for (const one of former.homes) {
    await moveEnds([{ ...one, kind: 'space' }])
  }
  return false
}
