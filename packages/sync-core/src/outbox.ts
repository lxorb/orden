import { nameKey } from './tree'
import type { CreateOp, MkdirOp, Op } from './wire'

type Making = CreateOp | MkdirOp
type Binned = (id: string) => boolean
function isMaking(op: Op): op is Making {
  return op.t === 'create' || op.t === 'mkdir'
}
function recased(made: Making, op: Op): boolean {
  return made.t === 'create' && 'name' in op && op.name !== made.name && nameKey(op.name) === nameKey(made.name)
}
function apart<T extends Making>(made: T): T {
  const own = { ...made }
  delete own.mergeable
  return own
}
function neverMade(ops: readonly Op[], binned: Binned): Op[] {
  let left: Op[] = []
  let made = new Set<string>()
  const places = new Map<string, string | null>()
  const within = (id: string | null | undefined, folder: string, depth = 0): boolean =>
    id === folder || (id != null && depth <= places.size && within(places.get(id), folder, depth + 1))
  for (const op of ops) {
    left.push(op)
    if (isMaking(op)) made.add(op.id)
    if ('parent' in op) places.set(op.id, op.parent)
    if (op.t !== 'delete' || !made.has(op.id)) continue
    const gone = new Set([...places.keys()].filter((id) => within(id, op.id)))
    const own = left.filter((one) => gone.has(one.id))
    const first = ops.findIndex((one) => gone.has(one.id))
    const opens = (one: Op) =>
      'parent' in one &&
      one.parent !== null &&
      !made.has(one.parent) &&
      (binned(one.parent) || ops.slice(0, first).some(({ t }) => t === 'delete'))
    const alone =
      [...gone].every((id) => made.has(id)) &&
      !own.some(opens) &&
      !left.some((one) => 'parent' in one && gone.has(one.parent ?? '') && !gone.has(one.id)) &&
      !ops.slice(first).some(({ t }) => t === 'restore')
    if (!alone) continue
    left = left.filter((one) => !gone.has(one.id))
    made = new Set([...made].filter((id) => !gone.has(id)))
    for (const id of gone) places.delete(id)
  }
  return left
}
function asOne(first: Op, then: Op): Op | null {
  if (first.id !== then.id) return null
  if ((first.t === 'rename' && then.t === 'rename') || (first.t === 'place' && then.t === 'place')) {
    return { ...then, seen: Math.min(first.seen, then.seen) }
  }
  if (!isMaking(first) || recased(first, then)) return null
  const own = apart(first)
  if (then.t === 'rename') return { ...own, name: then.name }
  if (then.t !== 'move' || (first.parent !== null && first.parent !== then.parent)) return null
  const pos = then.pos ?? (then.parent === first.parent ? first.pos : undefined)
  delete own.pos
  return { ...own, parent: then.parent, name: then.name ?? first.name, ...(pos === undefined ? {} : { pos }) }
}
export function coalesce(ops: readonly Op[], binned: Binned = () => false): Op[] {
  const out: Op[] = []
  for (const op of neverMade(ops, binned)) {
    const last = out.at(-1)
    const one = last ? asOne(last, op) : null
    if (one) out.pop()
    out.push(one ?? op)
  }
  return out.map((op, at) => {
    if (!isMaking(op)) return op
    const acted = (one: Op) => one.id === op.id && ['rename', 'move', 'delete'].includes(one.t) && !recased(op, one)
    return out.slice(at + 1).some(acted) ? apart(op) : op
  })
}
