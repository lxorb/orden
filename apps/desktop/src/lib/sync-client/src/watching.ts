import { ASIDE, askSheet, type Listed, sameFile } from '@orden/contracts'
import { isPad } from '@orden/sync-core'
import { landedElsewhere, scanSpace, type SpaceChange, type SpaceNews } from '../../crate/src/api'
import { keptMounts } from '../../web-backend/src/api'
import { abreast, isPictureCopy, keptShaped, log, ONE, retrying, samePath } from '../../platform/src/api'
import { Alone, withAbove } from './alone'
import type { Telling } from './app-world'
import type { Engine as WholeEngine } from './engine'
import { folderOf, hiddenPath, type SpaceState } from './places'
import { displaced, type Went, wentAway } from './went'
import { holdsDocument } from './kinds'
import { kindOfName } from './create'
import { relative } from './engine'
import type { EntryRow } from './store'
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
  if (!isPad(engine.placed(path)?.space.id ?? '')) void askSheet('sync-mark')
  return false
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
  told?(): Promise<unknown>
  changed(root: string, tree: boolean): void
  hear(heard: (news: SpaceNews) => void): Promise<() => void>
  tell(news: SpaceNews): void
  moved?(from: string, to: string, kind: 'file' | 'folder'): Promise<void>
  gone?(path: string): Promise<void>
  holding?: Telling['holdingWrites']
}
export interface Watched {
  follow(): void
  caughtUp(spaceId: string): void
  look(root: string): void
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
        const changed = new Map<string, boolean>()
        for (const { root, tree } of batch) changed.set(root, tree || changed.get(root) === true)
        for (const [root, tree] of changed) how.changed(root, tree)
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
    const space = spaceAt(how.engine, news.root)
    if (news.gone) {
      if (space) void how.engine.rooted(space).catch((error: unknown) => owes(news.root, error))
      return
    }
    if (!space) {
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
    let astray = false
    let clear: boolean | undefined
    const unread = (change: SpaceChange) => {
      stoodThere(how.engine, change)
      const held = how.engine.heldAt(change.path)
      if (held && held.mark !== ASIDE) how.engine.placed(change.path)?.space.put(held, { mark: '' })
    }
    const taken = async (change: SpaceChange): Promise<boolean> => {
      const to = change.kind === 'removed' ? landed.get(change.path) : undefined
      if (to !== undefined) lockedAlike(change.path, to)
      behind(how.engine.placed(change.path)?.space.id)
      const stands = () => change.kind === 'removed' && !!how.engine.heldAt(change.path)
      await changed(how, change).finally(() => {
        if (!stands()) how.tell({ ...news, changes: [change], scan: false })
      })
      return !stands()
    }
    const saved = (one: SpaceChange) => one.kind === 'modified' && !!how.engine.heldAt(one.path)
    const groups: { at: number; first: SpaceChange; some: SpaceChange[] }[] = []
    for (const [at, change] of news.changes.entries()) {
      const last = groups.at(-1)
      if (last && last.some.length < BATCH && saved(last.first) && saved(change)) last.some.push(change)
      else groups.push({ at, first: change, some: [change] })
    }
    for (const { at, first, some } of groups) {
      queue.push({
        root: news.root,
        run: async () => {
          if (astray) {
            some.forEach(unread)
            return
          }
          astray = true
          const sure = await plain(how.engine, first)
          if (!sure && first.kind === 'renamed' && first.dir) return
          if (!sure) clear ??= !(await tangled(how, news.root, news.changes.slice(at)))
          if (!sure && !clear) some.forEach(unread)
          else if ((await abreast(some, taken)).includes(false)) return
          astray = false
        },
        tree: !saved(first),
      })
    }
    const rest = async () => {
      if (!astray && clear !== false) return
      for (const [from, to] of landed) lockedAlike(from, to)
      await scan(anew(news.root)).finally(() => how.changed(news.root, true))
    }
    if (news.changes.length) queue.push({ root: news.root, run: rest, tree: false })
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
    look: looksAt,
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
async function changed(how: Omit<Watching, 'hear' | 'tell'>, change: SpaceChange): Promise<void> {
  const engine = how.engine
  const from = change.kind === 'renamed' ? engine.placed(change.from)?.space : undefined
  const into = engine.placed(change.path)?.space
  const space = into ?? from
  if (!space || !how.ready(space.id) || !(await space.disk.here())) return
  const { disk } = space
  if (change.kind === 'renamed') {
    if (!(engine.heldAt(change.from) ? carries : kept)(engine, change.path, change.dir)) {
      if (!kept(engine, change.from, change.dir)) return
      stoodThere(engine, change)
      lockedAlike(change.from, change.path)
      return gone(engine, change.from)
    }
    if (from !== into) {
      lockedAlike(change.from, change.path)
      await gone(engine, change.from)
      return engine.foreign(change.path, change.dir)
    }
    const there = await disk.lies(change.path)
    const own = engine.ownWork(change.from) || engine.ownWork(change.path)
    if (there && !own && (await plain(engine, change))) return engine.moved(change.from, change.path)
    if (there && (await disk.lies(change.from))) lockedAlike(change.from, change.path)
    await gone(engine, change.from)
    if (there) await engine.foreign(change.path, change.dir, change)
    return
  }
  if (!kept(engine, change.path, change.dir)) return
  if (change.kind === 'removed') {
    await gone(engine, change.path)
    return
  }
  const known = engine.heldAt(change.path)
  if (change.kind === 'created' || !change.dir) await engine.foreign(change.path, change.dir, change)
  if (known) return
  const inside = change.drive === undefined ? null : relative(space.row.root, change.path, engine.core.world.foldsCase)
  if (inside !== null) await engine.drive(space, inside, change.drive, new Set())
}
function stoodThere(engine: Engine, change: SpaceChange): void {
  if (change.kind !== 'renamed' || change.dir) return
  const held = engine.heldAt(change.from)
  if (held) engine.placed(change.from)?.space.put(held, { mtime: change.mtime, size: change.size, mark: '' })
}
function lockedAlike(from: string, to: string): void {
  const desk = workspace()
  desk.copied(from, to, desk.rootHolding(from), desk.rootHolding(to))
}
async function gone(engine: Engine, path: string): Promise<void> {
  const space = engine.placed(path)?.space
  if (!space || engine.ownWork(path) || !engine.heldAt(path)) return
  const absent = await space.disk.absent(path, ONE)
  if (absent) await engine.missing(path, absent)
}
async function plain(engine: Engine, change: SpaceChange): Promise<boolean> {
  if (change.kind !== 'renamed') return false
  const [was, holder] = [engine.heldAt(change.from), engine.heldAt(change.path)]
  const { disk } = engine.placed(change.from)?.space ?? {}
  return was !== null && (holder ? holder === was : change.dir || !(await disk?.lies(change.from)))
}
async function tangled(
  { engine, ready }: Omit<Watching, 'hear' | 'tell'>,
  root: string,
  changes: readonly SpaceChange[],
): Promise<boolean> {
  const space = spaceAt(engine, root)
  if (!space || !ready(space.id) || !(await space.disk.here())) return false
  const told = new Map<string, number>()
  for (const one of changes) {
    const inside = relative(root, one.path, engine.core.world.foldsCase)
    if (one.kind !== 'removed' && inside !== null && carries(engine, one.path, one.dir)) told.set(inside, one.size)
  }
  return displaced(engine.core, space, told)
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
  const alone = new Alone(
    new Set(
      ours
        .filter(({ one, inside }) => one.unlisted && (space.heldAt(inside)?.kind ?? 'folder') === 'folder')
        .map(({ inside }) => space.key(inside)),
    ),
  )
  const { unknown } = alone
  const known = [...space.entries.values()].filter(
    (entry) => entry.local_path && !entry.deleted && !hiddenPath(entry.local_path),
  )
  const away = known.filter(({ local_path }) => !seen.has(space.key(local_path)))
  const names = new Set(ours.map(({ inside }) => inside.normalize('NFC')))
  const respelled = async ({ local_path, kind }: EntryRow, to: string) => {
    if (names.has(local_path.normalize('NFC')) || engine.ownWork(to)) return
    const from = space.full(local_path)
    await engine.moved(from, to)
    await how.moved?.(from, to, kind === 'folder' ? 'folder' : 'file')
  }
  const take = async ({ one, inside }: Found, settles = true) => {
    if (withAbove(folderOf(space.key(inside))).some((folder) => unknown.has(folder))) return
    const entry = space.heldAt(inside)
    if (entry) await respelled(entry, one.path)
    if (one.unlisted && !one.dir) {
      if (entry) await engine.foreign(one.path, false, undefined, settles)
    } else if (!entry || (!one.dir && !sameFile(entry, one))) {
      await engine.foreign(one.path, one.dir, one, settles)
    } else if (!one.dir && one.mark !== undefined && entry.mark !== one.mark) space.put(entry, { mark: one.mark })
    if (one.dir && !(await engine.drive(space, inside, one.drive, seen))) unknown.add(space.key(inside))
  }
  const [found, altered] = [new Map<string, Listed>(), new Map<string, Listed>()]
  for (const { one, inside } of ours) {
    const entry = space.heldAt(inside)
    const same = one.dir || !!one.unlisted || (!!entry && sameFile(entry, one))
    if (!entry || !(same || !entry.written_hash || space.unjudged(inside) || engine.ownWork(one.path)))
      (entry ? altered : found).set(inside, one)
    else await alone.judge([space.key(inside)], () => take({ one, inside }))
  }
  const lost = await engine.lostOf(space, away)
  const looked = await wentAway(engine.core, space, [...lost], found, altered)
  for (const path of looked.unknown) unknown.add(space.key(path))
  const left = new Map([...altered, ...found])
  await followed(how, space, looked.went, left, alone)
  const waiting = new Set(lost.size || altered.size ? [...unknown].flatMap(withAbove) : [])
  let taken = 0
  for (const [inside, one] of left) {
    const at = space.key(inside)
    if (waiting.has(at) || !(space.heldAt(inside) ? carries : kept)(engine, one.path, one.dir)) continue
    await alone.judge([at], () => take({ one, inside }, false))
    taken += 1
    if (taken % BATCH === 0) await alone.judge([], () => engine.settles(space))
  }
  if (taken) await alone.judge([], () => engine.settles(space))
  await alone.judge([], () => engine.missed(space, known, away, [...unknown]))
  const { disk } = space
  for (const twin of madeTwice(space)) {
    const from = engine.core.world.join(root, twin.from)
    const to = engine.core.world.join(root, twin.to)
    await alone.judge([], async () => {
      if (engine.ownWork(from) || (await disk.lies(to)) || !(await disk.lies(from))) return
      if (await engine.renamed(from, to)) await how.moved?.(from, to, 'file')
    })
  }
  alone.end()
}
async function followed(
  how: Omit<Watching, 'hear' | 'tell'>,
  space: SpaceState,
  went: readonly Went[],
  listed: ReadonlyMap<string, Listed>,
  alone: Alone,
): Promise<void> {
  const moves = went.map(({ from, to }) => ({ to, entry: space.heldAt(from) }))
  for (const { entry, to } of moves) {
    const one = listed.get(to)
    if (!one?.dir || !entry?.local_path || entry.local_path === to) continue
    const from = space.full(entry.local_path)
    await alone.judge([space.key(entry.local_path), space.key(to)], async () => {
      await changed(how, { ...one, kind: 'renamed', from })
      if (entry.local_path === to) await how.moved?.(from, one.path, 'folder')
    })
  }
  const goers = moves.flatMap(({ entry, to }) => {
    const from = listed.get(to)?.dir ? '' : entry?.local_path
    return entry && from && from !== to ? [{ entry, from, to }] : []
  })
  if (!goers.length) return
  const follow = async () => {
    const { over, steps } = await how.engine.follows(space, goers)
    for (const path of over) await how.gone?.(space.full(path))
    for (const { from, to } of steps) await how.moved?.(space.full(from), space.full(to), 'file')
  }
  const paths = goers.flatMap(({ from, to }) => [space.key(from), space.key(to)])
  await alone.judge(paths, () => how.holding?.(space.row.root, follow, follow) ?? follow())
}
