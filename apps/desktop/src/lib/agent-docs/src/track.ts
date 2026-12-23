import { ChangeSet, type Heard, Text } from '@orden/editor'
import { fold } from '@orden/rooms/fold'
import type { NoteDoc } from '../../documents/src/api'
import type { Replacement } from './edits'
import { Steps } from './steps'

let minted = 0
const AGENT_EVENT = 'agent'
const UNDO_EVENT = 'undo.agent'
function ropeOf(words: string): Text {
  return Text.of(words.split('\n'))
}
type ChangeDesc = ChangeSet['desc']
export interface Span {
  from: number
  to: number
  removed: string
  inserted: string
}
function spansOf(changes: ChangeSet, before: Text): Span[] {
  const spans: Span[] = []
  changes.iterChanges((fromA, toA, from, to, inserted) => {
    spans.push({ from, to, removed: before.sliceString(fromA, toA), inserted: inserted.toString() })
  })
  return spans
}
function spanThrough(span: Span, change: ChangeDesc): Span | null {
  const from = change.mapPos(span.from, 1)
  const to = Math.max(from, change.mapPos(span.to, -1))
  return to > from || span.removed ? { ...span, from, to } : null
}
function replacementsOf(changes: ChangeSet): Replacement[] {
  const edits: Replacement[] = []
  changes.iterChanges((from, to, _fromB, _toB, inserted) => {
    edits.push({ from, to, insert: inserted.toString() })
  })
  return edits
}
export interface TurnedBack {
  ids: string[]
  edits: Replacement[]
  refused: () => void
}
export class Track {
  readonly steps = new Steps()
  versionKept = false
  private at: { note: NoteDoc; stop: () => void } | { words: string } | null = null
  private making = false
  private said = 0
  private readonly where = new Map<string, Span[]>()
  private readonly when = new Map<string, number>()
  private readonly whose = new Map<string, string>()
  private readonly takenBack = new Map<string, { ids: string[]; changes: ChangeSet }>()
  constructor(
    private readonly prefix: string,
    private readonly told: () => void,
  ) {}
  nextId(thread?: string): string {
    minted++
    const id = `${this.prefix}:${String(minted)}`
    if (thread) this.whose.set(id, thread)
    return id
  }
  catchUp(at: NoteDoc | string) {
    if (this.at && 'note' in this.at && this.at.note === at) return
    this.letGo()
    const [open, words] = typeof at === 'string' ? [null, at] : [at, at.live.text.toString()]
    const says = this.says
    if (says !== null && says !== words) {
      const since = open?.live.since(says) ?? null
      const span = since ? null : fold(says, words)
      this.carry(since?.desc ?? ChangeSet.of(span ? [span] : [], says.length).desc)
    }
    this.at = open ? { note: open, stop: open.live.listen((heard) => this.heard(heard)) } : { words }
    this.tell()
  }
  applyOpen(note: NoteDoc, edits: readonly Replacement[], id: string): ChangeSet {
    this.catchUp(note)
    const before = note.live.text
    const changes = this.editOpen(note, edits, [id], false)
    this.recorded(id, changes, before)
    return changes
  }
  recordClosed(before: string, edits: readonly Replacement[], after: string, id: string) {
    this.leftAt(after)
    this.recorded(id, ChangeSet.of(edits, before.length), ropeOf(before))
  }
  get ids(): string[] {
    return this.steps.ids
  }
  spansOf(id: string): readonly Span[] {
    return this.where.get(id) ?? []
  }
  madeAt(id: string): number {
    return this.when.get(id) ?? 0
  }
  threadOf(id: string): string | null {
    return this.whose.get(id) ?? null
  }
  undo(at: NoteDoc | string, ids: ReadonlySet<string> | null, token?: string): TurnedBack | null {
    return this.turnedBack(at, (before, edit) => {
      const some = this.steps.take(ids ?? new Set(this.ids), before)
      if (!some?.ids.length) return null
      this.tookBack(some.ids, edit(some.changes, some.ids, true), before, token)
      return some.ids
    })
  }
  putBack(at: NoteDoc | string, token: string): TurnedBack | null {
    return this.turnedBack(at, (before, edit) => {
      const back = this.takenBack.get(token)
      if (!back) return null
      this.takenBack.delete(token)
      this.recorded(back.ids, edit(back.changes, back.ids, false), before)
      return back.ids
    })
  }
  private turnedBack(
    at: NoteDoc | string,
    turn: (before: Text, edit: (changes: ChangeSet, ids: string[], undone: boolean) => ChangeSet) => string[] | null,
  ): TurnedBack | null {
    const [open, before] = typeof at === 'string' ? [null, ropeOf(at)] : [at, at.live.text]
    this.catchUp(at)
    const refused = this.saved()
    let edits: Replacement[] = []
    const ids = turn(before, (changes, back, undone) => {
      if (open) return this.editOpen(open, changes, back, undone)
      this.leftAt(changes.apply(before).toString())
      edits = replacementsOf(changes)
      return changes
    })
    return ids && { ids, edits, refused }
  }
  private saved(): () => void {
    const steps = this.steps.saved()
    const says = this.says
    const where = [...this.where]
    const takenBack = [...this.takenBack]
    return () => {
      steps()
      this.leftAt(says)
      this.where.clear()
      for (const [id, spans] of where) this.where.set(id, spans)
      this.takenBack.clear()
      for (const [name, back] of takenBack) this.takenBack.set(name, back)
      this.tell()
    }
  }
  holds(token: string): boolean {
    return this.takenBack.has(token)
  }
  forgetTaken(token: string) {
    this.takenBack.delete(token)
  }
  private recorded(ids: string | readonly string[], changes: ChangeSet, before: Text) {
    const all = typeof ids === 'string' ? [ids] : [...ids]
    this.mapSpans(changes.desc)
    this.steps.push(all, changes, before)
    const spans = spansOf(changes, before)
    const now = Date.now()
    for (const id of all) {
      this.where.set(id, spans)
      if (!this.when.has(id)) this.when.set(id, now)
    }
    this.tell()
  }
  private tookBack(ids: readonly string[], changes: ChangeSet, before: Text, token?: string) {
    for (const id of ids) this.where.delete(id)
    this.mapSpans(changes.desc)
    this.mapTaken(changes.desc)
    if (token) this.takenBack.set(token, { ids: [...ids], changes: changes.invert(before) })
    this.tell()
  }
  private carry(change: ChangeDesc) {
    this.steps.carry(change)
    this.mapSpans(change)
    this.mapTaken(change)
  }
  private mapTaken(change: ChangeDesc) {
    if (change.empty) return
    for (const [name, back] of this.takenBack) {
      this.takenBack.set(name, { ...back, changes: back.changes.map(change) })
    }
  }
  private mapSpans(change: ChangeDesc) {
    if (change.empty) return
    for (const [id, spans] of this.where) {
      const left = spans.map((span) => spanThrough(span, change)).filter((one) => one !== null)
      if (left.length) this.where.set(id, left)
      else this.where.delete(id)
    }
  }
  get says(): string | null {
    if (!this.at) return null
    return 'note' in this.at ? this.at.note.live.text.toString() : this.at.words
  }
  letGo() {
    this.leftAt(this.says)
  }
  private leftAt(words: string | null) {
    if (this.at && 'note' in this.at) this.at.stop()
    this.at = words === null ? null : { words }
  }
  private heard(heard: Heard) {
    if (this.making) return
    const had = new Set(this.steps.ids)
    if (this.steps.heard(heard)) {
      this.mapSpans(heard.changes.desc)
      this.mapTaken(heard.changes.desc)
      const now = this.steps.ids
      for (const id of had) if (!now.includes(id)) this.where.delete(id)
      const spans = spansOf(heard.changes, heard.before)
      for (const id of now) if (!had.has(id)) this.where.set(id, spans)
    } else {
      this.carry(heard.changes.desc)
    }
    this.tell()
  }
  private tell() {
    if (this.where.size > this.steps.ids.length) {
      const ids = new Set(this.steps.ids)
      for (const id of this.where.keys()) if (!ids.has(id)) this.where.delete(id)
    }
    if (this.steps.size === this.said) return
    this.said = this.steps.size
    this.told()
  }
  private editOpen(
    note: NoteDoc,
    changes: readonly Replacement[] | ChangeSet,
    ids: readonly string[],
    undone: boolean,
  ): ChangeSet {
    this.making = true
    try {
      return note.live.edit(changes, {
        userEvent: undone ? UNDO_EVENT : AGENT_EVENT,
        marks: ids.map((id) => ({ id, undone })),
      })
    } finally {
      this.making = false
    }
  }
}
