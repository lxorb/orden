import { coalesce } from '../src/outbox'
import { applyOp, contentChanged, nameKey, type TreeEntry, type TreeState, treeState } from '../src/tree'
import type { Op, OpResult } from '../src/wire'

type Who = 0 | 1
export type Start = Pick<TreeEntry, 'id' | 'kind' | 'parent' | 'name' | 'deleted'>
type Local =
  | { t: 'make' | 'mkdir'; into: string | null; name: string }
  | { t: 'rename'; id: string; name: string }
  | { t: 'move'; id: string; into: string | null }
  | { t: 'delete' | 'restore' | 'write' | 'place'; id: string }
type Talk = 'sync' | 'lost' | 'hear'
interface Queued {
  op: Op
  saw: readonly string[]
  answer?: OpResult
}
interface Device {
  who: Who
  cursor: number
  known: readonly TreeEntry[]
  queue: readonly Queued[]
  typed: readonly { id: string; seen: number; sent?: boolean }[]
  made: number
  ops: number
}
interface Deed {
  id: string
  by: Who
  at: number
  what: 'words' | 'put' | 'back' | 'open'
  settled: boolean
}
interface Went {
  id: string
  through: string
  at: number
}
interface Account {
  entries: readonly TreeEntry[]
  cursor: number
  deeds: readonly Deed[]
  went: readonly Went[]
}
class Broken extends Error {}
const NAMES = ['a', 'b']
const nameOf = (who: Who) => `d${String(who)}`
const treeOf = (entries: readonly TreeEntry[], cursor: number) =>
  treeState(
    entries.map((entry) => ({ ...entry })),
    cursor,
  )
const heard = ({ id, kind, parent, name, deleted, seq, pos }: TreeEntry): TreeEntry => ({
  ...{ id, kind, parent, name, deleted, seq, docSeq: 0 },
  ...(pos === undefined ? {} : { pos }),
})
const isGone = (result: unknown) => JSON.stringify(result).includes('"refused":"gone"')
const own = (op: Op): Op => {
  const plain = { ...op }
  if (plain.t === 'create' || plain.t === 'mkdir') delete plain.mergeable
  return plain
}
function shown(device: Device): TreeState {
  const state = treeOf(device.known, device.cursor)
  for (const { op } of device.queue) applyOp(state, own(op), { role: 'owner', device: nameOf(device.who) })
  return state
}
function above(entries: ReadonlyMap<string, TreeEntry>, id: string): string[] {
  const out: string[] = []
  for (let at = entries.get(id)?.parent ?? null; at !== null; at = entries.get(at)?.parent ?? null) {
    if (out.includes(at)) throw new Broken(`${id} is inside itself`)
    out.push(at)
  }
  return out
}
const within = (entries: ReadonlyMap<string, TreeEntry>, folder: string) => (id: string) =>
  id === folder || above(entries, id).includes(folder)
function whole(state: TreeState) {
  const taken = new Set<string>()
  for (const entry of state.entries.values()) {
    if (entry.deleted) continue
    const name = `${entry.parent ?? ''}/${nameKey(entry.name)}`
    if (taken.has(name)) throw new Broken(`two are named ${name}`)
    taken.add(name)
    above(state.entries, entry.id)
    const folder = entry.parent === null ? null : state.entries.get(entry.parent)
    if (folder && (folder.kind !== 'folder' || folder.deleted)) throw new Broken(`${entry.id} is in no live folder`)
  }
}
const place = ({ id, parent, name, deleted, pos }: TreeEntry) =>
  `${id}:${parent ?? ''}/${name}${pos ?? ''}${deleted ? ' deleted' : ''}`
const said = (entries: Iterable<TreeEntry>, all = false) =>
  Array.from(entries)
    .filter((entry) => all || !entry.deleted)
    .map(place)
    .sort()
    .join(', ')
