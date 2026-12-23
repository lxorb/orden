import { type FeedItem, inForeignCopy, PULL_BATCH, pullResponseOf } from '@orden/sync-core'
import * as Y from 'yjs'
import { owed, oweTogether } from '../../held-database/src/api'
import { log, pathKey } from '../../platform/src/api'
import type { Core } from './core'
import { deleted, intended, kindOfName } from './create'
import { fileOfUpdates, holdsDocument, shapeOf, unixLines } from './kinds'
import { folderOf, joined, type SpaceState } from './places'
import type { Looks } from './root-disk'
import type { EntryRow } from './store'
import type { World } from './world'

const EMPTY_SV = Y.encodeStateVector(new Y.Doc())
type Key = (path: string) => string
type Alive = () => boolean | Promise<boolean>
interface Stood {
  hash: string
  id: string | null
  at: string | null
}
export type Early = Readonly<Record<string, Stood>>
export interface Act {
  from: string
  to: string | null
  had: Readonly<Record<string, Pick<Stood, 'hash' | 'id'>>>
}
export interface Held {
  id: string
  path: string
  parent: string | null
  folder: boolean
}
export interface Done {
  to: string | null
  base: string | null
}
const movedTo = (path: string, from: string, to: string | null) =>
  to === null ? null : [to, ...path.split('/').slice(from.split('/').length)].join('/')
export function after(early: Early, { from, to, had }: Act, key: Key): Early {
  const next: Record<string, Stood> = { ...early }
  const first = new Map(Object.keys(early).map((path) => [key(path), path]))
  const now = new Map(Object.entries(early).map(([path, { at }]) => [key(at ?? ''), path]))
  for (const [path, one] of Object.entries(had)) {
    const was = first.get(key(path)) ?? path
    const back = !early[was] || (early[was].at === null && early[was].hash === one.hash)
    const stood = now.get(key(path)) ?? (back ? was : null)
    if (stood !== null) next[stood] = { ...one, ...early[stood], at: movedTo(path, from, to) }
  }
  return next
}
export function placesAfter(early: Early, key: Key): (path: string) => string | null | undefined {
  const known = new Map(Object.entries(early).map(([path, { at }]) => [key(path), at]))
  return (path) => {
    for (let up = path; up; up = folderOf(up)) {
      const at = known.get(key(up))
      if (at !== undefined) return movedTo(path, up, at)
    }
    return undefined
  }
}
function rowOf(early: Early, account: readonly Held[], key: Key) {
  const ids = new Set(account.map((one) => one.id))
  const rows = new Map(
    Object.entries(early).map(([from, { id, hash, at }]) => [
      id !== null && ids.has(id) ? `id:${id}` : key(from),
      { from, hash, to: at },
    ]),
  )
  return (one: Held) => (one.folder ? undefined : (rows.get(`id:${one.id}`) ?? rows.get(key(one.path))))
}
const left = (hash: string, now: string | undefined) => now === undefined || (!!now && !!hash && now !== hash)
export function judged(
  early: Early,
  account: readonly Held[],
  key: Key,
  standing: ReadonlyMap<string, string>,
  words: ReadonlyMap<string, string>,
  synced: (path: string) => string | undefined = () => undefined,
): Map<string, Done> {
  const out = new Map<string, Done>()
  const row = rowOf(early, account, key)
  const at = placesAfter(early, key)
  const stands = (path: string) => standing.get(key(path))
  const done = (from: string, hash: string, to: string | null) =>
    (to !== null && key(to) === key(from)) || (left(hash, stands(from)) && (to === null || stands(to) !== undefined))
  for (const one of account) {
    const of = row(one)
    if (!of || !done(of.from, of.hash, of.to)) continue
    const now = words.get(one.id)
    out.set(one.id, { to: of.to, base: now && (now === of.hash || now === synced(of.from)) ? now : null })
  }
  const known = (one: Held) => !!out.get(one.id) && out.get(one.id)?.base !== null
  for (const one of account) {
    const to = one.folder ? at(one.path) : undefined
    if (to === undefined || !done(one.path, '', to)) continue
    const inside = account.filter((file) => !file.folder && key(file.path).startsWith(key(`${one.path}/`)))
    const hers =
      to === null
        ? account.every((child) => child.parent !== one.id || known(child))
        : !inside.length || inside.some(known)
    if (hers) out.set(one.id, { to, base: '' })
  }
  return out
}
async function hashAt(
  world: Pick<World, 'digest'>,
  disk: Pick<Looks, 'look' | 'hashOf'>,
  path: string,
): Promise<string> {
  if (!holdsDocument(kindOfName(path))) return (await disk.hashOf(path)) ?? ''
  const seen = await disk.look(path)
  return seen.kind === 'text' ? world.digest(unixLines(seen.text)) : ''
}
export async function actOf(
  world: World,
  root: string,
  from: string,
  to: string | null,
  idAt: (path: string) => string | null,
): Promise<Act> {
  const disk = {
    look: (path: string) => world.disk.look(path),
    hashOf: async (path: string) => (await world.blobs?.hashOf?.(path)) ?? null,
  }
  const folder = (await world.disk.folder?.(world.join(root, from)).catch(() => false)) ?? false
  const listed = folder ? ((await world.list?.(root)) ?? []) : []
  const under = listed.filter((one) => pathKey(one.path, root).startsWith(pathKey(`${from}/`, root)))
  const had: Record<string, Pick<Stood, 'hash' | 'id'>> = {}
  for (const { path, dir } of [{ path: from, dir: folder }, ...under]) {
    const full = world.join(root, path)
    had[path] = { hash: dir ? '' : await hashAt(world, disk, full), id: idAt(full) }
  }
  return { from, to, had }
}
const rows = owed<Early>('early')
const kept = (space: string, next: (was: Early | undefined) => Early | undefined) =>
  oweTogether([rows.owing(space, '', next)]).catch((error: unknown) => {
    log('error', `sync: an act before the first sync not kept - ${String(error)}`)
  })
