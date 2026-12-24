import { askSheet, type Listed, untilLoaded } from '@orden/contracts'
import { landedElsewhere, scanSpace, type SpaceChange, type SpaceNews } from '../../crate/src/api'
import { keptMounts } from '../../web-backend/src/api'
import { isPictureCopy, keptShaped, log, ONE, retrying, samePath } from '../../platform/src/api'
import type { Engine as WholeEngine } from './engine'
import { hiddenPath, type SpaceState } from './places'
import { type Went, wentAway } from './went'
import { holdsDocument } from './kinds'
import { kindOfName } from './create'
import { relative } from './engine'
import { madeTwice } from './twins'
import { workspace } from './ports'

const BATCH = 100
const LOOKS_AGAIN = { first: 2_000, most: 300_000 }
type Engine = Omit<WholeEngine, 'removed' | 'removing'>
function carries(engine: Engine, path: string, dir: boolean): boolean {
  if (hiddenPath(engine.placed(path)?.path ?? path) || (!dir && isPictureCopy(path))) return false
  return dir || holdsDocument(kindOfName(path)) || !!engine.core.world.blobs
}
export function kept(engine: Engine, path: string, dir: boolean): boolean {
  if (!carries(engine, path, dir)) return false
  if (!engine.leavesOut(path)) return true
  void askSheet('sync-mark')
  return false
}
let toldOfLimit = false
async function limitReached(): Promise<void> {
  if (toldOfLimit) return
  toldOfLimit = true
  const { notify } = await untilLoaded(() => import('../../notify/src/api'))
  notify(
    'Some changes may not be noticed',
    'The system’s limit on watched folders is reached, so Orden may not notice every change other programs make in your spaces. Raising fs.inotify.max_user_watches fixes it.',
    'watch-limit',
  )
}
export interface Watching {
  engine: Engine
  ready(spaceId: string): boolean
  told?(): Promise<unknown>
  changed(tree: boolean): void
  hear(heard: (news: SpaceNews) => void): Promise<() => void>
  tell(news: SpaceNews): void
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
const anew = (root: string): SpaceNews => ({ root, changes: [], scan: true, gone: false })
export async function watchFolders(how: Watching): Promise<Watched> {
  const mounts = await keptMounts()
  const queue: { root: string; run: () => Promise<void>; tree: boolean }[] = []
  let draining = false
  let stopped = false
  const owed = new Set<string>()
  const looks = retrying(
    () => {
      for (const root of owed) looksAt(root)
    },
    { waits: LOOKS_AGAIN },
  )
  const owes = (root: string, error: unknown) => {
    log('warn', `sync: ${root} has to be looked at again - ${String(error)}`)
    owed.add(root)
    if (!stopped) looks.again()
  }
  const drain = async () => {
    if (draining) return
    draining = true
    try {
      while (queue.length && !stopped) {
        const heard = Math.min(queue.length, BATCH)
        await how.told?.()
        const batch = queue.splice(0, heard)
        for (const { root, run } of batch) await run().catch((error: unknown) => owes(root, error))
        how.changed(batch.some((one) => one.tree))
        await new Promise((resolve) => setTimeout(resolve, 0))
      }
    } catch (error) {
      for (const root of new Set(queue.map((one) => one.root))) owes(root, error)
    } finally {
      draining = false
    }
  }
  const missed = new Set<string>()
  const started = new Set<string>()
  const behind = (id: string | undefined) => {
    if (id !== undefined && !how.ready(id)) missed.add(id)
  }
  const scan = async (news: SpaceNews) => {
    await scanned(how, news.root).finally(() => how.tell({ ...news, changes: [] }))
    owed.delete(news.root)
    if (!owed.size) looks.rest()
  }
  const looksAt = (root: string) => {
    const run = () => {
      behind(spaceAt(how.engine, root)?.id)
      return scan(anew(root))
    }
    queue.push({ root, run, tree: true })
    void drain()
  }
  const heard = (news: SpaceNews) => {
    if (news.unwatched === 'limit') void limitReached()
    if (news.gone) return
    if (!spaceAt(how.engine, news.root)) {
      how.tell(news)
      return
    }
    if (news.scan) {
      const again = started.has(news.root)
      started.add(news.root)
      queue.push({
        root: news.root,
        run: () => {
          if (again) behind(spaceAt(how.engine, news.root)?.id)
          return scan(news)
        },
        tree: true,
      })
    }
    const landed = landedElsewhere(news.changes)
    for (const change of news.changes) {
      const to = change.kind === 'removed' ? landed.get(change.path) : undefined
      queue.push({
        root: news.root,
        run: () => {
          if (to !== undefined) lockedAlike(change.path, to)
          behind(how.engine.placed(change.path)?.space.id)
          return changed(how, change).finally(() => {
            const stands = change.kind === 'removed' && how.engine.entryAt(change.path)
            if (!stands) how.tell({ ...news, changes: [change], scan: false })
          })
        },
        tree: change.kind !== 'modified' || !how.engine.entryAt(change.path),
      })
    }
    void drain()
  }
  const inside = new Map<string, () => void>()
  let followed: ReadonlySet<string> = new Set()
  const heardInside = (root: string): boolean => {
    if (inside.has(root)) return true
    const stop = mounts.hearInternal(root, (news) => {
      heard({ root, ...news, gone: false })
    })
    if (stop) inside.set(root, stop)
    else if (keptShaped(root)) void mounts.mountedFor(root).then((yes) => yes && follow())
    return stop !== null || !keptShaped(root)
  }
  const follow = () => {
    if (stopped) return
    const roots = new Set([...how.engine.core.spaces.values()].map((space) => space.row.root))
    for (const [root, stop] of inside) {
      if (roots.has(root)) continue
      stop()
      inside.delete(root)
    }
    const before = followed
    followed = new Set([...roots].filter(heardInside))
    for (const root of followed) if (!before.has(root)) heard(anew(root))
  }
  const stopHearing = await how.hear(heard)
  follow()
  return {
    follow,
    caughtUp: (spaceId) => {
      const root = how.engine.core.spaces.get(spaceId)?.row.root
      if (missed.delete(spaceId) && root !== undefined) looksAt(root)
    },
    stop: () => {
      stopped = true
      looks.rest()
      for (const stop of inside.values()) stop()
      inside.clear()
      stopHearing()
      for (const root of followed) how.tell(anew(root))
    },
  }
}
async function fileSeen(engine: Watching['engine'], { path, mtime, size }: Listed): Promise<void> {
  await engine.foreign(path, false)
  await engine.stamped(path, mtime, size)
}
async function changed(how: Omit<Watching, 'hear' | 'tell'>, change: SpaceChange): Promise<void> {
  const engine = how.engine
  const from = change.kind === 'renamed' ? engine.placed(change.from)?.space : undefined
  const into = engine.placed(change.path)?.space
  const space = into ?? from
  if (!space || !how.ready(space.id) || !(await space.disk.here())) return
  const { disk } = space
  if (change.kind === 'renamed') {
    if (!(engine.entryAt(change.from) ? carries : kept)(engine, change.path, change.dir)) {
      if (!kept(engine, change.from, change.dir)) return
      lockedAlike(change.from, change.path)
      return gone(engine, change.from)
    }
    if (from !== into) {
      lockedAlike(change.from, change.path)
      await gone(engine, change.from)
      return engine.foreign(change.path, change.dir)
    }
    const entry = engine.entryAt(change.from)
    const respelled = entry !== null && entry === engine.entryAt(change.path)
    const left = respelled || !(await disk.exists(change.from))
    const there = await disk.exists(change.path)
    if (!left && there) lockedAlike(change.from, change.path)
    if (left && there && !engine.ownWork(change.from) && !engine.ownWork(change.path)) {
      if (entry) {
        await engine.moved(change.from, change.path)
        return
      }
    }
    if (left) await gone(engine, change.from)
    if (there) await engine.foreign(change.path, change.dir)
    return
  }
  if (!kept(engine, change.path, change.dir)) return
  if (change.kind === 'removed') {
    await gone(engine, change.path)
    return
  }
  const known = engine.entryAt(change.path)
  if (!change.dir) await fileSeen(engine, change)
  else if (change.kind === 'created') await engine.foreign(change.path, true)
  if (known) return
  const inside = change.drive === undefined ? null : relative(space.row.root, change.path, engine.core.world.foldsCase)
  if (inside !== null) await engine.drive(space, inside, change.drive, new Set())
}
function lockedAlike(from: string, to: string): void {
  const desk = workspace()
  desk.copied(from, to, desk.rootHolding(from), desk.rootHolding(to))
}
async function gone(engine: Engine, path: string): Promise<void> {
  const space = engine.placed(path)?.space
  if (!space || engine.ownWork(path) || !engine.entryAt(path)) return
  const absent = await space.disk.absent(path, ONE)
  if (absent) await engine.missing(path, absent)
}
interface Found {
  one: Listed
  inside: string
}
export async function scanned(how: Omit<Watching, 'hear' | 'tell'>, root: string): Promise<void> {
  const engine = how.engine
  const space = spaceAt(engine, root)
  if (!space || !how.ready(space.id) || !(await engine.rooted(space))) return
  const mounts = await keptMounts()
  const look = await space.disk.lookedAt(
    async () => (await mounts.listInternal(root)) ?? (keptShaped(root) ? null : await scanSpace(root)),
  )
  if (look?.now !== space.rootId) return
  await how.told?.()
  const listed = look.seen.flatMap((one) => {
    const inside = relative(root, one.path, engine.core.world.foldsCase)
    return inside === null ? [] : [{ one, inside }]
  })
  const ours = listed.filter(({ one }) => carries(engine, one.path, one.dir || !!one.unlisted))
  const seen = new Set(listed.map(({ inside }) => space.key(inside)))
  const unread = ours
    .filter(({ one, inside }) => one.unlisted && (space.knownAt(inside)?.kind ?? 'folder') === 'folder')
    .map(({ inside }) => `${space.key(inside)}/`)
  const known = [...space.entries.values()].filter(
    (entry) => entry.local_path && !entry.deleted && !hiddenPath(entry.local_path),
  )
  const isUnread = (path: string) => unread.some((folder) => space.key(path).startsWith(folder))
  const away = known.filter(({ local_path }) => !seen.has(space.key(local_path)))
  const take = async ({ one, inside }: Found) => {
    if (isUnread(inside)) return
    const entry = space.knownAt(inside)
    if (one.unlisted && !one.dir) {
      if (entry) await engine.foreign(one.path)
    } else if (one.dir) {
      if (!entry) await engine.foreign(one.path, true)
    } else if (entry?.mtime !== one.mtime || entry.size !== one.size) await fileSeen(engine, one)
    if (one.dir && !(await engine.drive(space, inside, one.drive, seen))) unread.push(`${space.key(inside)}/`)
  }
  const strangers: Found[] = []
  for (const one of ours) {
    if (space.knownAt(one.inside)) await take(one)
    else strangers.push(one)
  }
  const found = new Map(strangers.map(({ one, inside }) => [inside, one]))
  const lost = await engine.lostOf(space, away)
  const { went, unknown } = await wentAway(engine.core, space, [...lost], found)
  await followed(how, space, went, found)
  const hiding = lost.size ? [...unread, ...unknown.map((path) => `${space.key(path)}/`)] : []
  const waits = (path: string) => hiding.some((one) => one.startsWith(`${space.key(path)}/`))
  for (const stranger of strangers) {
    if (!waits(stranger.inside) && kept(engine, stranger.one.path, stranger.one.dir)) await take(stranger)
  }
  await engine.missed(space, known, away, [...unread, ...unknown])
  const { disk } = space
  for (const twin of madeTwice(space)) {
    const from = engine.core.world.join(root, twin.from)
    const to = engine.core.world.join(root, twin.to)
    if (engine.ownWork(from) || (await disk.exists(to)) || !(await disk.exists(from))) continue
    if (await engine.renamed(from, to)) await how.moved?.(from, to, 'file')
  }
}
async function followed(
  how: Omit<Watching, 'hear' | 'tell'>,
  space: SpaceState,
  went: readonly Went[],
  strangers: ReadonlyMap<string, Listed>,
): Promise<void> {
  const moves = went.map((one) => ({ ...one, entry: space.knownAt(one.from) }))
  for (const { entry, to } of moves) {
    const one = strangers.get(to)
    if (!one || !entry?.local_path || entry.local_path === to) continue
    const from = space.full(entry.local_path)
    await changed(how, { ...one, kind: 'renamed', from })
    if (entry.local_path === to) await how.moved?.(from, one.path, one.dir ? 'folder' : 'file')
  }
}