function choices(device: Device, most: number): Local[] {
  const out: Local[] = []
  const state = shown(device)
  const all = [...state.entries.values()]
  const live = all.filter((entry) => !entry.deleted)
  const folders = [null, ...live.filter((entry) => entry.kind === 'folder').map((entry) => entry.id)]
  if (device.made < most) {
    for (const into of folders) out.push({ t: 'make', into, name: 'a' }, { t: 'mkdir', into, name: 'a' })
  }
  for (const { id, kind, name, parent, pos } of live) {
    for (const one of NAMES) if (one !== name) out.push({ t: 'rename', id, name: one })
    for (const into of folders) {
      if (into !== parent && (into === null || !within(state.entries, id)(into))) out.push({ t: 'move', id, into })
    }
    out.push({ t: 'delete', id })
    if (pos === undefined) out.push({ t: 'place', id })
    if (kind !== 'folder' && !device.typed.some((one) => one.id === id)) out.push({ t: 'write', id })
  }
  for (const { id, deleted } of all) if (deleted) out.push({ t: 'restore', id })
  return out
}
function done(device: Device, step: Local, joins: boolean): Device {
  if (step.t === 'write') return { ...device, typed: [...device.typed, { id: step.id, seen: device.cursor }] }
  const state = shown(device)
  const base = { op: `${nameOf(device.who)}.${String(device.ops)}`, seen: device.cursor }
  const queued = (op: Op, next: Partial<Device> = {}, saw: readonly string[] = []): Device => {
    const result = applyOp(state, own(op), { role: 'owner', device: nameOf(device.who) })
    const named = 'name' in op && 'name' in result ? { ...op, name: result.name } : op
    return { ...device, queue: [...device.queue, { op: named, saw }], ops: device.ops + 1, ...next }
  }
  switch (step.t) {
    case 'make':
    case 'mkdir': {
      const made = { ...base, id: `${nameOf(device.who)}n${String(device.made)}`, parent: step.into, name: step.name }
      const op: Op =
        step.t === 'make'
          ? { ...made, t: 'create', kind: 'note', ...(joins ? { mergeable: { text: '' } } : {}) }
          : { ...made, t: 'mkdir', ...(joins ? { mergeable: true } : {}) }
      return queued(op, { made: device.made + 1 })
    }
    case 'rename':
      return queued({ ...base, t: 'rename', id: step.id, name: step.name })
    case 'move': {
      const name = state.entries.get(step.id)?.name ?? ''
      return queued({ ...base, t: 'move', id: step.id, parent: step.into, name })
    }
    case 'place':
      return queued({ ...base, t: 'place', id: step.id, pos: 'V' })
    case 'restore':
      return queued({ ...base, t: 'restore', id: step.id })
    case 'delete': {
      const known = new Map(device.known.map((entry) => [entry.id, entry]))
      const inside = within(state.entries, step.id)
      const saw = [...state.entries.values()].filter((one) => !one.deleted && inside(one.id)).map((one) => one.id)
      const seen = device.queue
        .filter(({ op }) => op.t === 'delete' && (inside(op.id) || within(known, step.id)(op.id)))
        .reduce((least, { op }) => Math.min(least, op.seen), device.cursor)
      const typed = device.typed.filter(({ id }) => !saw.includes(id))
      return queued({ ...base, t: 'delete', id: step.id, seen }, { typed }, saw)
    }
  }
}
function folded(device: Device): Queued[] {
  const waiting = device.queue.filter((one) => !one.answer)
  const deleted = new Set(device.known.filter((entry) => entry.deleted).map((entry) => entry.id))
  const ops = coalesce(
    waiting.map((one) => one.op),
    (id) => deleted.has(id),
  )
  const from = new Map(waiting.map((one) => [one.op.op, one.saw]))
  return [...device.queue.filter((one) => one.answer), ...ops.map((op) => ({ op, saw: from.get(op.op) ?? [] }))]
}
function talked(account: Account, device: Device, how: Talk): [Account, Device] {
  const { who, cursor } = device
  const me = nameOf(who)
  const state = treeOf(account.entries, account.cursor)
  const hears = (): Device => {
    const known = new Map(device.known.map((entry) => [entry.id, entry]))
    for (const entry of state.entries.values()) if (entry.seq > cursor) known.set(entry.id, heard(entry))
    return { ...device, cursor: state.cursor, known: [...known.values()] }
  }
  if (how === 'hear') return [account, hears()]
  let deeds = [...account.deeds]
  const went = new Map(account.went.map((one) => [one.id, one]))
  const binned = new Set(account.entries.filter((entry) => entry.deleted).map((entry) => entry.id))
  const gone = new Set<string>()
  const joined = new Map<string, string>()
  const real = (id: string) => joined.get(id) ?? id
  const queue = folded(device)
  const restores = queue.some(({ op }) => op.t === 'restore')
  const heed = <T>(t: Op['t'] | 'write', id: string, seen: number, into: string | null, act: () => T, del?: Queued) => {
    const was = new Map([...state.entries].map(([one, entry]) => [one, { ...entry }]))
    const from = state.cursor
    const wentBefore = new Map(went)
    const lost = (one: string) => (was.get(one)?.deleted ? wentBefore.get(one) : undefined)
    const unseen = (one: string, what: Deed['what']) =>
      deeds.some((deed) => deed.id === one && deed.what === what && deed.by !== who && deed.at > seen)
    const isBack = (one: string) =>
      unseen(one, 'back') || (unseen(one, 'open') && (wentBefore.get(one)?.at ?? 0) <= seen)
    const held = was.has(id) ? [...was.keys()].filter(within(was, id)) : []
    const takenOut = (one: string) => {
      const how = lost(one)
      if (t !== 'move' || into === was.get(id)?.parent || !how || !held.includes(one)) return false
      return how.at > seen && !held.includes(how.through)
    }
    const result = act()
    whole(state)
    const wanted = t === 'write' || t === 'restore' ? id : into
    const near = wanted === null || isGone(result) ? [] : [wanted, ...above(state.entries, wanted)]
    const isLive = (one: string) => state.entries.get(one)?.deleted === false
    for (const one of isGone(result) && !takenOut(id) ? [] : held) {
      const over = one === id ? [] : above(was, one).slice(0, above(was, one).indexOf(id) + 1)
      if (takenOut(one) && !isLive(one) && over.every(isLive) && !JSON.stringify(result).includes('cycle')) {
        throw new Broken(`${one} was moved out in vain`)
      }
    }
    const restored = (one: string) =>
      t === 'restore' && (one === id || (held.includes(one) && !!lost(one) && lost(one)?.at === lost(id)?.at))
    const inside = del && !isGone(result) ? held : []
    const stands = (one: string, entry: string) =>
      (unseen(one, 'words') && within(was, entry)(one)) ||
      ((isBack(one) || (one !== id && unseen(one, 'put'))) && (within(was, entry)(one) || within(was, one)(entry)))
    for (const entry of state.entries.values()) {
      const had = was.get(entry.id)
      if (inside.includes(entry.id) && !entry.deleted && !inside.some((one) => stands(one, entry.id)))
        throw new Broken(`${entry.id} stays though ${me} deleted it and nobody wrote in it or put it there`)
      if (had && place(had) !== place(entry) && entry.seq <= from) throw new Broken(`${entry.id} changed unheard`)
      if (had && !had.deleted && entry.deleted) {
        if (!del) throw new Broken(`${entry.id} went and nobody deleted it`)
        if (!binned.has(entry.id) && !device.queue.some((one) => one.saw.map(real).includes(entry.id)))
          throw new Broken(`${entry.id} went and ${me} never saw it there`)
        const unheard = (deed: Deed) =>
          !deed.settled && deed.by !== who && deed.at > seen && (deed.what === 'words' || deed.what === 'back')
        if (deeds.some((deed) => deed.id === entry.id && unheard(deed)))
          throw new Broken(`${entry.id} went and ${me} never saw its words or that it was back`)
        deeds = deeds.map((deed) => (deed.id === entry.id ? { ...deed, settled: true } : deed))
        went.set(entry.id, { id: entry.id, through: id, at: state.cursor })
      }
      if (had?.deleted && entry.deleted) {
        if (!del && entry.by !== had.by) throw new Broken(`${me} is told to have deleted ${entry.id}`)
        const [one, target] = [lost(entry.id), lost(id)]
        if (del && held.includes(entry.id) && target && target.through !== id && one?.at === target.at) {
          went.set(entry.id, { id: entry.id, through: id, at: state.cursor })
        }
      }
      if (had?.deleted && !entry.deleted) {
        const asked = near.includes(entry.id) || restored(entry.id) || takenOut(entry.id)
        if (!asked) {
          throw new Broken(`${entry.id} came back by a ${t} that did not ask for it`)
        }
        if (!near.includes(entry.id) && gone.has(entry.id)) {
          throw new Broken(`${entry.id} came back though ${me} had just deleted it`)
        }
        if (had.seq <= seen && !restores) throw new Broken(`${entry.id} came back though ${me} knew it was deleted`)
      }
      if (entry.deleted) continue
      gone.delete(entry.id)
      const did = (what: Deed['what']) => deeds.push({ id: entry.id, by: who, at: entry.seq, what, settled: false })
      if (restored(entry.id)) did('back')
      else if (had?.parent !== entry.parent) did('put')
      else if (had.deleted && near.includes(entry.id)) did('open')
    }
    return result
  }
  const answered = queue.map((one): Queued => {
    const { op, answer } = one
    if (answer) {
      if ('merged' in answer) joined.set(op.id, answer.merged)
      state.done.set(op.op, answer)
      const before = JSON.stringify([...state.entries.values()])
      const again = applyOp(state, op, { role: 'owner', device: me })
      if (again !== answer || JSON.stringify([...state.entries.values()]) !== before) {
        throw new Broken(`${op.op} counted twice`)
      }
      return one
    }
    const result = heed(
      op.t,
      real(op.id),
      op.seen,
      'parent' in op && op.parent !== null ? real(op.parent) : null,
      () => applyOp(state, op, { role: 'owner', device: me }),
      op.t === 'delete' ? one : undefined,
    )
    if ('merged' in result) joined.set(op.id, result.merged)
    if (op.t === 'delete' && 'ok' in result) gone.add(real(op.id))
    if ('refused' in result && (op.t === 'create' || op.t === 'mkdir')) throw new Broken(`${op.id} was not made`)
    if (op.t === 'delete' && !isGone(result) && 'ok' in result !== state.entries.get(real(op.id))?.deleted) {
      throw new Broken(`${me} was told wrong whether ${op.id} went`)
    }
    return { ...one, answer: result }
  })
  const latest = () =>
    deeds.filter(
      (deed, at) =>
        !deeds
          .slice(at + 1)
          .some(
            (then) =>
              then.id === deed.id && then.by === deed.by && then.what === deed.what && then.settled === deed.settled,
          ),
    )
  const now = (): Account => {
    return { entries: [...state.entries.values()], cursor: state.cursor, deeds: latest(), went: [...went.values()] }
  }
  for (const { id: typed, seen, sent } of device.typed) {
    if (sent) continue
    const id = real(typed)
    heed('write', id, seen, null, () => contentChanged(state, id, me))
    if (state.entries.get(id)?.deleted !== false) throw new Broken(`words written in ${id} are in no live note`)
    deeds.push({ id, by: who, at: state.cursor, what: 'words', settled: false })
  }
  if (how === 'lost') {
    const typed = device.typed.map((one) => ({ ...one, sent: true }))
    return [now(), { ...device, queue: answered, typed }]
  }
  const news = [...device.queue.map(({ op }) => op.seen), ...device.typed.map(({ seen }) => seen), cursor]
  if (
    !device.queue.some((one) => one.answer) &&
    !device.typed.some((one) => one.sent) &&
    news.every((seen) => seen === account.cursor)
  ) {
    const here = shown(device).entries
    const back = (entry: TreeEntry) => restores && binned.has(entry.id) && here.get(entry.id)?.deleted !== false
    const [was, is] = [said(here.values()), said([...state.entries.values()].filter((entry) => !back(entry)))]
    if (was !== is) throw new Broken(`${me} alone showed ${was} and it became ${is}`)
  }
  return [now(), { ...hears(), queue: [], typed: [], ops: 0 }]
}
class Table<T> {
  private readonly ids = new Map<string, number>()
  private readonly all: T[] = []
  id(value: T): number {
    const key = JSON.stringify(value)
    const had = this.ids.get(key)
    if (had !== undefined) return had
    this.ids.set(key, this.all.length)
    return this.all.push(value) - 1
  }
  at(id: number): T {
    const value = this.all[id]
    if (value === undefined) throw new Error(`nothing at ${String(id)}`)
    return value
  }
}
function kept<T>(make: (one: number, other: number) => T): (one: number, other: number) => T {
  const known = new Map<number, T>()
  return (one, other) => {
    const key = one * 2 ** 24 + other
    const had = known.get(key)
    if (had !== undefined) return had
    const made = make(one, other)
    known.set(key, made)
    return made
  }
}
function attempt<T>(act: () => T): T | Broken {
  try {
    return act()
  } catch (error) {
    if (error instanceof Broken) return error
    throw error
  }
}
type World = readonly [account: number, first: number, second: number]
export function everyOrder(
  start: readonly Start[],
  depth: number,
  most: { made: number; joins: boolean; broken: number; only?: readonly Local['t'][] },
) {
  const accounts = new Table<Account>()
  const devices = new Table<Device>()
  const entries = start.map((entry, at): TreeEntry => {
    return { ...entry, seq: at + 1, docSeq: 0, ...(entry.deleted ? { deletedIn: at + 1 } : {}) }
  })
  const cursor = entries.length
  const fresh = (who: Who) =>
    devices.id({ who, cursor, known: entries.map(heard), queue: [], typed: [], made: 0, ops: 0 })
  const locals = kept((device) =>
    choices(devices.at(device), most.made)
      .filter((step) => most.only?.includes(step.t) ?? true)
      .map((step) => ({ step, next: attempt(() => devices.id(done(devices.at(device), step, most.joins))) })),
  )
  const talk = (how: Talk) =>
    kept((account, device) =>
      attempt((): readonly [number, number] => {
        const [then, now] = talked(accounts.at(account), devices.at(device), how)
        return [accounts.id(then), devices.id(now)]
      }),
    )
  const talks = { sync: talk('sync'), lost: talk('lost'), hear: talk('hear') }
  const withDevice = (world: World, who: Who, device: number, account = world[0]): World =>
    who === 0 ? [account, device, world[2]] : [account, world[1], device]
  const after = (world: World, who: Who, how: Talk): World | Broken => {
    const next = talks[how](world[0], world[who + 1] ?? 0)
    return next instanceof Broken ? next : withDevice(world, who, next[1], next[0])
  }
  const agrees = kept((account, device) =>
    said(devices.at(device).known, true) === said(accounts.at(account).entries, true)
      ? null
      : new Broken('a device holds another tree than the account'),
  )
  const settled = (world: World): Broken | null => {
    let now = world
    for (const who of [0, 1, 0] as const) {
      const next = after(now, who, 'sync')
      if (next instanceof Broken) return next
      now = next
    }
    return agrees(now[0], now[1]) ?? agrees(now[0], now[2])
  }
  const went = entries.filter((one) => one.deleted).map(({ id, seq }) => ({ id, through: id, at: seq }))
  const begun: World = [accounts.id({ entries, cursor, deeds: [], went }), fresh(0), fresh(1)]
  const seen = new Set([begun.join()])
  const broken = new Map<string, string>()
  let edge: { world: World; steps: readonly string[] }[] = [{ world: begun, steps: [] }]
  for (let level = 0; level < depth && broken.size < most.broken; level++) {
    const next: typeof edge = []
    for (const { world, steps } of edge) {
      const reach = (then: World | Broken, step: string) => {
        if (!(then instanceof Broken)) {
          const key = then.join()
          if (seen.has(key)) return
          seen.add(key)
          next.push({ world: then, steps: [...steps, step] })
        }
        const why = then instanceof Broken ? then : settled(then)
        if (why && !broken.has(why.message)) broken.set(why.message, [why.message, ...steps, step].join('\n  '))
      }
      for (const who of level === 0 ? ([0] as const) : ([0, 1] as const)) {
        for (const { step, next: device } of locals(world[who + 1] ?? 0, 0)) {
          const then = device instanceof Broken ? device : withDevice(world, who, device)
          reach(then, `${nameOf(who)} ${Object.values(step).join(' ')}`)
        }
        for (const how of ['sync', 'lost', 'hear'] as const) reach(after(world, who, how), `${nameOf(who)} ${how}`)
      }
    }
    edge = next
  }
  return { worlds: seen.size, broken: [...broken.values()] }
}
