import type { Read, SpaceLook } from '@orden/contracts'
import { holderOf } from '@orden/markdown/links'
import { type HoldCheck, isPad, kindOfName, spend } from '@orden/sync-core'
import { leftByAnother } from '../../left-spaces/src/api'
import { log, PAD_NOTE, pads, removeTaking, samePath, windows, without } from '../../platform/src/api'
import { leftRecord } from '../../sync-left/src/api'
import { prompt } from '../../ui-kit/src/api'
import { invoke, workspace } from './ports'
import type { Core } from './core'
import type { Engine } from './engine'
import { holdsDocument, unixLines } from './kinds'
import { paperTaken } from './papers-carrying'
import type { SpaceState } from './places'
import { kept } from './watching'

const READ_AT_ONCE = 16
export function ownRoots(accountId: string | null): string[] {
  return workspace()
    .spaces.map((space) => space.root)
    .filter((root) => !leftByAnother(root, accountId))
}
function owes(engine: Engine, space: SpaceState): boolean {
  if (engine.waiting(space.id) || space.outbox.length) return true
  return [...engine.core.touched].some((id) => space.entries.has(id))
}
export function unsentSomewhere(engine: Engine): boolean {
  return [...engine.core.spaces.values()].some((space) => owes(engine, space))
}
export async function accountHolds(engine: Engine, path: string, how: HoldCheck = {}): Promise<boolean> {
  const { core } = engine
  const disk = engine.placed(path)?.space.disk
  const holder = holderOf(path)
  if (holder !== null) {
    const id = engine.entryAt(holder)?.id
    const paper = id && (await disk?.readBytes(path))
    return !!paper && spend(how, paper.byteLength) && (await paperTaken(id, paper))
  }
  const entry = engine.entryAt(path)
  if (!disk || entry?.seq == null || entry.deleted || !entry.written_hash || core.isHeld(entry.id)) return false
  if (holdsDocument(entry.kind)) {
    if (core.hasPending(entry.id)) return false
    const seen = await disk.look(path)
    if (seen.kind !== 'text' || !spend(how, seen.text.length)) return false
    return (await core.world.digest(unixLines(seen.text))) === entry.written_hash
  }
  if (core.touched.has(entry.id) || entry.file_key !== entry.written_hash) return false
  const { blobs } = core.world
  if (!blobs || (how.budget && (entry.size ?? Infinity) > how.budget.left)) return false
  const bytes = await disk.readBytes(path)
  if (!bytes || !spend(how, bytes.byteLength)) return false
  return (await blobs.hash(bytes)) === entry.written_hash
}
async function accountTook({ core }: Engine, space: SpaceState, path: string): Promise<boolean> {
  const document = holdsDocument(kindOfName(path))
  const seen = document ? await space.disk.look(path) : null
  const bytes = document ? null : await space.disk.readBytes(path)
  const words = seen?.kind === 'text' ? await core.world.digest(unixLines(seen.text)) : null
  const hash = bytes ? await core.world.blobs?.hash(bytes) : words
  if (!hash) return false
  return [...space.entries.values()].some((one) => {
    if (one.seq === null || one.written_hash !== hash) return false
    return document ? core.binned.get(one.id)?.pending === false : one.file_key === hash
  })
}
const holdsNothing = (path: string): boolean => path.endsWith('/.keep')
async function sentWhole(engine: Engine, look: SpaceLook): Promise<boolean> {
  const files = look.map(([path]) => path).filter((path) => !holdsNothing(path))
  let whole = true
  for (let from = 0; from < files.length; from += READ_AT_ONCE) {
    const some = files.slice(from, from + READ_AT_ONCE)
    const held = await Promise.all(some.map((path) => accountHolds(engine, path)))
    for (const path of some.filter((_, at) => !held[at])) {
      whole = false
      if (kept(engine, path, false)) await engine.foreign(path)
    }
  }
  return whole
}
export async function hearUnheard(engine: Engine): Promise<void> {
  for (const space of engine.core.spaces.values()) {
    if (!engine.core.firsts.has(space.id)) continue
    if (space.rootId === null && !(await engine.rooted(space))) continue
    for (const { path, dir } of (await space.disk.list()) ?? []) {
      const full = space.full(path)
      if (!dir && kept(engine, full, false) && !space.heldAt(path)) await engine.foreign(full)
    }
  }
}
export interface SentPad {
  file: string
  root: string
  look: Read
}
export async function sentPad(engine: Engine): Promise<SentPad | 'none' | null> {
  const space = [...engine.core.spaces.values()].find((one) => isPad(one.id))
  if (!space) return 'none'
  const { root } = space.row
  const file = space.full(PAD_NOTE)
  const look = await space.disk.look(file)
  if (look.kind !== 'text' || owes(engine, space) || unsentIn(engine.core, space)) return null
  return (await accountHolds(engine, file)) ? { file, root, look } : null
}
export async function dropPad(accountId: string, { file, root, look }: SentPad): Promise<void> {
  pads().change((all) => without(all, accountId))
  await removeTaking(file, look)
  await invoke('remove_empty_folder', { path: root })
}
export type Sent = ReadonlyMap<string, SpaceLook>
export async function sentRoots(
  engine: Engine,
  roots: readonly string[],
  done: (id: string) => Promise<boolean>,
): Promise<Sent> {
  const sent = new Map<string, SpaceLook>()
  for (const root of roots) {
    const look = await workspace()
      .lookSpace(root)
      .catch(() => null)
    const space = [...engine.core.spaces.values()].find((one) => samePath(one.row.root, root))
    if (!look || !space || !(await done(space.id)) || owes(engine, space)) continue
    const known = look.filter(([path]) => engine.placed(path))
    if (!(await sentWhole(engine, known))) continue
    for (const row of look.filter(([path]) => !engine.placed(path))) {
      if (holdsNothing(row[0]) || (await accountTook(engine, space, row[0]))) known.push(row)
    }
    sent.set(root, known)
  }
  return sent
}
export function unsentIn(core: Core, space: SpaceState): boolean {
  if (space.outbox.length) return true
  core.flush()
  for (const entry of space.entries.values()) {
    if (core.hasPending(entry.id) || core.isHeld(entry.id) || core.touched.has(entry.id)) return true
  }
  return false
}
export async function leaveUnsent(): Promise<boolean> {
  const answer = await prompt.choose('names', {
    title: 'Some changes have not reached your account yet',
    detail:
      'They stay in this browser, out of sight of anyone else who signs in here, and go up when you sign in again.',
    options: [
      { id: 'stay', label: 'Cancel' },
      { id: 'leave', label: 'Sign out', danger: true },
    ],
  })
  return answer === 'leave'
}
export async function dropLeft(accountId: string, sent: Sent): Promise<() => Promise<void>> {
  const dropped: (() => Promise<void>)[] = []
  const { leaveRecord, spacesLeft } = await leftRecord()
  for (const [root, look] of sent) {
    const { [root]: was } = spacesLeft(accountId)
    leaveRecord(accountId, (held) => without(held, root))
    const gone = await workspace()
      .dropSpace(root, look)
      .catch((error: unknown) => {
        log('warn', `sync: a space signed out of stays in this browser - ${String(error)}`)
        return null
      })
    if (gone) dropped.push(gone)
    else if (was) leaveRecord(accountId, (held) => ({ ...held, [root]: was }))
  }
  return async () => {
    await Promise.allSettled(dropped.map((gone) => gone()))
    windows.say('spaces-again')
  }
}
