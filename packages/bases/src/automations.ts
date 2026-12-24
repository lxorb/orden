import { readAs, type Shape, withKept, writtenAs } from './base-file'
import { scopeFor } from './expr/compile'
import { refusing, underGuard } from './expr/pattern'
import { compileFilters } from './filter'
import { bare, held, isPlain, word, wordsAt } from './plain'
import { filledValues, fillTemplate, type Filling } from './templates'
import type { Base, Context, Row, Value } from './types'
import { text } from './expr/runtime'

type Trigger = { added: true } | { property: string; is?: string }
export interface Automation {
  when: Trigger
  set: Record<string, string>
  move?: string
  notify?: string
  off?: boolean
  kept: Record<string, unknown>
}
function readTrigger(raw: unknown): Trigger | undefined {
  if (raw === 'added') return { added: true }
  if (!isPlain(raw)) return undefined
  if (raw.added === true) return { added: true }
  const property = word(raw.property)
  if (!property) return undefined
  const is = word(raw.is)
  return is === undefined ? { property } : { property, is }
}
const SHAPE: Shape<Automation> = {
  when: readTrigger,
  set: wordsAt,
  move: word,
  notify: word,
  off: (raw) => raw === true || undefined,
}
export function readAutomations(base: Base): Automation[] {
  const { automations } = base.orden.kept
  if (!Array.isArray(automations)) return []
  return automations.map((raw) => readAs(SHAPE, raw)).filter((one) => 'when' in one)
}
export const withAutomations = (base: Base, automations: readonly Automation[]): Base =>
  withKept(
    base,
    'automations',
    automations.map((one) => writtenAs(SHAPE, one, 'added' in one.when ? { when: 'added' } : {})),
  )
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
  return underGuard(base.guarded, () => compileFilters(base.filters)(scopeFor(row, context, base.formulas)))
}
