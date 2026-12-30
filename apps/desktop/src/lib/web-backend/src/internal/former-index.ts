import type { InternalEntry } from './difference'
import type { InternalBytes, InternalTrashed } from './folder'
import { type Change, readLog, summed, unlessRead } from './log'

interface Written {
  gen: number
  id?: string
  over?: number
  paths?: Record<string, InternalEntry>
  trash?: InternalTrashed[]
  end?: number
}
export interface Former {
  said: Pick<Change, 'gen' | 'id' | 'paths'> & { trash: InternalTrashed[] }
  sum: number
  alone: boolean
  taken: boolean
  slots: readonly (0 | 1)[]
}
function readSlot(bytes: Uint8Array | null): (Written & { sum: number }) | 'torn' | 'foreign' | null {
  if (!bytes) return null
  const text = new TextDecoder().decode(bytes)
  try {
    const said = JSON.parse(text) as (Written & { index?: unknown }) | null
    if (typeof said?.gen !== 'number' || said.index !== 1) return 'foreign'
    return (said.end ?? said.gen) === said.gen ? { ...said, sum: summed(0, text) } : 'torn'
  } catch {
    return 'torn'
  }
}
export async function formerIn(name: string, bytes: InternalBytes): Promise<Former | null> {
  const slots = (await Promise.all([bytes.slot(0), bytes.slot(1)])).map(readSlot)
  if (!slots.some(Boolean)) return null
  const log = readLog(await bytes.log())
  const [a, b] = slots.map((one) => (typeof one === 'string' ? null : one))
  const newer = a && (!b || a.gen >= b.gen) ? a : b
  unlessRead(name, slots.includes('foreign') ? 'foreign' : newer || log ? log : 'torn')
  if (!newer) return null
  const { gen, id, paths = {}, trash = [], over, sum } = newer
  const kept = typeof log === 'string' ? null : log
  return {
    said: { gen, id, paths, trash },
    sum,
    alone: !!kept && over === kept.sum,
    taken: !!kept && kept.changes[0]?.over === sum,
    slots: newer === a ? [1, 0] : [0, 1],
  }
}
