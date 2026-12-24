import { applyOp, type Op } from '@orden/sync-core'
import { holderOf } from '@orden/markdown/pages'
import { judgeRoot } from '../../platform/src/api'
import { Core } from './core'
import { kindOfName, made, type Ready } from './create'
import { holdsDocument, unixLines } from './kinds'
import { madeAnew, readiedAnew, refused, settleDisk, type Passed, unfiled, unpassed } from './pass'
import type { SpaceState } from './places'
import { carriedKey } from './records'
import { loserKeptHere } from './rejoin'
import { get, scan, type SyncStore } from './store'
import { Turn, unlessOver } from './turn'
import { wordsToKeep } from './world'

export const LOCAL_STORE = 'local'
const PREFIX = 'local-'
export function isLocal(spaceId: string): boolean {
  return spaceId.startsWith(PREFIX)
}
export function localSpaceId(random: () => number): string {
  let out = PREFIX
  for (let part = 0; part < 4; part += 1) {
    out += Math.floor(random() * 0x100000000)
      .toString(16)
      .padStart(8, '0')
  }
  return out
}
const ROUNDS = 4
export async function localFirst(
  core: Core,
  space: SpaceState,
  carried: ReadonlyMap<string, string> = new Map(),
): Promise<boolean> {
  const life = core.life
  const look = await space.disk.lookedAt((disk) => disk.list())
  const mark = look && judgeRoot(space.row.root, {}, look.now, 0, 0, true)
  if (!mark) return false
  core.rootSeen(space, mark)
  const everything = look.seen
  const notes = new Set(everything.filter((one) => !one.dir).map((one) => space.key(one.path)))
  const listing = everything
    .filter((one) => {
      const holder = one.dir ? null : holderOf(one.path)
      return holder === null || !notes.has(space.key(holder))
    })
    .sort((a, b) => a.path.split('/').length - b.path.split('/').length)
  for (const one of listing) {
    if (core.life !== life) return false
    const full = core.world.join(space.row.root, one.path)
    await core.oneAt(full, async () => {
      const id = carried.get(space.key(one.path))
      if (space.heldAt(one.path) || (id === undefined && space.leavesOut(one.path))) return
      const document = !one.dir && holdsDocument(kindOfName(one.path))
      const kept = document ? await wordsToKeep(space.disk, full) : {}
      if (kept === null) return
      const text = kept.text
      await made(core, space, {
        path: one.path,
        folder: one.dir,
        ...(id === undefined || core.entry(id) ? {} : { id }),
        ...(text === undefined ? {} : { text: unixLines(text) }),
      })
    })
  }
  if (!(await space.disk.here())) return false
  await core.commit()
  return core.life === life
}
export async function localPass(core: Core, space: SpaceState): Promise<Passed> {
  const passed = unpassed()
  await unlessOver(passing(new Turn(core, space), passed), undefined)
  return passed
}
async function passing(turn: Turn, passed: Passed): Promise<void> {
  const { core, space } = turn
  core.flush()
  await turn.commit()
  for (let round = 0; round < ROUNDS && space.outbox.some((one) => !round || one.record.t === 'op'); round += 1) {
    await applied(core, space)
    await turn.commit()
  }
  await settleDisk(core, space)
  if (await space.disk.here()) await unfiled(core, space)
  await turn.commit()
  passed.pushed = await confirmed(core, space)
  turn.goesOn()
  passed.finished = true
}
const makes = (op: Op) => op.t === 'create' || op.t === 'mkdir'
function applying(core: Core, space: SpaceState) {
  const state = space.confirmed()
  const device = core.device
  for (const entry of state.entries.values()) entry.by = device
  const refusals: [Op, string][] = []
  for (const { record } of space.outbox) {
    if (record.t !== 'op') continue
    const op = { ...record.op, seen: state.cursor }
    if (op.t === 'create' || op.t === 'mkdir') delete op.mergeable
    const result = applyOp(state, op, { role: 'owner', device })
    if ('refused' in result) refusals.push([op, result.refused])
  }
  return { state, refusals }
}
async function applied(core: Core, space: SpaceState): Promise<void> {
  for (const one of [...space.outbox]) {
    if (one.record.t !== 'keep') continue
    if (!(await loserKeptHere(space, one.record))) continue
    space.outbox = space.outbox.filter((other) => other !== one)
  }
  const ready = new Map<string, Ready | null>()
  const unready = () =>
    applying(core, space).refusals.find(
      ([op, why]) => why === 'gone' && (makes(op) || op.t === 'restore') && !ready.has(op.op),
    )
  for (let next = unready(); next; next = unready()) ready.set(next[0].op, await readiedAnew(core, space, next[0]))
  const { state, refusals } = applying(core, space)
  space.outbox = space.outbox.filter(({ record }) => record.t === 'keep')
  for (const { id, parent, name, deleted, seq } of state.entries.values()) {
    const entry = space.entries.get(id)
    if (!entry) continue
    if (entry.seq === seq && entry.parent === parent && entry.name === name && entry.deleted === deleted) continue
    space.put(entry, { parent, name, deleted, seq })
  }
  space.says({ cursor: state.cursor })
  space.changed()
  for (const [op, why] of refusals) {
    if (why === 'gone' && makes(op)) madeAnew(core, space, op, ready.get(op.op) ?? null)
    else refused(core, space, op, why, ready.get(op.op) ?? null)
  }
  space.changed()
}
async function confirmed(core: Core, space: SpaceState): Promise<number> {
  let count = 0
  for (const entry of space.entries.values()) {
    if (!Core.isDocument(entry) || !space.isLive(entry.id)) continue
    if (!core.hasPending(entry.id) || core.isHeld(entry.id)) continue
    const doc = await core.doc(entry.id)
    if (!doc) continue
    doc.flush()
    if (!doc.outgoing(() => core.nextId('p'))) continue
    doc.confirmFlight(doc.seq + 1)
    count += 1
  }
  await core.commit()
  return count
}
const FROM = 'from:'
const ID = /^[0-9A-Za-z-]{1,64}$/
export async function carriedIds(
  store: Pick<SyncStore, 'read'>,
  which: (spaceId: string) => boolean = isLocal,
  account?: string,
): Promise<Map<string, string>> {
  const [spaces, entries, meta] = await store.read([scan('spaces'), scan('entries'), scan('meta')])
  const elsewhere = new Map<string, Set<string>>()
  for (const row of meta) {
    if (!row.key.startsWith(FROM) || typeof row.value !== 'string') continue
    const from = fromOf(row.value)
    if (from && from.account !== account) elsewhere.set(row.key.slice(FROM.length), from.ids)
  }
  const out = new Map<string, string>()
  for (const space of spaces) {
    if (!which(space.space_id)) continue
    const away = elsewhere.get(space.root)
    const ids: Record<string, string> = {}
    for (const entry of entries) {
      if (entry.space_id !== space.space_id || entry.deleted || !entry.local_path) continue
      if (away?.has(entry.id)) continue
      ids[entry.local_path] = entry.id
    }
    if (Object.keys(ids).length) out.set(space.root, JSON.stringify(ids))
  }
  return out
}
function fromOf(value: string): { account: string; ids: Set<string> } | null {
  try {
    const read: unknown = JSON.parse(value)
    if (typeof read !== 'object' || read === null) return null
    const { account, ids } = read as { account?: unknown; ids?: unknown }
    if (typeof account !== 'string' || !Array.isArray(ids)) return null
    return { account, ids: new Set(ids.filter((id): id is string => typeof id === 'string')) }
  } catch {
    return null
  }
}
export function carriedKept({ owe }: Pick<Core, 'owe'>, carried: ReadonlyMap<string, string>, account?: string): void {
  const keeps = (key: string, value: string) => owe('meta', key, () => ({ key, value }))
  for (const [root, ids] of carried) {
    keeps(carriedKey(root), ids)
    if (account === undefined) continue
    const from = { account, ids: Object.values(JSON.parse(ids) as Record<string, string>) }
    keeps(`${FROM}${root}`, JSON.stringify(from))
  }
}
export async function carriedFor(
  store: Pick<SyncStore, 'read'>,
  root: string,
  key: (path: string) => string,
): Promise<Map<string, string>> {
  const [row] = await store.read([get('meta', carriedKey(root))])
  const out = new Map<string, string>()
  if (typeof row?.value !== 'string') return out
  try {
    const ids: unknown = JSON.parse(row.value)
    if (typeof ids !== 'object' || ids === null) return out
    for (const [path, id] of Object.entries(ids)) {
      if (typeof id === 'string' && ID.test(id)) out.set(key(path), id)
    }
  } catch {
    // Not what was written: nothing carried, and every stray is made under a new id.
  }
  return out
}
