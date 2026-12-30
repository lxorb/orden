import { isFence, isRow, type Unit, unitsIn } from '@orden/markdown/matter'
import { metUnit } from '@orden/markdown/matter-met'
import * as Y from 'yjs'

export interface Died {
  text: string
  at: [client: number, clock: number, length: number][]
}
interface Range {
  from: number
  to: number
}
interface Piece extends Range {
  item: Y.Item
  id: Y.ID
  text: string
  alive: boolean
  now: boolean
  come: boolean
}
interface Part extends Range {
  text: string
}
interface Block {
  open: Part
  close: Part
}
type Deleted = Y.Snapshot['ds']
const KEYED = /^[^\s#-][^\n]*:(?:\s|$)/
const MOST = 32 * 1024
const kept = new WeakMap<Y.Doc, Died[]>()
export function diedIn(doc: Y.Doc): Died[] {
  const held = kept.get(doc)
  if (held) return held
  const died: Died[] = []
  kept.set(doc, died)
  doc.on('afterTransaction', (turn: Y.Transaction) => {
    if (turn.deleteSet.clients.size)
      for (const text of textsOf(turn)) remember(new Front(text, turn, turn.deleteSet, [], new Set()), died)
  })
  return died
}
function textsOf({ doc, changed }: Y.Transaction): Y.Text[] {
  return [...changed.keys()].flatMap((type) => {
    const held = type._start?.parent
    if (held instanceof Y.Text) return [held]
    const named = [...doc.share].find(([, one]) => one === held)
    let first = type._start
    while (first && !(first.content instanceof Y.ContentString)) first = first.right
    return named && first ? [doc.getText(named[0])] : []
  })
}
const named = (id: Y.ID | null): string => (id ? `${id.client} ${id.clock}` : '')
class Front {
  readonly pieces: Piece[] = []
  readonly blocks: Block[] = []
  readonly units: Unit[]
  constructor(
    readonly text: Y.Text,
    readonly turn: Y.Transaction,
    private readonly gone: Deleted,
    died: readonly Died[],
    replaced: ReadonlySet<string>,
  ) {
    let [words, at] = ['', 0]
    let [open, inner, dead]: (Part | null)[] = [null, null, null]
    const pair = (from: Part | null | undefined, close: Part) => {
      if (from) this.blocks.push({ open: from, close })
      return from ? null : close
    }
    let [gap, loose] = [false, Infinity]
    const ends = (line: Part) => {
      if (!isFence(line.text)) {
        const after = gap
        gap = !line.text.trim()
        if (!open && !dead) return !gap && !this.dead(line)
        if (isRow(line.text)) return false
        loose = Math.min(loose, line.from)
        return after
      }
      loose = Infinity
      if (this.dead(line)) {
        if (!replaced.has(named(this.idAt(line.from)))) dead = pair(dead, line)
      } else if (open && !this.came(open) && this.came(line)) inner = pair(inner, line)
      else open = pair(open, line)
      return false
    }
    const done = () => {
      for (let end = words.indexOf('\n', at); end !== -1; end = words.indexOf('\n', at)) {
        if (ends({ from: at, to: end + 1, text: words.slice(at, end + 1) })) return true
        at = end + 1
      }
      return !open && !dead && words.length > at + 3 && !words.startsWith('---', at) && this.pieces.at(-1)?.alive
    }
    for (let item = text._start; item; item = item.right) {
      for (const piece of this.read(item, died)) {
        this.pieces.push({ ...piece, item, from: words.length, to: words.length + piece.text.length })
        words += piece.text
      }
      if (done()) break
    }
    const last = { from: at, to: words.length, text: words.slice(at) }
    if (isFence(last.text)) {
      ends(last)
      at = last.to
    }
    this.units = unitsIn(words, 0, Math.min(loose, at))
  }
  within({ open, close }: Block): Unit[] {
    return this.units.filter((unit) => unit.from >= open.to && unit.to <= close.from)
  }
  private read(item: Y.Item, died: readonly Died[]): Omit<Piece, 'item' | 'from' | 'to'>[] {
    const { client, clock } = item.id
    const come = clock >= (this.turn.beforeState.get(client) ?? 0)
    const now = item.deleted && Y.isDeleted(this.gone, item.id)
    if (item.deleted ? come : !item.countable) return []
    if (item.content instanceof Y.ContentString && (now || !item.deleted))
      return [{ id: item.id, text: item.content.str, alive: !item.deleted, now, come }]
    if (!item.deleted) return [{ id: item.id, text: '\n\n', alive: true, now, come }]
    const parts = died.flatMap(({ text, at }) => {
      let from = 0
      return at.flatMap(([whose, start, length]) => {
        const said = text.slice(from, (from += length))
        const inside = whose === client && start < clock + item.length && start + length > clock
        const [cut, end] = [Math.max(0, clock - start), Math.min(length, clock + item.length - start)]
        return inside ? [{ id: Y.createID(client, start + cut), text: said.slice(cut, end) }] : []
      })
    })
    return parts
      .sort((a, b) => a.id.clock - b.id.clock)
      .map((one) => ({ ...one, alive: false, now: false, come: false }))
  }
  of({ from, to }: Range): Piece[] {
    return this.pieces.filter((piece) => piece.from < to && piece.to > from)
  }
  idAt(place: number): Y.ID | null {
    const piece = this.pieces.find((one) => one.to > place)
    return piece ? Y.createID(piece.id.client, piece.id.clock + place - piece.from) : null
  }
  get touched(): boolean {
    return this.pieces.some((piece) => piece.come || piece.now)
  }
  came(part: Range): boolean {
    return this.of(part).every((piece) => piece.come)
  }
  alive(part: Range): boolean {
    return this.of(part).every((piece) => piece.alive)
  }
  dead(part: Range): boolean {
    return !this.of(part).some((piece) => piece.alive)
  }
  now(part: Range): boolean {
    return this.of(part).every((piece) => piece.now)
  }
  at(place: number): number {
    return this.pieces.reduce(
      (sum, { alive, from, to }) => sum + (alive ? Math.max(0, Math.min(place, to) - from) : 0),
      0,
    )
  }
  put(after: Part, words: string) {
    const { doc } = this.turn
    const last = this.pieces.find((one) => one.to >= after.to)
    if (!last) return
    const id = Y.createID(last.id.client, last.id.clock + after.to - last.from - 1)
    const left = Y.getItemCleanEnd(this.turn, doc.store, id)
    const own = Y.createID(doc.clientID, Y.getState(doc.store, doc.clientID))
    const content = new Y.ContentString(words)
    new Y.Item(own, left, left.lastId, left.right, left.right?.id ?? null, this.text, null, content).integrate(
      this.turn,
      0,
    )
  }
  cut({ from, to }: Range) {
    this.text._searchMarker = []
    const [start, end] = [this.at(from), this.at(to)]
    if (end > start) this.text.delete(start, end - start)
  }
}
function remember(front: Front, died: Died[]) {
  const keep = (part: Part) => {
    const at = front.of(part).map(({ id, from, to }): Died['at'][number] => {
      const start = Math.max(from, part.from)
      return [id.client, id.clock + start - from, Math.min(to, part.to) - start]
    })
    died.push({ text: part.text, at })
  }
  for (const unit of front.units) if (!isFence(unit.text) && front.now(unit)) keep(unit)
  for (const block of front.blocks) {
    const { open, close } = block
    if (front.now(open) && front.now(close) && front.within(block).every((unit) => front.dead(unit)))
      [open, close].forEach(keep)
  }
  const sizeOf = ({ text, at }: Died) => text.length + 32 * at.length
  let size = died.reduce((sum, one) => sum + sizeOf(one), 0)
  for (let first = died[0]; first && size > MOST; first = died[0]) {
    size -= sizeOf(first)
    died.shift()
  }
}
function together(front: Front, unseen: (part: Range) => boolean): Block[] {
  const stands = ({ open, close }: Block) => front.alive(open) && front.alive(close)
  const came = ({ open, close }: Block) => front.came(open) && front.came(close)
  const standing = front.blocks.filter(stands)
  const held = new Set(standing.flatMap((block) => front.within(block)))
  const fallen = (block: Block) => {
    const { open, close } = block
    if (!front.dead(open) || !front.dead(close)) return false
    const live = front.within(block).filter((unit) => front.alive(unit) && !held.has(unit))
    const written = live.some((unit) => front.came(unit))
    return front.now(open) && front.now(close) ? live.some(unseen) : written && !front.now(open) && !front.now(close)
  }
  const down = front.blocks.filter(fallen)
  const mixed = standing.some(came) && standing.some((block) => !came(block) && unseen(block.open))
  return down.length || mixed ? [...standing, ...down] : []
}
function settle(front: Front, base: string | undefined, older: Unit, newer: Unit) {
  const met = metUnit(base, older.text, newer.text)
  const [first, last] = newer.from < older.from ? [newer, older] : [older, newer]
  if (met !== last.text) front.cut(last)
  if (met !== first.text || met === last.text) front.cut(first)
  if (met !== newer.text && met !== older.text) front.text.insert(front.at(first.from), met)
}
function mended(front: Front, { gone, knew }: Said, died: Died[], replaced: Set<string>): boolean {
  const { units } = front
  const unseen = (part: Range) => {
    const id = front.idAt(part.from)
    return !!id && !!knew && !front.came(part) && id.clock >= (knew.get(id.client) ?? 0)
  }
  const apart = (unit: Unit) =>
    front.blocks.some((block) => front.alive(block.open) && unseen(block.open) && front.within(block).includes(unit))
  for (const unit of units) {
    const pieces = front.of(unit)
    const [first, last] = [pieces[0], pieces.at(-1)]
    if (!first || !last || first.alive || last.alive) continue
    const torn = pieces.find(
      (one) => one.alive && (one.come ? !first.now && !last.now : first.now && last.now && unseen(one)),
    )
    if (!torn) continue
    front.cut(torn)
    return true
  }
  const met = together(front, unseen)
  if (met.length) {
    const fences = met.flatMap(({ open, close }) => [open, close]).sort((a, b) => b.from - a.from)
    for (const fence of fences) replaced.add(named(front.idAt(fence.from)))
    const stays = died.filter(({ at: [id] }) => !id || !replaced.has(`${id[0]} ${id[1]}`))
    died.splice(0, died.length, ...stays)
    for (const fence of fences) front.cut(fence)
    const [close, open] = [fences[0], fences.at(-1)]
    if (close) front.put(close, close.text)
    if (open) front.put(open, open.text)
    return true
  }
  for (const mine of units) {
    if (!mine.key || !front.of(mine).every((one) => one.come && one.alive)) continue
    const same = units.filter((unit) => unit.key === mine.key)
    const other = same.find((unit) => front.of(unit).every((one) => one.alive && !one.come))
    if (!other || !(unseen(other) || apart(other))) continue
    const base = same
      .filter((unit) => unit.from < mine.from)
      .filter((unit) => front.of(unit).every((one) => !one.alive && Y.isDeleted(gone, one.id)))
      .at(-1)
    settle(front, base?.text, other, mine)
    return true
  }
  return false
}
const LEAST_ROW = 3
export function touchesRows({ doc, beforeState, deleteSet }: Y.Transaction): boolean {
  if ([...deleteSet.clients.values()].flat().reduce((sum, one) => sum + one.len, 0) >= LEAST_ROW) return true
  return [...doc.store.clients].some(([client, structs]) => {
    const from = beforeState.get(client) ?? 0
    if (from >= Y.getState(doc.store, client)) return false
    return structs.slice(Y.findIndexSS(structs, from)).some((one) => {
      const words = one instanceof Y.Item && one.content instanceof Y.ContentString ? one.content.str : ''
      return words.includes('\n') && words.split('\n').some((line) => KEYED.test(line))
    })
  })
}
export interface Said {
  gone: Deleted
  knew: Map<number, number> | null
}
export function oneMatter(turn: Y.Transaction, said: Said): boolean {
  const died = diedIn(turn.doc)
  const gone = Y.mergeDeleteSets([turn.deleteSet])
  let ruled = false
  for (const text of textsOf(turn)) {
    const replaced = new Set<string>()
    if (!new Front(text, turn, gone, [], replaced).touched) continue
    while (mended(new Front(text, turn, gone, died, replaced), said, died, replaced)) ruled = true
  }
  return ruled
}
