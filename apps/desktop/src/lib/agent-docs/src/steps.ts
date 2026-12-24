import { ChangeSet, type Heard, Text } from '@orden/editor'
import { fold } from '@orden/rooms/fold'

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
  readonly mapped: ChangeDesc | null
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
export function difference(was: string, now: string): ChangeDesc {
  return ChangeSet.of(fold(was, now) ?? [], was.length).desc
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
function rebased(steps: readonly Step[], change: ChangeDesc): readonly Step[] {
  let through = change
  for (let length = steps.length; length; length--) {
    const top = steps[length - 1]
    if (!top || through.empty) return steps.slice(0, length)
    const before = through.mapDesc(top.back, true)
    const back = top.back.map(through)
    const mapped = top.mapped ? top.mapped.composeDesc(before) : before
    if (!back.empty) return [...steps.slice(0, length - 1), { ...top, back, mapped }]
    through = mapped
  }
  return []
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
    all = [...shifted(all, forward.desc), { id, back: forward.invert(doc), mapped: null, spans }]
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
  let below = steps
  let doc = words
  while (below.length > lowest) {
    const step = below.at(-1)
    if (!step) break
    lifted.push({ step, forward: step.back.invert(doc) })
    doc = step.back.apply(doc)
    below = step.mapped ? rebased(below.slice(0, -1), step.mapped) : below.slice(0, -1)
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
      kept.push({ ...step, back: again.invert(doc), mapped: null })
      doc = again.apply(doc)
      changes = changes.map(forward, true)
    }
  }
  return { gone, changes, steps: shifted([...below, ...kept], changes.desc) }
}
export function next(edits: Edits, { changes, before, marks }: Pick<Heard, 'changes' | 'before' | 'marks'>): Edits {
  const stands = (id: string) => edits.steps.some((step) => step.id === id)
  const undone = marks.filter((mark) => mark.undone && stands(mark.id)).map((mark) => mark.id)
  const [first] = marks.filter((mark) => !mark.undone && !stands(mark.id))
  const went = withdrawn(edits.steps, new Set(undone), before)
  const held = first && edits.taken.find((one) => one.gone.some(({ id }) => id === first.id))
  const back = held?.gone ?? (first ? [{ id: first.id, forward: changes }] : [])
  if (!went && !back.length) return carried(edits, changes.desc)
  const made = went?.changes ?? together(back, before.length)
  const now: Edits = went
    ? { steps: went.steps, taken: [{ token: null, gone: went.gone }] }
    : { steps: laid(edits.steps, back, before), taken: [] }
  const right = carried(now, difference(made.apply(before).toString(), changes.apply(before).toString()))
  const others = edits.taken.filter((one) => one !== held)
  return { steps: right.steps, taken: [...takenThrough(others, changes.desc), ...right.taken] }
}
