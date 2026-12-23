import { isOwnFile as carriedOwn, OWN_FILE as INBOX_PATH, withBlocksOf as withTasksOf } from '@orden/sync-core'
import { isCanvasTarget, isPagesTarget, isPdfTarget, isWebTarget } from '@orden/markdown/links'
import { inForeignCopy, hash32, isEntryId, syncDeletes } from '@orden/sync-core'
import { api, ApiError, type RemoteNote, type SpaceFile, turnedDown } from '../../accounts/src/api'
import {
  absentFrom,
  judgeDrive,
  judgeRoot,
  lookedAt,
  type Missed,
  ONE,
  type RootId,
  rootIdentity,
  rootIdOf,
  RootLeft,
  sha256,
  tooMany,
  UNTOLD_ROOT,
  log,
  without,
  isNumber,
  iCloud,
  isRecord,
  isString,
  folderOf,
  insideSpace,
  nameOf,
  relativeTo,
  samePath,
  invokeArriving,
  look,
  joinPath,
  passing,
  within,
  readText,
} from '../../platform/src/api'
import { settleShortcuts } from '@orden/scan/settle'
import { baseOf, behind, unixLines } from './ancestry'
import { type Clash, type ConflictRule, DEFAULT_RULE } from './conflicts'
import { ASIDE, ASIDES, isAside } from './former-aside'
import { fileStamp, heldBy, type Mirror, type Moving, removedHere, type Tracked, type TrackedFile } from './mirror'
import { isGone, letGoOf, present, Root } from './standing'
import { type Folded, foldWebCopies } from './web-copies'
import { NotWritten, removedAsRead, renaming } from './write-down'
import { absurd, askSheet, ChangedSince, type Entry, isUntouchedWelcome, needPort } from '@orden/contracts'

function ordered<T extends { path: string }>(
  notes: readonly T[],
  wanted: ReadonlySet<string> | undefined,
): readonly T[] {
  if (!wanted?.size) return notes
  const first = notes.filter((one) => wanted.has(one.path))
  if (!first.length) return notes
  return [...first, ...notes.filter((one) => !wanted.has(one.path))]
}
function placeable(path: string): boolean {
  if (!path || /^[a-zA-Z]:/.test(path) || /^[\\/]/.test(path)) return false
  return path.split(/[\\/]/).every((part) => part !== '' && part !== '.' && part !== '..')
}
async function holdsSameWords(local: string, hash: string): Promise<boolean> {
  if (!hash) return false
  if ((await sha256(local)) === hash) return true
  if (!local.includes('\r')) return false
  return (await sha256(unixLines(local))) === hash
}
async function settled(
  path: string,
  ours: string,
  theirs: string,
  theirsNewer: () => Promise<boolean>,
): Promise<string | null> {
  if (isCanvasTarget(path) || isPagesTarget(path)) {
    return (await import('@orden/markdown/canvas-merge')).mergeCanvasFiles(ours, theirs)
  }
  if (isWebTarget(path)) return settleShortcuts(path, ours, theirs, await theirsNewer())
  return null
}
async function theirsIsNewer(path: string, updatedAt: number): Promise<boolean> {
  const stamp = await fileStamp(path)
  return stamp === null || updatedAt > stamp.modified
}
async function ownNotes(root: string, tree: Entry): Promise<Entry[]> {
  const path = insideSpace(root, INBOX_PATH)
  if (flatten(tree).some((one) => samePath(one.path, path))) return []
  if ((await readText(path)) === null) return []
  const modified = (await fileStamp(path))?.modified ?? 0
  return [{ name: nameOf(path), path, is_dir: false, modified, created: modified, children: [] }]
}
function flatten(entry: Entry): Entry[] {
  const out: Entry[] = []
  const walk = (node: Entry) => {
    for (const child of node.children) {
      if (child.is_dir) walk(child)
      else out.push(child)
    }
  }
  walk(entry)
  return out
}
const foldersIn = (entry: Entry): Entry[] =>
  entry.children.flatMap((child) => (child.is_dir ? [child, ...foldersIn(child)] : []))
