import { agreed, bothRewrote, mergedOn } from '@orden/sync-core'
import { unixLines } from '../../documents/src/api'
import type { Absent } from '../../platform/src/api'
import type { Draft } from './session'

export interface Asks {
  readonly shown: boolean
  read(path: string): Promise<string | null>
  versionKept(path: string, text: string): Promise<boolean>
  spaceOf(path: string): string | null
  gone(path: string): Promise<Absent | null>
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
  const own = ownTexts(draft)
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
  if (read === null) {
    const neverMade = asks.shown && !draft.next?.length
    const apart = draft.base === undefined ? !neverMade : await asks.gone(draft.path)
    return apart ? asDraft() : onFile(true, draft.base ?? null)
  }
  const disk = unixLines(read)
  if (disk === words) return onFile(false, disk)
  if (own.includes(disk)) {
    await asks.versionKept(draft.path, read)
    return onFile(true, disk)
  }
  const base = startOf(draft, own, disk)
  const merged = base === null ? null : await bothIn(draft.kind, base, words, disk)
  if (merged !== null) return onFile(merged !== disk, disk, merged)
  if (!asks.shown) return (await asks.versionKept(draft.path, words)) ? onFile(false, disk, disk) : asDraft()
  if (base !== null && draft.kind !== 'note') return asDraft()
  const kept = await asks.versionKept(draft.path, read)
  if (base === null) return onFile(true, null)
  return onFile(true, disk, kept ? words : mergedOn(base, words, disk))
}
async function bothIn(kind: Draft['kind'], base: string, words: string, disk: string): Promise<string | null> {
  if (kind === 'note') return mergedOver(base, words, disk)
  return (await import('@orden/markdown/canvas-merge')).mergeCanvasFiles(base, words, disk, mergedOn)
}
const ownTexts = ({ base, next }: Draft): string[] => [...(next ?? []), base ?? []].flat().map(unixLines)
function startOf(draft: Draft, own: readonly string[], disk: string): string | null {
  const first = unixLines(draft.base ?? '')
  if (!own.length) return null
  return draft.kind === 'note' ? agreed(disk, first, ...(draft.next ?? []).map(unixLines)) : first
}
export function mergedOver(base: string, words: string, holds: string): string | null {
  const emptied = holds.trim() === '' && base.trim() !== '' && base !== words
  return emptied || bothRewrote(base, words, holds) ? null : mergedOn(base, words, holds)
}
export function wordsOnto(draft: Draft, kind: Draft['kind'], holds: string): string | null {
  if (draft.kind !== kind) return null
  const words = unixLines(draft.doc)
  const own = ownTexts(draft)
  if (own.includes(holds)) return words
  const from = kind === 'note' ? startOf(draft, own, holds) : null
  return from === null ? null : mergedOver(from, words, holds)
}
