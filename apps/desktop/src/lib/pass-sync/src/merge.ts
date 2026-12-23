import { isFields } from '@orden/pass/shape'
import type { Attachment, Content, Envelope } from '@orden/pass/types'

type Side = 'mine' | 'theirs'
export interface Merged {
  envelope: Envelope
  lost: Side | null
}
interface Picked<T> {
  value: T
  clashed: boolean
}
const UNKNOWN: unique symbol = Symbol('unknown')
type Base = unknown
export function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b)
}
function idOf(value: unknown): string | null {
  return isFields(value) && typeof value.id === 'string' ? value.id : null
}
function byKey(value: unknown): Map<string, unknown> | null {
  return isFields(value) ? new Map(Object.entries(value)) : null
}
function byId(value: unknown): Map<string, unknown> | null {
  if (!Array.isArray(value)) return null
  const ids = value.map(idOf)
  return ids.includes(null) ? null : new Map(value.map((one, index) => [ids[index] ?? '', one]))
}
function pickedEach(
  partsOf: (value: unknown) => Map<string, unknown> | null,
  base: Base,
  mine: unknown,
  theirs: unknown,
  mineWins: boolean,
): Picked<[string, unknown][]> | null {
  const ours = partsOf(mine)
  const yours = partsOf(theirs)
  if (!ours || !yours) return null
  const was = partsOf(base)
  let clashed = false
  const value: [string, unknown][] = []
  for (const key of new Set([...ours.keys(), ...yours.keys()])) {
    const one = picked(base === UNKNOWN ? UNKNOWN : was?.get(key), ours.get(key), yours.get(key), mineWins)
    clashed ||= one.clashed
    if (one.value !== undefined) value.push([key, one.value])
  }
  return { value, clashed }
}
function picked(base: Base, mine: unknown, theirs: unknown, mineWins: boolean): Picked<unknown> {
  if (same(mine, theirs)) return { value: mine, clashed: false }
  if (base !== UNKNOWN && same(base, mine)) return { value: theirs, clashed: false }
  if (base !== UNKNOWN && same(base, theirs)) return { value: mine, clashed: false }
  const fields = pickedEach(byKey, base, mine, theirs, mineWins)
  if (fields) return { value: Object.fromEntries(fields.value), clashed: fields.clashed }
  const list = pickedEach(byId, base, mine, theirs, mineWins)
  if (list) return { value: list.value.map(([, one]) => one), clashed: list.clashed }
  return { value: mineWins ? mine : theirs, clashed: true }
}
function pickedContent(base: Content | null, mine: Content, theirs: Content, mineWins: boolean): Picked<unknown> {
  if (mine.kind !== theirs.kind) return { value: mineWins ? mine : theirs, clashed: true }
  return picked(base?.kind === mine.kind ? base : UNKNOWN, mine, theirs, mineWins)
}
export function mergedFields<T extends object>(base: T | null, mine: T, theirs: T, mineWins = true): T {
  return picked(base ?? UNKNOWN, mine, theirs, mineWins).value as T
}
export function mergedAttachments(
  base: readonly Attachment[] | null,
  mine: readonly Attachment[],
  theirs: readonly Attachment[],
): Attachment[] {
  const idsOf = (side: readonly Attachment[]) => new Set(side.map((one) => one.id))
  const had = idsOf(base ?? [])
  const here = idsOf(mine)
  const there = idsOf(theirs)
  const all = [...mine, ...theirs.filter((one) => !here.has(one.id))]
  return all.filter(({ id }) => !had.has(id) || (here.has(id) && there.has(id)))
}
export function mergedEnvelope(base: Envelope | null, mine: Envelope, theirs: Envelope): Merged {
  const mineWins = mine.modified >= theirs.modified
  const { value, clashed } = pickedContent(base?.content ?? null, mine.content, theirs.content, mineWins)
  const envelope: Envelope = {
    ...mergedFields(base, mine, theirs, mineWins),
    content: value as Content,
    attachments: mergedAttachments(base?.attachments ?? null, mine.attachments, theirs.attachments),
    created: Math.min(mine.created, theirs.created),
    modified: Math.max(mine.modified, theirs.modified),
    used: mine.used !== null && theirs.used !== null ? Math.max(mine.used, theirs.used) : (mine.used ?? theirs.used),
  }
  const [side, loser]: [Side, Envelope] = mineWins ? ['theirs', theirs] : ['mine', mine]
  return { envelope, lost: clashed && !same(loser.content, value) ? side : null }
}