function underUnread(path: string, unread: readonly string[]): boolean {
  return unread.some((folder) => samePath(path.slice(0, folder.length), folder))
}
export interface Joined {
  has(id: string): boolean
  words?(id: string): string | null
}
async function carriedElsewhere(joined: Joined, id: string, path: string, content: string): Promise<boolean> {
  if (!joined.has(id)) return false
  const held = joined.words?.(id) ?? null
  if (held === null) return false
  if (!isCanvasTarget(path) && !isPagesTarget(path)) return unixLines(held) !== unixLines(content)
  const { readCanvas, writeCanvas } = await import('@orden/markdown/canvas')
  return writeCanvas(readCanvas(held)) !== writeCanvas(readCanvas(content))
}
export interface Waiting {
  listed?: (paths: string[]) => void
  wrote?: (path: string) => void
  notWritten?: (path: string) => void
  save?: () => void
  moved?: (from: string, to: string) => void | Promise<void>
  wanted?: ReadonlySet<string>
  rule?: ConflictRule
  clashed?: (clash: Clash) => void
  held?: ReadonlySet<string>
  asked?: ReadonlySet<string>
  kept?: (path: string) => boolean
}
interface Placed extends Entry {
  at: string
}
interface Listed {
  all: Placed[]
  unread: string[]
  names: ReadonlySet<string>
  drives: ReadonlyMap<string, RootId>
}
async function placedAs(mirror: Mirror, files: readonly Entry[]): Promise<Placed[]> {
  const { root } = mirror
  const all = files.map((one) => ({ ...one, at: relativeTo(root, one.path) }))
  const names = new Set(all.map((one) => one.at))
  const known = [...heldBy(mirror).map(([path]) => path), ...Object.values(mirror.untold ?? {}).map((one) => one.to)]
  const byKey = new Map(known.flatMap((path) => (names.has(path) ? [] : [[path.normalize('NFC'), path]])))
  for (const one of all) {
    const path = byKey.get(one.at.normalize('NFC'))
    if (path !== undefined && path !== one.at && (await present(joinPath(root, path)))) one.at = path
  }
  return all
}
async function listedIn(mirror: Mirror): Promise<{ now: string; seen: Listed } | null> {
  const { root } = mirror
  const missing = heldBy(mirror).filter(([, one]) => one.removed ?? one.away)
  const look = await lookedAt(
    () => rootIdentity(root),
    async () => {
      const tree = await invokeArriving<Entry>('read_tree', { root, options: { papers: true } }).catch(() => null)
      if (!tree || tree.unlisted) return null
      const all = await placedAs(mirror, [...flatten(tree), ...(await ownNotes(root, tree))])
      const folders = foldersIn(tree).map((one) => ({ ...one, at: relativeTo(root, one.path) }))
      const unread = folders.flatMap((one) => (one.unlisted ? [`${one.at}/`] : []))
      const drives = new Map(
        folders.flatMap(({ at, drive }) => (drive === undefined ? [] : [[at, rootIdOf(drive)] as const])),
      )
      return { seen: { all, unread, names: new Set(all.map((one) => one.at)), drives } }
    },
  )
  for (const [path, one] of missing) {
    if (!look?.seen.names.has(path)) continue
    delete one.removed
    delete one.away
  }
  return look
}
function unseenIn(mirror: Mirror, names: ReadonlySet<string>): [string, Tracked | TrackedFile][] {
  return heldBy(mirror).filter(([path, one]) => {
    const to = 'id' in one ? mirror.untold?.[one.id]?.to : undefined
    return !names.has(path) && (to === undefined || !names.has(to))
  })
}
async function missedIn(there: Root, mirror: Mirror, { names, unread, drives }: Listed): Promise<Missed> {
  const { root } = mirror
  const stays = ([, one]: [string, Tracked | TrackedFile]) => !one.removed && !one.away
  const held = heldBy(mirror).filter(stays)
  let lost: typeof held = []
  for (const one of unseenIn(mirror, names).filter(stays))
    if (!underUnread(one[0], unread) && !(await there.present(joinPath(root, one[0])))) lost.push(one)
  for (const at of new Set([...Object.keys(mirror.drives ?? {}), ...drives.keys()])) {
    const inside = ([path]: [string, unknown]) => path.startsWith(`${at}/`)
    const [now, tracked, gone] = [drives.get(at), held.filter(inside).length, lost.filter(inside)]
    const mark = judgeDrive(joinPath(root, at), mirror.drives?.[at], now, tracked, tracked - gone.length)
    if (mark) mirror.drives = { ...without(mirror.drives ?? {}, at), ...(now ? { [at]: now } : {}) }
    else unread.push(`${at}/`)
    if (mark?.absent) continue
    if (mark) await adopted(mirror, gone)
    lost = lost.filter((one) => !inside(one))
  }
  const words = new Set<string | null>()
  for (const path of lost.length > 1 ? names : []) {
    if (mirror.notes[path] ?? mirror.files[path]) continue
    const full = joinPath(root, path)
    const text = NOTE_PATH.test(path) ? await readText(full) : null
    if (!NOTE_PATH.test(path)) words.add(await hashFile(full))
    else if (text !== null) words.add(await sha256(text))
  }
  const nowhere = lost.filter(([, { hash }]) => !words.has(hash))
  const missed = { lost: nowhere.length, of: held.length }
  if (tooMany(missed)) await adopted(mirror, nowhere)
  return missed
}
async function rootOf(mirror: Mirror, pulling: boolean): Promise<Root | null> {
  const { root } = mirror
  const known = await rootIdentity(root)
  if (known !== null && absentFrom(mirror.rootId, known, ONE)) return new Root(mirror, known)
  const look = await listedIn(mirror)
  const names = look?.seen.names ?? new Set<string>()
  const held = heldBy(mirror).filter(([, one]) => !one.away)
  const tracked = held.filter(([, one]) => !one.removed)
  const found = tracked.filter(([path]) => names.has(path))
  if (held.length && !tracked.length) return null
  const holding = [...names].some((path) => NOTE_PATH.test(path))
  const mark = judgeRoot(root, mirror, look?.now ?? null, tracked.length, found.length, holding)
  if (!look || !mark) return null
  if (!mark.absent) {
    const unseen = unseenIn(mirror, names)
    if (mark.replaced) {
      if (!pulling) return null
      const proven = await provenIn(new Root(mirror, look.now), mirror, names)
      const removed = Object.entries(mirror.notes).filter(([, one]) => one.removed)
      mirror.notes = { ...Object.fromEntries(removed), ...proven }
      mirror.offered = {}
      mirror.dropped = false
      mirror.cursor = 0
    }
    await adopted(mirror, unseen)
    Object.assign(mirror, { rootId: mark.rootId, left: mark.left })
  }
  return new Root(mirror, look.now)
}
async function provenIn(there: Root, mirror: Mirror, names: ReadonlySet<string>) {
  const { notes } = mirror
  const missing = new Map<string, Tracked>()
  for (const [path, one] of Object.entries(notes)) if (!names.has(path) && !one.removed) missing.set(one.hash, one)
  const proven: Record<string, Tracked> = {}
  for (const path of names) {
    if (!NOTE_PATH.test(path) || inForeignCopy(path)) continue
    const seen = await there.look(joinPath(mirror.root, path))
    if (seen.kind !== 'text') continue
    const { text } = seen
    const hash = await sha256(text)
    const known = notes[path] ?? (text.trim() ? missing.get(hash) : undefined)
    if (!known || !(await holdsSameWords(text, known.hash))) continue
    proven[path] = known
    missing.delete(hash)
  }
  return proven
}
async function adopted(mirror: Mirror, unseen: readonly [string, Tracked | TrackedFile][]) {
  const { root } = mirror
  for (const [path, one] of unseen) {
    if (!('id' in one)) {
      one.away = true
      continue
    }
    const { id } = one
    if (await (await iCloud()).evictedHere(joinPath(root, path))) continue
    if ((isAside(path) && (await present(joinPath(root, path)))) || (await asideFound(root, path, id)) !== null)
      continue
    if (mirror.notes[path]?.id !== id || mirror.notes[path].removed) continue
    mirror.notes = without(mirror.notes, path)
    mirror.offered = without(mirror.offered, path)
    mirror.cursor = 0
  }
}
async function whileThere(mirror: Mirror, run: () => Promise<boolean>): Promise<boolean> {
  try {
    return await run()
  } catch (error) {
    if (!(error instanceof RootLeft)) throw error
    log('warn', `sync: ${mirror.root} left while it was read, so this pass ends`)
    return true
  }
}
export async function pull(mirror: Mirror, token: string, joined: Joined, waiting?: Waiting): Promise<boolean> {
  return whileThere(mirror, async () => {
    const there = await rootOf(mirror, true)
    return there !== null && (await pulled(there, mirror, token, joined, waiting))
  })
}
async function pulled(there: Root, mirror: Mirror, token: string, joined: Joined, waiting?: Waiting): Promise<boolean> {
  const root = mirror.root
  let moved = false
  await journalled(mirror)
  if (await toldAgain(there, mirror, token, waiting?.asked, waiting?.clashed)) moved = true
  let since = mirror.cursor
  let holding = false
  const unsettledHere = new Set<string>()
  for (;;) {
    const page = await api.changes(token, mirror.spaceId, since)
    if (page.notes.length) moved = true
    waiting?.listed?.(
      page.notes
        .filter((one) => !one.deleted && placeable(one.path) && !inForeignCopy(one.path))
        .map((one) => joinPath(root, one.path)),
    )
    const notes = ordered(page.notes, waiting?.wanted)
    const carried = (one: RemoteNote) => placeable(one.path) && !inForeignCopy(one.path)
    const known = new Map(Object.entries(mirror.notes).map(([path, one]) => [one.id, path]))
    const named = new Set(notes.filter((one) => !one.deleted).map((one) => one.path))
    const untold = (one: RemoteNote) => mirror.untold?.[one.id] !== undefined
    for (const remote of notes) {
      if (!remote.deleted || !carried(remote) || untold(remote)) continue
      const target = joinPath(root, remote.path)
      const here = known.get(remote.id) ?? remote.path
      const kept = waiting?.kept?.(target) === true
      await deletedThere(there, mirror, remote, here, joined, kept, named, waiting)
    }
    const places = new Map(Object.entries(mirror.notes).map(([path, one]) => [one.id, path]))
    const moves = notes.flatMap((remote) => {
      const was = places.get(remote.id)
      return !remote.deleted && carried(remote) && !untold(remote) && was !== undefined && was !== remote.path
        ? [{ remote, was }]
        : []
    })
    const halfDone = new Set(moves.length ? await movedThere(there, mirror, moves, waiting) : [])
    const held = notes.filter(untold).map((one) => one.id)
    const waits = new Set([...halfDone, ...held])
    for (const id of waits) unsettledHere.add(id)
    unsettled.set(mirror, unsettledHere)
    for (const [path, one] of Object.entries(mirror.notes)) {
      if (isAside(path) && !waits.has(one.id) && (await present(joinPath(root, path)))) {
        await shownAgain(mirror, path, one.id, named, waiting)
      }
    }
    for (const remote of notes) {
      try {
        if (!placeable(remote.path)) continue
        if (inForeignCopy(remote.path)) {
          if (remote.deleted && mirror.notes[remote.path]?.id === remote.id) {
            mirror.notes = without(mirror.notes, remote.path)
          }
          continue
        }
        const target = joinPath(root, remote.path)
        if (remote.deleted || waits.has(remote.id)) continue
        const tracked = mirror.notes[remote.path]
        if (tracked?.version === remote.version) continue
        const keep = (hash = remote.hash) => {
          mirror.notes[remote.path] = { id: remote.id, version: remote.version, hash }
        }
        const wrote = () => {
          keep()
          waiting?.wrote?.(target)
        }
        const seen = await there.look(target)
        const local = seen.kind === 'text' ? seen.text : null
        if (local === null && tracked !== undefined) continue
        if (seen.kind === 'unread') {
          log('warn', `sync: ${target} unreadable, not written over`)
          continue
        }
        if (local !== null && (await holdsSameWords(local, remote.hash))) {
          wrote()
          continue
        }
        const { content } = await api.readNote(token, remote.id)
        if (local !== null && (await carriedElsewhere(joined, remote.id, remote.path, content))) {
          continue
        }
        const news =
          remote.hash !== tracked?.hash &&
          !(remote.hash && remote.hash === mirror.offered[remote.path]) &&
          !(tracked === undefined && mirror.dropped)
        const diverged =
          local !== null &&
          news &&
          !joined.has(remote.id) &&
          !isUntouchedWelcome(remote.path, local) &&
          (tracked === undefined
            ? !(await onlyBehind(token, remote.id, local))
            : !(await holdsSameWords(local, tracked.hash)))
        if (!news && local !== null && local !== content) {
          keep()
          continue
        }
        if (diverged && local !== content) {
          const together = await settled(remote.path, local, content, () => theirsIsNewer(target, remote.updatedAt))
          if (together !== null) {
            await there.write(target, together, seen)
            wrote()
            continue
          }
          const merged = tracked ? await mergedOver(token, target, remote.id, tracked.hash, local, content) : null
          if (merged !== null) {
            await there.write(target, merged, seen)
            wrote()
            continue
          }
          if (carriedOwn(remote.path)) {
            await there.write(target, withTasksOf(local, content), seen)
            wrote()
            continue
          }
          const rule = waiting?.rule ?? DEFAULT_RULE
          if (rule === 'ask') {
            waiting?.clashed?.({
              path: target,
              id: remote.id,
              version: remote.version,
              theirs: content,
              at: Date.now(),
            })
            keep('')
            continue
          }
          if (rule === 'newest' && (await theirsIsNewer(target, remote.updatedAt))) {
            await there.write(target, content, seen)
            wrote()
            continue
          }
          if (rule === 'both') await there.keepBeside(target, content)
          wrote()
          continue
        }
        await there.write(target, content, seen)
        wrote()
      } catch (error) {
        if (error instanceof ChangedSince) {
          holding = true
          continue
        }
        if (!(error instanceof NotWritten)) throw error
        log('warn', `sync: ${remote.path} not written - ${error.message}`)
        waiting?.notWritten?.(remote.path)
        holding = true
      }
    }
    if (halfDone.size) break
    if (held.length) holding = true
    const asked = since
    since = page.cursor
    if (!holding) mirror.cursor = page.cursor
    if (!page.more || page.cursor === asked) break
  }
  return moved
}
async function movedThere(
  there: Root,
  mirror: Mirror,
  moves: readonly { remote: RemoteNote; was: string }[],
  waiting?: Waiting,
): Promise<Set<string>> {
  const full = (path: string) => joinPath(mirror.root, path)
  const pending: { id: string; was: string; at: string | null; now: string }[] = []
  for (const { remote, was } of moves) {
    if (mirror.notes[was]?.id !== remote.id) continue
    const aside = isAside(was) ? null : await asideFound(mirror.root, was, remote.id)
    let at: string | null = null
    if (aside !== null) {
      rekey(mirror, was, aside)
      at = aside
    } else if (await there.present(full(was))) {
      at = was
    }
    pending.push({ id: remote.id, was, at, now: remote.path })
  }
  const move = async (one: (typeof pending)[number], to: string): Promise<boolean> => {
    const from = one.at
    if (from === null) return false
    mirror.moving = { id: one.id, from, to }
    waiting?.save?.()
    const renamed = async () => {
      const done = await renaming(full(from), full(to)).then(
        () => true,
        (error: unknown) => {
          log('warn', `sync: ${full(from)} not moved to ${full(to)} - ${String(error)}`)
          return false
        },
      )
      await there.stands()
      if (done) {
        rekey(mirror, from, to)
        one.at = to
      }
      delete mirror.moving
      waiting?.save?.()
      if (done) await waiting?.moved?.(full(from), full(to))
      return done
    }
    return needPort('sync.workspace').holdingWrites(full(from), renamed, renamed)
  }
  const left = new Set(pending)
  const where = (one: (typeof pending)[number]) => one.at ?? one.was
  for (let round = 0; round <= 2 * pending.length && left.size; round += 1) {
    let progress = false
    for (const one of [...left]) {
      if (mirror.notes[one.now]) continue
      const from = where(one)
      if (one.at === null) {
        rekey(mirror, from, one.now)
      } else if (!(await move(one, one.now))) {
        continue
      }
      left.delete(one)
      progress = true
    }
    if (progress) continue
    const holder = [...left].find(
      (one) => one.at !== null && !isAside(one.at) && [...left].some((other) => other !== one && other.now === one.at),
    )
    if (!holder?.at || !(await move(holder, asideOf(holder.at, holder.id)))) break
  }
  const waits = new Set<string>()
  for (const one of left) {
    const tied = pending.some((other) => other !== one && (other.was === one.now || other.now === one.was))
    if (one.at !== null && isAside(one.at) && !mirror.notes[one.was]) {
      if (!(await present(full(one.was)))) await move(one, one.was)
    }
    if (tied) {
      waits.add(one.id)
      continue
    }
    const at = where(one)
    if (isAside(at)) await shownAgain(mirror, at, one.id, new Set(), waiting)
    const now = Object.keys(mirror.notes).find((path) => mirror.notes[path]?.id === one.id)
    if (now !== undefined) {
      mirror.notes = without(mirror.notes, now)
      mirror.offered = without(mirror.offered, now)
    }
  }
  return waits
}
function rekey(mirror: Mirror, from: string, to: string) {
  const tracked = mirror.notes[from]
  if (!tracked || from === to) return
  const offered = mirror.offered[from]
  mirror.notes = { ...without(mirror.notes, from), [to]: tracked }
  mirror.offered = without(mirror.offered, from)
  if (offered !== undefined) mirror.offered = { ...mirror.offered, [to]: offered }
}
function asidePrefix(id: string, aside = ASIDE): string {
  return `${aside}${hash32(id).toString(36)}-`
}
export function asideOf(path: string, id: string): string {
  const folder = folderOf(path)
  return `${folder ? `${folder}/` : ''}${asidePrefix(id)}${nameOf(path)}`
}
export function nameSetAside(aside: string, id: string): string {
  const name = nameOf(aside)
  for (const aside of ASIDES) {
    for (const prefix of [asidePrefix(id, aside), `${aside}${id}-`]) {
      if (name.startsWith(prefix)) return name.slice(prefix.length)
    }
  }
  const found = ASIDES.find((one) => name.startsWith(one)) ?? ASIDE
  return name.slice(found.length)
}
async function asideFound(root: string, path: string, id: string): Promise<string | null> {
  const folder = folderOf(path) ? `${folderOf(path)}/` : ''
  const places = ASIDES.flatMap((aside) => [
    `${folder}${asidePrefix(id, aside)}${nameOf(path)}`,
    ...(isEntryId(id) ? [`${folder}${aside}${id}-${nameOf(path)}`] : []),
  ])
  for (const at of places) {
    if (await present(joinPath(root, at))) return at
  }
  return null
}
async function shownAgain(
  mirror: Pick<Mirror, 'root' | 'notes' | 'offered'>,
  aside: string,
  id: string,
  avoid: ReadonlySet<string>,
  waiting?: Waiting,
): Promise<string> {
  const full = (path: string) => joinPath(mirror.root, path)
  const name = nameSetAside(aside, id)
  const folder = folderOf(aside)
  const dot = name.lastIndexOf('.')
  const stem = dot > 0 ? name.slice(0, dot) : name
  const ext = dot > 0 ? name.slice(dot) : ''
  for (let n = 1; n < 100; n += 1) {
    const path = `${folder ? `${folder}/` : ''}${n === 1 ? name : `${stem} ${n}${ext}`}`
    const theirs = mirror.notes[path] && mirror.notes[path].id !== id
    if (avoid.has(path) || theirs || (await present(full(path)))) continue
    const back = () => renaming(full(aside), full(path))
    const done = await needPort('sync.workspace')
      .holdingWrites(full(aside), back, back)
      .then(
        () => true,
        () => false,
      )
    if (!done) break
    if (mirror.notes[aside]) rekey(mirror as Mirror, aside, path)
    await waiting?.moved?.(full(aside), full(path))
    return path
  }
  log('warn', `sync: ${full(aside)} could not be put back in sight`)
  return aside
}
async function journalled(mirror: Mirror): Promise<void> {
  const moving = mirror.moving
  if (!moving) return
  delete mirror.moving
  if (mirror.notes[moving.from]?.id !== moving.id || mirror.notes[moving.to]) return
  const full = (path: string) => joinPath(mirror.root, path)
  if (!(await present(full(moving.from))) && (await present(full(moving.to)))) {
    rekey(mirror, moving.from, moving.to)
  }
}
export async function asidesBack(
  root: string,
  notes: Readonly<Record<string, Tracked>>,
  moving?: Moving,
): Promise<Record<string, Tracked>> {
  const record = { root, notes: { ...notes }, offered: {}, ...(moving ? { moving } : {}) }
  await journalled(record as Mirror)
  for (const path of Object.keys(record.notes)) {
    if (isAside(path) && (await present(joinPath(root, path)))) {
      await shownAgain(record, path, record.notes[path]?.id ?? '', new Set())
    }
  }
  return record.notes
}
const unsettled = new WeakMap<Mirror, ReadonlySet<string>>()
async function onlyBehind(token: string, id: string, local: string): Promise<boolean> {
  const hashes = [await sha256(local)]
  if (local.includes('\r')) hashes.push(await sha256(unixLines(local)))
  const found = await behind(
    token,
    hashes.map((hash) => ({ id, hash })),
  )
  return found.has(id)
}
async function mergedOver(
  token: string,
  path: string,
  id: string,
  base: string,
  local: string,
  remote: string,
): Promise<string | null> {
  const ancestor = await baseOf(token, path, id, base)
  if (ancestor === null) return null
  const { mergedCleanly } = await import('./merging')
  return mergedCleanly(ancestor, unixLines(local), remote)
}
async function deletedThere(
  there: Root,
  mirror: Mirror,
  remote: RemoteNote,
  here: string,
  joined: Joined,
  kept: boolean,
  named: ReadonlySet<string>,
  waiting?: Waiting,
) {
  const tracked = mirror.notes[here]
  if (tracked && tracked.id !== remote.id) return
  mirror.offered = without(mirror.offered, remote.path)
  if (!tracked) return
  const path = isAside(here) ? await shownAgain(mirror, here, remote.id, named, waiting) : here
  const target = joinPath(mirror.root, path)
  const seen = await there.look(target)
  mirror.offered = without(mirror.offered, path)
  mirror.notes = without(mirror.notes, path)
  if (seen.kind === 'gone') return
  const local = seen.kind === 'text' ? seen.text : null
  if (local === null || !(joined.has(remote.id) || (await holdsSameWords(local, tracked.hash)))) {
    log('info', `sync: ${target} was deleted elsewhere after it was written in here, so it stays`)
    return
  }
  if (kept) {
    log('info', `sync: ${target} was deleted elsewhere and is archived here, so it stays`)
    return
  }
  const to = syncDeletes(target, 'file') ? 'gone' : 'bin'
  await removedAsRead(target, seen, to, { arrived: true }).catch((error: unknown) => {
    if (error instanceof ChangedSince) {
      log('info', `sync: ${target} was deleted elsewhere after it was written in here, so it stays`)
      return
    }
    log('warn', `sync: ${target} was deleted elsewhere and stays, the trash refused it - ${String(error)}`)
  })
}
export async function movedHere(
  mirror: Mirror,
  token: string,
  from: string,
  to: string,
  held: ReadonlySet<string> = new Set(),
  clashed?: (clash: Clash) => void,
): Promise<boolean> {
  const was = within(mirror.root, from)
  const now = within(mirror.root, to)
  if (!was) return false
  if (!now) return now === null && removedHere(mirror, from)
  const under = `${was}/`
  const moving = Object.entries(mirror.notes)
    .filter(([path, one]) => {
      if (path !== was && !path.startsWith(under)) return false
      const untold = mirror.untold?.[one.id]
      return !untold || untold.to === now + path.slice(was.length)
    })
    .map(([path]) => path)
  let done = false
  for (const [id, one] of Object.entries(mirror.untold ?? {})) {
    if (one.to !== was && !one.to.startsWith(under)) continue
    const to = now + one.to.slice(was.length)
    if (to === one.from) told(mirror, id)
    else mirror.untold = { ...mirror.untold, [id]: { ...one, to } }
    done = true
  }
  for (const path of moving) {
    const to = now + path.slice(was.length)
    if (await movedOne(mirror, token, path, to, held, clashed)) done = true
  }
  return done
}
async function toldAgain(
  there: Root,
  mirror: Mirror,
  token: string,
  asked: ReadonlySet<string> = new Set(),
  clashed?: (clash: Clash) => void,
): Promise<boolean> {
  let done = false
  for (const [id, one] of Object.entries(mirror.untold ?? {})) {
    done = true
    if (mirror.notes[one.from]?.id !== id) {
      told(mirror, id)
      continue
    }
    const at = joinPath(mirror.root, one.from)
    if (!(await there.present(joinPath(mirror.root, one.to)))) {
      const seen = await there.look(at)
      const words = seen.kind === 'text' ? seen.text : null
      if (seen.kind === 'gone') {
        told(mirror, id)
        continue
      }
      if (words !== null && (await sha256(words)) === mirror.notes[one.from]?.hash) {
        told(mirror, id)
        continue
      }
      if (words === null || asked.has(id)) continue
      try {
        if (!(await there.remove(token, one.from, id, ONE))) continue
      } catch (error) {
        untoldBy(mirror, id, one.from, one.to, error)
        continue
      }
      mirror.notes = without(mirror.notes, one.from)
      mirror.offered = without(mirror.offered, one.from)
      told(mirror, id)
      continue
    }
    if (mirror.notes[one.to]) {
      letGo(mirror, id, one.from, one.to, 'its new name is another note')
      continue
    }
    const said = await api.readNote(token, id).catch((error: unknown) => error)
    if (!isRecord(said) || !isRecord(said.note)) {
      untoldBy(mirror, id, one.from, one.to, said)
      continue
    }
    if (said.note.deleted === true) {
      letGo(mirror, id, one.from, one.to, 'the account has deleted it')
      continue
    }
    if (said.note.path !== one.from && said.note.path !== one.to) {
      log('warn', `sync: ${one.to} was renamed on another device too, and takes that name`)
      rekey(mirror, one.from, one.to)
      told(mirror, id)
      continue
    }
    await movedOne(mirror, token, one.from, one.to, asked.has(id) ? new Set([id]) : new Set(), clashed)
  }
  return done
}
function told(mirror: Mirror, id: string) {
  if (!mirror.untold?.[id]) return
  const left = without(mirror.untold, id)
  if (Object.keys(left).length) mirror.untold = left
  else delete mirror.untold
}
const MOST_TRIES = 5
const FAILING_FOR = 60 * 60_000
function untoldBy(mirror: Mirror, id: string, from: string, to: string, error: unknown) {
  const was = mirror.untold?.[id]
  const status = error instanceof ApiError ? error.status : null
  if (status === null || status === 401) {
    mirror.untold = { ...mirror.untold, [id]: { ...was, from, to, tries: was?.tries ?? 0 } }
    return
  }
  if (passing(status)) {
    const now = Date.now()
    const failing = { since: was?.failing?.since ?? now, times: (was?.failing?.times ?? 0) + 1 }
    if (now - failing.since >= FAILING_FOR && failing.times >= MOST_TRIES) {
      letGo(mirror, id, from, to, `the account kept failing - ${String(error)}`)
      return
    }
    mirror.untold = { ...mirror.untold, [id]: { from, to, tries: was?.tries ?? 0, failing } }
    return
  }
  const tries = (was?.tries ?? 0) + 1
  const forGood = turnedDown(error) && status !== 409
  if (forGood || tries >= MOST_TRIES) {
    letGo(mirror, id, from, to, `the account refused it - ${String(error)}`)
    return
  }
  mirror.untold = { ...mirror.untold, [id]: { from, to, tries } }
}
function letGo(mirror: Mirror, id: string, from: string, to: string, why: string) {
  told(mirror, id)
  if (mirror.notes[from]?.id !== id) return
  log('warn', `sync: the rename of ${from} to ${to} is given up on: ${why}`)
  mirror.notes = without(mirror.notes, from)
  mirror.offered = without(mirror.offered, from)
}
async function movedOne(
  mirror: Mirror,
  token: string,
  was: string,
  now: string,
  held: ReadonlySet<string>,
  clashed?: (clash: Clash) => void,
): Promise<boolean> {
  const tracked = mirror.notes[was]
  if (!tracked) return false
  if (inForeignCopy(now) && !inForeignCopy(was)) return false
  const content = await readText(joinPath(mirror.root, now))
  if (content === null || mirror.notes[was]?.id !== tracked.id) return false
  const { id } = tracked
  mirror.untold = { ...mirror.untold, [id]: { tries: 0, ...mirror.untold?.[id], from: was, to: now } }
  try {
    if (held.has(tracked.id)) {
      const moved = await heldMovedUpThere(token, tracked, now)
      clashed?.({
        path: joinPath(mirror.root, now),
        id: tracked.id,
        version: moved.tracked.version,
        theirs: moved.words,
        at: Date.now(),
      })
      mirror.notes = { ...without(mirror.notes, was), [now]: moved.tracked }
    } else {
      const moved = await renamedUpThere(token, tracked, now, content)
      mirror.notes = { ...without(mirror.notes, was), [now]: moved }
    }
  } catch (error) {
    untoldBy(mirror, tracked.id, was, now, error)
    return true
  }
  told(mirror, tracked.id)
  mirror.offered = without(mirror.offered, was)
  return true
}
async function heldMovedUpThere(
  token: string,
  tracked: Tracked,
  path: string,
): Promise<{ tracked: Tracked; words: string }> {
  const there = await api.readNote(token, tracked.id)
  const { note } = await api.writeNote(token, tracked.id, path, there.content, there.note.version)
  return {
    tracked: { id: note.id, version: note.version, hash: tracked.hash },
    words: there.content,
  }
}
async function renamedUpThere(token: string, tracked: Tracked, path: string, content: string): Promise<Tracked> {
  try {
    const { note } = await api.writeNote(token, tracked.id, path, content, tracked.version)
    return { id: note.id, version: note.version, hash: note.hash }
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error
  }
  const held = await api.readNote(token, tracked.id)
  await api.writeNote(token, tracked.id, path, held.content, held.note.version)
  return tracked
}
export interface Sending {
  held?: ReadonlySet<string>
  papers?: boolean
  asked?: ReadonlySet<string>
  rule?: ConflictRule
  clashed?: (clash: Clash) => void
  sent?: (path: string) => void
  refused?: (path: string) => void
  folded?: (one: Folded) => void
}
const REFUSALS: ReadonlySet<number> = new Set([400, 413, 415, 422])
function refusesIt(error: unknown): boolean {
  return error instanceof ApiError && REFUSALS.has(error.status) && isRecord(error.body) && isString(error.body.error)
}
function isFull(error: unknown): error is ApiError {
  return error instanceof ApiError && error.status === 507
}
interface Unplaced {
  path: string
  hash: string | null
  lines?: Set<string>
}
function linesOf(words: string): Set<string> {
  return new Set(
    words
      .split(/\r?\n/)
      .map((one) => one.trim())
      .filter(Boolean),
  )
}
async function wordsWaitIn(token: string, id: string, hash: string, unplaced: readonly Unplaced[]): Promise<boolean> {
  if (!unplaced.length) return false
  if (unplaced.some((one) => one.hash === hash)) return true
  let lines: Set<string>
  try {
    lines = linesOf((await api.readNote(token, id)).content)
  } catch (error) {
    return !isGone(error)
  }
  if (!lines.size) return false
  for (const one of unplaced) {
    if (!one.lines) {
      const read = await look(one.path)
      switch (read.kind) {
        case 'text':
          one.lines = linesOf(read.text)
          break
        case 'gone':
        case 'unread':
          one.lines = new Set()
          break
        default:
          absurd(read)
      }
    }
    let shared = 0
    for (const line of lines) if (one.lines.has(line)) shared += 1
    if (shared * 2 >= lines.size) return true
  }
  return false
}
const NOTE_PATH = /\.(md|markdown|mdown|mkd|canvas|pages|url|webloc|chat)$/i
interface Refused {
  notes: Map<string, string>
  papers: Map<string, number>
  list: string | null
}
const refusals = new WeakMap<Mirror, Refused>()
function refusedOf(mirror: Mirror): Refused {
  const known = refusals.get(mirror)
  if (known) return known
  const fresh: Refused = { notes: new Map(), papers: new Map(), list: null }
  refusals.set(mirror, fresh)
  return fresh
}
function notInTheAir(mirror: Mirror, path: string, earlier: string | undefined) {
  mirror.offered = earlier === undefined ? without(mirror.offered, path) : { ...mirror.offered, [path]: earlier }
}
function noteRefused(
  mirror: Mirror,
  path: string,
  hash: string,
  error: unknown,
  earlier: string | undefined,
  sending: Sending,
) {
  log('warn', `sync: ${path} not taken - ${String(error)}`)
  refusedOf(mirror).notes.set(path, hash)
  notInTheAir(mirror, path, earlier)
  sending.refused?.(path)
}
export async function push(mirror: Mirror, token: string, joined: Joined, sending: Sending = {}): Promise<boolean> {
  const there = await rootOf(mirror, false)
  if (!there) return removedAway(mirror, token, sending)
  return whileThere(mirror, () => pushed(there, mirror, token, joined, sending))
}
async function removedAway(mirror: Mirror, token: string, sending: Sending): Promise<boolean> {
  let moved = false
  for (const [path, { id }] of Object.entries(mirror.notes)) {
    const now = mirror.notes[path]
    if (now?.id !== id || !now.removed) continue
    if (!(await deletedOnAccount(id, () => letGoOf(mirror, token, path, id, 'person')))) continue
    mirror.notes = without(mirror.notes, path)
    mirror.offered = without(mirror.offered, path)
    moved = true
  }
  const left = Object.entries(mirror.files).filter(([, one]) => !one.removed)
  if (left.length === Object.keys(mirror.files).length) return moved
  const manifest = left.map(([path, { hash }]) => ({ path, hash }))
  if (sending.papers !== false) await api.saveSpaceFiles(token, mirror.spaceId, manifest)
  mirror.files = Object.fromEntries(left)
  return true
}
async function pushed(there: Root, mirror: Mirror, token: string, joined: Joined, sending: Sending): Promise<boolean> {
  const held = sending.held ?? new Set<string>()
  const root = mirror.root
  const look = await listedIn(mirror)
  if (look?.now !== there.id) return false
  const missed = await missedIn(there, mirror, look.seen)
  const { unread } = look.seen
  const all = look.seen.all.filter((one) => !underUnread(one.at, unread))
  const waits = unsettled.get(mirror) ?? new Set<string>()
  const everything = all.filter((one) => !inForeignCopy(one.at))
  if (everything.length < all.length) void askSheet('sync-mark')
  const folded = await foldWebCopies(everything)
  for (const one of folded) sending.folded?.(one)
  const listed = everything.filter((one) => !folded.some((fold) => fold.gone === one.path))
  let moved = folded.length > 0
  const untold = mirror.untold ?? {}
  const renamed = new Set(Object.values(untold).map((one) => one.to))
  let full: ApiError | null = null
  const names = new Set(listed.map((one) => one.at))
  try {
    if (sending.papers !== false && (await pushFiles(there, mirror, listed, token, unread, sending))) moved = true
  } catch (error) {
    if (!isFull(error)) throw error
    full = error
  }
  const refused = refusedOf(mirror)
  const unplaced: Unplaced[] = []
  for (const file of listed.filter((one) => !isPdfTarget(one.name))) {
    const path = file.at
    if (held.has(file.path) || held.has(joinPath(root, path))) continue
    if (!NOTE_PATH.test(path)) {
      if (!refused.notes.has(path)) {
        noteRefused(mirror, path, '', 'not a kind sync v1 carries', mirror.offered[path], sending)
      }
      if (!mirror.notes[path]) unplaced.push({ path: file.path, hash: null })
      continue
    }
    const content = await readText(file.path)
    if (content === null) {
      log('warn', `sync: ${file.path} not sent, as it could not be read`)
      continue
    }
    const hash = await sha256(content)
    const tracked = mirror.notes[path]
    if (tracked && waits.has(tracked.id)) continue
    if (tracked ? untold[tracked.id] : renamed.has(path)) continue
    if (refused.notes.get(path) === hash) {
      if (!tracked) unplaced.push({ path: file.path, hash })
      continue
    }
    if (tracked?.hash !== hash) await there.stands()
    if (!tracked) {
      if (isUntouchedWelcome(path, content)) continue
      if (full) {
        unplaced.push({ path: file.path, hash })
        continue
      }
      try {
        if (await create(there, mirror, token, path, content, sending)) moved = true
      } catch (error) {
        if (!isFull(error)) throw error
        full = error
      }
      if (!mirror.notes[path] && (full || refused.notes.get(path) === hash)) {
        unplaced.push({ path: file.path, hash })
      }
      continue
    }
    if (tracked.hash === hash) continue
    if (joined.has(tracked.id)) {
      continue
    }
    if (full) continue
    moved = true
    const earlier = mirror.offered[path]
    mirror.offered = { ...mirror.offered, [path]: hash }
    try {
      const { note } = await api.writeNote(token, tracked.id, path, content, tracked.version)
      mirror.notes[path] = { id: note.id, version: note.version, hash: note.hash }
      mirror.offered = without(mirror.offered, path)
      sending.sent?.(path)
    } catch (error) {
      if (error instanceof ApiError && error.status === 503) continue
      if (refusesIt(error)) {
        noteRefused(mirror, path, hash, error, earlier, sending)
        continue
      }
      if (isFull(error)) {
        notInTheAir(mirror, path, earlier)
        full = error
        continue
      }
      if (!(error instanceof ApiError) || error.status !== 409) throw error
      if (joined.has(tracked.id) && caughtUpWith(mirror, path, error.body)) continue
      try {
        await keepBoth(there, mirror, path, tracked, error.body, token, tracked.hash, sending)
      } catch (again) {
        if (again instanceof NotWritten || again instanceof ChangedSince) continue
        if (refusesIt(again)) {
          noteRefused(mirror, path, hash, again, earlier, sending)
          continue
        }
        if (isFull(again)) {
          full = again
          continue
        }
        if (!(again instanceof ApiError) || (again.status !== 409 && again.status !== 503)) {
          throw again
        }
      }
    }
  }
  for (const [path, tracked] of Object.entries(mirror.notes)) {
    if (
      names.has(path) ||
      inForeignCopy(path) ||
      waits.has(tracked.id) ||
      sending.asked?.has(tracked.id) ||
      mirror.untold?.[tracked.id] ||
      underUnread(path, unread)
    )
      continue
    if (await there.present(joinPath(root, path))) continue
    if (await (await iCloud()).evictedHere(joinPath(root, path))) continue
    const aside = await asideFound(root, path, tracked.id)
    if (aside !== null) {
      await shownAgain(mirror, aside, tracked.id, new Set())
      continue
    }
    if (await wordsWaitIn(token, tracked.id, tracked.hash, unplaced)) continue
    if (!(await deletedOnAccount(tracked.id, () => there.remove(token, path, tracked.id, missed)))) continue
    mirror.notes = without(mirror.notes, path)
    mirror.offered = without(mirror.offered, path)
    moved = true
  }
  if (full) throw full
  return moved
}
async function deletedOnAccount(id: string, run: () => Promise<boolean>): Promise<boolean> {
  try {
    return await run()
  } catch (error) {
    log('warn', `sync: delete of ${id} not taken - ${String(error)}`)
    return false
  }
}
async function pushFiles(
  there: Root,
  mirror: Mirror,
  listed: readonly Placed[],
  token: string,
  unread: readonly string[],
  sending: Sending,
): Promise<boolean> {
  const root = mirror.root
  const refused = refusedOf(mirror)
  const held: Record<string, TrackedFile> = {}
  const manifest: SpaceFile[] = []
  const names = new Set(listed.map((one) => one.at))
  for (const [path, tracked] of Object.entries(mirror.files)) {
    if (names.has(path) || tracked.removed) continue
    const kept = tracked.away === true || there.id === UNTOLD_ROOT || underUnread(path, unread)
    if (!kept && !(await there.present(joinPath(root, path)))) continue
    held[path] = tracked
    manifest.push({ path, hash: tracked.hash })
  }
  for (const file of listed) {
    const path = file.at
    if (!isPdfTarget(file.name) && !dressesTheSite(path)) continue
    const tracked = mirror.files[path]
    if (refused.papers.get(path) === file.modified) {
      if (tracked) {
        held[path] = tracked
        manifest.push({ path, hash: tracked.hash })
      }
      continue
    }
    const hash = tracked?.modified === file.modified ? tracked.hash : await hashFile(file.path)
    if (hash === null) {
      if (tracked) {
        held[path] = tracked
        manifest.push({ path, hash: tracked.hash })
      }
      continue
    }
    held[path] = { hash, modified: file.modified }
    manifest.push({ path, hash })
  }
  if (same(mirror.files, held)) return false
  const said = JSON.stringify(manifest)
  if (refused.list === said) return false
  const saved = async () => {
    await there.stands()
    return await api.saveSpaceFiles(token, mirror.spaceId, manifest).catch((error: unknown) => {
      if (!refusesIt(error)) throw error
      log('warn', `sync: the files of ${mirror.spaceId} not taken - ${String(error)}`)
      refused.list = said
      for (const file of manifest) {
        if (mirror.files[file.path]?.hash !== file.hash) sending.refused?.(file.path)
      }
      return null
    })
  }
  const first = await saved()
  if (!first) return false
  const { missing } = first
  const unsent = new Set<string>()
  if (missing.length) {
    const wanted = new Set(missing)
    for (const file of manifest) {
      if (!wanted.has(file.hash)) continue
      const bytes = await invokeArriving<ArrayBuffer>('read_file', {
        path: joinPath(root, file.path),
      }).catch(() => null)
      if (bytes) {
        try {
          await api.putBlob(token, file.hash, contentTypeOf(file.path), bytes)
        } catch (error) {
          if (!refusesIt(error)) throw error
          await there.stands()
          log('warn', `sync: ${file.path} not taken - ${String(error)}`)
          refused.papers.set(file.path, held[file.path]?.modified ?? 0)
          sending.refused?.(file.path)
          const was = mirror.files[file.path]
          if (was) {
            held[file.path] = was
            file.hash = was.hash
          } else {
            unsent.add(file.path)
          }
        }
      } else unsent.add(file.path)
    }
    if (!(await saved())) return false
  }
  mirror.files = Object.fromEntries(Object.entries(held).filter(([path]) => !unsent.has(path)))
  return true
}
const DRESSING = new Set(['publish.css', 'publish.js'])
function dressesTheSite(path: string): boolean {
  return DRESSING.has(path.toLowerCase())
}
function contentTypeOf(path: string): string {
  if (path.toLowerCase().endsWith('.css')) return 'text/css'
  if (path.toLowerCase().endsWith('.js')) return 'text/javascript'
  return 'application/pdf'
}
async function hashFile(path: string): Promise<string | null> {
  const bytes = await invokeArriving<ArrayBuffer>('read_file', { path }).catch(() => null)
  return bytes === null ? null : sha256(bytes)
}
function same(was: Record<string, TrackedFile>, now: Record<string, TrackedFile>): boolean {
  const paths = Object.keys(now)
  return paths.length === Object.keys(was).length && paths.every((path) => was[path]?.hash === now[path]?.hash)
}
async function create(
  there: Root,
  mirror: Mirror,
  token: string,
  path: string,
  content: string,
  sending: Sending,
): Promise<boolean> {
  const offered = await sha256(content)
  const earlier = mirror.offered[path]
  mirror.offered = { ...mirror.offered, [path]: offered }
  try {
    const { note } = await api.createNote(token, mirror.spaceId, path, content)
    mirror.notes[path] = { id: note.id, version: note.version, hash: note.hash }
    mirror.offered = without(mirror.offered, path)
    sending.sent?.(path)
    return true
  } catch (error) {
    if (refusesIt(error)) {
      noteRefused(mirror, path, offered, error, earlier, sending)
      return false
    }
    if (isFull(error)) notInTheAir(mirror, path, earlier)
    if (!(error instanceof ApiError) || error.status !== 409) throw error
    const body = isRecord(error.body) ? error.body : {}
    const theirs = isRecord(body.note) ? body.note : null
    if (!isString(theirs?.id) || !isNumber(theirs.version) || !isString(theirs.hash)) throw error
    const tracked: Tracked = { id: theirs.id, version: theirs.version, hash: theirs.hash }
    const hash = await sha256(content)
    if (hash === tracked.hash) {
      mirror.notes[path] = tracked
      mirror.offered = without(mirror.offered, path)
      return false
    }
    if (earlier && tracked.hash === earlier) {
      mirror.notes[path] = tracked
      mirror.offered = without(mirror.offered, path)
      return false
    }
    const held = isString(body.content) ? body : await wordsOf(token, tracked.id, body)
    if (!held) {
      mirror.offered = without(mirror.offered, path)
      return false
    }
    mirror.notes[path] = tracked
    try {
      await keepBoth(there, mirror, path, tracked, held, token, null, sending)
    } catch (again) {
      if (refusesIt(again)) {
        noteRefused(mirror, path, offered, again, earlier, sending)
        return true
      }
      mirror.notes = without(mirror.notes, path)
      if (!(again instanceof NotWritten || again instanceof ChangedSince)) throw again
      log('warn', `sync: ${path} not paired - ${again.message}`)
      mirror.offered = without(mirror.offered, path)
      return false
    }
    return true
  }
}
async function wordsOf(
  token: string,
  id: string,
  body: Record<string, unknown>,
): Promise<Record<string, unknown> | null> {
  try {
    const { content } = await api.readNote(token, id)
    return { ...body, content }
  } catch (error) {
    log('warn', `sync: ${id} not read for a copy - ${String(error)}`)
    return null
  }
}
function caughtUpWith(mirror: Mirror, path: string, refusal: unknown): boolean {
  const body = isRecord(refusal) ? refusal : {}
  const theirs = isRecord(body.note) ? body.note : null
  if (!isString(theirs?.id) || !isNumber(theirs.version) || !isString(theirs.hash)) return false
  mirror.notes[path] = { id: theirs.id, version: theirs.version, hash: theirs.hash }
  mirror.offered = without(mirror.offered, path)
  return true
}
async function keepBoth(
  there: Root,
  mirror: Mirror,
  path: string,
  tracked: Tracked,
  conflict: unknown,
  token: string,
  base: string | null,
  how: Sending,
) {
  const server = isRecord(conflict) ? conflict : {}
  const theirs = isRecord(server.note) ? server.note : null
  if (typeof theirs?.version !== 'number') return
  const here = joinPath(mirror.root, path)
  const sent = isString(server.content) ? server.content : ''
  const seen = await there.look(here)
  if (seen.kind !== 'text') throw new ChangedSince(here)
  const ours = seen.text
  const place = theirs.id === tracked.id && isString(theirs.path) ? theirs.path : path
  const together = await settled(path, ours, sent, () => Promise.resolve(false))
  if (together !== null) {
    await there.write(here, together, seen)
    const { note } = await api.writeNote(token, tracked.id, place, together, theirs.version)
    mirror.notes[path] = { id: note.id, version: note.version, hash: note.hash }
    return
  }
  if (base === null && isString(theirs.hash) && (await onlyBehind(token, tracked.id, ours))) {
    await there.write(here, sent, seen)
    mirror.notes[path] = { id: tracked.id, version: theirs.version, hash: theirs.hash }
    return
  }
  const merged = base === null ? null : await mergedOver(token, here, tracked.id, base, ours, sent)
  if (merged !== null) {
    await there.write(here, merged, seen)
    const { note } = await api.writeNote(token, tracked.id, place, merged, theirs.version)
    mirror.notes[path] = { id: note.id, version: note.version, hash: note.hash }
    return
  }
  if (carriedOwn(path)) {
    const both = withTasksOf(ours, sent)
    await there.write(here, both, seen)
    const { note } = await api.writeNote(token, tracked.id, place, both, theirs.version)
    mirror.notes[path] = { id: note.id, version: note.version, hash: note.hash }
    return
  }
  const hash = isString(theirs.hash) ? theirs.hash : ''
  const theirsHeld = { id: tracked.id, version: theirs.version, hash }
  if (await holdsSameWords(ours, hash)) {
    mirror.notes[path] = theirsHeld
    return
  }
  const rule = how.rule ?? DEFAULT_RULE
  if (rule === 'ask') {
    how.clashed?.({
      path: here,
      id: tracked.id,
      version: theirs.version,
      theirs: sent,
      at: Date.now(),
    })
    mirror.notes[path] = { ...theirsHeld, hash: '' }
    return
  }
  if (rule === 'newest') {
    if (isNumber(theirs.updatedAt) && (await theirsIsNewer(here, theirs.updatedAt))) {
      await there.write(here, sent, seen)
      mirror.notes[path] = theirsHeld
      return
    }
  } else {
    await there.keepBeside(here, sent)
  }
  const { note } = await api.writeNote(token, tracked.id, place, ours, theirs.version)
  mirror.notes[path] = { id: note.id, version: note.version, hash: note.hash }
}
