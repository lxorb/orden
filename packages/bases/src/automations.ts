import { scopeFor } from './expr/compile'
import { refusing, underGuard } from './expr/pattern'
import { compileFilters } from './filter'
import { bare, held, isPlain, type Plain, present, rest, word, wordsAt } from './plain'
import { filledValues, fillTemplate, type Filling } from './templates'
import type { Base, Context, Row, Value } from './types'
import { text } from './expr/runtime'

export type Trigger = { added: true } | { property: string; is?: string }
export interface Automation {
  when: Trigger
  set: Record<string, string>
  move?: string
  notify?: string
  off?: boolean
  kept: Record<string, unknown>
}
const KNOWN = ['when', 'set', 'move', 'notify', 'off']
function readTrigger(raw: unknown): Trigger | null {
  if (raw === 'added') return { added: true }
  if (!isPlain(raw)) return null
  if (raw.added === true) return { added: true }
  const property = word(raw.property)
  if (!property) return null
  const is = word(raw.is)
  return is === undefined ? { property } : { property, is }
}
export function readAutomations(base: Base): Automation[] {
  const raw = base.orden.kept.automations
  if (!Array.isArray(raw)) return []
  return raw.flatMap((one): Automation[] => {
    if (!isPlain(one)) return []
    const when = readTrigger(one.when)
    if (!when) return []
    const automation: Automation = { when, set: wordsAt(one.set), kept: rest(one, KNOWN) }
    const move = word(one.move)
    if (move !== undefined) automation.move = move
    const notify = word(one.notify)
    if (notify !== undefined) automation.notify = notify
    if (one.off === true) automation.off = true
    return [automation]
  })
}
const plainOf = ({ when, set, move, notify, off, kept }: Automation): Plain => ({
  ...present([
    ['when', 'added' in when ? 'added' : when],
    ['set', set],
    ['move', move],
    ['notify', notify],
    ['off', off ? true : undefined],
  ]),
  ...kept,
})
export function withAutomations(base: Base, automations: readonly Automation[]): Base {
  const kept = { ...base.orden.kept }
  if (automations.length) kept.automations = automations.map(plainOf)
  else Reflect.deleteProperty(kept, 'automations')
  return { ...base, orden: { ...base.orden, kept } }
}
export interface Effect {
  set: Record<string, Value | null>
  move?: string
  notify: string[]
}
function wordsOf(value: Value | undefined): string[] {
  if (value === undefined || value === null) return []
  if (Array.isArray(value)) return value.flatMap(wordsOf)
  return [text(value).toLowerCase()]
}
const matches = (value: Value | undefined, is: string): boolean => wordsOf(value).includes(is.trim().toLowerCase())
function triggered(when: Trigger, before: Row | undefined, after: Row): boolean {
  if ('added' in when) return before === undefined
  if (before === undefined) return false
  const key = bare(when.property)
  const was = held(before.note, key)
  const now = held(after.note, key)
  if (when.is === undefined) return wordsOf(was).join('\n') !== wordsOf(now).join('\n')
  return matches(now, when.is) && !matches(was, when.is)
}
export function fired(
  automations: readonly Automation[],
  before: Row | undefined,
  after: Row,
  filling: Omit<Filling, 'title'>,
): Effect | null {
  if (after.kind !== 'note') return null
  const own = { ...filling, title: after.file.basename }
  const fill = (words: string) => fillTemplate(words, own)
  let effect: Effect | null = null
  for (const automation of automations) {
    if (automation.off || !triggered(automation.when, before, after)) continue
    effect ??= { set: {}, notify: [] }
    Object.assign(effect.set, filledValues(automation.set, own))
    if (automation.move !== undefined) effect.move = fill(automation.move)
    if (automation.notify !== undefined) effect.notify.push(fill(automation.notify))
  }
  return effect
}
export function rowsInBase(base: Base, rows: readonly Row[], context: Context): { rows: Row[]; partial: boolean } {
  const { value, partial } = refusing(() => rows.filter((row) => inBase(base, row, context)))
  return { rows: value, partial }
}
export function inBase(base: Base, row: Row, context: Context): boolean {
  if (row.kind !== 'note') return false
  return underGuard(base.guarded, () => compileFilters(base.filters).test(scopeFor(row, context, base.formulas)))
}