export async function doing<T>(space: string, root: string, act: Act, run: () => Promise<T>): Promise<T> {
  let before: Early = {}
  let wrote: Early = {}
  await kept(space, (was = {}) => (wrote = after((before = was), act, (path) => pathKey(path, root))))
  try {
    const ran = await run()
    await kept(space, (was) => was)
    return ran
  } catch (error) {
    await kept(space, (was) => {
      const undone = Object.entries(was ?? {}).flatMap(([path, one]) => {
        const mine = wrote[path] !== before[path] && wrote[path]?.at === one.at
        const back = mine ? before[path] : one
        return back ? [[path, back] as const] : []
      })
      return was && Object.fromEntries(undone)
    })
    throw error
  }
}
export async function earlyOf(space: string | null): Promise<{ at: number; value: Early } | null> {
  return (space === null ? undefined : (await rows.of(space))[0]) ?? null
}
export type EarlyOf = () => ReturnType<typeof earlyOf>
export function earlyOver(spaces: readonly (string | null)[]): Promise<void> {
  return oweTogether(spaces.flatMap((space) => (space === null ? [] : [rows.owing(space, '', () => undefined)])))
}
function accountHolds(space: SpaceState, items: ReadonlyMap<string, FeedItem>): Held[] {
  const pathOf = (id: string, depth = 0): string | null => {
    const item = items.get(id)
    if (!item || item.deleted || depth > items.size) return null
    if (item.parent === null) return space.spelled(item.name)
    const folder = pathOf(item.parent, depth + 1)
    return folder === null ? null : joined(folder, space.spelled(item.name))
  }
  const held = [...items.values()].flatMap(({ id, parent, kind }): Held[] => {
    const path = space.entries.get(id)?.deleted === false ? pathOf(id) : null
    return path === null ? [] : [{ id, parent, path, folder: kind === 'folder' }]
  })
  return held.sort((a, b) => b.path.length - a.path.length)
}
export async function doneEarly(
  core: Core,
  space: SpaceState,
  early: Early,
  items: ReadonlyMap<string, FeedItem>,
  synced: (path: string) => string | undefined,
  alive: Alive,
): Promise<ReadonlyMap<string, Done> | null> {
  const key = (path: string) => space.key(path)
  const full = (path: string) => core.world.join(space.row.root, path)
  const account = accountHolds(space, items)
  const at = placesAfter(early, key)
  const asked = account.flatMap(({ path, folder }) => (folder && at(path) !== undefined ? [path, at(path)] : []))
  const standing = new Map<string, string>()
  for (const path of [...Object.entries(early).flatMap(([from, one]) => [from, one.at]), ...asked]) {
    if (!path || standing.has(key(path)) || !(await space.disk.exists(full(path)))) continue
    standing.set(key(path), await hashAt(core.world, space.disk, full(path)))
  }
  const words = new Map<string, string>()
  const documents: { entry: EntryRow; item: FeedItem }[] = []
  for (const id of judged(early, account, key, standing, words).keys()) {
    const [entry, item] = [space.entries.get(id), items.get(id)]
    if (!entry || !item || entry.kind === 'folder') continue
    if (shapeOf(entry.kind)) documents.push({ entry, item })
    else words.set(id, item.hash)
  }
  const pulled = await wordsThere(core, space, documents, alive)
  return pulled ? judged(early, account, key, standing, new Map([...words, ...pulled]), synced) : null
}
export function told(
  core: Core,
  space: SpaceState,
  items: ReadonlyMap<string, FeedItem>,
  done: ReadonlyMap<string, Done>,
): void {
  const moves = [...done].flatMap(([id, { to, base }]) => {
    const entry = space.entries.get(id)
    return entry && to !== null && base !== null && !inForeignCopy(to) ? [{ entry, to }] : []
  })
  const left = new Set<string | null>()
  for (const { entry } of moves) {
    for (let up = entry.parent; up !== null && !left.has(up); up = space.entries.get(up)?.parent ?? null) left.add(up)
  }
  const deletes = (after: boolean) => {
    for (const [id, { to, base }] of done) {
      if (to !== null || left.has(id) !== after) continue
      const item = items.get(id)
      const seen = item?.kind === 'folder' ? space.row.cursor : (item?.seq ?? 0)
      deleted(core, space, id, base === null ? 0 : seen, 'person')
    }
  }
  deletes(false)
  for (const { entry, to } of moves.sort((a, b) => a.to.length - b.to.length)) intended(core, space, entry, to)
  deletes(true)
}
export async function wordsThere(
  core: Core,
  space: SpaceState,
  documents: readonly { entry: EntryRow; item: Pick<FeedItem, 'epoch'> }[],
  alive: Alive,
): Promise<ReadonlyMap<string, string> | null> {
  const words = new Map<string, string>()
  const pulled = await pullWhole(core, space, documents, alive, async ({ entry }, update) => {
    const now = fileOfUpdates(shapeOf(entry.kind) ?? 'words', update)
    words.set(entry.id, await core.world.digest(unixLines(now)))
  })
  return pulled ? words : null
}
export async function pullWhole<T extends { entry: EntryRow; item: Pick<FeedItem, 'epoch'> }>(
  core: Core,
  space: SpaceState,
  needs: readonly T[],
  alive: Alive,
  each: (one: T, update: Uint8Array, seq: number) => Promise<void>,
): Promise<boolean> {
  for (let at = 0; at < needs.length; at += PULL_BATCH) {
    let batch = needs.slice(at, at + PULL_BATCH)
    while (batch.length) {
      const reply = await core.world.account.ask(
        'pull',
        {
          docs: batch.map((one) => ({
            id: one.entry.id,
            epoch: one.item.epoch ?? 1,
            sv: EMPTY_SV,
          })),
          part: true,
        },
        space.id,
      )
      if (reply === null || !(await alive())) return false
      const answered = new Map((pullResponseOf(reply)?.docs ?? []).map((doc) => [doc.id, doc]))
      for (const one of batch) {
        const whole = answered.get(one.entry.id)
        if (whole && 'update' in whole) await each(one, whole.update, whole.seq)
      }
      const left = batch.filter((one) => !answered.has(one.entry.id))
      if (left.length === batch.length) return false
      batch = left
    }
  }
  return true
}
