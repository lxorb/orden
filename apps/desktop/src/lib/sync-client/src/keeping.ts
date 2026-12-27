import type { Read } from '@orden/contracts'
import type { Core } from './core'
import { holdsDocument, unixLines } from './kinds'
import type { SpaceState } from './places'
import type { EntryRow } from './store'

const FEW: ReadonlySet<string> = new Set(['note', 'canvas', 'pages'])
function alwaysKept(space: SpaceState, entry: EntryRow): boolean {
  if (!FEW.has(entry.kind)) return true
  const path = space.paths().get(entry.id) ?? entry.local_path
  return path.split('/').some((part) => part.startsWith('.'))
}
export function keptHere(core: Core, space: SpaceState, entry: EntryRow): boolean {
  if (!space.keepsFew || entry.local_path) return true
  if (core.hasDoc(entry.id) || core.asked.has(entry.id) || alwaysKept(space, entry)) return true
  return space.outbox.some(({ record }) => record.t === 'merge' && record.merge.into === entry.id)
}
export const listedOnly = (core: Core, space: SpaceState, entry: EntryRow): boolean =>
  space.keepsFew && holdsDocument(entry.kind) && !entry.written_hash && !core.hasDoc(entry.id)
export function away(space: SpaceState, entry: EntryRow): boolean {
  if (!space.keepsFew || !holdsDocument(entry.kind) || entry.seq === null) return false
  return !entry.local_path && space.isLive(entry.id)
}
export function awayUnder(space: SpaceState, path: string): EntryRow[] {
  if (!space.keepsFew) return []
  const key = space.key(path)
  const inside = space.key(`${path}/`)
  const out: EntryRow[] = []
  for (const [id, at] of space.paths()) {
    const entry = space.entries.get(id)
    if (!entry || !away(space, entry)) continue
    const one = space.key(at)
    if (one === key || one.startsWith(inside)) out.push(entry)
  }
  return out
}
export function used(core: Core, space: SpaceState, id: string, size?: number): void {
  if (!space.keepsFew) return
  const was = space.keeping.used.get(id)
  space.keeping.used.set(id, { at: core.world.now(), size: size ?? was?.size ?? 0 })
}
function mayLetGo(core: Core, space: SpaceState, entry: EntryRow): boolean {
  const binned = core.binned.get(entry.id)
  if (binned) return !binned.pending
  if (!FEW.has(entry.kind) || entry.seq === null || !entry.local_path) return false
  if (!core.hasDoc(entry.id) || alwaysKept(space, entry)) return false
  const { id } = entry
  if (core.pinned.has(id) || core.hasPending(id) || core.isHeld(id)) return false
  if (core.carried.has(id) || core.inHand.has(id) || core.asked.has(id)) return false
  return !space.ops(id).length
}
export interface LettingGo {
  drop(path: string, was: Read): Promise<unknown>
  leaving?(one: Leaving): Promise<void>
  turn?(path: string, run: (turn: Writes) => Promise<boolean>): Promise<boolean>
}
interface Writes {
  write<T>(work: () => Promise<T>): Promise<T>
}
const atOnce: Writes = { write: (work) => work() }
export interface Leaving {
  id: string
  space: string
  path: string
  text: string
  docSeq: number
  at: number
}
export async function trim(core: Core, budget: number, how: LettingGo): Promise<number> {
  const kept: { space: SpaceState; entry: EntryRow; at: number; size: number }[] = []
  let total = 0
  for (const space of core.spaces.values()) {
    if (!space.keepsFew) continue
    await finishGoing(core, space, how)
    for (const entry of space.entries.values()) {
      const here = core.hasDoc(entry.id) && entry.local_path
      if (!FEW.has(entry.kind) || !(here || core.binned.has(entry.id))) continue
      const used = space.keeping.used.get(entry.id)
      const size = used?.size ?? entry.size ?? 0
      total += size
      if (mayLetGo(core, space, entry)) kept.push({ space, entry, at: used?.at ?? 0, size })
    }
  }
  if (total <= budget) return 0
  let went = 0
  kept.sort((a, b) => a.at - b.at)
  for (const one of kept) {
    if (total <= budget) break
    if (!mayLetGo(core, one.space, one.entry)) continue
    if (!(await letGo(core, one.space, one.entry, how))) continue
    total -= one.size
    went += 1
  }
  return went
}
async function letGo(core: Core, space: SpaceState, entry: EntryRow, how: LettingGo): Promise<boolean> {
  if (core.binned.has(entry.id)) {
    core.forget(entry.id)
    space.keeping.used.delete(entry.id)
    await core.commit()
    return true
  }
  const full = space.full(entry.local_path)
  const run = (turn: Writes) => lettingGo(core, space, entry, how, full, turn)
  return how.turn ? await how.turn(full, run) : await run(atOnce)
}
async function lettingGo(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  how: LettingGo,
  full: string,
  turn: Writes,
): Promise<boolean> {
  if (!mayLetGo(core, space, entry)) return false
  if (space.full(entry.local_path) !== full) return false
  const seen = await space.disk.look(full)
  if (seen.kind === 'unread') return false
  const text = seen.kind === 'text' ? seen.text : null
  if (text !== null && (await core.world.digest(unixLines(text))) !== entry.written_hash) return false
  if (how.leaving) {
    const docSeq = core.numbers.get(entry.id)?.pulled ?? 0
    if (text !== null) {
      await how.leaving({
        id: entry.id,
        space: space.id,
        path: entry.local_path,
        text,
        docSeq,
        at: entry.mtime ?? 0,
      })
    }
  }
  if (!mayLetGo(core, space, entry)) return false
  return turn.write(async () => {
    const numbers = core.numbers.get(entry.id)
    core.forget(entry.id)
    core.wanted(space.id).set(entry.id, { docSeq: numbers?.pulled ?? 0, epoch: core.epochs.get(entry.id) ?? 1 })
    if (text !== null) space.keeping.going.set(entry.local_path, entry.written_hash ?? '')
    space.keeping.used.delete(entry.id)
    space.put(entry, { local_path: '', written_hash: null })
    await core.commit()
    await finishGoing(core, space, how)
    return true
  })
}
export async function stillGoing(core: Core, space: SpaceState, path: string, text: string): Promise<boolean> {
  const hash = space.keeping.going.get(path)
  return !!hash && (await core.world.digest(unixLines(text))) === hash
}
async function finishGoing(core: Core, space: SpaceState, how: LettingGo) {
  for (const path of [...space.keeping.going.keys()]) {
    const seen = await space.disk.look(space.full(path))
    if (seen.kind === 'unread') continue
    if (seen.kind === 'text' && (await stillGoing(core, space, path, seen.text))) await how.drop(space.full(path), seen)
    space.keeping.going.delete(path)
  }
  await core.commit()
}
