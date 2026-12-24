import { isUntouchedWelcome, WELCOME_NAME } from '@orden/contracts'
import { kindOfName } from '@orden/sync-core'
import { isUntouchedAgents } from '../../agents-seed/src/api'
import type { Proof } from '../../platform/src/api'
import type { Core } from './core'
import { holdsDocument, unixLines } from './kinds'
import { isLocal } from './local'
import { folderOf, hiddenPath, joined, nameOf, type SpaceState } from './places'
import { readFine, readRefused, wroteNow } from './project'
import type { Looks } from './root-disk'
import type { EntryRow } from './store'

export const UNPROVEN = ''
export const holdsDocuments = (paths: readonly string[]): boolean =>
  paths.some((path) => !hiddenPath(path) && holdsDocument(kindOfName(path)))
export async function hashesOf(core: Core, text: string): Promise<string[]> {
  const plain = unixLines(text)
  const hashes = [await core.world.digest(text)]
  if (plain !== text) hashes.push(await core.world.digest(plain))
  return hashes
}
const ownWords = (text: string) => isUntouchedWelcome(WELCOME_NAME, text) || isUntouchedAgents('AGENTS.md', text)
export async function proofIn(
  core: Core,
  space: SpaceState,
  disk: Looks,
  hashes: ReadonlySet<string | null>,
): Promise<Proof> {
  if (isLocal(space.id)) return 'known'
  const files = (await disk.list())?.filter(
    (one) => (!one.dir || one.unlisted) && !hiddenPath(one.path) && !space.leavesOut(one.path),
  )
  if (!files?.length) return files ? 'bare' : 'unread'
  let proof: Proof = 'none'
  for (const { path, unlisted } of files) {
    const full = space.full(path)
    if (!unlisted && !holdsDocument(kindOfName(path))) {
      const hash = (await disk.sizeOf(full)) ? await disk.hashOf(full) : null
      if (hash && hashes.has(hash)) return 'known'
      continue
    }
    const seen = unlisted ? null : await disk.look(full)
    if (seen?.kind !== 'text') proof = 'unread'
    else if (seen.text.trim() && !ownWords(seen.text)) {
      if ((await hashesOf(core, seen.text)).some((hash) => hashes.has(hash))) return 'known'
    }
  }
  return proof
}
interface Standing {
  entry: EntryRow
  path: string
  text: string
  hash: string
  same: boolean
}
function lastPlace(space: SpaceState, entry: EntryRow): string {
  const folder = entry.parent === null ? undefined : space.entries.get(entry.parent)
  return joined(folder ? lastPlace(space, folder) : '', space.spelled(entry.name))
}
export async function standingIn(
  core: Core,
  space: SpaceState,
  disk: Looks,
  paths: readonly string[],
  missing: ReadonlySet<EntryRow>,
): Promise<Standing[]> {
  const away = [...space.entries.values()].filter(
    (entry) => holdsDocument(entry.kind) && (!entry.local_path || missing.has(entry)),
  )
  const live = away.filter((entry) => space.isLive(entry.id))
  const deleted = away.filter((entry) => !space.isLive(entry.id) && core.hasDoc(entry.id))
  const byPlace = new Map([...deleted, ...live].map((entry) => [space.key(lastPlace(space, entry)), entry]))
  const byHash = new Map(live.map((entry) => [entry.written_hash, entry]))
  const byName = (hash: string, name: string) =>
    deleted.find((one) => one.written_hash === hash && space.key(space.spelled(one.name)) === space.key(name))
  const standing: Standing[] = []
  for (const path of paths) {
    const entry = space.knownAt(path)
    if (hiddenPath(path) || !holdsDocument(entry?.kind ?? kindOfName(path))) continue
    const seen = await disk.look(space.full(path))
    if (seen.kind !== 'text') continue
    const text = unixLines(seen.text)
    const hash = await core.world.digest(text)
    const twin = entry || !text.trim() ? undefined : byHash.get(hash)
    const homeless = text.trim() && space.folderAt(folderOf(path)) === undefined
    const known = entry ?? twin ?? byPlace.get(space.key(path)) ?? (homeless ? byName(hash, nameOf(path)) : undefined)
    if (twin) byHash.delete(hash)
    if (known) standing.push({ entry: known, path, text, hash, same: known.written_hash === hash })
  }
  return standing
}
export async function arrived(core: Core, space: SpaceState, standing: readonly Standing[]): Promise<void> {
  const asked = standing.flatMap(({ entry, hash, same }) => (same ? [] : [{ id: entry.id, hash }]))
  const said = isLocal(space.id) || !asked.length ? new Set<string>() : ((await core.world.said?.(asked)) ?? null)
  for (const { entry, path, text, hash, same } of standing) {
    const older = same || said?.has(entry.id) === true
    const live = space.isLive(entry.id)
    if (!live && !older) continue
    space.put(entry, { local_path: path, written_hash: same ? hash : UNPROVEN })
    if (same) continue
    const doc = live ? await core.doc(entry.id) : null
    const against = core.held.get(entry.id)?.against
    const shown = against?.t === 'file' && against.local === text
    if (!said || (live && !doc) || (against && !shown)) continue
    if (doc && doc.text() !== text && !against && !older) {
      core.hold(doc, { t: 'file', base: doc.text(), local: text }, null)
    }
    wroteNow(core, space, entry, text, hash)
  }
}
export async function judgedAnew(core: Core, space: SpaceState, entries: readonly EntryRow[]): Promise<void> {
  const standing: Standing[] = []
  for (const entry of entries) {
    const seen = await space.disk.look(space.full(entry.local_path))
    if (seen.kind === 'unread') readRefused(core, entry)
    else readFine(core, entry.id)
    if (seen.kind !== 'text') continue
    const text = unixLines(seen.text)
    standing.push({ entry, path: entry.local_path, text, hash: await core.world.digest(text), same: false })
  }
  await arrived(core, space, standing)
}
