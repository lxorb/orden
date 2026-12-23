import { fold } from '@orden/rooms/fold'
import { bothRewrote, mergedOn } from '@orden/sync-core'
import { unixLines } from '../../documents/src/api'
import type { Draft } from './session'

export interface Asks {
  read(path: string): Promise<string | null>
  keepVersion(path: string, text: string): Promise<boolean>
  spaceOf(path: string): string | null
  gone(path: string): Promise<boolean>
}
export interface Back {
  path: string | null
  text: string
  dirty: boolean
  onDisk: string | null
  home: string | null
}
export async function cameBack(draft: Draft & { path: string }, asks: Asks): Promise<Back> {
  const words = unixLines(draft.doc)
  const base = draft.base === undefined ? null : unixLines(draft.base)
  const onFile = (dirty: boolean, onDisk: string | null, text = words): Back => ({
    path: draft.path,
    text,
    dirty,
    onDisk,
    home: null,
  })
  const asDraft = (): Back => ({
    path: null,
    text: words,
    dirty: true,
    onDisk: null,
    home: asks.spaceOf(draft.path),
  })
  const read = await asks.read(draft.path)
  if (read === null) return base !== null && (await asks.gone(draft.path)) ? asDraft() : onFile(true, base)
  const disk = unixLines(read)
  if (disk === words) return onFile(false, disk)
  if (base === null || disk === base) {
    await asks.keepVersion(draft.path, read)
    return onFile(true, base)
  }
  if (draft.kind !== 'note') return asDraft()
  const merged = mergedOver(base, words, disk)
  if (merged === null && (await asks.keepVersion(draft.path, read))) return onFile(true, disk)
  return onFile(merged !== disk, disk, merged ?? mergedOn(base, words, disk))
}
const AROUND = 40
export function mergedOver(base: string, words: string, disk: string): string | null {
  const typed = fold(base, words)
  if (typed?.insert) {
    const left = base.slice(Math.max(0, typed.from - AROUND), typed.from)
    const right = base.slice(typed.to, typed.to + AROUND)
    if (
      disk.includes(left + typed.insert + right) ||
      (left.length === AROUND && disk.includes(left + typed.insert)) ||
      (right.length === AROUND && disk.includes(typed.insert + right))
    )
      return disk
  }
  return bothRewrote(base, words, disk) ? null : mergedOn(base, words, disk)
}
export function wordsOnto(draft: Draft, kind: Draft['kind'], holds: string): string | null {
  if (draft.base === undefined || draft.kind !== 'note' || kind !== 'note') return null
  return mergedOver(unixLines(draft.base), unixLines(draft.doc), holds)
}
