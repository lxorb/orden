import { type FeedItem, PULL_BATCH, pullResponseOf } from '@orden/sync-core'
import * as Y from 'yjs'
import type { Core } from './core'
import { deleted, kindOfName } from './create'
import { fileOfUpdates, holdsDocument, shapeOf, unixLines } from './kinds'
import { folderOf, joined, type SpaceState } from './places'
import type { Early } from './records'
import type { RootDisk } from './root-disk'
import type { EntryRow } from './store'

const EMPTY_SV = Y.encodeStateVector(new Y.Doc())
type Deletes = ReadonlyMap<string, Early>
type Key = (path: string) => string
export interface Held {
  id: string
  path: string
  parent: string | null
  folder: boolean
}
export function wentEarly(early: Deletes, key: Key): (path: string) => boolean {
  const went = new Set([...early.keys()].map(key))
  return (path) => {
    for (let at = key(path); at; at = folderOf(at)) if (went.has(at)) return true
    return false
  }
}
function rowOf(early: Deletes, account: readonly Held[], key: Key) {
  const ids = new Set(account.map((one) => one.id))
  const rows = new Map(
    [...early].map(([path, { id, hash }]) => [id !== null && ids.has(id) ? `id:${id}` : key(path), { path, hash }]),
  )
  return (one: Held) => (one.folder ? undefined : (rows.get(`id:${one.id}`) ?? rows.get(key(one.path))))
}
const left = (hash: string, now: string | undefined) => now === undefined || (!!now && !!hash && now !== hash)
export function judged(
  early: Deletes,
  account: readonly Held[],
  key: Key,
  standing: ReadonlyMap<string, string>,
  words: ReadonlyMap<string, string>,
  synced: (path: string) => string | undefined = () => undefined,
): Map<string, boolean> {
  const out = new Map<string, boolean>()
  const row = rowOf(early, account, key)
  const went = wentEarly(early, key)
  for (const one of account) {
    const of = row(one)
    if (!of || !left(of.hash, standing.get(key(of.path)))) continue
    const now = words.get(one.id)
    out.set(one.id, !!now && (now === of.hash || now === synced(of.path)))
  }
  for (const one of account) {
    if (!one.folder || !went(one.path) || standing.has(key(one.path))) continue
    if (!account.some((inside) => inside.parent === one.id && !out.get(inside.id))) out.set(one.id, true)
  }
  return out
}
async function hashAt({ world }: Core, space: SpaceState, disk: RootDisk, path: string): Promise<string> {
  const full = world.join(space.row.root, path)
  if (!holdsDocument(kindOfName(path))) return (await disk.hashOf(full)) ?? ''
  const seen = await disk.look(full)
  return seen.kind === 'text' ? world.digest(unixLines(seen.text)) : ''
}
export async function going(core: Core, space: SpaceState, path: string): Promise<Deletes> {
  const under = space.key(`${path}/`)
  const look = await space.disk.lookedAt(async (disk) => {
    const folder = await disk.folder(core.world.join(space.row.root, path))
    const listed = folder ? ((await disk.list()) ?? []) : []
    const inside = listed.filter((one) => !one.dir && space.key(one.path).startsWith(under))
    const gone = new Map<string, Early>()
    for (const one of [path, ...inside.map((file) => file.path)]) {
      gone.set(one, { hash: await hashAt(core, space, disk, one), id: space.at(one)?.id ?? null })
    }
    return gone
  })
  return look?.seen ?? new Map([[path, { hash: '', id: null }]])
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
export async function deletedEarly(
  core: Core,
  space: SpaceState,
  early: Deletes,
  items: ReadonlyMap<string, FeedItem>,
  synced: (path: string) => string | undefined,
  alive: () => boolean,
): Promise<ReadonlyMap<string, boolean> | null> {
  if (!early.size) return new Map()
  const key = (path: string) => space.key(path)
  const full = (path: string) => core.world.join(space.row.root, path)
  const account = accountHolds(space, items)
  const standing = new Map<string, string>()
  for (const path of early.keys()) {
    if ((await space.disk.look(full(path))).kind === 'gone') continue
    standing.set(key(path), await hashAt(core, space, space.disk, path))
  }
  const went = wentEarly(early, key)
  for (const { path, folder } of account) {
    if (folder && went(path) && (await space.disk.exists(full(path)))) standing.set(key(path), '')
  }
  const words = new Map<string, string>()
  const documents: { entry: EntryRow; item: FeedItem }[] = []
  for (const id of judged(early, account, key, standing, words).keys()) {
    const [entry, item] = [space.entries.get(id), items.get(id)]
    if (!entry || !item || entry.kind === 'folder') continue
    if (shapeOf(entry.kind)) documents.push({ entry, item })
    else words.set(id, item.hash)
  }
  const pulled = await pullWhole(core, space, documents, alive, async ({ entry }, update) => {
    const now = fileOfUpdates(shapeOf(entry.kind) ?? 'words', update)
    words.set(entry.id, await core.world.digest(unixLines(now)))
  })
  return pulled && alive() ? judged(early, account, key, standing, words, synced) : null
}
export function deletesTold(
  core: Core,
  space: SpaceState,
  items: ReadonlyMap<string, FeedItem>,
  gone: ReadonlyMap<string, boolean>,
): void {
  for (const [id, known] of gone) {
    const item = items.get(id)
    const seen = item?.kind === 'folder' ? space.row.cursor : (item?.seq ?? 0)
    deleted(core, space, id, known ? seen : 0, 'person')
  }
}
export async function pullWhole<T extends { entry: EntryRow; item: FeedItem }>(
  core: Core,
  space: SpaceState,
  needs: readonly T[],
  alive: () => boolean,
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
      if (!alive() || reply === null) return false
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
