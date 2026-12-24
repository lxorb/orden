import { ChangeSet, type Heard, Text } from '@orden/editor'
import { edits } from '@orden/rooms/diff'
import type { Replacement } from './edits'

type ChangeDesc = ChangeSet['desc']
interface Range {
  readonly from: number
  readonly to: number
}
export interface Span extends Range {
  readonly removed: string
  readonly inserted: string
}
interface Step {
  readonly id: string
  readonly back: ChangeSet
  readonly spans: readonly Span[]
}
interface Gone {
  readonly id: string
  readonly forward: ChangeSet
}
interface Taken {
  readonly token: string | null
  readonly gone: readonly Gone[]
}
export interface Edits {
  readonly steps: readonly Step[]
  readonly taken: readonly Taken[]
}
export const NONE: Edits = { steps: [], taken: [] }
export const ropeOf = (words: string): Text => Text.of(words.split('\n'))
export const rewritten = (was: string, now: string): Replacement[] => [...edits(was, now, 'semantic')]
export function difference(was: string, now: string): ChangeSet {
  return ChangeSet.of(rewritten(was, now), was.length)
}
export function finer(before: Text, changes: ChangeSet): ChangeSet {
  const fine: Replacement[] = []
  changes.iterChanges((at, to, _from, _to, inserted) => {
    for (const { from, to: until, insert } of rewritten(before.sliceString(at, to), inserted.toString()))
      fine.push({ from: at + from, to: at + until, insert })
  })
  return ChangeSet.of(fine, before.length)
}
export const together = (gone: readonly Gone[], length: number): ChangeSet =>
  gone.reduce((all, one) => all.compose(one.forward), ChangeSet.empty(length))
function moved<R extends Range>(range: R, change: ChangeDesc): R {
  const from = change.mapPos(range.from, 1)
  return { ...range, from, to: Math.max(from, change.mapPos(range.to, -1)) }
}
function shifted(steps: readonly Step[], change: ChangeDesc): Step[] {
  return steps.map((step) => ({
    ...step,
    spans: step.spans.map((span) => moved(span, change)).filter((span) => span.to > span.from || span.removed),
  }))
}
function rebased(steps: readonly Step[], change: ChangeDesc): Step[] {
  let through = change
  const under = [...steps].reverse().map((step) => {
    const back = step.back.map(through)
    through = through.mapDesc(step.back, true)
    return { ...step, back }
  })
  return under.reverse().filter((step) => !step.back.empty)
}
function goneThrough(gone: readonly Gone[], change: ChangeDesc): Gone[] {
  let through = change
  return gone.map(({ id, forward }) => {
    const one = { id, forward: forward.map(through) }
    through = through.mapDesc(forward, true)
    return one
  })
}
const takenThrough = (taken: readonly Taken[], change: ChangeDesc): Taken[] =>
  taken.map((one) => ({ ...one, gone: goneThrough(one.gone, change) }))
export function carried(edits: Edits, change: ChangeDesc): Edits {
  if (change.empty) return edits
  return { steps: rebased(shifted(edits.steps, change), change), taken: takenThrough(edits.taken, change) }
}
function laid(steps: readonly Step[], gone: readonly Gone[], before: Text): Step[] {
  let doc = before
  let all = [...steps]
  for (const { id, forward } of gone) {
    const spans: Span[] = []
    forward.iterChanges((fromA, toA, from, to, inserted) => {
      spans.push({ from, to, removed: doc.sliceString(fromA, toA), inserted: inserted.toString() })
    })
    all = [...shifted(all, forward.desc), { id, back: forward.invert(doc), spans }]
    doc = forward.apply(doc)
  }
  return all
}
function touches(change: ChangeSet, ranges: readonly Range[]): boolean {
  let met = false
  change.iterChangedRanges((from, to) => {
    for (const range of ranges) {
      if (from === to ? range.from < from && from < range.to : from < range.to && range.from < to) met = true
    }
  })
  return met
}
interface Withdrawal {
  readonly gone: readonly Gone[]
  readonly steps: readonly Step[]
  readonly changes: ChangeSet
}
export function withdrawn(steps: readonly Step[], ids: ReadonlySet<string>, words: Text): Withdrawal | null {
  const lowest = steps.findIndex((step) => ids.has(step.id))
  if (lowest === -1) return null
  const lifted: { step: Step; forward: ChangeSet }[] = []
  let doc = words
  for (const step of steps.slice(lowest).reverse()) {
    lifted.push({ step, forward: step.back.invert(doc) })
    doc = step.back.apply(doc)
  }
  const kept: Step[] = []
  let gone: Gone[] = []
  let changes = ChangeSet.empty(doc.length)
  let hot: Range[] = []
  for (const { step, forward } of lifted.reverse()) {
    const goes = ids.has(step.id) || touches(forward, hot)
    hot = hot.map((range) => moved(range, forward.desc))
    if (goes) {
      gone.push({ id: step.id, forward })
      forward.iterChangedRanges((_fromA, _toA, from, to) => hot.push({ from, to }))
      changes = step.back.compose(changes)
    } else {
      const again = forward.map(changes)
      gone = goneThrough(gone, again.desc)
      kept.push({ ...step, back: again.invert(doc) })
      doc = again.apply(doc)
      changes = changes.map(forward, true)
    }
  }
  return { gone, changes, steps: shifted([...steps.slice(0, lowest), ...kept], changes.desc) }
}
export function next(edits: Edits, { changes, before, marks }: Pick<Heard, 'changes' | 'before' | 'marks'>): Edits {
  const stands = (id: string) => edits.steps.some((step) => step.id === id)
  const undone = marks.filter((mark) => mark.undone && stands(mark.id)).map((mark) => mark.id)
  const [first] = marks.filter((mark) => !mark.undone && !stands(mark.id))
  const went = withdrawn(edits.steps, new Set(undone), before)
  if (went) {
    const left = went.changes.apply(before)
    const rest = difference(left.toString(), changes.apply(before).toString())
    const gone = went.gone.map((one, at) => (at ? one : { ...one, forward: rest.invert(left).compose(one.forward) }))
    const taken = [...takenThrough(edits.taken, changes.desc), { token: null, gone }]
    return { steps: carried({ steps: went.steps, taken: [] }, rest.desc).steps, taken }
  }
  if (!first) return carried(edits, finer(before, changes).desc)
  const held = edits.taken.find((one) => one.gone.some(({ id }) => id === first.id))
  const gone = held?.gone ?? [{ id: first.id, forward: changes }]
  const rest = difference(together(gone, before.length).apply(before).toString(), changes.apply(before).toString())
  const back = gone.map((one, at) => (at < gone.length - 1 ? one : { ...one, forward: one.forward.compose(rest) }))
  const others = edits.taken.filter((one) => one !== held)
  return { steps: laid(edits.steps, back, before), taken: takenThrough(others, changes.desc) }
}
