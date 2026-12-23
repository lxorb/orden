import { log } from '../../platform/src/api'
import type { Core } from './core'
import { UNPROVEN } from './arrived'
import { holdsDocument, unixLines } from './kinds'
import { carry, type SpaceState } from './places'
import { wroteNow } from './project'
import type { Doing } from './records'
import type { EntryRow } from './store'

const told = new WeakSet<Doing>()
export async function endedDoings(core: Core, space: SpaceState): Promise<void> {
  for (const [id, one] of space.leftOver()) {
    if (!(await space.disk.here())) return
    const entry = space.entries.get(id)
    try {
      if (one.t === 'make') await unmade(space, one.to)
      else if (entry) await ended(core, space, entry, one)
    } catch (error) {
      if (!told.has(one)) log('error', `sync: a change cut short was not judged - ${String(error)}`)
      told.add(one)
      continue
    }
    if (await space.disk.here()) space.doing.delete(id)
  }
  space.changed()
}
async function unmade(space: SpaceState, path: string): Promise<void> {
  const there = space.at(path) ? null : await space.disk.holds(space.full(path))
  if (there?.length === 0) await space.disk.rmdir(space.full(path)).catch(() => undefined)
}
async function ended(
  core: Core,
  space: SpaceState,
  entry: EntryRow,
  one: Exclude<Doing, { t: 'make' }>,
): Promise<void> {
  const full = (path: string) => space.full(path)
  if (one.t === 'move') {
    if (entry.local_path !== one.from || space.at(one.to) || (await space.disk.exists(full(one.from)))) return
    if (await space.disk.exists(full(one.to))) carry(space, entry, one.to, new Set())
    return
  }
  if (one.t === 'remove') {
    if (await space.disk.exists(full(one.from))) {
      if (!entry.local_path && !space.at(one.from)) space.put(entry, { local_path: one.from })
      return
    }
    if (entry.local_path !== one.from) return
    for (const gone of [entry, ...(entry.kind === 'folder' ? space.inside(one.from) : [])])
      space.put(gone, { local_path: '' })
    return
  }
  if (entry.local_path === one.to) {
    const there = (await space.disk.exists(full(one.to))) || (await space.disk.evicted(full(one.to)))
    if (!there) space.put(entry, { local_path: '' })
  }
  if (entry.local_path || space.at(one.to)) return
  if (!holdsDocument(entry.kind)) {
    const bytes = await space.disk.readBytes(full(one.to))
    if (!bytes) return
    space.put(entry, { local_path: one.to, file_key: one.hash, written_hash: one.hash, size: bytes.byteLength })
    if ((await core.world.blobs?.hash(bytes)) !== one.hash) core.touched.add(entry.id)
    return
  }
  const seen = await space.disk.look(full(one.to))
  if (seen.kind !== 'text') return
  const file = unixLines(seen.text)
  if ((await core.world.digest(file)) === one.hash) {
    wroteNow(core, space, entry, file, one.hash, one.to)
    return
  }
  const words = unixLines((await core.doc(entry.id))?.text() ?? '')
  const ours = (await core.world.digest(words)) === one.hash
  if (ours) wroteNow(core, space, entry, words, one.hash, one.to)
  else space.put(entry, { local_path: one.to, written_hash: UNPROVEN })
  core.unfolded.add(entry.id)
}
