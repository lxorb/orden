import type { Answer, Core } from './core'
import type { Doc } from './docs'
import { inline } from './classify'
import { fileOfUpdates, judge } from './kinds'
import type { SpaceState } from './places'
import { type Conflict, type KeepRecord, keepRecord } from './records'
import type { Times } from '@orden/sync-core'
import type { Kept } from './world'

export async function rejoin(
  core: Core,
  space: SpaceState,
  doc: Doc,
  update: Uint8Array,
  seq: number,
  at: number,
  by: string | null,
): Promise<'held' | 'joined'> {
  const read = () => {
    const remote = fileOfUpdates(doc.shape, doc.row().confirmed, update)
    const base = doc.sharedWith(update)
    const merged = base === doc.confirmedText() ? { merged: fileOfUpdates(doc.shape, doc.whole(), update) } : {}
    return { shape: doc.shape, base, local: doc.text(), remote, times: { local: doc.pendingAt, remote: at }, ...merged }
  }
  const { epoch } = doc
  const asked = read()
  let judged = await (core.world.classify ?? inline)(asked)
  if (core.isHeld(doc.id) || !core.current(doc) || doc.epoch !== epoch) return 'held'
  const now = read()
  if (JSON.stringify(now) !== JSON.stringify(asked)) {
    judged = judge(now.shape, now.base, now.local, now.remote, now.times, now.merged)
  }
  const { base, local, remote, times } = now
  const took = () => {
    doc.took(update, seq)
    return doc.text()
  }
  if (!merges(core, space, doc, { base, local, remote, times }, { t: 'moved', update, seq, at }, by, judged, took)) {
    return 'held'
  }
  doc.joined(base)
  return 'joined'
}
export function merges(
  core: Core,
  space: SpaceState,
  doc: Doc,
  sides: { base: string; local: string; remote: string; times: Times },
  asks: Conflict,
  by: string | null = null,
  judged = judge(doc.shape, sides.base, sides.local, sides.remote, sides.times),
  first?: () => string,
): boolean {
  core.met(doc.shape, { id: doc.id, ...sides }, judged)
  if (judged.resolution === null) {
    core.hold(doc, asks, by)
    return false
  }
  doc.becomes(first?.() ?? sides.remote, judged.resolution)
  keepLosers(core, space, doc.id, judged.lost, sides.local, sides.remote)
  return true
}
export function typedSince(
  core: Core,
  space: SpaceState,
  doc: Doc,
  { chosen }: Answer,
  base: string,
  words: string,
): void {
  const now = doc.text()
  const times = { local: 0, remote: 1 }
  const typed = judge(doc.shape, base, words, chosen, times)
  const met = judge(doc.shape, chosen, typed.resolution ?? chosen, now, times)
  const local = [typed, met].some((one) => one.resolution === null || one.lost.local)
  doc.becomes(now, met.resolution ?? now)
  keepLosers(core, space, doc.id, { local, remote: false }, words, now)
}
export function keepLosers(
  core: Core,
  space: SpaceState,
  id: string,
  lost: { local: boolean; remote: boolean },
  local: string,
  remote: string,
): void {
  const texts = [...(lost.local ? [local] : []), ...(lost.remote ? [remote] : [])]
  for (const text of texts) core.queue(space, keepRecord({ id, text, device: core.device }, space.paths().get(id)))
}
export async function loserKeptHere(space: SpaceState, { keep, at }: KeepRecord): Promise<Kept | null> {
  const path = space.paths().get(keep.id) ?? at
  return path === undefined ? null : await space.disk.keep(space.full(path), keep.text)
}
