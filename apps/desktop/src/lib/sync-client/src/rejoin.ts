import type { Answer, Core } from './core'
import { type Doc, MINE } from './docs'
import { inline } from './classify'
import { fileOf, fileOfUpdates, judge, turn } from './kinds'
import type { SpaceState } from './places'
import { type KeepRecord, keepRecord } from './records'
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
    const base = doc.baseAgainst(remote)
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
  const { shape, base, local, remote, times } = now
  core.met(shape, { id: doc.id, base, local, remote, times }, judged)
  if (judged.resolution === null) {
    core.hold(doc, { t: 'moved', update, seq, at }, by)
    return 'held'
  }
  doc.took(update, seq)
  const resolution = judged.resolution
  doc.write((live) => turn(shape, live, fileOf(shape, live), resolution, MINE))
  doc.joined(base)
  doc.flush()
  keepLosers(core, space, doc.id, judged.lost, local, remote)
  return 'joined'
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
  doc.write((live) => turn(doc.shape, live, now, met.resolution ?? now, MINE))
  doc.flush()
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
