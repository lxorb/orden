import { askSheet } from '@orden/contracts'
import {
  landedElsewhere,
  scanSpace,
  type SpaceChange,
  type SpaceNews,
  unwatchSpaces,
  watchSpaces,
} from '../../crate/src/api'
import { isOwnFile as carriedOwn } from '@orden/sync-core'
import { keptMounts } from '../../web-backend/src/api'
import { inForeignCopy } from '@orden/sync-core'
import { isPictureCopy, keptShaped, log, samePath } from '../../platform/src/api'
import type { Engine } from './engine'
import { arrived as arrivedIn, cameBack, isUnknown, type SpaceState } from './places'
import { rootMounted, spaceThere } from './root-there'
import { holdsDocument } from './kinds'
import { kindOfName } from './create'
import { relative } from './engine'
import { madeTwice } from './twins'
import { workspace } from './ports'
import { wordsToKeep } from './world'

const BATCH = 100
const MANY_GONE = 10
function hidden(path: string): boolean {
  const parts = path.replace(/\\/g, '/').split('/')
  const name = parts.at(-1) ?? ''
  return parts.some((part, at) => part.startsWith('.') && !(at === parts.length - 1 && carriedOwn(name)))
}
function foreign(path: string): boolean {
  if (!inForeignCopy(path)) return false
  void askSheet('sync-mark')
  return true
}
export function kept(engine: Engine, path: string, dir: boolean): boolean {
  const inside = [...engine.core.spaces.values()]
    .map((space) => relative(space.row.root, path, engine.core.world.foldsCase))
    .find((one) => one !== null)
  if (hidden(inside ?? path) || foreign(path) || (!dir && isPictureCopy(path))) return false
  return dir || holdsDocument(kindOfName(path)) || !!engine.core.world.blobs
}
let toldOfLimit = false
async function limitReached(): Promise<void> {
  if (toldOfLimit) return
  toldOfLimit = true
  const { notify } = await import('../../notify/src/api')
  notify(
    'Some changes may not be noticed',
    'The system’s limit on watched folders is reached, so Orden may not notice every change other programs make in your spaces. Raising fs.inotify.max_user_watches fixes it.',
    'watch-limit',
  )
}
export interface Watching {
  engine: Engine
  ready(spaceId: string): boolean
  changed(tree: boolean): void
  moved?(from: string, to: string, kind: 'file' | 'folder'): Promise<void>
}
export interface Watched {
  follow(): void
  caughtUp(spaceId: string): void
  stop(): void
}
function spaceAt(engine: Engine, root: string) {
  return [...engine.core.spaces.values()].find((one) => samePath(one.row.root, root))
}
export async function watchFolders(how: Watching): Promise<Watched> {
  const mounts = await keptMounts()
  const queue: { run: () => Promise<void>; tree: boolean }[] = []
  let draining = false
  let stopped = false
  const drain = async () => {
    if (draining) return
    draining = true
    try {
      while (queue.length && !stopped) {
        const batch = queue.splice(0, BATCH)
        for (const one of batch) await one.run().catch(() => undefined)
        how.changed(batch.some((one) => one.tree))
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } finally {
      draining = false
    }
  }
  const missed = new Set<string>()
  const started = new Set<string>()
  const behind = (id: string | undefined) => {
    if (id !== undefined && !how.ready(id)) missed.add(id)
  }
  const heard = (news: SpaceNews) => {
    if (news.unwatched === 'limit') void limitReached()
    if (news.gone) return
    const back = news.back ? spaceAt(how.engine, news.root) : undefined
    if (back) cameBack(back)
    if (news.scan) {
      const again = started.has(news.root)
      started.add(news.root)
      queue.push({
        run: () => {
          if (again) behind(spaceAt(how.engine, news.root)?.id)
          return scanned(how, news.root, news.back === true)
        },
        tree: true,
      })
    }
    const landed = landedElsewhere(news.changes)
    for (const change of news.changes) {
      const to = change.kind === 'removed' ? landed.get(change.path) : undefined
      queue.push({
        run: () => {
          if (to !== undefined) lockedAlike(change.path, to)
          behind(how.engine.placed(change.path)?.space.id)
          return changed(how, change)
        },
        tree: change.kind !== 'modified' || !how.engine.entryAt(change.path) || arriving(how.engine, change.path),
      })
    }
    void drain()
  }
  const inside = new Map<string, () => void>()
  const hearInside = (roots: readonly string[]) => {
    for (const [root, stop] of inside) {
      if (roots.includes(root)) continue
      stop()
      inside.delete(root)
    }
    for (const root of roots) {
      if (inside.has(root)) continue
      const stop = mounts.hearInternal(root, (news) => {
        heard({ root, ...news, gone: false })
      })
      if (!stop) {
        if (keptShaped(root)) void mounts.mountedFor(root).then((yes) => yes && follow())
        continue
      }
      inside.set(root, stop)
      heard({ root, changes: [], scan: true, gone: false })
    }
  }
  let watched: string | null = null
  const follow = () => {
    if (stopped) return
    const all = [...how.engine.core.spaces.values()].map((space) => space.row.root).sort()
    hearInside(all)
    const roots = all.filter((root) => !inside.has(root) && !keptShaped(root))
    const said = JSON.stringify(roots)
    if (said === watched) return
    watched = said
    void watchSpaces(roots, heard).catch(() => {
      if (watched === said) watched = null
    })
  }
  follow()
  return {
    follow,
    caughtUp: (spaceId) => {
      const root = how.engine.core.spaces.get(spaceId)?.row.root
      if (!missed.delete(spaceId) || root === undefined) return
      queue.push({ run: () => scanned(how, root), tree: true })
      void drain()
    },
    stop: () => {
      stopped = true
      for (const stop of inside.values()) stop()
      inside.clear()
      void unwatchSpaces().catch(() => undefined)
    },
  }
}
function arriving(engine: Engine, path: string): boolean {
  const entry = engine.entryAt(path)
  const space = engine.placed(path)?.space
  return !!entry && !!space && isUnknown(space, entry.id)
}
async function arrive(engine: Engine, path: string, stamp?: { mtime: number; size: number }): Promise<void> {
  await engine.foreign(path)
  if (stamp) await engine.stamped(path, stamp.mtime, stamp.size)
}
async function changed(how: Watching, change: SpaceChange): Promise<void> {
  const engine = how.engine
  const placed = engine.placed(change.path)
  if (placed && !how.ready(placed.space.id)) return
  const entry = engine.entryAt(change.path)
  if (change.kind !== 'removed' && placed && entry && arrivedIn(placed.space, entry.id) && !change.dir) {
    await arrive(engine, change.path)
    if (change.kind !== 'renamed') return
  }
  const disk = engine.core.world.disk
  if (change.kind === 'renamed') {
    if (!kept(engine, change.path, change.dir)) {
      if (!kept(engine, change.from, change.dir)) return
      lockedAlike(change.from, change.path)
      return gone(engine, change.from)
    }
    if (engine.placed(change.from)?.space !== placed?.space) {
      lockedAlike(change.from, change.path)
      await gone(engine, change.from)
      return came(engine, change.path, change.dir)
    }
    const entry = engine.entryAt(change.from)
    const respelled = entry !== null && entry === engine.entryAt(change.path)
    const left = respelled || !(await disk.exists(change.from))
    const there = await disk.exists(change.path)
    if (!left && there) lockedAlike(change.from, change.path)
    if (left && there && !engine.ownWork(change.from) && !engine.ownWork(change.path)) {
      if (entry) {
        await engine.moved(change.from, change.path)
        await how.moved?.(change.from, change.path, change.dir ? 'folder' : 'file')
        return
      }
    }
    if (left) await gone(engine, change.from)
    if (there) await came(engine, change.path, change.dir)
    return
  }
  if (!kept(engine, change.path, change.dir)) return
  if (change.kind === 'removed') {
    await gone(engine, change.path)
    return
  }
  if (engine.entryAt(change.path)) {
    if (!change.dir) await engine.foreign(change.path)
    return
  }
  if (change.kind === 'created' || !change.dir) await came(engine, change.path, change.dir)
}
function lockedAlike(from: string, to: string): void {
  const desk = workspace()
  desk.copied(from, to, desk.rootHolding(from), desk.rootHolding(to))
}
async function goneFromItsSpace(
  engine: Engine,
  space: Pick<SpaceState, 'row' | 'mounted'> | undefined,
  path: string,
): Promise<boolean> {
  if (space === undefined || (await engine.core.world.disk.exists(path))) return false
  return await spaceThere(space)
}
async function gone(engine: Engine, path: string): Promise<void> {
  if (engine.ownWork(path) || !engine.entryAt(path)) return
  if (!(await goneFromItsSpace(engine, engine.placed(path)?.space, path))) return
  await engine.removed(path)
}
async function came(engine: Engine, path: string, dir: boolean): Promise<void> {
  if (engine.ownWork(path) || engine.entryAt(path)) return
  if (!(await engine.core.world.disk.exists(path))) return
  await made(engine, path, dir)
}
function wantedFolder(engine: Engine, path: string): boolean {
  const placed = engine.placed(path)
  if (!placed) return false
  const { space } = placed
  return space.wantedAt(placed.path).some((id) => space.entries.get(id)?.kind === 'folder')
}
async function made(engine: Engine, path: string, dir: boolean) {
  if (dir && wantedFolder(engine, path)) return
  if (dir || !holdsDocument(kindOfName(path))) {
    await engine.created(path, dir)
    return
  }
  const kept = await wordsToKeep(engine.core.world.disk, path)
  if (kept) await engine.created(path, dir, kept.text)
}
export async function scanned(how: Watching, root: string, back = false): Promise<void> {
  const engine = how.engine
  const space = spaceAt(engine, root)
  if (back && space) cameBack(space)
  if (!space || !how.ready(space.id)) return
  const held = space.unknown
  const inside = await (await keptMounts()).listInternal(root)
  const listed = inside ?? (keptShaped(root) ? null : await scanSpace(root))
  if (!listed) return
  const holding = space.unknown !== null
  const known = [...space.entries.values()].filter(
    (entry) => entry.local_path && !entry.deleted && !hidden(entry.local_path) && !inForeignCopy(entry.local_path),
  )
  const seen = new Set<string>()
  const unread: string[] = []
  for (const one of listed) {
    const inside = relative(root, one.path, engine.core.world.foldsCase)
    if (inside === null) continue
    if (one.unlisted) unread.push(`${space.key(inside)}/`)
    seen.add(space.key(inside))
    if (!kept(engine, inside, one.dir)) continue
    const entry = space.at(inside)
    if (!entry) {
      if (!engine.ownWork(one.path)) await made(engine, one.path, one.dir)
    } else if ((arrivedIn(space, entry.id) || entry.mtime !== one.mtime || entry.size !== one.size) && !one.dir) {
      await arrive(engine, one.path, one)
    }
  }
  const mounted = await rootMounted(root)
  const missed = known.filter((entry) => !seen.has(space.key(entry.local_path))).length
  const most = missed * 2 < known.length
  if (mounted === true || (mounted === false && most && !holding)) await engine.core.mountSeen(space, mounted)
  if (!most && missed >= MANY_GONE) {
    log('warn', `${root}: ${String(missed)} of ${String(known.length)} were not found, so none is deleted`)
    space.unknown ??= { all: false, ids: new Set() }
  }
  if (space.unknown) {
    for (const entry of known) if (!seen.has(space.key(entry.local_path))) space.unknown.ids.add(entry.id)
    if (space.unknown === held) space.unknown.all = false
    return
  }
  for (const entry of [...space.entries.values()]) {
    if (!entry.local_path || entry.deleted || seen.has(space.key(entry.local_path))) continue
    if (hidden(entry.local_path) || inForeignCopy(entry.local_path)) continue
    if (unread.some((folder) => space.key(entry.local_path).startsWith(folder))) continue
    const full = engine.core.world.join(root, entry.local_path)
    if (engine.ownWork(full) || !(await goneFromItsSpace(engine, space, full))) continue
    await engine.removed(full)
  }
  const disk = engine.core.world.disk
  for (const twin of madeTwice(space)) {
    const from = engine.core.world.join(root, twin.from)
    const to = engine.core.world.join(root, twin.to)
    if (engine.ownWork(from) || (await disk.exists(to)) || !(await disk.exists(from))) continue
    await engine.moving(from, to, () => disk.move(from, to, 'file'))
    await how.moved?.(from, to, 'file')
  }
}
