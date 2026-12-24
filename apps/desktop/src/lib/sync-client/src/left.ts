import { type HoldCheck, spend } from '@orden/sync-core'
import { leftByAnother } from '../../left-spaces/src/api'
import { amend, asRecord, log, samePath, windows, without } from '../../platform/src/api'
import { MIRRORS_KEY } from '../../sync-mirror/src/api'
import { prompt } from '../../ui-kit/src/api'
import { workspace } from './ports'
import type { Core } from './core'
import type { Engine } from './engine'
import { holdsDocument, unixLines } from './kinds'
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
async function filesIn(engine: Engine, space: SpaceState): Promise<string[] | null> {
  const listed = await space.disk.list()
  return (
    listed
      ?.filter(({ dir }) => !dir)
      .map(({ path }) => space.full(path))
      .filter((path) => kept(engine, path, false)) ?? null
  )
}
export async function accountHolds(engine: Engine, path: string, how: HoldCheck = {}): Promise<boolean> {
  const { core } = engine
  const entry = engine.entryAt(path)
  const disk = engine.placed(path)?.space.disk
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
async function sentWhole(engine: Engine, space: SpaceState): Promise<boolean> {
  const files = await filesIn(engine, space)
  if (!files) return false
  let whole = true
  for (let from = 0; from < files.length; from += READ_AT_ONCE) {
    const some = files.slice(from, from + READ_AT_ONCE)
    const held = await Promise.all(some.map((path) => accountHolds(engine, path)))
    for (const path of some.filter((_, at) => !held[at])) {
      whole = false
      await engine.foreign(path)
    }
  }
  return whole
}
export async function hearUnheard(engine: Engine): Promise<void> {
  for (const space of engine.core.spaces.values()) {
    if (!engine.core.firsts.has(space.id)) continue
    for (const path of (await filesIn(engine, space)) ?? []) if (!engine.entryAt(path)) await engine.foreign(path)
  }
}
export async function unsentRoots(
  engine: Engine,
  roots: readonly string[],
  done: (id: string) => Promise<boolean>,
): Promise<string[]> {
  const unsent: string[] = []
  for (const root of roots) {
    const space = [...engine.core.spaces.values()].find((one) => samePath(one.row.root, root))
    const sent = space && (await done(space.id)) && !owes(engine, space) && (await sentWhole(engine, space))
    if (!sent) unsent.push(root)
  }
  return unsent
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
  const answer = await prompt.choose({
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
export type Sent = ReadonlyMap<string, string>
export async function sentRoots(roots: readonly string[], unsent: () => Promise<readonly string[]>): Promise<Sent> {
  const looks = new Map<string, string>()
  for (const root of roots) looks.set(root, await workspace().lookSpace(root))
  for (const root of await unsent()) looks.delete(root)
  return looks
}
export async function dropLeft(sent: Sent): Promise<void> {
  for (const [root, look] of sent) {
    try {
      if (!(await workspace().dropSpace(root, look))) continue
      amend(MIRRORS_KEY, (was) => {
        const saved = asRecord(was())
        return { ...saved, mirrors: without(asRecord(saved.mirrors), root) }
      })
    } catch (error) {
      log('warn', `sync: a space signed out of stays in this browser - ${String(error)}`)
    }
  }
  windows.say('spaces-again')
}
