import { ChangeSet, type Heard, type InWords, type Text } from '@orden/editor'
import type { NoteDoc } from '../../documents/src/api'
import type { Replacement } from './edits'
import { carried, difference, type Edits, finer, next, NONE, ropeOf, type Span, together, withdrawn } from './steps'

let minted = 0
interface Made {
  readonly at: number
  readonly thread: string | null
}
export interface Turn {
  readonly from: Edits
  readonly before: Text
  readonly changes: ChangeSet
  readonly ids: readonly string[]
  readonly undone: boolean
  readonly thread?: string | undefined
  readonly token?: string | undefined
}
export class Track {
  private edits = NONE
  private at: { readonly words: Text } | { readonly note: InWords<NoteDoc>; readonly stop: () => void } | null = null
  private readonly made = new Map<string, Made>()
  constructor(
    private readonly prefix: string,
    private readonly told: () => void,
  ) {}
  get begun(): boolean {
    return this.made.size > 0
  }
  get size(): number {
    return this.edits.steps.length
  }
  get ids(): string[] {
    return this.edits.steps.map((step) => step.id)
  }
  spansOf(id: string): readonly Span[] {
    return this.edits.steps.find((step) => step.id === id)?.spans ?? []
  }
  madeAt(id: string): number {
    return this.made.get(id)?.at ?? 0
  }
  threadOf(id: string): string | null {
    return this.made.get(id)?.thread ?? null
  }
  holds(token: string): boolean {
    return this.edits.taken.some((one) => one.token === token)
  }
  forgetTaken(token: string) {
    const taken = this.edits.taken.map((one) => (one.token === token ? { ...one, token: null } : one))
    this.put({ ...this.edits, taken })
  }
  private get words(): Text | null {
    if (!this.at) return null
    return 'note' in this.at ? this.at.note.live.text : this.at.words
  }
  get says(): string | null {
    return this.words?.toString() ?? null
  }
  catchUp(at: InWords<NoteDoc> | string) {
    if (this.at && 'note' in this.at && this.at.note === at) return
    const says = this.says
    const [open, words] = typeof at === 'string' ? [null, ropeOf(at)] : [at, at.live.text]
    this.leftAt(words)
    if (open) this.at = { note: open, stop: open.live.listen((heard) => this.heard(heard)) }
    if (says === null) return
    const since = open?.live.since(says)
    this.put(carried(this.edits, (since ? finer(ropeOf(says), since) : difference(says, words.toString())).desc))
  }
  letGo() {
    this.leftAt(this.words)
  }
  making(edits: readonly Replacement[], thread?: string): Turn {
    minted++
    const changes = ChangeSet.of(edits, this.before.length)
    return { ...this.turn, changes, ids: [`${this.prefix}:${String(minted)}`], undone: false, thread }
  }
  undoing(ids: ReadonlySet<string> | null, token?: string): Turn | null {
    const went = withdrawn(this.edits.steps, ids ?? new Set(this.ids), this.before)
    return went && { ...this.turn, changes: went.changes, ids: went.gone.map((one) => one.id), undone: true, token }
  }
  puttingBack(token: string): Turn | null {
    const gone = this.edits.taken.find((one) => one.token === token)?.gone
    if (!gone) return null
    return { ...this.turn, changes: together(gone, this.before.length), ids: gone.map((one) => one.id), undone: false }
  }
  land(turn: Turn, open: InWords<NoteDoc> | null): ChangeSet {
    for (const id of turn.ids) {
      if (!this.made.has(id)) this.made.set(id, { at: Date.now(), thread: turn.thread ?? null })
    }
    const marks = turn.ids.map((id) => ({ id, undone: turn.undone }))
    const changes =
      open?.live.edit(turn.changes, { userEvent: turn.undone ? 'undo.agent' : 'agent', marks }) ?? turn.changes
    if (!open) {
      this.leftAt(changes.apply(turn.before))
      this.put(next(turn.from, { ...turn, marks }))
    }
    const { token } = turn
    if (token) {
      const taken = this.edits.taken.map((one) => (one.gone[0]?.id === turn.ids[0] ? { ...one, token } : one))
      this.put({ ...this.edits, taken })
    }
    return changes
  }
  private get before(): Text {
    return this.words ?? ropeOf('')
  }
  private get turn(): Pick<Turn, 'from' | 'before'> {
    return { from: this.edits, before: this.before }
  }
  private leftAt(words: Text | null) {
    if (this.at && 'note' in this.at) this.at.stop()
    this.at = words && { words }
  }
  private heard(heard: Heard) {
    this.put(next(this.edits, { ...heard, marks: heard.marks.filter((mark) => this.made.has(mark.id)) }))
  }
  private put(edits: Edits) {
    const was = this.edits.steps.length
    this.edits = edits
    if (edits.steps.length !== was) this.told()
  }
}
