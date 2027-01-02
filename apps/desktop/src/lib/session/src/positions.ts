import type { Text } from '@orden/editor'
import {
  isNumber,
  isRecord,
  isString,
  Kept,
  marksOf,
  movedTo,
  parsed,
  samePath,
  stringList,
} from '../../platform/src/api'
import type { Place } from '../../documents/src/api'
import { type FileOp, outlives } from '../../file-ops/src/api'

const NOTES = 300
const SEATS = 4
type Spot = readonly [mark: string, below: number, along: number, line: number]
interface Held {
  readonly seat: string
  readonly caret: Spot
  readonly top?: Spot | undefined
  readonly folds?: readonly string[] | undefined
}
interface Known {
  readonly seats: readonly Held[]
  readonly outline?: readonly string[] | undefined
}
type All = Readonly<Record<string, Known>>
export interface Seen {
  readonly name: string
  readonly seat: string
  readonly place: Place
}
const read = new WeakMap<Text, { readonly marks: readonly string[]; readonly lines: ReadonlyMap<string, number> }>()
function linesOf(doc: Text) {
  const known = read.get(doc)
  if (known) return known
  const marks = marksOf([...doc.iterLines()])
  const made = { marks, lines: new Map(marks.flatMap((mark, at) => (mark ? [[mark, at]] : []))) }
  read.set(doc, made)
  return made
}
function marked(seat: string, { doc, caret, top, folds }: Place): Held {
  const { marks } = linesOf(doc)
  const spot = (line: number, along: number): Spot => {
    let above = line
    while (above >= 0 && !marks[above]) above--
    return [marks[above] ?? '', line - above, along, line]
  }
  const line = doc.lineAt(Math.min(caret, doc.length))
  return {
    seat,
    caret: spot(line.number - 1, caret - line.from),
    top: spot(top.line, top.lift),
    folds: folds.flatMap((at) => marks[at] ?? []),
  }
}
function found({ caret, top, folds = [] }: Held, doc: Text): Place {
  const { marks, lines } = linesOf(doc)
  const lineOf = ([mark, below, , line]: Spot) => Math.min((lines.get(mark) ?? line - below) + below, marks.length - 1)
  const line = doc.line(Math.max(0, lineOf(caret)) + 1)
  return {
    doc,
    caret: Math.min(line.from + caret[2], line.to),
    top: top ? { line: lineOf(top), lift: top[2] } : { line: -1, lift: -Infinity },
    folds: folds.flatMap((mark) => lines.get(mark) ?? []),
  }
}
export const placeIn = (place: Place, doc: Text): Place => (place.doc === doc ? place : found(marked('', place), doc))
function spotIn(value: unknown): Spot | undefined {
  if (!Array.isArray(value)) return undefined
  const [mark, below, along, line] = value as unknown[]
  return isString(mark) && isNumber(below) && isNumber(along) && isNumber(line) ? [mark, below, along, line] : undefined
}
function heldIn(value: unknown): Held[] {
  const caret = isRecord(value) ? spotIn(value.caret) : undefined
  if (!isRecord(value) || !isString(value.seat) || !caret) return []
  return [{ seat: value.seat, caret, top: spotIn(value.top), folds: stringList(value.folds) ?? [] }]
}
function readAll(value: unknown): All {
  const notes = Object.entries(isRecord(value) ? value : {})
  return Object.fromEntries(
    notes.flatMap(([name, one]) =>
      isRecord(one) && Array.isArray(one.seats)
        ? [[name, { seats: one.seats.flatMap(heldIn), outline: stringList(one.outline) ?? [] }]]
        : [],
    ),
  )
}
export class Places {
  private readonly kept: Kept<All>
  private readonly done = new WeakMap<Place, string>()
  constructor(unkept: (name: string) => boolean) {
    const text = (all: All) => JSON.stringify(Object.fromEntries(Object.entries(all).filter(([name]) => !unkept(name))))
    this.kept = new Kept('orden:places', readAll, { form: { read: parsed, text } })
  }
  private known(name: string, all = this.kept.value): Known | undefined {
    return all[name] ?? Object.entries(all).find(([one]) => samePath(one, name))?.[1]
  }
  private put(made: readonly (readonly [name: string, change: (known: Known) => Known])[]) {
    this.kept.change((all) => {
      const next = new Map(Object.entries(all))
      for (const [name, change] of made) {
        const known = change(next.get(name) ?? { seats: [] })
        next.delete(name)
        next.set(name, known)
      }
      return Object.fromEntries([...next].slice(-NOTES))
    })
  }
  of(name: string, doc: Text, seat?: string): Place | undefined {
    const seats = this.known(name, this.kept.now)?.seats ?? []
    const one = seats.find((each) => each.seat === seat) ?? seats[0]
    const place = one && found(one, doc)
    if (place) this.done.set(place, name)
    return place
  }
  keep(seen: readonly Seen[]) {
    const fresh = seen.filter(({ place, name }) => this.done.get(place) !== name)
    for (const { place, name } of fresh) this.done.set(place, name)
    const made = fresh.map(({ name, seat, place }) => [name, marked(seat, place)] as const)
    if (!made.length) return
    this.put(
      made.map(([name, one]) => [
        name,
        (known) => ({
          ...known,
          seats: [one, ...known.seats.filter(({ seat }) => seat !== one.seat)].slice(0, SEATS),
        }),
      ]),
    )
  }
  outline(name: string): ReadonlySet<string> {
    return new Set(this.known(name)?.outline)
  }
  setOutline(name: string, keys: Iterable<string>) {
    this.put([[name, (known) => ({ ...known, outline: [...new Set(keys)] })]])
  }
  toggleOutline(name: string, key: string) {
    const now = this.outline(name)
    this.setOutline(name, now.has(key) ? [...now].filter((one) => one !== key) : [...now, key])
  }
  write() {
    this.kept.change((all) => all)
  }
  follow(op: FileOp) {
    this.kept.change((all) =>
      Object.fromEntries(
        Object.entries(all).flatMap(([path, known]) => {
          if (op.op === 'moved') return [[movedTo(path, op.from, op.to) ?? path, known]]
          return outlives(op, path) ? [[path, known]] : []
        }),
      ),
    )
  }
}
